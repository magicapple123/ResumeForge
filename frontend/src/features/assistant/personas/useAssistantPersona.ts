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
  const [storedPersonaId, setStoredPersonaId] = useState<PersonaSelection>("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const seqRef = useRef(0);
  const draftPersonaId = usePersonaDraft(surface);
  // 草稿态直接读 store（选了立刻生效）；有会话时读接口回来的值。
  const personaId: PersonaSelection = conversationId === null ? draftPersonaId : storedPersonaId;

  useEffect(() => {
    seqRef.current += 1;
    setFailed(false);
    if (conversationId === null) {
      // 草稿态不清空草稿：用户可能刚选完视角，正要发第一句话。
      setStoredPersonaId("");
      setLoading(false);
      return;
    }
    const seq = seqRef.current;
    setLoading(true);
    void readConversationPersona(conversationId)
      .then((payload) => {
        if (seq !== seqRef.current) return;
        setStoredPersonaId(isPersonaSelection(payload.persona_id) ? payload.persona_id : "");
      })
      .catch(() => {
        if (seq === seqRef.current) setFailed(true);
      })
      .finally(() => {
        if (seq === seqRef.current) setLoading(false);
      });
  }, [conversationId]);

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
      setFailed(false);
      try {
        const payload = await saveConversationPersona(conversationId, next);
        if (seq !== seqRef.current) return;
        setStoredPersonaId(isPersonaSelection(payload.persona_id) ? payload.persona_id : next);
        // 视角是"内置技能"，切换后技能芯片要跟着刷新，否则输入区显示的还是旧的。
        onChanged?.();
      } catch {
        if (seq === seqRef.current) setFailed(true);
      } finally {
        if (seq === seqRef.current) setSaving(false);
      }
    },
    [conversationId, onChanged, surface],
  );

  return { personaId, loading, saving, failed, setPersona };
}
