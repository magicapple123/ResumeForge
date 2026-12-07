// SPDX-License-Identifier: Apache-2.0
/**
 * 针对关联岗位生成简历修改建议的按需弹窗；每条建议可一键采纳并直接修改简历。
 *
 * **打开不等于开始**（R/P3）：进弹窗先看说明卡（要做什么、大概多久、能不能走开），
 * 点「开始生成」才真的调一次模型。生成状态住在 `features/resume/suggestionScanStore`：
 * 关掉弹窗不 abort，跑完由 `SuggestionScanWatcher` 弹全局通知告知结果；
 * store 里已有结果时重新打开直接显示，不会重复烧一次模型调用。
 *
 * 历史记录是同一弹窗内的视图切换（`main` / `history`），不嵌套第二个 Modal。
 */
import { BulbOutlined, HistoryOutlined, ThunderboltOutlined } from "@ant-design/icons";
import { Alert, App, Button, Modal, Space, Typography, theme } from "antd";
import PageSkeleton from "../../../components/common/PageSkeleton";
import { useEffect, useRef, useState } from "react";
import { reviseResume } from "../../../api/resumes";
import {
  cancelSuggestionScan,
  clearSuggestionScan,
  markSuggestionPanelAttached,
  startSuggestionScan,
  useSuggestionScan,
} from "../suggestionScanStore";
import type { ResumeDetail, ResumeSuggestion } from "../../../types";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import SuggestionList from "./SuggestionList";
import SuggestionHistoryView from "../suggestions/SuggestionHistoryView";

interface Props {
  open: boolean;
  recordId: number | null;
  /** 简历内容修改后递增，避免继续展示旧建议。 */
  resetKey?: number;
  onClose: () => void;
  onGenerated?: () => void;
  /** 采纳建议成功后把更新后的记录交回父组件刷新预览。 */
  onApplied?: (detail: ResumeDetail) => Promise<void> | void;
}

type PanelView = "main" | "history";

export default function ResumeSuggestionsModal({
  open,
  recordId,
  resetKey = 0,
  onClose,
  onGenerated,
  onApplied,
}: Props) {
  // 本组件与它的子视图都用模块级 t()：必须订阅语言变化，否则切语言后这块不重渲染。
  useLocale();
  const { message } = App.useApp();
  const { token } = theme.useToken();
  const state = useSuggestionScan(recordId ?? 0);
  /** 正在采纳的建议下标；一次只允许采纳一条，避免两份修订并发写同一份简历。 */
  const [adoptingIndex, setAdoptingIndex] = useState<number | null>(null);
  /** 采纳失败的错误（与生成失败分开：采纳失败不该把整份建议列表换掉）。 */
  const [adoptError, setAdoptError] = useState("");
  /** 弹窗内视图：当前建议 / 历史记录。 */
  const [view, setView] = useState<PanelView>("main");

  // 只算「弹窗开着」才算附着：关掉之后由全局 watcher 接手通知（后台继续）。
  useEffect(() => {
    if (!open || recordId == null) return;
    return markSuggestionPanelAttached(recordId);
  }, [open, recordId]);

  // 关窗（含 Esc / 蒙层 / 采纳成功）后回到主视图：下次打开不应停在历史页。
  const close = () => {
    setView("main");
    onClose();
  };

  // 生成完成时通知父组件一次（按钮文案从「生成」变「查看」）。用 finishedAt 做令牌，
  // 避免同一次结果因为其它状态变化被重复上报。
  const notifiedFinish = useRef<number | null>(null);
  useEffect(() => {
    if (state.status !== "done" || !state.data) return;
    const finishToken = state.finishedAt ?? 0;
    if (notifiedFinish.current === finishToken) return;
    notifiedFinish.current = finishToken;
    onGenerated?.();
  }, [onGenerated, state.data, state.finishedAt, state.status]);

  // resetKey 变化（简历内容改过）→ 旧建议必须整槽丢掉，否则用户会对着旧正文点「采纳」。
  // 换了一份简历时不清理：那是另一个 resumeId 的槽。
  const lastRecordId = useRef<number | null>(recordId);
  const lastResetKey = useRef(resetKey);
  useEffect(() => {
    const recordChanged = lastRecordId.current !== recordId;
    const resetChanged = lastResetKey.current !== resetKey;
    lastRecordId.current = recordId;
    lastResetKey.current = resetKey;
    if (!resetChanged || recordChanged || recordId == null) return;
    clearSuggestionScan(recordId);
    setAdoptingIndex(null);
    setAdoptError("");
  }, [recordId, resetKey]);

  const start = () => {
    if (recordId == null) return;
    setAdoptError("");
    startSuggestionScan(recordId);
  };

  /**
   * 采纳单条建议：把建议格式化成修订指令交给后端，模型只改这一条涉及的内容。
   * 采纳成功后关掉弹窗——预览已经刷新，继续留在建议列表里容易对着旧内容点第二次。
   */
  const adopt = async (item: ResumeSuggestion, index: number) => {
    if (!recordId || adoptingIndex !== null) return;
    // 超出当前模型建议上限：采纳按钮已禁用，这里再挡一次双击/键盘触发。
    if (state.data?.can_adopt === false) return;
    setAdoptingIndex(index);
    setAdoptError("");
    try {
      // 这是给模型的修订指令，不是界面文案（交接单 §3 红线）：翻成英文会改变生成行为。
      const instructions = [
        `请按以下建议修改简历（目标分区：${item.section || "未指定"}）：`, // i18n-ok: 喂给模型的修订指令，翻成英文会改变生成行为
        `问题：${item.issue}`, // i18n-ok: 同上，喂给模型的 prompt
        `修改建议：${item.suggestion}`, // i18n-ok: 同上，喂给模型的 prompt
        item.evidence.length ? `依据：${item.evidence.join("；")}` : "", // i18n-ok: 同上，喂给模型的 prompt
      ]
        .filter(Boolean)
        .join("\n");
      const updated = await reviseResume(recordId, instructions);
      await onApplied?.(updated);
      message.success(t("resumeSuggestions.adopted"));
      close();
    } catch (err) {
      setAdoptError(err instanceof Error ? err.message : t("resumeSuggestions.adoptFailed"));
    } finally {
      setAdoptingIndex(null);
    }
  };

  return (
    <Modal
      title={
        <Space>
          <BulbOutlined />
          {t("resumeSuggestions.modal.title")}
        </Space>
      }
      open={open}
      onCancel={close}
      footer={null}
      width={720}
      // 建议条数不固定：限高让超长内容只滚弹窗内部，卡片整体不出视口。
      styles={{
        body: { maxHeight: "var(--rf-modal-body-max-h)", overflowY: "auto", overflowX: "hidden" },
      }}
      destroyOnHidden
    >
      {recordId == null ? null : view === "history" ? (
        <SuggestionHistoryView
          resumeId={recordId}
          refreshToken={state.finishedAt ?? 0}
          onBack={() => setView("main")}
        />
      ) : state.status === "scanning" ? (
        <ScanningBody startedAt={state.startedAt} onCancel={() => cancelSuggestionScan(recordId)} />
      ) : state.status === "error" ? (
        <Space orientation="vertical" style={{ width: "100%" }} size="middle">
          <Alert
            type="error"
            showIcon
            title={state.error || t("resumeSuggestions.generateFailed")}
          />
          <div>
            <Button onClick={start}>{t("common.retry")}</Button>
          </div>
        </Space>
      ) : state.status === "done" && state.data ? (
        <SuggestionList
          data={state.data}
          adoptError={adoptError}
          adoptingIndex={adoptingIndex}
          token={token}
          onAdopt={adopt}
          onRestart={start}
          onOpenHistory={() => setView("history")}
        />
      ) : (
        <IntroBody onStart={start} onCancel={close} onOpenHistory={() => setView("history")} />
      )}
    </Modal>
  );
}

/** 说明卡：讲清"要读什么、大概多久、能不能走开"，再让用户点开始。 */
function IntroBody({
  onStart,
  onCancel,
  onOpenHistory,
}: {
  onStart: () => void;
  onCancel: () => void;
  onOpenHistory: () => void;
}) {
  return (
    <Space orientation="vertical" style={{ width: "100%" }} size="middle">
      <Typography.Paragraph type="secondary" style={{ margin: 0 }}>
        {t("resumeSuggestions.intro.body")}
      </Typography.Paragraph>
      <Space wrap>
        <Button type="primary" icon={<ThunderboltOutlined />} onClick={onStart}>
          {t("resumeSuggestions.action.start")}
        </Button>
        <Button onClick={onCancel}>{t("common.action.cancel")}</Button>
        <Button icon={<HistoryOutlined />} onClick={onOpenHistory}>
          {t("resumeSuggestions.history.open")}
        </Button>
      </Space>
    </Space>
  );
}

/** 生成中：已用时 + 「可以关掉窗口」+ 取消（取消才是真 abort，关闭窗口不是）。 */
function ScanningBody({ startedAt, onCancel }: { startedAt?: number; onCancel: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const elapsed = startedAt ? Math.max(0, Math.floor((now - startedAt) / 1000)) : 0;

  return (
    <Space orientation="vertical" style={{ width: "100%" }} size="middle" align="center">
      <PageSkeleton rows={5} card={false} />
      <Typography.Text>
        {t("resumeSuggestions.scanning.elapsed", { seconds: elapsed })}
      </Typography.Text>
      <Typography.Text type="secondary">{t("resumeSuggestions.scanning.hint")}</Typography.Text>
      <Button onClick={onCancel}>{t("resumeSuggestions.action.cancelScan")}</Button>
    </Space>
  );
}
