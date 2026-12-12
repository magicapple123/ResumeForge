// SPDX-License-Identifier: Apache-2.0

/**
 * 写操作终态回写的结构化摘要（T01-A）。
 *
 * 后端在每条提案进入终态时补一条 `kind=proposal_result` 的消息，context 里带这份摘要：
 * 前端据此渲染成一行状态提示（而不是一句普通的助手回复），也能本地化文案。
 */
export interface AssistantProposalResult {
  proposal_id: string;
  tool_name: string;
  status: "executed" | "failed" | "unknown" | "rejected" | "expired";
  target: string;
  summary: string;
  /** 第 11/12 项：终态提示的行动入口用真实记录定位（旧消息没有这些字段）。 */
  resume_id?: number | null;
  version_id?: number | null;
  revision?: number | null;
  error?: string;
}
