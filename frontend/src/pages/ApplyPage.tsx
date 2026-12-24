// SPDX-License-Identifier: Apache-2.0
/**
 * 投递台：投递队列、自动采集、执行进度与投递记录。
 *
 * 页面只负责编排（谁在跑、把任务交给进度面板），具体交互拆在 `features/apply/` 下的子组件里。
 * 执行采用**轮询**模型：`useTaskPolling` 按 1.5s 拉取批次详情，任务进入终态后自动停止。
 */
import { SettingOutlined } from "@ant-design/icons";
import { App, Button, Space, Tabs, Tag, Typography } from "antd";
import { useCallback, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import {
  getCollectTaskDetail,
  getCurrentTask,
  getTaskDetail,
  pauseTask,
  resumeTask,
  stopTask,
} from "../api/apply";
import ReferralPanel from "../features/referral/ReferralPanel";
import ApplyProgressPanel from "../features/apply/ApplyProgressPanel";
import ApplyFunnelBar, { type FunnelDrill } from "../features/apply/ApplyFunnelBar";
import ApplyQueuePanel from "../features/apply/ApplyQueuePanel";
import ApplyRecordsPanel from "../features/apply/ApplyRecordsPanel";
import ApplySettingsModal from "../features/apply/ApplySettingsModal";
import HintDetail from "../components/common/HintDetail";
import BrowserStatusBar from "../features/apply/BrowserStatusBar";
import LoginStatusDrawer from "../features/apply/LoginStatusDrawer";
import { useExperimentalFeature } from "../features/experimental/experimentalFeatures";
import CollectPanel from "../features/apply/CollectPanel";
import CollectRecordsPanel from "../features/apply/CollectRecordsPanel";
import CurrentSiteBar from "../features/apply/CurrentSiteBar";
import { isActiveTaskStatus, useTaskPolling } from "../hooks/useTaskPolling";
import { formatErrorGuidance } from "../api/errorGuidance";
import type { ApplyTask } from "../types";
import { t } from "../i18n";
import { useLocale } from "../i18n/i18nContext";
import { applyDeepLink } from "./applyDeepLink";
import "../features/apply/applyInformationHierarchy.css";

/** 本模块消费的深链参数（登记在 `utils/deepLinks.ts`，守卫双向比对）。 */
export const DEEP_LINK_PARAMS: readonly string[] = ["tab", "record"];

export default function ApplyPage() {
  useLocale();
  const { message } = App.useApp();
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Q12：登录状态抽屉（默认关，打开时只读缓存）。实验性功能：开关默认关，关闭时入口不渲染。
  const loginStatusEnabled = useExperimentalFeature("applyLoginStatus");
  const [loginStatusOpen, setLoginStatusOpen] = useState(false);
  const [task, setTask] = useState<ApplyTask | null>(null);
  const [busy, setBusy] = useState(false);

  // 页签 URL 状态化（与岗位广场的筛选/分页同模式）：采集结果里的「去投递队列查看」
  // navigate("/apply?tab=queue") 才能真正切页签——此前 tab 只在内存里，URL 参数无人解析，
  // 从采集结果点过去毫无反应。无 query 默认 queue（保持既有 URL 形态）；切页签用
  // replace 写回且只动 tab 参数，不把每次切换压进历史栈、也不误伤其它 query。
  const [searchParams, setSearchParams] = useSearchParams();
  // #36：首页「最近投出去的」深链 ?record=N —— 命中就强制切到记录页签；
  // 解析与优先级在 applyDeepLink.ts（纯函数，单测钉住），页面不再各写一份。
  const { tab, initialRecordId } = applyDeepLink({
    tab: searchParams.get("tab"),
    record: searchParams.get("record"),
  });
  const setTab = useCallback(
    (next: string) => {
      setSearchParams(
        (prev) => {
          const nextParams = new URLSearchParams(prev);
          if (next === "queue") nextParams.delete("tab");
          else nextParams.set("tab", next);
          // 手动切页签就不再停在深链那一条上：record 参数一并清掉。
          nextParams.delete("record");
          return nextParams;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );
  // 深链那一条已删 / 抽屉关闭：replace 掉 record 参数，其余 query 原样保留。
  const clearRecordParam = useCallback(() => {
    setSearchParams(
      (prev) => {
        const nextParams = new URLSearchParams(prev);
        nextParams.delete("record");
        return nextParams;
      },
      { replace: true },
    );
  }, [setSearchParams]);

  // 首屏恢复：应用重启或切页回来时，若仍有进行中的投递任务，直接接着显示进度。
  useEffect(() => {
    let cancelled = false;
    void getCurrentTask()
      .then((current) => {
        if (!cancelled && current) setTask(current);
      })
      .catch(() => {
        /* 没有进行中的任务或接口不可用时静默即可，不打断页面 */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const fetchDetail = useCallback(
    (taskId: number) =>
      task?.kind === "collect" ? getCollectTaskDetail(taskId) : getTaskDetail(taskId),
    [task?.kind],
  );

  const { detail, error, refresh, notFound } = useTaskPolling(fetchDetail, task?.id ?? null);

  useEffect(() => {
    if (error) message.error(error);
  }, [error, message]);

  const status = detail?.status ?? task?.status;
  const running = status ? isActiveTaskStatus(status) : false;
  const collectRefreshKey =
    task?.kind === "collect"
      ? `${task.id}-${detail?.status ?? task.status}-${detail?.finished_at ?? ""}`
      : "";

  const control = async (action: "pause" | "resume" | "stop") => {
    if (!task) return;
    setBusy(true);
    try {
      const handler = action === "pause" ? pauseTask : action === "resume" ? resumeTask : stopTask;
      const updated = await handler(task.id);
      setTask(updated);
      await refresh();
    } catch (err) {
      // 兜底不再是「操作失败」：暂停/继续/停止都是同一个入口，失败时统一给
      // 「原因 · 建议 · 编号」，用户能照「建议」重试（§4.6）。
      message.error(formatErrorGuidance(err, t("pagesMisc.applyPage.error.controlFailed")));
    } finally {
      setBusy(false);
    }
  };

  const adoptTask = (created: ApplyTask) => setTask(created);

  /**
   * #14F 漏斗下钻：三个执行量维度切到「投递记录」并带上结果筛选；「面试中」来自求职进度，
   * 没有对应的投递记录筛选，直接去 `/tracker`——不做一条点了没反应的假联动。
   */
  const [recordsPreset, setRecordsPreset] = useState<{ result: string; nonce: number }>({
    result: "",
    nonce: 0,
  });
  const navigate = useNavigate();
  const drillFunnel = (drill: FunnelDrill) => {
    if (drill === "interviewing") {
      navigate("/tracker");
      return;
    }
    const result = drill === "succeeded" ? "success" : drill === "failed" ? "failed" : "";
    setRecordsPreset((previous) => ({ result, nonce: previous.nonce + 1 }));
    setTab("records");
  };

  return (
    <div className="apply-page">
      {/* 页头结构与其他页面一致：左边「标题 + 一行说明」，右边动作。
          「当前招聘网站：…」原先并排在标题右侧，1440 下把页头挤成两行（40 → 80px），
          挪到标题下面既和别的页面同构，也把右侧整块让给漏斗与按钮。 */}
      <div className="apply-page-head">
        <div className="apply-page-head-main">
          <Space size={6} align="center">
            <Typography.Title level={3} style={{ margin: 0 }}>
              {t("pagesMisc.applyPage.title")}
            </Typography.Title>
            {/* I-17：这一句 61 字的流程说明原本挂在 `?` 按钮的 tooltip 上——悬停才看得见、
                移开就消失，触屏/键盘用户读不到。改用统一的 `HintDetail`（点开是 Popover，
                提示模式下原地展开），并复用已有的 `subtitleAria` 作无障碍名。 */}
            <HintDetail
              detail={t("pagesMisc.applyPage.subtitle")}
              label={t("pagesMisc.applyPage.subtitleAria")}
            />
          </Space>
          <CurrentSiteBar refreshKey={collectRefreshKey} />
        </div>
        {/* 右侧一行：最近 7 天执行量 + 登录状态 + 设置。 */}
        <Space size={12} align="center">
          <ApplyFunnelBar onDrill={drillFunnel} />
          {/* Q12：三处登录态的入口放在浏览器状态条旁；实验性功能开启时才显示并标 Beta。 */}
          {loginStatusEnabled && (
            <Button onClick={() => setLoginStatusOpen(true)}>
              <Space size={4} wrap={false}>
                <span>{t("applyUi.loginStatus.button")}</span>
                <Tag
                  data-testid="beta-tag"
                  title={t("externalEdit.beta.tooltip")}
                  style={{ marginInlineEnd: 0 }}
                >
                  {t("externalEdit.beta.tag")}
                </Tag>
              </Space>
            </Button>
          )}
          <Button icon={<SettingOutlined />} onClick={() => setSettingsOpen(true)}>
            {t("pagesMisc.applyPage.action.settings")}
          </Button>
        </Space>
      </div>

      <BrowserStatusBar />

      {/* 采集批次的状态卡放在「自动采集」页签里、紧挨本次采集结果（用户实测：分离在
        页面顶部时，正在跑的状态和结果离得太远）；投递批次保持在页面顶部。 */}
      {detail && task?.kind !== "collect" && (
        <ApplyProgressPanel
          task={detail}
          busy={busy}
          showPauseResume={tab !== "queue"}
          onPause={() => void control("pause")}
          onResume={() => void control("resume")}
          onStop={() => void control("stop")}
        />
      )}
      {!detail && task && !notFound && (
        <Typography.Paragraph type="secondary">
          {t("pagesMisc.applyPage.progress.loading")}
        </Typography.Paragraph>
      )}
      {/* 任务记录已经不存在（被清理 / 后端重启）时如实说明并给「重试」——否则这里会
        永远停在「正在读取任务进度…」，看起来像卡死。 */}
      {!detail && task && notFound && (
        <Space orientation="vertical" size={4} style={{ marginBottom: 8 }}>
          <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
            {t("pagesMisc.applyPage.progress.notFound")}
          </Typography.Paragraph>
          <Button size="small" onClick={() => void refresh()}>
            {t("common.retry")}
          </Button>
        </Space>
      )}

      <Tabs
        activeKey={tab}
        onChange={setTab}
        items={[
          {
            key: "queue",
            label: t("pagesMisc.applyPage.tab.queue"),
            children: (
              <ApplyQueuePanel
                disabled={running}
                onStarted={adoptTask}
                task={task?.kind === "apply" ? (detail ?? task) : null}
                controlBusy={busy}
                onPause={() => void control("pause")}
                onResume={() => void control("resume")}
              />
            ),
          },
          {
            key: "collect",
            label: t("pagesMisc.applyPage.tab.collect"),
            // 进入应用就预渲染（并开始读采集配置与站点筛选清单）：等用户切到这个
            // 页签时筛选项已经就位，不会看到"筛选区还没加载出来"的空窗。
            forceRender: true,
            children: (
              <CollectPanel
                disabled={running}
                onStarted={adoptTask}
                collectTask={task?.kind === "collect" ? detail : null}
                progress={
                  detail && task?.kind === "collect" ? (
                    <ApplyProgressPanel
                      task={detail}
                      busy={busy}
                      onPause={() => void control("pause")}
                      onResume={() => void control("resume")}
                      onStop={() => void control("stop")}
                    />
                  ) : undefined
                }
              />
            ),
          },
          {
            key: "collect-records",
            label: t("pagesMisc.applyPage.tab.collectRecords"),
            // 刷新键拼上"完成时间"：采集一结束它就会变，于是记录页签自己重新拉一次，
            // 不必让用户手动刷新去看刚跑完的那一次。
            children: (
              <CollectRecordsPanel
                disabled={running}
                refreshKey={`${task?.id ?? 0}-${detail?.status ?? ""}-${detail?.finished_at ?? ""}`}
              />
            ),
          },
          {
            key: "records",
            label: t("pagesMisc.applyPage.tab.records"),
            children: (
              <ApplyRecordsPanel
                disabled={running}
                onRetried={adoptTask}
                presetResult={recordsPreset.result}
                presetNonce={recordsPreset.nonce}
                initialRecordId={initialRecordId}
                onInitialRecordDone={clearRecordParam}
              />
            ),
          },
          {
            key: "referrals",
            label: t("pagesMisc.applyPage.tab.referrals"),
            // 关联岗位/漏斗下拉由内推面板内部远程搜索（P0-1），页面不再预拉选项。
            children: <ReferralPanel />,
          },
        ]}
      />

      <ApplySettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      {loginStatusEnabled && (
        <LoginStatusDrawer open={loginStatusOpen} onClose={() => setLoginStatusOpen(false)} />
      )}
    </div>
  );
}
