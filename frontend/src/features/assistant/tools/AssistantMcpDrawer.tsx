// SPDX-License-Identifier: Apache-2.0
import { Button, Drawer, Space, Tag, Typography } from "antd";
import { useNavigate } from "react-router-dom";
import EmptyState from "../../../components/common/EmptyState";
import ErrorState from "../../../components/common/ErrorState";
import LoadingBlock from "../../../components/common/LoadingBlock";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import { useAssistantMcpServers } from "./useAssistantMcpServers";
import "./assistantTools.css";

export default function AssistantMcpDrawer({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  useLocale();
  const navigate = useNavigate();
  const mcp = useAssistantMcpServers(open);
  const manage = () => {
    onClose();
    navigate("/settings?tab=connections#mcp-servers");
  };
  const hasServers = mcp.servers.length > 0;
  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={t("assistantTools.mcpSection")}
      size="large"
      footer={
        hasServers && !mcp.error ? (
          <Button type="link" onClick={manage}>
            {t("assistantTools.mcpManage")}
          </Button>
        ) : null
      }
    >
      {mcp.loading ? (
        <LoadingBlock />
      ) : mcp.error ? (
        <ErrorState
          description={mcp.error}
          onRetry={mcp.reload}
          retryLabel={t("assistantTools.retry")}
        />
      ) : hasServers ? (
        <section className="assistant-mcp-section">
          {mcp.servers.map((server) => (
            <div
              key={server.id}
              className={`assistant-mcp-row${server.enabled ? "" : " is-disabled"}`}
              data-mcp-server={server.name}
            >
              <span
                className={`assistant-mcp-dot${server.enabled ? " is-enabled" : " is-disabled"}`}
                aria-hidden="true"
              />
              <Space wrap size={6}>
                <Typography.Text strong>{server.name}</Typography.Text>
                <Tag>
                  {server.transport === "stdio"
                    ? t("assistantTools.mcpTransportStdio")
                    : t("assistantTools.mcpTransportHttp")}
                </Tag>
                <Tag color={server.enabled ? "success" : "default"}>
                  {t(server.enabled ? "assistantTools.mcpEnabled" : "assistantTools.mcpDisabled")}
                </Tag>
                <Typography.Text type="secondary">
                  {t("assistantTools.mcpToolCount", { count: server.visible_tool_count })}
                </Typography.Text>
              </Space>
            </div>
          ))}
        </section>
      ) : (
        <EmptyState
          inline
          description={t("assistantTools.mcpEmpty")}
          actionLabel={t("assistantTools.mcpManage")}
          onAction={manage}
        />
      )}
    </Drawer>
  );
}
