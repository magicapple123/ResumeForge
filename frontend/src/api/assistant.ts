// SPDX-License-Identifier: Apache-2.0
/** AI 求职助手：会话历史、附件和流式消息。 */
import type {
  AssistantAttachmentInput,
  AssistantCompactionResult,
  AssistantConversationBrief,
  AssistantConversationDetail,
  AssistantConversationForkPayload,
  AssistantConversationGroupRow,
  AssistantMessage,
  AssistantSurface,
  AssistantStreamEvent,
  AssistantWriteProposal,
  ContextUsage,
  ReasoningEffort,
} from "../types";
import type { Material } from "../types";
import { getFilenameFromDisposition, request, requestRaw } from "./client";
import { consumeSSE } from "./stream";

export interface AssistantTool {
  name: string;
  category: string;
  description: string;
  writes: boolean;
  parameters: Record<string, unknown>;
}

export interface AssistantToolList {
  items: AssistantTool[];
  count: number;
}

export function listAssistantTools(): Promise<AssistantToolList> {
  return request("/assistant/tools");
}

/**
 * 当前界面上下文（T25）：只送结构化标识，**标题一律由服务端按当前数据集重查**。
 * 后端的 `AssistantClientContext` 是 `extra="forbid"`，多传字段会 422，所以这里只列三个字段。
 */
export type AssistantClientSelectionType =
  | "job"
  | "resume"
  | "material"
  | "claim"
  | "knowledge"
  | "tracker"
  | "reminder"
  | "interview_experience";

export interface AssistantClientSelection {
  type: AssistantClientSelectionType;
  id: number;
}

export interface AssistantClientContext {
  /** 路径形状的当前页面（不含查询串/片段）。 */
  route: string;
  /** 稳定视图标识（如 jobs / resume_detail）；解析不到时不编造，留空串。 */
  view: string;
  /** 从路径里确定性解析出的选中对象；解析不到就不传。 */
  selected?: AssistantClientSelection;
}

/** 会话的 surface 查询片段（单一真源）：页面与浮窗共用同一套会话接口。 */
export function surfaceQuery(surface: AssistantSurface): string {
  return `surface=${encodeURIComponent(surface)}`;
}

/**
 * 列出会话（P0-2）：服务端分页上限 200，支持按标题 / 首条消息关键词搜索。
 * 不再硬编码 limit=100——那会把第 101 条之后的会话从列表里"藏掉"。
 */
export function listAssistantConversations(
  surface: AssistantSurface = "page",
  keyword = "",
): Promise<AssistantConversationBrief[]> {
  const params = new URLSearchParams({ limit: "200" });
  if (keyword.trim()) params.set("keyword", keyword.trim());
  params.set("surface", surface);
  return request(`/assistant/conversations?${params.toString()}`);
}

/** 导出格式：Markdown（可读可贴）、纯文本（去掉标记）、JSON（结构化，便于再加工）。 */
export type ConversationExportFormat = "md" | "txt" | "json";

/** 导出对话为文件；返回 blob 与服务端建议的文件名。 */
export async function exportConversation(
  id: number,
  format: ConversationExportFormat = "md",
  surface: AssistantSurface = "page",
): Promise<{ blob: Blob; filename: string }> {
  // 响应是文件内容，不是 JSON：走 requestRaw（错误分类与 request() 一致），导出大对话
  // 走 export 预算（10 分钟）。注意：这条是普通导出，不是流式消息路径（SSE 不走这里）。
  const resp = await requestRaw(
    `/assistant/conversations/${id}/export?format=${format}&${surfaceQuery(surface)}`,
    { budget: "export" },
  );
  return {
    blob: await resp.blob(),
    filename:
      getFilenameFromDisposition(resp.headers.get("Content-Disposition")) ??
      `conversation.${format}`,
  };
}

/**
 * 把一段对话存进资料箱。
 *
 * 存进去的是一份可读的对话记录，助手之后能读它、总结它，或按用户要求整理进个人资料。
 */
export function conversationToMaterial(
  id: number,
  payload: { title?: string; category?: string; note?: string } = {},
  surface: AssistantSurface = "page",
): Promise<Material> {
  return request(`/assistant/conversations/${id}/to-material?${surfaceQuery(surface)}`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

/**
 * 新建会话。`welcome: true` 时后端会附上一条内置引导消息——首次进入助手页、
 * 还没有任何会话时用它生成"默认引导对话"。
 */
export function createAssistantConversation(
  title = "",
  options: {
    welcome?: boolean;
    surface?: AssistantSurface;
    skillIds?: number[];
    /** #22：草稿态先选好的视角（空串 = 通用），随建会话一次写入。 */
    personaId?: string;
    /** L-12：建会话时直接归入某个分组（空组里的「在此组新建对话」）。 */
    groupName?: string;
    /** L-13：创建即临时对话（不读写助手记忆）。 */
    memoryOff?: boolean;
  } = {},
): Promise<AssistantConversationBrief> {
  return request("/assistant/conversations", {
    method: "POST",
    body: JSON.stringify({
      title,
      welcome: options.welcome ?? false,
      surface: options.surface ?? "page",
      // T14：空态先勾了技能时随建会话一起写入（服务端同事务，创建即带技能）。
      skill_ids: options.skillIds ?? [],
      persona_id: options.personaId ?? "",
      group_name: options.groupName ?? "",
      memory_off: options.memoryOff ?? false,
    }),
  });
}

/**
 * 会话详情（B5 按需加载 / Q15 工具完整输出按需拉取）：`options.message_limit > 0` 时后端只下发最新 N 条
 * （`has_earlier` 标记还有更早的，`messages_total` 如实给全量数）；`options.with_tool_results` 为真时
 * 附带 `with_tool_results=1` 保留 `tool_calls[*].result_text`。
 */
export function getAssistantConversation(
  id: number,
  surface: AssistantSurface = "page",
  options: { message_limit?: number; with_tool_results?: boolean } = {},
): Promise<AssistantConversationDetail> {
  let query = options.message_limit
    ? `${surfaceQuery(surface)}&message_limit=${options.message_limit}`
    : surfaceQuery(surface);
  if (options.with_tool_results) {
    query = `${query}&with_tool_results=1`;
  }
  return request(`/assistant/conversations/${id}?${query}`);
}

/** 「加载更早」：取 before_id 之前（更旧）的至多 limit 条消息，按时间正序返回。 */
export function getEarlierAssistantMessages(
  id: number,
  beforeId: number,
  limit = 50,
  surface: AssistantSurface = "page",
): Promise<{ items: AssistantMessage[]; has_earlier: boolean }> {
  return request(
    `/assistant/conversations/${id}/messages/earlier?before_id=${beforeId}&limit=${limit}&${surfaceQuery(surface)}`,
  );
}

export function renameAssistantConversation(
  id: number,
  title: string,
  surface: AssistantSurface = "page",
): Promise<AssistantConversationBrief> {
  return request(`/assistant/conversations/${id}?${surfaceQuery(surface)}`, {
    method: "PATCH",
    body: JSON.stringify({ title }),
  });
}

export function updateAssistantConversation(
  id: number,
  patch: {
    title?: string;
    pinned?: boolean;
    favorite?: boolean;
    archived?: boolean;
    group_name?: string;
    /** 临时对话（F34）：开启后这段对话不读写助手记忆。 */
    memory_off?: boolean;
  },
  surface: AssistantSurface = "page",
): Promise<AssistantConversationBrief> {
  return request(`/assistant/conversations/${id}?${surfaceQuery(surface)}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}

/** 分组注册表（L-12）：空组也在这里出现，count 只数未软删会话。 */
export function listAssistantConversationGroups(
  surface: AssistantSurface = "page",
): Promise<AssistantConversationGroupRow[]> {
  return request(`/assistant/conversations/groups?${surfaceQuery(surface)}`);
}

/** 先建一个空分组；同名返回已有组（不报错）。 */
export function createAssistantConversationGroup(
  name: string,
  surface: AssistantSurface = "page",
): Promise<AssistantConversationGroupRow> {
  return request(`/assistant/conversations/groups?${surfaceQuery(surface)}`, {
    method: "POST",
    body: JSON.stringify({ name }),
  });
}

/** 组级重命名：一条请求改完该组所有会话；重名即合并两组。 */
export function renameAssistantConversationGroup(
  from: string,
  to: string,
  surface: AssistantSurface = "page",
): Promise<{ affected: number }> {
  return request(`/assistant/conversations/groups/rename?${surfaceQuery(surface)}`, {
    method: "POST",
    body: JSON.stringify({ from, to }),
  });
}

/** 解散分组：只把组内会话的 group_name 置空，不删会话。 */
export function dissolveAssistantConversationGroup(
  name: string,
  surface: AssistantSurface = "page",
): Promise<{ affected: number }> {
  return request(`/assistant/conversations/groups/dissolve?${surfaceQuery(surface)}`, {
    method: "POST",
    body: JSON.stringify({ name }),
  });
}

/** 「在新对话中继续」：复制这段会话最近的上下文到一段新会话。 */
export function forkAssistantConversation(
  id: number,
  payload: AssistantConversationForkPayload = {},
  surface: AssistantSurface = "page",
): Promise<AssistantConversationDetail> {
  return request(`/assistant/conversations/${id}/fork?${surfaceQuery(surface)}`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function deleteAssistantConversation(
  id: number,
  surface: AssistantSurface = "page",
): Promise<void> {
  return request(`/assistant/conversations/${id}?${surfaceQuery(surface)}`, { method: "DELETE" });
}

/**
 * 删除单条消息。
 *
 * 引用它的消息不会被级联删除：引用块是快照，删掉原消息后引用仍然可读。
 */
export function deleteAssistantMessage(
  conversationId: number,
  messageId: number,
  surface: AssistantSurface = "page",
): Promise<void> {
  return request(
    `/assistant/conversations/${conversationId}/messages/${messageId}?${surfaceQuery(surface)}`,
    { method: "DELETE" },
  );
}

/**
 * 一次删除多条消息（多选模式走这里）。
 *
 * 单独走批量接口而不是循环调单条：后端在一个事务里删完并校验会话归属，中途失败不会
 * 留下"删了一半"的状态。一次最多 200 条。
 */
export function deleteAssistantMessages(
  conversationId: number,
  messageIds: number[],
  surface: AssistantSurface = "page",
): Promise<{ deleted: number }> {
  return request(
    `/assistant/conversations/${conversationId}/messages/delete?${surfaceQuery(surface)}`,
    {
      method: "POST",
      body: JSON.stringify({ message_ids: messageIds }),
    },
  );
}

export function sendAssistantMessage(
  id: number,
  payload: {
    content: string;
    compaction_threshold_tokens?: number | null;
    job_id?: number | null;
    resume_id?: number | null;
    /**
     * T29：`ResumeRef` 复合引用（`internal:12` / `external:7`）。新客户端只发它；
     * `resume_id` 保留给旧客户端与旧会话重放，后端两者都给时以本字段为准。
     */
    resume_ref?: string | null;
    /** #12：多选岗位 id 数组；空选择时整个字段不发。 */
    job_ids?: number[] | null;
    /** #12：多选简历复合引用数组；空选择时整个字段不发。 */
    resume_refs?: string[] | null;
    include_profile?: boolean;
    web_search?: boolean;
    /**
     * T11 数据权限解算后的「读」轴：True = 读取真实资料（姓名/电话等）。
     * 省略或 null = 沿用后端全局设置（旧客户端零改动），前端永远发解算后的具体布尔。
     */
    relaxed_mode?: boolean | null;
    /** T11 数据权限解算后的「写」轴：True = 写工具直接执行，不再逐条确认。 */
    allow_write?: boolean;
    reasoning_effort?: ReasoningEffort;
    /** 引用某条历史消息追问；被引用内容的快照会存进消息里。 */
    quoted_message_id?: number | null;
    /**
     * T24：**这一条消息**要使用的技能。只在非空时携带（空数组等于不启用，且旧后端
     * 不认识该字段时会 422——`extra="forbid"`），发送后由调用方清空输入区选择。
     */
    skill_ids?: number[];
    attachments?: AssistantAttachmentInput[];
    /** T25：当前界面上下文；后端会重查选中对象，标题不由前端提供。 */
    client_context?: AssistantClientContext;
  },
  onEvent: (event: AssistantStreamEvent, eventId?: string) => void,
  signal?: AbortSignal,
  surface: AssistantSurface = "page",
): Promise<void> {
  return consumeSSE(
    `/api/assistant/conversations/${id}/messages?${surfaceQuery(surface)}`,
    payload,
    onEvent,
    signal,
  );
}

/**
 * 重新生成最后一条助手回答（#13A）。
 *
 * 与发送不同：不插入新的用户消息（问题与上下文由后端从原消息里取），旧回答会被标成
 * 已被取代——会话列表过滤它，DB 行保留。生成期间按钮由调用方置灰，避免两条流同时写
 * 同一个会话。
 */
export function regenerateAssistantMessage(
  conversationId: number,
  messageId: number,
  payload: {
    reasoning_effort?: ReasoningEffort;
    compaction_threshold_tokens?: number | null;
    /** T11 数据权限解算后的两轴：与发送同一口径（后端传）。 */
    relaxed_mode?: boolean | null;
    allow_write?: boolean;
  },
  onEvent: (event: AssistantStreamEvent, eventId?: string) => void,
  signal?: AbortSignal,
  surface: AssistantSurface = "page",
): Promise<void> {
  return consumeSSE(
    `/api/assistant/conversations/${conversationId}/messages/${messageId}/regenerate?${surfaceQuery(surface)}`,
    payload,
    onEvent,
    signal,
  );
}

/**
 * 这个对话最近一轮的上下文用量（需求 #6，输入区 chip 的弹层用）。
 *
 * 会话不存在时后端返回 404；旧消息没有落过用量时返回 `partial: true` 的估算值
 * ——调用方不要把它当成完整口径（弹层里标「部分数据」）。
 */
export function getAssistantContextUsage(
  conversationId: number,
  surface: AssistantSurface = "page",
): Promise<ContextUsage> {
  return request(
    `/assistant/conversations/${conversationId}/context-usage?${surfaceQuery(surface)}`,
  );
}

/**
 * 压缩这段对话的上下文（问题清单 #10）。
 *
 * `dryRun=true` 只出预估（后端不写库、不调模型）；真跑会消耗一次全量输入的模型调用，
 * 所以界面先 dry-run 给用户看「预计从 28% 降到 9%，覆盖 17 轮」再确认。
 */
export function compactAssistantConversation(
  conversationId: number,
  dryRun: boolean,
  surface: AssistantSurface = "page",
): Promise<AssistantCompactionResult> {
  return request(`/assistant/conversations/${conversationId}/compact?${surfaceQuery(surface)}`, {
    method: "POST",
    body: JSON.stringify({ dry_run: dryRun }),
  });
}

/**
 * 还原：清空压缩状态，下次请求就按原文发送。
 *
 * **原文从来没被删除过**——压缩只影响"发给模型的视图"，所以这里不需要任何确认之外的
 * 补偿动作。
 */
export function restoreAssistantConversation(
  conversationId: number,
  surface: AssistantSurface = "page",
): Promise<void> {
  return request(`/assistant/conversations/${conversationId}/compact?${surfaceQuery(surface)}`, {
    method: "DELETE",
  });
}

/** 批准并执行一条写入提案（后端在同一次请求里完成"批准→核销→执行"）。 */
export async function approveWriteProposal(
  proposalId: string,
): Promise<{ proposal: AssistantWriteProposal; summary: string; changed: boolean }> {
  return request(`/assistant/write-proposals/${proposalId}/approve`, { method: "POST" });
}

/** 拒绝一条写入提案（终态，不可复活）。 */
export async function rejectWriteProposal(
  proposalId: string,
): Promise<{ proposal: AssistantWriteProposal }> {
  return request(`/assistant/write-proposals/${proposalId}/reject`, { method: "POST" });
}

/** 读取提案当前状态；404 表示提案已失效（后端重启或不存在）。 */
export async function getWriteProposal(
  proposalId: string,
): Promise<{ proposal: AssistantWriteProposal }> {
  return request(`/assistant/write-proposals/${proposalId}`);
}

export {
  cancelAssistantRun,
  getActiveConversationRun,
  listActiveAssistantRuns,
  subscribeAssistantRunEvents,
} from "./assistantRuns";
