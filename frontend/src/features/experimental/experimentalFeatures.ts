// SPDX-License-Identifier: Apache-2.0
/**
 * 实验性功能开关（Q4-C）：外部简历编辑、历史版本与制作台口述入口的显隐开关。
 *
 * ## 口径
 *
 * - **默认关闭**：现有用户第一次打开外部简历看不到这两个页签、制作台也不挂载「口述一条」，
 *   这是产品明确选择（ISSUE-004）；
 * - **关闭只隐藏入口**：不删除任何历史版本数据，重新开启后版本列表仍完整；
 * - 存 `localStorage`（键 `resumeforge.experimental.<feature>`，值 `"1"` / `"0"`）；
 *   隐私模式 / 存储被禁时降级为会话内内存，不因为读不到偏好就卡住界面；
 * - 模块级单例 + `useSyncExternalStore`：设置卡与抽屉切换后即时联动，不必各自重拉。
 */
import { useSyncExternalStore } from "react";

export type ExperimentalFeature =
  | "externalResumeEdit"
  | "externalResumeRevisions"
  | "resumeVoiceMemo"
  | "jobUrlImport"
  | "applyLoginStatus"
  | "interviewVoiceCall";

const STORAGE_PREFIX = "resumeforge.experimental.";

const ALL_FEATURES: readonly ExperimentalFeature[] = [
  "externalResumeEdit",
  "externalResumeRevisions",
  "resumeVoiceMemo",
  "jobUrlImport",
  "applyLoginStatus",
  "interviewVoiceCall",
];

type Listener = () => void;

const listeners = new Set<Listener>();

/** 存储不可用时的会话内回退值；键与正式开关一一对应。 */
const sessionValues: Record<ExperimentalFeature, boolean> = {
  externalResumeEdit: false,
  externalResumeRevisions: false,
  resumeVoiceMemo: false,
  jobUrlImport: false,
  applyLoginStatus: false,
  interviewVoiceCall: false,
};

function storageKey(feature: ExperimentalFeature): string {
  return `${STORAGE_PREFIX}${feature}`;
}

/** 读开关：缺失 / 非法值 / 读被禁都回落 `false`。 */
function readFeature(feature: ExperimentalFeature): boolean {
  if (typeof window === "undefined") return sessionValues[feature];
  try {
    return window.localStorage.getItem(storageKey(feature)) === "1";
  } catch {
    return sessionValues[feature];
  }
}

function emit(): void {
  for (const listener of listeners) listener();
}

/** `useSyncExternalStore` 的快照：必须是稳定原始值。 */
export function isExperimentalEnabled(feature: ExperimentalFeature): boolean {
  return readFeature(feature);
}

export function subscribeExperimentalFeatures(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 写开关：先落会话值，再尝试写 localStorage；写失败只影响下次启动。 */
export function setExperimentalFeature(feature: ExperimentalFeature, enabled: boolean): void {
  sessionValues[feature] = enabled;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(storageKey(feature), enabled ? "1" : "0");
    } catch {
      /* 存储不可用：本次会话内保持用户选择。 */
    }
  }
  emit();
}

/** 组件订阅单个实验性开关。 */
export function useExperimentalFeature(feature: ExperimentalFeature): boolean {
  return useSyncExternalStore(
    subscribeExperimentalFeatures,
    () => isExperimentalEnabled(feature),
    () => false,
  );
}

/** 组件同时订阅两个外部简历相关开关，供抽屉与建议页签读取。 */
export function useExternalResumeExperimentalFlags(): {
  editEnabled: boolean;
  revisionsEnabled: boolean;
} {
  const editEnabled = useExperimentalFeature("externalResumeEdit");
  const revisionsEnabled = useExperimentalFeature("externalResumeRevisions");
  return { editEnabled, revisionsEnabled };
}

/** 测试专用：清回"未开启 + 关"，并清掉会话回退值与 localStorage 残留。 */
export function resetExperimentalFeaturesForTests(): void {
  for (const feature of ALL_FEATURES) {
    sessionValues[feature] = false;
  }
  if (typeof window !== "undefined") {
    try {
      for (const feature of ALL_FEATURES) {
        window.localStorage.removeItem(storageKey(feature));
      }
    } catch {
      /* 存储不可用：无需清理。 */
    }
  }
  emit();
}
