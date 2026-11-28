// SPDX-License-Identifier: Apache-2.0
/**
 * MCP 服务器接口客户端（台账 #28 §5）。
 *
 * 与后端 `app/api/mcp.py` 一一对应：列表 / 新建 / 更新 / 删除 / 连接测试 / 白名单。
 * **没有"调用工具"的端点**：工具调用只由助手链路发起（后端 `services/mcp.registry`），
 * 浏览器不参与——多一个能从页面执行任意 MCP 工具的入口，就多一处攻击面。
 *
 * `env` 只上行、不下行：响应里只有 `env_keys`（见 `schemas/mcp.py` 模块注释）。
 */
import { request } from "./client";

/** 传输方式（与后端 `models/mcp_server.py` 的两个常量逐字一致）。 */
export type McpTransport = "http" | "stdio";

/** 一条工具声明（落库形态，含界面勾选需要的只读标记）。 */
export interface McpToolPayload {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
  read_only: boolean;
}

/** 一台服务器的完整回显。 */
export interface McpServer {
  id: number;
  name: string;
  transport: McpTransport;
  url: string;
  command: string;
  args: string[];
  /** env 的**键名**（值永不下行）。 */
  env_keys: string[];
  enabled: boolean;
  read_only: boolean;
  /** stdio 专用的完整命令行（首次启用时用户要看到的就是它）。 */
  command_line: string;
  tools: McpToolPayload[];
  visible_tool_count: number;
  last_ok_at: string | null;
  last_error: string;
}

/** 新建/更新（PUT 语义：整份提交）。 */
export interface McpServerInput {
  name: string;
  transport: McpTransport;
  url?: string;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  enabled?: boolean;
  read_only?: boolean;
  /** stdio 服务器被启用时必须为 true：界面已勾选「我了解该命令会以当前用户权限在本机运行」。 */
  accept_local_execution?: boolean;
}

/** 连接测试结果（只做 initialize + tools/list，不调用任何工具）。 */
export interface McpProbeResult {
  server_name: string;
  protocol_version: string;
  server_info: Record<string, unknown>;
  tools: McpToolPayload[];
  hidden_write_tools: number;
}

export function listMcpServers(): Promise<{ servers: McpServer[] }> {
  return request("/mcp/servers");
}

export function createMcpServer(input: McpServerInput): Promise<McpServer> {
  return request("/mcp/servers", { method: "POST", body: JSON.stringify(input) });
}

export function updateMcpServer(id: number, input: McpServerInput): Promise<McpServer> {
  return request(`/mcp/servers/${id}`, { method: "PUT", body: JSON.stringify(input) });
}

export function deleteMcpServer(id: number): Promise<void> {
  return request(`/mcp/servers/${id}`, { method: "DELETE" });
}

export function testMcpServer(id: number): Promise<McpProbeResult> {
  return request(`/mcp/servers/${id}/test`, { method: "POST" });
}

export function saveMcpTools(id: number, tools: McpToolPayload[]): Promise<McpServer> {
  return request(`/mcp/servers/${id}/tools`, {
    method: "PUT",
    body: JSON.stringify({ tools }),
  });
}
