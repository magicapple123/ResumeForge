// SPDX-License-Identifier: Apache-2.0
/**
 * MCP 工具全名（``mcp__<server>__<tool>``）的前端解析（L-15a）。
 *
 * 与后端 ``app.services.mcp.tool_names.split_tool_name`` 同一口径：按**第一个** ``__`` 切，
 * 工具名自身可以含 ``__``；解析不出时返回 ``null``，调用方按内置工具处理。
 */

const MCP_TOOL_PREFIX = "mcp__";
const MCP_TOOL_SEPARATOR = "__";

export interface McpToolName {
  server: string;
  tool: string;
}

/** 把 ``mcp__<server>__<tool>`` 拆回 ``{ server, tool }``；不是 MCP 工具名时返回 ``null``。 */
export function parseMcpToolName(fullName: string | null | undefined): McpToolName | null {
  const text = String(fullName ?? "");
  if (!text.startsWith(MCP_TOOL_PREFIX)) {
    return null;
  }
  const rest = text.slice(MCP_TOOL_PREFIX.length);
  const separatorIndex = rest.indexOf(MCP_TOOL_SEPARATOR);
  if (separatorIndex <= 0) {
    return null;
  }
  const server = rest.slice(0, separatorIndex);
  const tool = rest.slice(separatorIndex + MCP_TOOL_SEPARATOR.length);
  if (!server || !tool) {
    return null;
  }
  return { server, tool };
}
