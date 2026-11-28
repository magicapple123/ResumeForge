// SPDX-License-Identifier: Apache-2.0
/**
 * 右上角头像的悬停信息卡（台账 §35）。
 *
 * 四层内容，从"我是谁"到"我能去哪"：
 *
 * 1. **身份**：头像 + 姓名 + 当前数据集 +「求职意向 · 期望城市」；
 * 2. **计数**：简历 / 岗位 / 待跟进（与首页同一个 `GET /api/stats` 口径）；
 * 3. **环境**：版本号 + 当前模型（未配置时红字并可点进设置）；
 * 4. **隐私与入口**：「头像与资料只存在本机」+ 我的资料 / 设置 / 数据备份 / 切换数据集。
 *
 * ## 三条刻意的取舍
 *
 * - **不放任务状态与未读数**：后台任务条和铃铛已经各自表达它们，放进来只是重复（本轮不做）。
 * - **不放存储占用 / 最近备份 / 更新检查**：每一项都要额外请求，而悬停必须瞬时出现；
 *   这些信息在设置页已有完整展示。
 * - **点击头像仍然进「我的资料」**：卡片只是"顺手看一眼"，不做"点击钉住"，否则会和
 *   头像的导航抢点击（台账 §35 的取舍）。
 *
 * ## 降级必须逐条定死
 *
 * 悬停卡最怕"什么都没有"：没填姓名时顶部换成「还没有填写资料」+「去填写」，不留空白姓名行；
 * 意向/城市为空时整行不渲染（不写占位符）；统计失败时三个数字画「—」但卡片其余部分照常；
 * 模型读失败画「—」，读到了但没填模型才是红字「未配置」。
 */
import { UserOutlined } from "@ant-design/icons";
import { Avatar, Button } from "antd";
import { useEffect, useState } from "react";
import { APP_VERSION } from "../../config";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import type { Profile } from "../../types";
import type { DatasetInfo } from "../../types/settings";
import { datasetDisplayName } from "../../utils/displayNames";
import type { HeaderVitals } from "./headerVitals";
import { ensureHeaderVitals, peekHeaderVitals } from "./headerVitals";

interface Props {
  /** 我的资料；`null` = 页头没读到（或读失败），与"没填姓名"同一套降级。 */
  profile: Profile | null;
  /** 当前数据集；`null` = 页头没拿到数据集列表。 */
  dataset: DatasetInfo | null;
  /** 卡片内的路由入口（我的资料 / 设置 / 数据备份）：由页头统一关闭卡片再跳。 */
  onNavigate: (to: string) => void;
  /** 切换数据集：直接复用页头数据集下拉的状态，不新开通道。 */
  onSwitchDataset: () => void;
}

/** 数字缺失时的占位：统计挂了也要给出"这个位置有内容，只是没取到"的视觉。 */
function countText(value: number | null): string {
  return value === null ? t("appHeader.card.valueUnknown") : String(value);
}

export default function ProfileHoverCard({ profile, dataset, onNavigate, onSwitchDataset }: Props) {
  // 本组件用模块级 t()：必须订阅语言变化，否则切语言后卡片文案不重渲染。
  useLocale();

  // 首帧就能拿到缓存（预取已经跑过）：反复悬停时卡片直接显示数字，不闪一下「—」。
  const [vitals, setVitals] = useState<HeaderVitals | null>(() => peekHeaderVitals());

  useEffect(() => {
    if (vitals !== null) return;
    let cancelled = false;
    // 命中缓存时这里只是读一次内存；未命中才真的发请求（预取还没跑完时两边共用同一个在途请求）。
    void ensureHeaderVitals()
      .then((loaded) => {
        if (!cancelled) setVitals(loaded);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [vitals]);

  const displayName = (profile?.name ?? "").trim();
  const photo = (profile?.photo ?? "").trim();
  const initial = displayName ? Array.from(displayName)[0] : "";
  const intent = (profile?.job_intent ?? "").trim();
  const city = (profile?.target_city ?? "").trim();
  // 意向与城市都不写时不渲染整行：一张卡片里出现没有值的标签行，比没有这一行更像坏了。
  const intentLine = intent && city ? `${intent} · ${city}` : intent || city;

  const stalledCount = vitals?.stalledCount ?? null;
  const modelMissing = vitals !== null && vitals.modelKnown && vitals.model === "";
  const metrics: { labelKey: Parameters<typeof t>[0]; value: number | null }[] = [
    { labelKey: "appHeader.card.metricResume", value: vitals?.resumeCount ?? null },
    { labelKey: "appHeader.card.metricJob", value: vitals?.jobCount ?? null },
    { labelKey: "appHeader.card.metricStalled", value: stalledCount },
  ];

  return (
    <div className="app-profile-card" data-testid="profile-hover-card">
      <div className="app-profile-card-identity">
        <Avatar
          size={44}
          src={photo || undefined}
          // 与页头头像同一套兜底：有照片用照片，有姓名用首字，都没有才用图标。
          icon={!photo && !initial ? <UserOutlined /> : undefined}
          className="app-profile-card-avatar"
          alt={displayName ? t("appHeader.avatar.altWithName", { name: displayName }) : ""}
        >
          {!photo && initial ? initial : undefined}
        </Avatar>
        <div className="app-profile-card-who">
          {displayName ? (
            <span className="app-profile-card-name">{displayName}</span>
          ) : (
            <Button
              type="link"
              size="small"
              className="app-profile-card-fill"
              onClick={() => onNavigate("/profile")}
            >
              {t("appHeader.card.emptyName")}
            </Button>
          )}
          {dataset ? (
            <span className="app-profile-card-dataset">
              {t("appHeader.card.datasetTag", { name: datasetDisplayName(dataset) })}
            </span>
          ) : null}
          {intentLine ? <span className="app-profile-card-intent">{intentLine}</span> : null}
        </div>
      </div>

      <div className="app-profile-card-divider" />

      <div className="app-profile-card-metrics">
        {metrics.map((metric) => {
          const warn =
            metric.labelKey === "appHeader.card.metricStalled" &&
            metric.value !== null &&
            metric.value > 0;
          return (
            <div className="app-profile-card-metric" key={metric.labelKey}>
              <span className="app-profile-card-metric-label">{t(metric.labelKey)}</span>
              <span
                className={
                  warn
                    ? "app-profile-card-metric-value app-profile-card-metric-warning"
                    : "app-profile-card-metric-value"
                }
              >
                {countText(metric.value)}
              </span>
            </div>
          );
        })}
      </div>

      <div className="app-profile-card-divider" />

      <div className="app-profile-card-env">
        <span>{t("appHeader.card.version", { version: APP_VERSION })}</span>
        <span className="app-profile-card-model">
          {t("appHeader.card.model")}
          {modelMissing ? (
            // 未配置时整行可点：用户看到红字的下一步一定是"那去哪儿配"。
            <Button
              type="link"
              size="small"
              danger
              className="app-profile-card-model-missing"
              onClick={() => onNavigate("/settings?tab=model")}
            >
              {t("appHeader.card.modelMissing")}
            </Button>
          ) : (
            <span className="app-profile-card-model-value">
              {vitals === null || !vitals.modelKnown
                ? t("appHeader.card.valueUnknown")
                : vitals.model}
            </span>
          )}
        </span>
      </div>

      <p className="app-profile-card-privacy">{t("appHeader.card.privacy")}</p>

      <div className="app-profile-card-actions">
        <Button
          type="link"
          size="small"
          className="app-profile-card-action"
          onClick={() => onNavigate("/profile")}
        >
          {t("appHeader.card.actionProfile")}
        </Button>
        <Button
          type="link"
          size="small"
          className="app-profile-card-action"
          onClick={() => onNavigate("/settings")}
        >
          {t("appHeader.card.actionSettings")}
        </Button>
        <Button
          type="link"
          size="small"
          className="app-profile-card-action"
          onClick={() => onNavigate("/settings?tab=backup")}
        >
          {t("appHeader.card.actionBackup")}
        </Button>
        <Button
          type="link"
          size="small"
          className="app-profile-card-action"
          onClick={onSwitchDataset}
        >
          {t("appHeader.card.actionSwitchDataset")}
        </Button>
      </div>
    </div>
  );
}
