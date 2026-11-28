// SPDX-License-Identifier: Apache-2.0
/**
 * 工具白名单（"允许的工具"弹层）。
 *
 * **打开即做一次连接测试**：白名单要勾选的候选来自对端的 `tools/list`，而落库的那份只
 * 保存"已勾选"的条目——不重新列一次，用户根本看不到自己还没勾的工具。这也是台账
 * 「连接测试只做 initialize + tools/list」的用处：拉清单不调用任何工具。
 *
 * 只读模式下**写工具不出现**（后端过滤在前，这里再按 `read_only` 折一道）：一个"能勾但
 * 永远不会下发"的复选框只会让人以为点了没生效。
 */
import { Button, Checkbox, Modal, Space, Typography } from "antd";
import { useCallback, useEffect, useState } from "react";
import { testMcpServer, type McpServer, type McpToolPayload } from "../../../api/mcp";
import EmptyState from "../../../components/common/EmptyState";
import { tMcp } from "../mcpMessages";

const { Text } = Typography;

export default function McpToolWhitelist({
  open,
  server,
  saving,
  onCancel,
  onSave,
}: {
  open: boolean;
  server: McpServer | null;
  saving: boolean;
  onCancel: () => void;
  onSave: (tools: McpToolPayload[]) => void;
}) {
  const [inventory, setInventory] = useState<McpToolPayload[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [error, setError] = useState("");

  const load = useCallback(async (target: McpServer) => {
    setError("");
    try {
      const probe = await testMcpServer(target.id);
      setInventory(probe.tools);
      // 已在白名单里的保持勾选；新列出来的默认不勾（默认全禁）。
      const allowed = new Set(target.tools.map((tool) => tool.name));
      setSelected(probe.tools.filter((tool) => allowed.has(tool.name)).map((tool) => tool.name));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setInventory(target.tools);
      setSelected(target.tools.map((tool) => tool.name));
    }
  }, []);

  useEffect(() => {
    if (!open || !server) return;
    let cancelled = false;
    void (async () => {
      await load(server);
      if (cancelled) return;
    })();
    return () => {
      cancelled = true;
    };
  }, [open, server, load]);

  /** 单个工具的勾选：逐个受控，不依赖 Group 的聚合（聚合口径在弹层里曾漏掉一次点击）。 */
  const toggle = (name: string, checked: boolean) => {
    setSelected((current) =>
      checked
        ? [...current.filter((item) => item !== name), name]
        : current.filter((item) => item !== name),
    );
  };

  const tools = inventory.filter((tool) => (server?.read_only ? tool.read_only : true));
  const readOnlyNames = tools.filter((tool) => tool.read_only).map((tool) => tool.name);

  return (
    <Modal
      open={open}
      title={tMcp("mcp.whitelist.title")}
      mask={{ closable: false }}
      onCancel={onCancel}
      okText={tMcp("mcp.action.saveTools")}
      cancelText={tMcp("mcp.action.cancel")}
      confirmLoading={saving}
      onOk={() => onSave(inventory.filter((tool) => selected.includes(tool.name)))}
    >
      <Space orientation="vertical" size={8} style={{ width: "100%" }}>
        <Text type="secondary">{tMcp("mcp.whitelist.hint")}</Text>
        <Button size="small" onClick={() => setSelected(readOnlyNames)}>
          {tMcp("mcp.action.selectReadOnly")}
        </Button>
        {error ? <Text type="danger">{tMcp("mcp.probe.failed", { message: error })}</Text> : null}
        {tools.length === 0 ? (
          <EmptyState inline description={tMcp("mcp.whitelist.empty")} />
        ) : (
          <Space orientation="vertical" size={6} style={{ width: "100%" }}>
            {tools.map((tool) => (
              <Checkbox
                key={tool.name}
                checked={selected.includes(tool.name)}
                onChange={(event) => toggle(tool.name, event.target.checked)}
              >
                {tool.read_only ? `${tool.name} · ${tMcp("mcp.whitelist.readOnly")}` : tool.name}
                {tool.description ? (
                  <Text type="secondary" style={{ marginInlineStart: 8 }}>
                    {tool.description}
                  </Text>
                ) : null}
              </Checkbox>
            ))}
          </Space>
        )}
      </Space>
    </Modal>
  );
}
