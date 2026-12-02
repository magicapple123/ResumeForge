// SPDX-License-Identifier: Apache-2.0
/**
 * 助手 SSE 流事件（从 `types/assistant.ts` 拆出，纯搬迁）。
 *
 * 为什么要单独一个文件：`types/assistant.ts` 已顶到 500 行预算（`backend/tests/
 * test_file_size_budget.py`），而「流事件」这一组是文件里最独立的一块——它是**协议**，
 * 每个事件类型只在 SSE 消费侧出现一次，不参与会话/消息实体的字段定义。
 *
 * 拆分方式刻意保持**对外导入路径不变**：`assistant.ts` 末尾用
 * `export type { AssistantStreamEvent } from "./assistantStreamEvents"` 转出，
 * 所有既有 `import type { AssistantStreamEvent } from ".../types/assistant"` 无需改动。
 *
 * 这里的 `import type` 与 `assistant.ts` 的转出构成类型层的互相引用——两个方向都是
 * `import type` / `export type`，编译期整体擦除，不产生任何运行期循环依赖。
 */
import type {
  AssistantMessage,
  AssistantRunStatus,
  AssistantSource,
  AssistantSourceNumber,
  AssistantToolCall,
  AssistantWriteProposal,
  ContextUsage,
} from "./assistant";
import type { AssistantSearchBudget } from "./assistantSearch";

export type AssistantStreamEvent = (
  | {
      type: "start";
      user_message_id: number;
      assistant_message_id: number;
      conversation_title: string;
      /**
       * T29：后端**实际解析到**的简历复合引用（`internal:12` / `external:7`）。
       *
       * 用户可能同时发了 `resume_id` 与 `resume_ref`（ref 优先），也可能发的是旧写法
       * `r:12`——以这个回显为准，客户端不要自己再猜。没选简历时是 `null` / 缺省。
       */
      resume_ref?: string | null;
    }
  | { type: "progress"; message: string }
  | {
      type: "sources";
      sources: AssistantSource[];
      source_map?: AssistantSourceNumber[];
      error: string;
    }
  | ({
      type: "tool";
    } & AssistantToolCall)
  | { type: "write_proposal"; proposal: AssistantWriteProposal }
  | { type: "delta"; text: string }
  | { type: "reasoning"; text: string }
  // 上下文用量（需求 #6）：每轮拼装完下发一次，面板据此显示这一轮真正发出去什么。
  | { type: "context_usage"; usage: ContextUsage }
  // 工具轮次到顶：后端先停下并如实上报轮数，前端据此给「继续」入口（需求 #5）。
  | { type: "round_limit"; rounds: number }
  /**
   * 搜索额度用完、本轮收尾前下发（`done` 之前）。
   *
   * 暂停卡片不靠这个事件渲染——它从消息 `context.search_budget` 还原，刷新后照样在；
   * 事件只用于在流式期间就能提示用户「停在这里、可以继续」。
   */
  | { type: "budget_paused"; budget: AssistantSearchBudget }
  /**
   * #1：首轮会话标题的语义总结已回填（早于 `done` 下发）。
   *
   * 只在真的改成了才发：生成失败 / 超时 / 用户手工改过名都不发，标题保持截断占位。
   */
  | { type: "title"; title: string }
  | { type: "done"; message: AssistantMessage }
  | { type: "error"; message: string; code?: string }
  /** #10：内存缓冲被裁剪后发出的重连信号，提示前端补拉会话详情。 */
  | {
      type: "truncated";
      last_seq?: number;
      first_kept_seq?: number;
      status?: AssistantRunStatus | "interrupted";
      truncated?: boolean;
    }
  /** #10：后台 run 被显式取消后的终态信号。 */
  | { type: "cancelled"; status?: "cancelled"; message?: string }
) & { seq?: number };
