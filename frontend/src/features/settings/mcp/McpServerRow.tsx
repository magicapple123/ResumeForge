// SPDX-License-Identifier: Apache-2.0
/**
 * 一行 MCP 服务器（列表项）。
 *
 * 展示顺序按"能不能用"排：名字 → 状态（启用/只读）→ 最近一次连接结果 → 动作。
 * `last_error` 用 `Text type="danger"` 而不是 toast：它是一段时间内的稳定状态
 * （上次为什么失败），不是一次性事件；用户回来看这一行仍然要能看到。
 */
import { Button, Space, Tag, Typography } from "antd";
import type { McpServer } from "../../../api/mcp";
import { tMcp } from "../mcpMessages";

const { Text } = Typography;

function formatTime(value: string | null): string {
  if (!value) return tMcp("mcp.state.neverTested");
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return tMcp("mcp.state.lastOk", { time: parsed.toLocaleString() });
}

export default function McpServerRow({
  server,
  busy,
  onTest,
  onEdit,
  onTools,
  onDelete,
}: {
  server: McpServer;
  busy: boolean;
  onTest: () => void;
  onEdit: () => void;
  onTools: () => void;
  onDelete: () => void;
}) {
  const transportLabel =
    server.transport === "stdio" ? tMcp("mcp.transport.stdio") : tMcp("mcp.transport.http");
  const stateLabel = server.enabled ? tMcp("mcp.state.enabled") : tMcp("mcp.state.disabled");
  const readOnlyLabel = server.read_only ? tMcp("mcp.state.readOnly") : tMcp("mcp.state.writable");
  return (
    <div className="mcp-server-row" data-testid={`mcp-server-${server.name}`}>
      <Space size={8} wrap>
        <Text strong>{server.name}</Text>
        <Tag>{transportLabel}</Tag>
        <Tag color={server.enabled ? "green" : undefined}>{stateLabel}</Tag>
        <Tag color={server.read_only ? undefined : "orange"}>{readOnlyLabel}</Tag>
        <Text type="secondary">
          {tMcp("mcp.state.toolCount", { count: server.visible_tool_count })}
        </Text>
      </Space>
      <div className="mcp-server-row__state">
        <Text type="secondary">{formatTime(server.last_ok_at)}</Text>
        {server.last_error ? (
          <>
            {" "}
            <Text type="danger">{tMcp("mcp.state.lastError", { message: server.last_error })}</Text>
          </>
        ) : null}
      </div>
      {server.command_line ? (
        <div className="mcp-server-row__command">
          <Text type="secondary">{tMcp("mcp.stdio.commandLine")}</Text>
          <Text code>{server.command_line}</Text>
        </div>
      ) : null}
      <Space size={8} wrap>
        <Button size="small" onClick={onTest} loading={busy}>
          {tMcp("mcp.action.test")}
        </Button>
        <Button size="small" onClick={onTools}>
          {tMcp("mcp.action.tools")}
        </Button>
        <Button size="small" onClick={onEdit}>
          {tMcp("mcp.action.edit")}
        </Button>
        <Button size="small" danger onClick={onDelete}>
          {tMcp("mcp.action.delete")}
        </Button>
      </Space>
    </div>
  );
}
