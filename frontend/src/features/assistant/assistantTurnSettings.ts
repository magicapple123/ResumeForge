// SPDX-License-Identifier: Apache-2.0
/**
 * 助手回合设置（清单 #17 + #18）的**唯一前端口径**。
 *
 * 为什么要模块级缓存而不是逐层传 prop：`ComposerToolbar` 在输入区组件树底部，设置值又要
 * 被 `MessageCollapse`（消息树）同步读到，一路传下去会把「一个设置」变成十几个组件的 props。
 * 与条目 #12 的「问助手」同一套做法：一份进程内缓存 + 订阅，写入口（设置页）保存后调用
 * `setAssistantTurnSettingCache`，所有订阅方立即跟上，不必刷新页面。
 *
 * 两条边界（与设置卡的文案一致）：
 * 1. **读不到就是默认值**：``queue`` + ``false``。生成中再发一条默认排队（与 Enter 的既有
 *    行为一致），长回答默认收起——保守的那一侧永远是不改用户现状的那一侧。
 * 2. **只有新挂载的消息读初始值**：`MessageCollapse` 只在挂载时取一次，切换设置**不会**
 *    回头展开/收起已经渲染的长回答（否则整页高度会跳变、滚动位置会被甩掉）。
 */
import { useSyncExternalStore } from "react";
import { getAssistantTurnSetting } from "../../api/settingsAssistantTurn";
import type { AssistantMidTurnMode, AssistantTurnSetting } from "../../types/settings";

export type { AssistantMidTurnMode, AssistantTurnSetting } from "../../types/settings";

/** 出厂值：与后端 `AssistantTurnSetting()` 的默认逐字段一致。 */
export const ASSISTANT_TURN_DEFAULT: AssistantTurnSetting = {
  mid_turn_mode: "queue",
  expand_long_replies: false,
};

const VALID_MODES: readonly AssistantMidTurnMode[] = ["queue", "interrupt"];

/** 缓存：`null` = 还没读到（此时所有同步读取都回默认值）。 */
let cached: AssistantTurnSetting | null = null;
/** 在途请求：并发挂载只发一次 GET（设置页每次打开也只发一次）。 */
let inflight: Promise<AssistantTurnSetting | null> | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

/** 校正后端可能给出的意外值：枚举不认识就回 `queue`，布尔按真值。 */
function normalize(raw: AssistantTurnSetting): AssistantTurnSetting {
  const mode = VALID_MODES.includes(raw.mid_turn_mode) ? raw.mid_turn_mode : "queue";
  return {
    mid_turn_mode: mode,
    expand_long_replies: raw.expand_long_replies === true,
  };
}

export function subscribeAssistantTurnSetting(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 当前快照（未加载时是默认值对象；引用稳定，可安全给 `useSyncExternalStore`）。 */
export function getAssistantTurnSettingSnapshot(): AssistantTurnSetting {
  return cached ?? ASSISTANT_TURN_DEFAULT;
}

/** 写入口（设置页保存成功、或任何拿到后端全量值的地方）调用它。 */
export function setAssistantTurnSettingCache(setting: AssistantTurnSetting): void {
  cached = normalize(setting);
  inflight = null;
  emit();
}

/** 只读清缓存：设置「恢复默认」后需要重新取数（不要在测试之外随便调用）。 */
export function clearAssistantTurnSettingCache(): void {
  cached = null;
  inflight = null;
  emit();
}

/**
 * 确保缓存可用（幂等）：已有值直接返回，在途请求复用，失败**不抛**——
 * 读不到设置不该让输入区报错，回默认值即可，下次再试。
 */
export function ensureAssistantTurnSettingLoaded(): Promise<AssistantTurnSetting> {
  if (cached !== null) return Promise.resolve(cached);
  if (inflight !== null) return inflight.then(() => getAssistantTurnSettingSnapshot());
  inflight = getAssistantTurnSetting()
    .then((setting) => {
      cached = normalize(setting);
      return cached;
    })
    .catch(() => cached)
    .finally(() => {
      inflight = null;
    });
  return inflight.then(() => getAssistantTurnSettingSnapshot());
}

/** 同步读取「长回答默认展开」：`MessageCollapse` 在挂载时取一次初始值。 */
export function isLongReplyExpandedByDefault(): boolean {
  return getAssistantTurnSettingSnapshot().expand_long_replies;
}

/** 订阅整份设置（设置页卡片用：保存后能显示后端回写的值）。 */
export function useAssistantTurnSetting(): AssistantTurnSetting {
  return useSyncExternalStore(
    subscribeAssistantTurnSetting,
    getAssistantTurnSettingSnapshot,
    getAssistantTurnSettingSnapshot,
  );
}
