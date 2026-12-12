// SPDX-License-Identifier: Apache-2.0
/** AI 求职助手会话、消息和流式事件类型。 */

import type { AssistantSearchBudget } from "./assistantSearch";
import type { ResumeKind } from "./resumeRef";

export interface AssistantConversationBrief {
  id: number;
  title: string;
  surface: AssistantSurface;
  pinned: boolean;
  favorite: boolean;
  /** 已归档的会话默认收进「已归档」筛选，不参与置顶排序。 */
  archived: boolean;
  /** 分组名（"移动到项目"）；空串表示未分组。 */
  group_name: string;
  /** 临时对话（F34）：为真时这段对话不注入也不抽取助手记忆；关闭不删已有记忆。 */
  memory_off?: boolean;
  message_count: number;
  created_at: string;
  updated_at: string;
}

/** 分组注册表的一行（L-12）：空组 count=0，软删会话不计。 */
export interface AssistantConversationGroupRow {
  name: string;
  count: number;
}

/** 助手入口作用域：侧栏主助手与投投悬浮球历史彼此隔离。 */
export type AssistantSurface = "page" | "floating";

/** 会话列表筛选：收藏与归档入口已移出侧栏，当前仅保留「全部」。 */
export type ConversationFilter = "all";

/**
 * 思考强度：空串表示不发送该参数，沿用服务商默认。
 *
 * **不是白名单**——各家的档位词汇不一样（`minimal`/`xhigh`/`max`…），所以界面上允许
 * 自定义填写，这里只约束格式（见 `isValidReasoningEffort`）。
 */
export type ReasoningEffort = string;

export const REASONING_EFFORT_OPTIONS: { value: ReasoningEffort }[] = [
  { value: "" },
  { value: "none" },
  { value: "low" },
  { value: "medium" },
  { value: "high" },
];

/** 选「自定义…」时给 Select 用的哨兵值：它不是真的档位，只是让输入框冒出来。 */
export const CUSTOM_EFFORT_OPTION = "__custom__";

/** 自定义档位的长度上限；与后端 `MAX_REASONING_EFFORT_CHARS` 一致。 */
export const MAX_REASONING_EFFORT_CHARS = 32;

/**
 * 自定义档位的格式校验，规则与后端 `normalize_reasoning_effort` 一致。
 *
 * 挡住的是空白、中文、超长串这类一定发不出去的值；放行的是服务商自创的词。
 */
export function isValidReasoningEffort(value: string): boolean {
  const effort = value.trim();
  if (effort.length > MAX_REASONING_EFFORT_CHARS) return false;
  return /^[A-Za-z0-9._-]*$/.test(effort);
}

export interface AssistantConversationForkPayload {
  title?: string;
  message_limit?: number;
}

export interface AssistantAttachment {
  name: string;
  mime_type: string;
  /** document：pdf/docx，正文已由后端在本机提取进 `text`。 */
  kind: "text" | "image" | "document";
  size_bytes: number;
  text: string;
  data_url: string;
  /** 提取过程中的说明（例如内容过长只取了前一部分）。 */
  notes: string[];
}

export interface AssistantSource {
  title: string;
  url: string;
  snippet: string;
}

/**
 * 一次回答里 [来源N] 的「编号 → url」映射条目。
 *
 * 后端在来源**首次收集时**分配全局单调递增编号并持久化到助手消息的
 * `context.source_map`；前端渲染正文里的 [来源N] 时按这个映射解析链接，
 * 而不是拿"去重后的参考来源"数组下标去对——那会跳错来源。
 */
export interface AssistantSourceNumber {
  number: number;
  url: string;
}

/**
 * 写入提案的字段差异（后端 authorization.FieldChange）。
 * before 为 null 表示新增字段，after 为 null 表示删除字段。
 */
export interface AssistantWriteFieldChange {
  field: string;
  before?: string | null;
  after?: string | null;
}

/** 写工具的写入预览：目标 / 影响范围 / 字段差异。 */
export interface AssistantWritePreview {
  target: string;
  scope: string;
  changes: AssistantWriteFieldChange[];
}

/**
 * 待用户确认的写入提案（RF-01）。
 *
 * 助手在用户未同意写入时不会执行写工具，而是生成提案等待确认；批准/拒绝走
 * REST 端点，用服务端存储的参数执行（模型给的参数不作数）。token 只在服务端
 * 流转，前端永远拿不到——这里也没有 token 字段。
 */
export interface AssistantWriteProposal {
  proposal_id: string;
  tool_name: string;
  dataset_id: string;
  preview: AssistantWritePreview;
  created_at: string;
  expires_at: string;
  /**
   * 提案终态。``unknown`` = 后端在执行**中途失败但已经提交过**（RR-05）：数据可能
   * 已经落库，所以文案是"结果未知、先在数据里核对"，而不是"执行失败"。
   */
  status: "pending" | "approved" | "executed" | "expired" | "rejected" | "failed" | "unknown";
  /**
   * 执行结果摘要（只有 executed 之后才有值）：写工具真正做了什么、以及简历文档写入
   * 自动留下的「助手修改前」撤销点版本名。可选：更早存下的历史消息里没有它。
   */
  result_summary?: string;
}

/**
 * 工具调用及安全投影类型（从本文件拆出以保持 500 行预算，导入路径不变）。
 */
export type {
  AssistantToolArgPreview,
  AssistantToolCall,
  AssistantToolFile,
  AssistantToolMcpSource,
  AssistantToolWritePreview,
} from "./assistantToolTypes";
import type { AssistantToolCall } from "./assistantToolTypes";
import type { AssistantProposalResult } from "./assistantProposal";

/** 被引用的那条消息的快照：原消息删掉之后这里仍然可读。 */
export interface AssistantQuotedMessage {
  id: number;
  role: "user" | "assistant";
  excerpt: string;
}

/**
 * 一条用户消息「本轮引用」的岗位/简历（F36）。
 *
 * 与 `AssistantMessage.context` 的同名字段同构：落库消息直接读 context，乐观气泡用
 * 发送瞬间的标签快照（标题暂存在 `job_title` / `resume_title`，`job_company` 缺省）。
 */
export interface AssistantMessageReferences {
  job_id?: number | null;
  /** #15 多份关联：按顺序保存的岗位 id 与标题快照。 */
  job_ids?: number[] | null;
  job_titles?: string[];
  job_title?: string;
  job_company?: string;
  /**
   * **只有内部简历**才会填这里（T29）。外部简历的 id 绝不写进 `resume_id`：两张表的 id 会撞号，
   * 拿它去开详情会打开别人的记录。外部简历看 `resume_ref` / `resume_kind`。
   */
  resume_id?: number | null;
  resume_refs?: string[] | null;
  resume_titles?: string[];
  /** 复合引用（`internal:12` / `external:7`）；T29 之后新消息一律带它。 */
  resume_ref?: string;
  /** 复合引用指向哪张表；旧消息没有这个字段（那时只可能是内部简历）。 */
  resume_kind?: ResumeKind;
  resume_title?: string;
}

/**
 * 引用片点击后的跳转目标。
 *
 * T29：外部简历（`external:7`）与内部简历开的是**两个**详情页（`/resumes/external?resume=7`
 * 与 `/resumes?resume_id=7`），所以渠道必须分开——拿外部 id 去开内部详情会打开别人的简历。
 */
export type AssistantReferenceKind = "job" | "resume" | "external_resume";

/**
 * 一条用户消息发送时勾选的技能（T24，消息级）。气泡前缀渲染为「使用 X」；
 * 提示词正文不在这里（`context.skill_prompt` 只给模型）。
 */
export interface AssistantMessageSkill {
  id: number;
  name: string;
}

/**
 * 助手这一轮参考过的记忆（T23）：只存 id + 当时的 value 快照。
 *
 * 存快照而不只存 id，是因为记忆可以被改或删——历史消息要能回答"它当时参考了什么"，
 * 不能读回今天的那一行。
 */
export interface AssistantMessageMemory {
  id: number;
  kind: string;
  value: string;
}

/** 第 10 项：计划步骤状态（后端按执行记录顺序对齐；running 只在流式期间出现）。 */
export interface AssistantPlanStep {
  text: string;
  status: "done" | "running" | "pending" | "failed";
}

export interface AssistantMessage {
  id: number;
  conversation_id: number;
  role: "user" | "assistant";
  content: string;
  /** 引用追问：这条消息引用的是哪一条。 */
  quoted_message_id: number | null;
  attachments: AssistantAttachment[];
  context: {
    /** 第 10 项：计划步骤状态（与执行记录按顺序对齐）；历史消息没有这个字段。 */
    plan_steps?: AssistantPlanStep[];
    job_id?: number | null;
    resume_id?: number | null;
    /** T29 复合引用（`internal:12` / `external:7`）：编辑重跑时按原消息恢复。 */
    resume_ref?: string;
    resume_kind?: ResumeKind;
    /**
     * 发送时选中的岗位/简历标题快照（F36）。后端只在查到对象时写入，所以历史消息里可能没有；
     * 有它之后岗位改名/删除也能在气泡里显示当时引用的名字。
     */
    job_title?: string;
    job_company?: string;
    resume_title?: string;
    include_profile?: boolean;
    web_search?: boolean;
    sources?: AssistantSource[];
    /** [来源N] 的「编号 → url」映射（可选：更早存下的历史消息里没有它）。 */
    source_map?: AssistantSourceNumber[];
    tool_calls?: AssistantToolCall[];
    /**
     * Q-40：首轮正文里识别出的计划步骤（一行一步）。缺失 = 这一轮没出计划（简单问答
     * 本来就不该出）。展示在「处理过程」上方，可折叠；不参与任何自动执行。
     */
    plan?: string;
    /**
     * Q-40：本轮工具执行的可核对事实（执行了几个、哪几个返回空结果），由后端按
     * `tool_calls` 汇出。它**不是**结论——结论由模型在正文里自己写。
     */
    self_check?: { tools: number; empty_results: string[] };
    /**
     * 这条**用户消息**发送时勾选了哪些技能（T24，消息级）。只记 id 与名字，提示词正文在
     * `skill_prompt` 里（仅供模型，不进正文）。没勾技能时后端不落这个字段。
     */
    skills?: AssistantMessageSkill[];
    /** 这条用户消息的技能提示词（T24，模型侧注入用）；界面不展示它的正文。 */
    skill_prompt?: string;
    /**
     * 模型的思考过程（开启思考强度时才有），供用户点开查看。
     *
     * 后端对它有存储上限，超限会截断并把 `reasoning_truncated` 置真——界面据此在
     * 结尾补一句"已截断"，不假装这就是全部。可选：更早存下的历史消息里没有它。
     */
    reasoning?: string;
    /** 上面的思考过程是否因超过存储上限被截断。 */
    reasoning_truncated?: boolean;
    quoted?: AssistantQuotedMessage;
    /**
     * #13A 重新生成：这条旧回答被哪条新回答取代。旧消息不会再出现在列表里，
     * 这里只作为后端保留的追溯标记存在。
     */
    superseded_by?: number;
    /** 写操作终态回写的结构化摘要（只有 kind=proposal_result 的消息才有）。 */
    proposal_result?: AssistantProposalResult;
    /**
     * 这一轮落库的上下文用量（需求 #6）。可选：更早存下的历史消息没有它，
     * 那时 `GET /context-usage` 会返回 `partial: true` 的估算值。
     */
    context_usage?: ContextUsage;
    /** T23：这一轮注入的记忆（id + 内容快照）；没有注入时是空数组或缺失。 */
    memories?: AssistantMessageMemory[];
    /**
     * #33 这一轮从消息创建到收尾的耗时（毫秒），由**后端**在落终态时写入。
     * 缺失 = 更早的历史消息（那时还没这个字段），界面不显示任何时长，也不补 0。
     */
    duration_ms?: number;
    /** #33 这一轮的工具调用次数（后端按 `tool_calls` 计数）；缺失同上。 */
    tool_calls_count?: number;
    /**
     * 联网搜索额度快照（#搜索额度）：额度用完暂停时 `paused=true`，前端在气泡下方
     * 渲染暂停卡片；「继续」后旧消息写 `resumed_by` 指向新回答，卡片不再出现。
     */
    search_budget?: AssistantSearchBudget;
  };
  /** superseded（#13A）：被「重新生成」取代的旧回答，后端过滤后不会下发，仅作类型完整。
   *  interrupted（#10）：进程重启导致后台生成中断的遗留回答。 */
  status: "pending" | "complete" | "error" | "cancelled" | "interrupted" | "superseded";
  /**
   * 消息类别（T01）：normal = 普通对话；proposal_result = 写操作终态的派生回写。
   * 可选：更早存下的历史消息没有这个字段，按 normal 处理。
   */
  kind?: "normal" | "proposal_result";
  /** 派生回写关联的提案 id（普通消息为 null/缺失）。 */
  proposal_id?: string | null;
  error: string;
  model: string;
  created_at: string;
}

/**
 * 旧数据（T24）：会话详情里回显的「旧对话技能」。只有 id 与名字，不含提示词正文。
 * 只用于提示一次「技能已改为只作用于下一条消息」，不参与任何请求。
 */
export interface AssistantLegacySkill {
  id: number;
  name: string;
}

export interface AssistantConversationDetail extends AssistantConversationBrief {
  messages: AssistantMessage[];
  /** 会话消息总数（B5 按需加载：messages 被截断到最新 N 条时也如实给全量数）。可选：旧响应没有。 */
  messages_total?: number;
  /** 是否还有更早的消息未加载（has_earlier=true 时列表顶部出「加载更早」）。可选：旧响应没有。 */
  has_earlier?: boolean;
  /**
   * 压缩状态（T25）：与 `GET /context-usage` 的 compaction 同一份，含摘要正文。
   * 消息流据此在 `covered_until_message_id` 那条消息下方画压缩边界。
   */
  compaction?: ContextCompactionState | null;
  /**
   * 旧数据（T24）：这段对话在「按对话启用技能」时代挂过的技能，只读回显。
   * 有值时消息流顶部给一行可关闭提示；它不参与任何提示词组装。
   */
  legacy_skills?: AssistantLegacySkill[];
}

export interface AssistantAttachmentInput {
  name: string;
  mime_type: string;
  data: string;
}

/**
 * 「工具」桶的两段拆分（需求 #5 B）。
 *
 * 后端按**构造**分别估算工具定义（schema）与已回填的工具结果，面板在「工具定义与结果」
 * 这一行下面用一句小字把它们各自占这个桶的比例写出来——用户在问"工具怎么占这么多"
 * 时，答案往往是 schema（每次请求都要发），而不是结果。
 */
export interface ContextUsageToolsDetail {
  schema_tokens: number;
  result_tokens: number;
}

/**
 * 上下文用量的一个桶（需求 #6）。
 *
 * `key` 是协议值（system / tools / conversation / connectors / skills），**不翻译**：
 * 中文显示名在语言包里按 key 映射（见 `CONTEXT_USAGE_BUCKET_KEYS`）。
 */
export interface ContextUsageBucket {
  key: string;
  /** 估算 token（后端 `estimate_tokens` 口径，不是服务商口径，禁止用于计费）。 */ tokens: number;
  /** 该桶占上下文窗口的百分比；窗口未设置时是 `null`（不是 0——没有分母就不猜）。 */
  percent: number | null;
}

/**
 * 会话的上下文压缩状态（问题清单 #10）。
 *
 * 与用量一起下发（`ContextUsage.compaction`）：面板在回答「占了多少」的同时要能回答
 * 「压过什么、还能不能还原」——否则用户会以为压缩删了聊天记录（原文从未删除，
 * 只是不再发给模型）。
 */
export interface ContextCompactionState {
  /** 摘要覆盖到哪条消息；之后新增的消息不受影响。 */
  covered_until_message_id: number | null;
  /** 已摘要的轮数（会话累计）。 */
  turns: number;
  tokens_before: number;
  tokens_after: number;
  /** 生成摘要的模型；空 = 跟随当前对话模型。 */
  model: string;
  created_at: string;
  /** 上次遮蔽掉的工具结果条数（L1 的量化结果）。 */
  masked_tool_results: number;
  /** 摘要正文（T25）：与发给模型的是同一份渲染结果，按 4,000 字截断。 */
  summary?: string;
}

/**
 * 「上下文用量」载荷（前端契约，与后端 `ContextUsageOut` 同名同义）。
 *
 * 估算（`total` / 各桶 / `percent`）与实测（`usage_actual`）**不合并、不换算**：
 * 前者来自字符启发式，后者是服务商上一轮真正报告的 `prompt_tokens`。
 */
export interface ContextUsage {
  buckets: ContextUsageBucket[];
  /** 五桶之和（估算）。 */
  total: number;
  /** 百分比分母（当前模型的上下文窗口）；0 = 未设置。 */
  window: number;
  window_source?: "manual" | "reference" | "fallback";
  trigger_tokens?: number;
  default_trigger_tokens?: number;
  percent: number | null;
  /** true = 这条会话的旧消息没落过用量，只有系统提示与对话两桶是估算出来的。 */
  partial: boolean;
  /** 上一轮实测输入 token；`null` = 服务商没报告（显示「本次未报告」）。 */
  usage_actual: number | null;
  /** L-15b：本轮被 MCP 工具声明预算挡下、未下发的工具数；缺省 / 0 = 没有被挡。 */
  mcp_omitted_tools?: number;
  /**
   * 需求 #5 B：「工具」桶的两段拆分（定义 schema / 结果）。
   *
   * 缺省 = 这条消息生成时还没有这个字段（旧消息），面板据此**不显示**小字，
   * 而不是按 0 拼出一句「定义 0% · 结果 0%」。
   */
  tools_detail?: ContextUsageToolsDetail | null;
  /** 压缩状态（#10）；`null` / 缺省 = 这个会话从来没压缩过。 */
  compaction?: ContextCompactionState | null;
}

/**
 * 手动压缩的结果（dry-run 与真跑同一个形状）。
 *
 * `dry_run=true` 时 `percent_after` 是**预估**（摘要块大小按中位值估），界面必须标
 * 「预计」；真跑之后才是实测。
 */
export interface AssistantCompactionResult {
  dry_run: boolean;
  percent_before: number | null;
  percent_after: number | null;
  turns_covered: number;
  tool_results_masked: number;
  model: string;
  created_at: string;
  covered_until_message_id: number | null;
  summary: Record<string, unknown> | null;
  compaction: ContextCompactionState | null;
  /** 没做成时的原因（nothing_to_summarize 等），成功时是空串。 */
  reason: string;
}

/** 五个桶的固定顺序（与后端 `BUCKET_KEYS` 逐字一致）。 */
export const CONTEXT_USAGE_BUCKET_KEYS = [
  "system",
  "tools",
  "conversation",
  "connectors",
  "skills",
] as const;

/**
 * 助手 SSE 流事件（协议本体）。
 *
 * 2026-11-28 拆到 `./assistantStreamEvents`：本文件已顶到 500 行预算，而流事件是
 * 文件里最独立的一块。**导入路径不变**——这里转出，既有
 * `from ".../types/assistant"` 的引用全部照常工作。
 */
export type AssistantRunStatus = "running" | "done" | "error" | "cancelled";

/** 服务端后台运行中的助手回复快照（#10：断流重连与全局生成中入口共用）。 */
export interface AssistantActiveRun {
  conversation_id: number;
  conversation_title: string;
  surface: AssistantSurface;
  message_id: number;
  status: AssistantRunStatus;
  last_seq: number;
  truncated: boolean;
  tool_steps: number;
  created_at: string;
  finished_at?: string | null;
}

export type { AssistantStreamEvent } from "./assistantStreamEvents";
export type { AssistantProposalResult } from "./assistantProposal";
