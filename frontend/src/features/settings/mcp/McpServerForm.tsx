// SPDX-License-Identifier: Apache-2.0
/**
 * 新建 / 编辑一台 MCP 服务器。
 *
 * stdio 的"信任确认"是这张表单最要紧的一格：`enabled` 打开时必须勾选
 * 「我了解该命令会以当前用户权限在本机运行」，否则提交按钮不可用（后端也会以 400
 * 兜一次——前端的禁用只是让用户提前知道，不是安全边界）。
 *
 * 表单里有写入动作且提交过程中不能丢内容，因此**禁掉蒙层关闭**（`mask={{ closable: false }}`）。
 */
import { Alert, Checkbox, Form, Input, Modal, Select, Switch, Typography } from "antd";
import { useState } from "react";
import type { McpServer, McpTransport } from "../../../api/mcp";
import { tMcp } from "../mcpMessages";
import { initialValues, type McpServerFormValues } from "./serverFormValues";

const { Text } = Typography;

export default function McpServerForm({
  open,
  server,
  saving,
  onCancel,
  onSubmit,
}: {
  open: boolean;
  server: McpServer | null;
  saving: boolean;
  onCancel: () => void;
  onSubmit: (values: McpServerFormValues) => void;
}) {
  const [form] = Form.useForm<McpServerFormValues>();
  const [transport, setTransport] = useState<McpTransport>(server?.transport ?? "http");
  const [enabled, setEnabled] = useState<boolean>(server?.enabled ?? false);
  const [accepted, setAccepted] = useState<boolean>(false);
  const needsConfirmation = transport === "stdio" && enabled && !accepted;

  return (
    <Modal
      open={open}
      title={tMcp("mcp.title")}
      mask={{ closable: false }}
      onCancel={onCancel}
      okText={tMcp("mcp.action.save")}
      cancelText={tMcp("mcp.action.cancel")}
      confirmLoading={saving}
      okButtonProps={{ disabled: needsConfirmation || undefined }}
      destroyOnHidden
      afterOpenChange={(visible) => {
        if (!visible) return;
        form.setFieldsValue(initialValues(server));
        setTransport(server?.transport ?? "http");
        setEnabled(server?.enabled ?? false);
        setAccepted(false);
      }}
      onOk={() => {
        void form.validateFields().then((values) => onSubmit(values));
      }}
    >
      <Form form={form} layout="vertical" initialValues={initialValues(server)}>
        <Form.Item label={tMcp("mcp.field.name")} name="name" extra={tMcp("mcp.field.nameHint")}>
          <Input autoComplete="off" />
        </Form.Item>
        <Form.Item label={tMcp("mcp.field.transport")} name="transport">
          <Select
            onChange={(value: McpTransport) => setTransport(value)}
            options={[
              { value: "http", label: tMcp("mcp.transport.http") },
              { value: "stdio", label: tMcp("mcp.transport.stdio") },
            ]}
          />
        </Form.Item>
        {transport === "http" ? (
          <Form.Item label={tMcp("mcp.field.url")} name="url">
            <Input autoComplete="off" placeholder={tMcp("mcp.field.urlHint")} />
          </Form.Item>
        ) : (
          <>
            <Form.Item label={tMcp("mcp.field.command")} name="command">
              <Input autoComplete="off" />
            </Form.Item>
            <Form.Item
              label={tMcp("mcp.field.args")}
              name="args"
              extra={tMcp("mcp.field.argsHint")}
            >
              <Input.TextArea rows={2} />
            </Form.Item>
            <Form.Item label={tMcp("mcp.field.env")} name="env" extra={tMcp("mcp.field.envHint")}>
              <Input.TextArea rows={2} />
            </Form.Item>
          </>
        )}
        <Form.Item label={tMcp("mcp.field.enabled")} name="enabled" valuePropName="checked">
          <Switch
            onChange={(checked: boolean) => setEnabled(checked)}
            disabled={undefined}
            aria-label={tMcp("mcp.field.enabled")}
          />
        </Form.Item>
        <Form.Item
          label={tMcp("mcp.field.readOnly")}
          name="read_only"
          valuePropName="checked"
          extra={tMcp("mcp.field.readOnlyHint")}
        >
          <Switch aria-label={tMcp("mcp.field.readOnly")} />
        </Form.Item>
        {transport === "stdio" ? (
          <Form.Item name="accept" valuePropName="checked">
            <Checkbox onChange={(event) => setAccepted(event.target.checked)}>
              {tMcp("mcp.stdio.confirm")}
            </Checkbox>
          </Form.Item>
        ) : null}
      </Form>
      {needsConfirmation ? (
        <Alert type="warning" showIcon title={tMcp("mcp.stdio.confirm")} />
      ) : null}
      <Text type="secondary">{tMcp("mcp.hint")}</Text>
    </Modal>
  );
}
