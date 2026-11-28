// SPDX-License-Identifier: Apache-2.0
/**
 * 草稿态视角（#22）：会话还不存在时先选好的视角存在这里，等第一句话真正建会话时
 * 随 `POST /conversations` 的 `persona_id` 一起写入。
 *
 * 为什么用模块级 store 而不是 props / 页面 state：
 * - 写方是页头的 `PersonaSwitcher`，读方是 `useAssistantConversations.createConversation`
 *   （建会话时取走草稿）与空态（按当前视角换起步提问），中间隔着三层组件；
 * - 为这一个字段穿三层 props 比 store 贵，而且仓库的全局态约定就是
 *   "模块级 store + `useSyncExternalStore`"（见 `webSearchPref` / `welcomeGate`）。
 *
 * 两个字段的区别：
 * - `draft`：**还没有会话**时选的值。建会话成功后立刻清空（用户已定：新对话重置为「通用」）。
 * - `shown`：当前界面**正在生效**的视角，由 `useAssistantPersona` 单向镜像进来，供只读
 *   消费方（空态的起步提问）读取，避免为了一个展示值再发一次 `GET /persona`。
 *
 * 按 `surface` 分键：页面与浮窗各存一份，互不串味。
 */
import { useSyncExternalStore } from "react";
import type { AssistantSurface } from "../../../types";
import type { PersonaSelection } from "./personaApi";

interface SurfacePersonaState {
  /** 草稿态选好的视角（`""` = 通用）。 */
  draft: PersonaSelection;
  /** 界面当前生效的视角（镜像，只读消费）。 */
  shown: PersonaSelection;
}

const EMPTY_STATE: SurfacePersonaState = { draft: "", shown: "" };
const states = new Map<AssistantSurface, SurfacePersonaState>();
const listeners = new Set<() => void>();

function read(surface: AssistantSurface): SurfacePersonaState {
  return states.get(surface) ?? EMPTY_STATE;
}

function write(surface: AssistantSurface, patch: Partial<SurfacePersonaState>): void {
  const current = read(surface);
  const next: SurfacePersonaState = { ...current, ...patch };
  if (next.draft === current.draft && next.shown === current.shown) return;
  states.set(surface, next);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 草稿态视角（没有会话时选的那个值）。 */
export function usePersonaDraft(surface: AssistantSurface): PersonaSelection {
  return useSyncExternalStore(
    subscribe,
    () => read(surface).draft,
    () => "",
  );
}

/**
 * 当前界面生效的视角（只读镜像）。
 *
 * 空态的起步提问要按视角换一版，但它拿不到 `PersonaSwitcher` 的 hook 状态；
 * 与其再发一次 `GET /persona`，不如读这份镜像。
 */
export function useShownPersona(surface: AssistantSurface): PersonaSelection {
  return useSyncExternalStore(
    subscribe,
    () => read(surface).shown,
    () => "",
  );
}

/** 写草稿视角：草稿态下选视角走这里（不发请求）。 */
export function setDraftPersona(surface: AssistantSurface, next: PersonaSelection): void {
  write(surface, { draft: next, shown: next });
}

/** 清空草稿视角（回到「通用」）。 */
export function clearDraftPersona(surface: AssistantSurface): void {
  write(surface, { draft: "", shown: "" });
}

/**
 * 取走草稿视角并清空：建会话时调用，返回值作为 `persona_id` 上送。
 *
 * 取走即清空，所以同一份草稿不会被第二段会话复用（"新对话重置为通用"）。
 */
export function takeDraftPersona(surface: AssistantSurface): PersonaSelection {
  const { draft } = read(surface);
  if (draft) write(surface, { draft: "" });
  return draft;
}

/** 镜像"当前生效的视角"，只有 `useAssistantPersona` 会写。 */
export function setShownPersona(surface: AssistantSurface, next: PersonaSelection): void {
  write(surface, { shown: next });
}

/** 测试隔离用：清空全部 surface 的状态。 */
export function resetPersonaDraft(): void {
  states.clear();
  for (const listener of listeners) listener();
}
