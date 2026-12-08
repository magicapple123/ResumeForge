// SPDX-License-Identifier: Apache-2.0
/**
 * 划词「问助手」的设置读取、prompt 拼接与落点解析（清单 #12）。
 *
 * ## 为什么有一份模块级缓存
 * 浮条会随选区反复挂载/卸载，每次点「问助手」都发一次 `GET /settings/assistant-orb`
 * 既慢又没必要。这里缓存"最近一次读到的三项"，由 `TouTouProvider` 在首帧读取与
 * 设置保存事件（`TOU_TOU_SETTING_EVENT`）后刷新——它是全局唯一持有投投设置的地方，
 * 不让 Provider 继续变胖，也不给浮条加 `useApi`。
 *
 * ## 为什么 prompt 要先保后缀
 * 助手输入框有 4000 字硬上限（`useAssistantDraftContent` 的 `slice(0, 4000)`）。
 * 若先截正文再拼后缀，后缀会被整体切掉，模型只收到半句话；所以正文的上限是
 * `4000 - 后缀长度 - 2`（换行 + 余量），**后缀永远完整**。
 */
import { getAssistantOrbSetting } from "../../api/settings";
import type { AskAssistantSetting, AssistantOrbSetting } from "../../types/settings";

export type { AskAssistantSetting };

/** 与助手输入框一致的单次正文上限。 */
export const ASK_PROMPT_MAX = 4_000;

/** 后缀再长也留 500 字余量：它是用户手填的一句话，不是正文。 */
export const ASK_SUFFIX_MAX = 500;

export type AskAssistantTarget = AskAssistantSetting["target"];

/**
 * 出厂值。
 *
 * i18n-ok: 这是**喂给模型的 prompt 片段**（后端 `AskAssistantSetting.suffix` 的同一份默认值），
 * 不是界面文案；用户可在设置里改成任意语言。
 */
export const ASK_ASSISTANT_DEFAULT: AskAssistantSetting = {
  target: "floating",
  auto_send: false,
  suffix: "请帮我分析这段内容：",  // i18n-ok: 默认 prompt 片段（与后端 AskAssistantSetting.suffix 同源），用户可改，不是界面文案
};

/** 把后端（可能是老数据 / 半截对象）的三项规整成一份可用设置。 */
export function normalizeAskAssistantSetting(
  raw?: Partial<AskAssistantSetting> | null,
): AskAssistantSetting {
  const target: AskAssistantTarget = raw?.target === "page" ? "page" : "floating";
  const autoSend = raw?.auto_send === true;
  const suffix =
    typeof raw?.suffix === "string"
      ? raw.suffix.slice(0, ASK_SUFFIX_MAX)
      : ASK_ASSISTANT_DEFAULT.suffix;
  return { target, auto_send: autoSend, suffix };
}

/** 从整份悬浮球设置里取出这三项（后端对象不拆，见清单 #13 的决策）。 */
export function askAssistantSettingFrom(
  orb: Partial<AssistantOrbSetting> | null,
): AskAssistantSetting {
  return normalizeAskAssistantSetting(orb?.ask_assistant);
}

/**
 * 拼输入框正文：**选中文本 + 换行 + 后缀**，并且先保后缀再截正文。
 *
 * 后缀为空时只留正文（不留一条孤零零的换行）。
 */
export function formatAskAssistantPrompt(text: string, suffix: string): string {
  const body = text.trim().slice(0, ASK_PROMPT_MAX);
  const tail = suffix.trim().slice(0, ASK_SUFFIX_MAX);
  if (!tail) return body;
  // -2：换行本身 + 一点余量，保证总量严格不超过 4000。
  const bodyLimit = Math.max(0, ASK_PROMPT_MAX - tail.length - 2);
  const clipped = text.trim().slice(0, bodyLimit);
  return clipped ? `${clipped}\n${tail}` : tail;
}

/**
 * 目标分派：设置要悬浮球、但投投被关掉了 → **降级到助手页**。
 *
 * 这是最容易漏的分支：没有这一条，用户点了「问助手」会什么都不发生。
 */
export function resolveAskAssistantTarget(
  setting: AskAssistantSetting,
  options: { touTouEnabled: boolean },
): AskAssistantTarget {
  if (setting.target !== "floating") return "page";
  return options.touTouEnabled ? "floating" : "page";
}

/** 助手页深链：`?new=1&ask=…`（预填）＋ `send=1`（一次性自动发送，落地页提交后自删）。 */
export function buildAskAssistantPath(prompt: string, autoSend: boolean): string {
  const params = new URLSearchParams({ new: "1", ask: prompt });
  if (autoSend) params.set("send", "1");
  return `/assistant?${params.toString()}`;
}

// ── 模块级缓存（首帧读取 / 保存后刷新） ─────────────────────────────

let cached: AskAssistantSetting | null = null;

/** 当前缓存（没有就是 null；调用方据此决定要不要等一次网络）。 */
export function peekAskAssistantSetting(): AskAssistantSetting | null {
  return cached;
}

/** 写入缓存（设置页保存成功后、或首帧读取成功后调用）。 */
export function primeAskAssistantSetting(raw?: Partial<AskAssistantSetting> | null): void {
  cached = normalizeAskAssistantSetting(raw);
}

/** 清空缓存（恢复默认 / 测试隔离）。 */
export function resetAskAssistantSettingCache(): void {
  cached = null;
}

/**
 * 读三项：命中缓存直接返回；否则取一次整份悬浮球设置并缓存。
 *
 * 读取失败**不缓存**也不抛给用户——问助手是个加速动作，后端短暂不可用时回落到出厂值
 * 比弹一个错误更有用（用户仍然看得到输入框里的正文）。
 */
export async function loadAskAssistantSetting(): Promise<AskAssistantSetting> {
  if (cached) return cached;
  try {
    const orb = await getAssistantOrbSetting();
    primeAskAssistantSetting(orb.ask_assistant);
    return cached ?? { ...ASK_ASSISTANT_DEFAULT };
  } catch {
    return { ...ASK_ASSISTANT_DEFAULT };
  }
}
