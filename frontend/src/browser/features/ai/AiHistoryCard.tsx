// SPDX-License-Identifier: Apache-2.0
/** History list card: view/delete single entries and clear all (confirmation is handled by the page). */
import { ClearOutlined, DeleteOutlined, EyeOutlined, HistoryOutlined } from "@ant-design/icons";
import { Button, Card, Popconfirm, Space, Tag, Typography } from "antd";
import EmptyState from "../../../components/common/EmptyState";
import ErrorState from "../../../components/common/ErrorState";
import LoadingBlock from "../../../components/common/LoadingBlock";
import { useI18n } from "../../../i18n/i18nContext";
import type { AiHistoryEntry } from "../../core/ai/types";
import { errorText } from "../../ui/errorText";
import { MODE_LABEL_KEYS, providerText, workflowLabel } from "./aiCopy";
import { formatTime } from "./aiViewModel";
import AiCardHeading from "./AiCardHeading";

export interface AiHistoryCardProps {
  status: "loading" | "ready" | "error";
  entries: AiHistoryEntry[];
  error: unknown;
  deletingId: string | null;
  clearing: boolean;
  onReload: () => void;
  onView: (entry: AiHistoryEntry) => void;
  onDelete: (entry: AiHistoryEntry) => void;
  onClear: () => void;
}

export default function AiHistoryCard({
  status,
  entries,
  error,
  deletingId,
  clearing,
  onReload,
  onView,
  onDelete,
  onClear,
}: AiHistoryCardProps) {
  const { t, locale } = useI18n();
  const ready = status === "ready";
  return (
    <Card
      data-testid="ai-history-card"
      aria-labelledby="ai-history-title"
      title={
        <AiCardHeading
          id="ai-history-title"
          icon={<HistoryOutlined />}
          title={t("browserAi.history.title")}
        />
      }
    >
      <div className="browser-ai-history-toolbar">
        <Typography.Text type="secondary" className="browser-ai-history-desc">
          {t("browserAi.history.description")}
        </Typography.Text>
        <Space wrap size={[8, 8]} align="center">
          {ready && entries.length > 0 ? (
            <span className="bp-muted" data-testid="ai-history-count">
              {t("browserAi.history.count", { count: entries.length })}
            </span>
          ) : null}
          <Button
            danger
            size="small"
            icon={<ClearOutlined />}
            loading={clearing}
            disabled={!ready || entries.length === 0 || clearing || undefined}
            onClick={onClear}
            data-testid="ai-history-clear"
          >
            {t("browserAi.history.clear")}
          </Button>
        </Space>
      </div>
      {status === "loading" ? (
        <LoadingBlock minHeight={80} tip={t("browserAi.history.loading")} />
      ) : null}
      {status === "error" ? (
        <div data-testid="ai-history-error">
          <ErrorState
            description={errorText(t, error)}
            onRetry={onReload}
            retryLabel={t("browserCommon.common.retry")}
          />
        </div>
      ) : null}
      {ready && entries.length === 0 ? (
        <div data-testid="ai-history-empty">
          <EmptyState
            inline
            description={
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <span>{t("browserAi.history.empty")}</span>
                <span className="bp-muted">{t("browserAi.history.emptyHint")}</span>
              </div>
            }
          />
        </div>
      ) : null}
      {ready && entries.length > 0 ? (
        <ul className="browser-ai-history-list" data-testid="ai-history-list">
          {entries.map((entry) => (
            <li
              key={entry.id}
              className="browser-ai-history-item"
              data-testid={`ai-history-item-${entry.id}`}
            >
              <div className="browser-ai-history-head">
                <Typography.Text strong className="browser-ai-history-title">
                  {entry.title}
                </Typography.Text>
                <Tag>{workflowLabel(entry.workflow, t)}</Tag>
                <Tag color={entry.mode === "direct" ? "blue" : "default"}>
                  {t(MODE_LABEL_KEYS[entry.mode])}
                </Tag>
                <span className="browser-ai-field-help">{formatTime(entry.createdAt, locale)}</span>
              </div>
              <div className="browser-ai-history-meta">
                {providerText(entry.provider, t)}
                {" · "}
                {entry.model || "—"}
              </div>
              <div className="browser-ai-history-actions">
                <Button
                  size="small"
                  icon={<EyeOutlined />}
                  onClick={() => onView(entry)}
                  data-testid={`ai-history-view-${entry.id}`}
                >
                  {t("browserAi.history.view")}
                </Button>
                <Popconfirm
                  title={t("browserAi.history.deleteConfirmTitle")}
                  description={t("browserAi.history.deleteConfirmBody", { title: entry.title })}
                  okText={t("browserAi.history.deleteOk")}
                  cancelText={t("browserAi.history.deleteCancel")}
                  okButtonProps={{ danger: true }}
                  onConfirm={() => onDelete(entry)}
                >
                  <Button
                    size="small"
                    danger
                    icon={<DeleteOutlined />}
                    loading={deletingId === entry.id}
                    data-testid={`ai-history-delete-${entry.id}`}
                  >
                    {t("browserAi.history.delete")}
                  </Button>
                </Popconfirm>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </Card>
  );
}
