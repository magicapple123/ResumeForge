// SPDX-License-Identifier: Apache-2.0
/**
 * 视角切换的取数与保存（18C）；切换后回调刷新技能芯片，保持界面与系统提示一致。
 *
 * #22 起分两种状态：
 * - **已有会话**：读写 `GET/PUT /conversations/{id}/persona`（与之前一致）；
 * - **草稿态**（`conversationId === null`）：值存在 `personaDraft` 的模块级 store 里，
 *   **不发任何请求**——会话还没建出来。第一句话真正建会话时，
 *   `useAssistantConversations.createConversation` 会把草稿取走作为 `persona_id` 上送。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { AssistantSurface } from "../../../types";
import {
  PERSONA_IDS,
  readConversationPersona,
  saveConversationPersona,
  type PersonaSelection,
} from "./personaApi";
import { setDraftPersona, setShownPersona, usePersonaDraft } from "./personaDraft";

export interface AssistantPersonaController {
  personaId: PersonaSelection;
  loading: boolean;
  saving: boolean;
  failed: boolean;
  setPersona: (next: PersonaSelection) => Promise<void>;
}

function isPersonaSelection(value: unknown): value is PersonaSelection {
  return value === "" || (PERSONA_IDS as readonly unknown[]).includes(value);
}

export function useAssistantPersona(
  conversationId: number | null,
  surface: AssistantSurface = "page",
  onChanged?: () => void,
): AssistantPersonaController {
  // 下列状态都成对记着"属于哪个会话"：切会话后派生值自动回到初始态，不在 effect 里
  // 同步重置（react-hooks/set-state-in-effect）。
  const [storedFor, setStoredFor] = useState<number | null>(null);
  const [storedPersonaId, setStoredPersonaId] = useState<PersonaSelection>("");
  const [loadingFor, setLoadingFor] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [failedFor, setFailedFor] = useState<number | null>(null);
  const seqRef = useRef(0);
  const draftPersonaId = usePersonaDraft(surface);
  // 草稿态直接读 store（选了立刻生效）；有会话时读接口回来的值（会话不匹配 = 还没加载）。
  const personaId: PersonaSelection =
    conversationId === null ? draftPersonaId : storedFor === conversationId ? storedPersonaId : "";
  const loading = conversationId !== null && loadingFor === conversationId;
  const failed = conversationId !== null && failedFor === conversationId;

  // 取数放在回调里（与 useApi 同一口径）：effect 体只调用回调与注册清理，不同步写状态，
  // 避免 react-hooks/set-state-in-effect 的级联渲染告警。
  // `surface` 必须进依赖：它参与请求（浮窗会话按 "floating" 定位），闭包里不能是旧值。
  const load = useCallback(
    (targetId: number) => {
      const seq = ++seqRef.current;
      setLoadingFor(targetId);
      void readConversationPersona(targetId, surface)
        .then((payload) => {
          if (seq !== seqRef.current) return;
          setFailedFor(null);
          setStoredFor(targetId);
          setStoredPersonaId(isPersonaSelection(payload.persona_id) ? payload.persona_id : "");
        })
        .catch(() => {
          if (seq === seqRef.current) setFailedFor(targetId);
        })
        .finally(() => {
          if (seq === seqRef.current) setLoadingFor(null);
        });
    },
    [surface],
  );

  useEffect(() => {
    if (conversationId === null) return;
    // microtask 起首读：effect 体不同步触发 setState（react-hooks/set-state-in-effect），
    // 与 usePhraseLibrary 同一口径；状态成对记会话 id，切会话后派生值自动复位。
    queueMicrotask(() => load(conversationId));
    return () => {
      seqRef.current += 1;
    };
  }, [conversationId, load]);

  // 单向镜像给只读消费方（空态的起步提问按视角换一版）。
  useEffect(() => {
    setShownPersona(surface, personaId);
  }, [personaId, surface]);

  const setPersona = useCallback(
    async (next: PersonaSelection) => {
      if (conversationId === null) {
        // 草稿态：只写本地 store。技能芯片不会变（视角不是技能），所以不回调 onChanged。
        setDraftPersona(surface, next);
        return;
      }
      const seq = ++seqRef.current;
      setSaving(true);
      try {
        const payload = await saveConversationPersona(conversationId, next, surface);
        if (seq !== seqRef.current) return;
        setFailedFor(null);
        setStoredFor(conversationId);
        setStoredPersonaId(isPersonaSelection(payload.persona_id) ? payload.persona_id : next);
        // 视角是"内置技能"，切换后技能芯片要跟着刷新，否则输入区显示的还是旧的。
        onChanged?.();
      } catch {
        if (seq === seqRef.current) setFailedFor(conversationId);
      } finally {
        if (seq === seqRef.current) setSaving(false);
      }
    },
    [conversationId, onChanged, surface],
  );

  return { personaId, loading, saving, failed, setPersona };
}
