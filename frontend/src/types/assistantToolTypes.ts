// SPDX-License-Identifier: Apache-2.0
/**
 * 助手工具调用与写入预览类型（从 `types/assistant.ts` 拆出，纯搬迁 + Q15 字段扩展）。
 *
 * `types/assistant.ts` 已达 500 行预算，因此把工具调用相关的 4 个接口拆到相邻模块，
 * 并由 `assistant.ts` 原样 re-export，保持全部既有导入路径不变。
 */
import type { AssistantWriteProposal } from "./assistant";

/**
 * 工具参数的安全投影（#13C / Q14）：白名单键及 `*_id` 带值（后端已截到 120 字符），
 * 其余键只有名字。前端工具卡展开后只渲染这份，不直接展示 `arguments` 里的全部字段。
 */
export interface AssistantToolArgPreview {
  key: string;
  /** 白名单键的值；非白名单键没有这个字段。 */
  value?: string;
}

/**
 * 简历文档写操作的结构化预览（#13D）：界面据此显示「旧值 → 新值」与「撤销」。
 * `version_id` 是写前自动留档的命名版本（撤销点）；`before` 为 null 表示新增。
 * 空值/缺省兼容更早存下的历史消息（那时没有这个字段）。
 */
export interface AssistantToolWritePreview {
  before: string | null;
  after: string | null;
  version_id: number | null;
  undo_text: string;
  resume_id: number | null;
  /** 写入之后的简历 revision：撤销时作为条件写的 expected_revision。 */
  revision: number | null;
}

/** MCP 工具来源元信息（与后端 dispatch.record 的 `mcp` 字段同口径）。 */
export interface AssistantToolMcpSource {
  server: string;
  transport: string;
  endpoint_host: string;
}

/**
 * 助手产出文件的白名单投影（Q-30 第 6 项）：导出简历 / 写文本文件 / 写 PDF 才有。
 * 缺省表示这条历史消息产生于文件卡上线之前——按原来的文字说明展示，不额外造卡。
 */
export interface AssistantToolFile {
  id: number;
  filename: string;
  format?: string;
  mime?: string;
  size?: number;
  raw_url?: string;
}

/** 助手调用过一次工具的记录；写在助手消息的 context 里，供历史回看。 */
export interface AssistantToolCall {
  name: string;
  arguments: Record<string, unknown>;
  /** #13C 参数的安全投影；缺省（更早的历史消息）按空数组处理。 */
  args_preview?: AssistantToolArgPreview[];
  /** #13D 简历文档写操作的 diff / 撤销入口；没有就是 null/缺省。 */
  preview?: AssistantToolWritePreview | null;
  /** Q-30 生成文件的白名单投影；非文件动作或更早的历史消息没有这个字段。 */
  file?: AssistantToolFile | null;
  summary: string;
  link: string;
  ok: boolean;
  error: string;
  /**
   * 这次调用是否真的改动了用户的数据（后端 `ToolResult.changed`）。
   *
   * 可选是因为它随功能一起加的：更早存下的历史消息里没有这个字段，缺失按"没改动"处理，
   * 不能据此**主动**声称改动过——这类信息只有后端说了才算数。折叠标题里的「改动了 N 项」
   * 就靠它，所以前端不再自己按工具名猜哪些是写操作（猜一份就会与后端漂移）。
   */
  changed?: boolean;
  /**
   * 写入提案（RF-01，可选）：这次调用被转成了待确认提案而没有执行。
   * 更早存下的历史消息里没有这个字段。
   */
  proposal?: AssistantWriteProposal;
  /**
   * MCP 工具的来源标注（L-15a，可选）：只带服务器名 / 传输类型 / 主机名，
   * 不含完整 URL 与凭据。更早的历史消息没有这个字段，工具卡按名字前缀兜底识别。
   */
  mcp?: AssistantToolMcpSource;
  /**
   * Q15 工具完整返回文本：默认接口投影会剥离此字段，仅在传 `?with_tool_results=1` 时返回。
   */
  result_text?: string;
  /**
   * Q15 标记该条工具调用在后端存有非空 `result_text`，可在展开「技术细节」抽屉时按需拉取。
   */
  has_result_text?: boolean;
}
