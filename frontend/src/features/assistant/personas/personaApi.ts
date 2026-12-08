// SPDX-License-Identifier: Apache-2.0
/**
 * 助手视角接口（18C，后端 app/api/assistant_breadth.py）。
 *
 * 视角是**预设提示词**：后端把视角 prompt 拼进系统提示（系统提示下一轮生效），
 * 工具集完全不变。前端只负责选、显示与切换，不自己拼提示词。
 */
import { surfaceQuery } from "../../../api/assistant";
import { request } from "../../../api/client";
import type { AssistantSurface } from "../../../types";

/**
 * 视角 preset 的协议值（与后端 `services/assistant/assistant_personas.py` 逐字一致）。
 *
 * #23：新增 offer_negotiate / pipeline_coach / overseas / reword 四个视角。id 一律 ≤16
 * 字符——会话列 `chat_conversation.persona_id` 是 String(16)，超了就要迁移。
 */
export const PERSONA_IDS = [
  "hr_scan",
  "interviewer",
  "headhunter",
  "offer_negotiate",
  "pipeline_coach",
  "overseas",
  "reword",
] as const;
export type PersonaId = (typeof PERSONA_IDS)[number];
/** 空串 = 不启用视角（通用助手）。 */
export type PersonaSelection = "" | PersonaId;

export interface PersonaListResponse {
  items: Array<{ id: PersonaId }>;
  count: number;
}

export function listPersonas(): Promise<PersonaListResponse> {
  return request<PersonaListResponse>("/assistant/personas", { budget: "task" });
}

/**
 * 读写会话视角。`surface` 必须与建会话时一致：后端按
 * `ChatConversation.surface == surface` 定位会话，浮窗会话传 "page" 就是 404。
 */
export function readConversationPersona(
  conversationId: number,
  surface: AssistantSurface = "page",
): Promise<{ persona_id: PersonaSelection }> {
  return request<{ persona_id: PersonaSelection }>(
    `/assistant/conversations/${conversationId}/persona?${surfaceQuery(surface)}`,
    { budget: "task" },
  );
}

export function saveConversationPersona(
  conversationId: number,
  personaId: PersonaSelection,
  surface: AssistantSurface = "page",
): Promise<{ persona_id: PersonaSelection }> {
  return request<{ persona_id: PersonaSelection }>(
    `/assistant/conversations/${conversationId}/persona?${surfaceQuery(surface)}`,
    {
      method: "PUT",
      body: JSON.stringify({ persona_id: personaId }),
      budget: "task",
    },
  );
}
