// SPDX-License-Identifier: Apache-2.0
/**
 * 工作台「MCP 服务器」页签的卡（台账 #28 §5；#12 从设置页迁入，组件与 API 未变）。
 *
 * 四条设计口径：
 *
 * - **列表行即全部状态**：启用/只读/上次成功/上次错误都在行上，不进弹层——用户回来
 *   排查"为什么助手没这个工具"时，答案应该在第一屏。
 * - **添加入口只有一个**（右上角）：空态只给引导文字，不再放第二颗同名按钮（#11）。
 * - **连接测试只做 `initialize + tools/list`**（后端实现），不调用任何工具：测试按钮
 *   不应该产生副作用。
 * - **删除用 `modal.confirm` 并写清后果**：白名单会一起消失。用 `App.useApp()` 取
 *   `modal`（静态方法不读主题 token）。
 */
import { App, Button, Card, Space, Typography } from "antd";
import { useState } from "react";
import {
  createMcpServer,
  deleteMcpServer,
  saveMcpTools,
  testMcpServer,
  updateMcpServer,
  type McpServer,
  type McpToolPayload,
} from "../../../api/mcp";
import EmptyState from "../../../components/common/EmptyState";
import ErrorState from "../../../components/common/ErrorState";
import LoadingBlock from "../../../components/common/LoadingBlock";
import { useLocale } from "../../../i18n/i18nContext";
import { tMcp } from "../mcpMessages";
import McpServerForm from "./McpServerForm";
import { toInput, type McpServerFormValues } from "./serverFormValues";
import McpServerRow from "./McpServerRow";
import McpToolWhitelist from "./McpToolWhitelist";
import { useMcpServers } from "./useMcpServers";

const { Text } = Typography;

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export default function McpServersCard() {
  // 本卡用 `tMcp()`（内部读当前语言快照）：必须订阅语言变化。
  useLocale();
  const { message, modal } = App.useApp();
  const { servers, loading, error, reload, replace, remove } = useMcpServers();
  const [busyId, setBusyId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<McpServer | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [toolsFor, setToolsFor] = useState<McpServer | null>(null);

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };

  const openEdit = (server: McpServer) => {
    setEditing(server);
    setFormOpen(true);
  };

  const onTest = async (server: McpServer) => {
    setBusyId(server.id);
    try {
      const probe = await testMcpServer(server.id);
      const parts = [tMcp("mcp.probe.success", { count: probe.tools.length })];
      if (probe.hidden_write_tools > 0) {
        parts.push(tMcp("mcp.probe.hidden", { count: probe.hidden_write_tools }));
      }
      message.success(parts.join(" · "));
    } catch (cause) {
      message.error(tMcp("mcp.probe.failed", { message: messageOf(cause) }));
    } finally {
      setBusyId(null);
      await reload();
    }
  };

  const onSubmit = async (values: McpServerFormValues) => {
    setSaving(true);
    try {
      const saved = editing
        ? await updateMcpServer(editing.id, toInput(values))
        : await createMcpServer(toInput(values));
      replace(saved);
      setFormOpen(false);
      if (!editing) await reload();
    } catch (cause) {
      message.error(tMcp("mcp.error.save", { message: messageOf(cause) }));
    } finally {
      setSaving(false);
    }
  };

  const onSaveTools = async (tools: McpToolPayload[]) => {
    if (!toolsFor) return;
    setSaving(true);
    try {
      replace(await saveMcpTools(toolsFor.id, tools));
      message.success(tMcp("mcp.whitelist.saved", { count: tools.length }));
      setToolsFor(null);
    } catch (cause) {
      message.error(tMcp("mcp.error.save", { message: messageOf(cause) }));
    } finally {
      setSaving(false);
    }
  };

  const onDelete = (server: McpServer) => {
    modal.confirm({
      title: tMcp("mcp.delete.title"),
      content: tMcp("mcp.delete.body"),
      okText: tMcp("mcp.delete.ok"),
      cancelText: tMcp("mcp.action.cancel"),
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await deleteMcpServer(server.id);
          remove(server.id);
        } catch (cause) {
          message.error(tMcp("mcp.error.save", { message: messageOf(cause) }));
        }
      },
    });
  };

  return (
    <Card
      id="mcp-servers"
      title={tMcp("mcp.title")}
      className="settings-card"
      extra={
        <Button type="primary" onClick={openCreate}>
          {tMcp("mcp.action.add")}
        </Button>
      }
    >
      <Text type="secondary">{tMcp("mcp.hint")}</Text>
      {error ? (
        <ErrorState
          description={tMcp("mcp.error.load", { message: error })}
          onRetry={() => void reload()}
        />
      ) : null}
      <LoadingBlock spinning={loading}>
        {servers.length === 0 ? (
          // #11：添加入口**只有右上角一颗**。空态这里只留引导文字——两个同名按钮
          // 会让"到底点哪个"变成一道题，而它们做的事完全一样。
          <EmptyState description={tMcp("mcp.empty.body")} />
        ) : (
          <Space orientation="vertical" size={12} style={{ width: "100%" }}>
            {servers.map((server) => (
              <McpServerRow
                key={server.id}
                server={server}
                busy={busyId === server.id}
                onTest={() => void onTest(server)}
                onEdit={() => openEdit(server)}
                onTools={() => setToolsFor(server)}
                onDelete={() => onDelete(server)}
              />
            ))}
          </Space>
        )}
      </LoadingBlock>
      <McpServerForm
        open={formOpen}
        server={editing}
        saving={saving}
        onCancel={() => setFormOpen(false)}
        onSubmit={(values) => void onSubmit(values)}
      />
      <McpToolWhitelist
        open={toolsFor !== null}
        server={toolsFor}
        saving={saving}
        onCancel={() => setToolsFor(null)}
        onSave={(tools) => void onSaveTools(tools)}
      />
    </Card>
  );
}
