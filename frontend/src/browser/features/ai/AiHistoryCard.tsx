// SPDX-License-Identifier: Apache-2.0
/** History list card: view/delete single entries and clear all (confirmation is handled by the page). */
import { ClearOutlined, DeleteOutlined, EyeOutlined } from "@ant-design/icons";
import { Button, Popconfirm, Tag, Typography } from "antd";
import EmptyState from "../../../components/common/EmptyState";
import ErrorState from "../../../components/common/ErrorState";
import LoadingBlock from "../../../components/common/LoadingBlock";
import { useI18n } from "../../../i18n/i18nContext";
import type { AiHistoryEntry } from "../../core/ai/types";
import { errorText } from "../../ui/errorText";
import { MODE_LABEL_KEYS, providerText, workflowLabel } from "./aiCopy";
import { formatTime } from "./aiViewModel";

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
    <section className="bp-card" data-testid="ai-history-card" aria-labelledby="ai-history-title">
      <h2 id="ai-history-title" className="bp-card-title">
        <span>
          {t("browserAi.history.title")}
          {ready && entries.length > 0 ? (
            <span
              className="bp-muted"
              style={{ marginInlineStart: 8, fontWeight: 400 }}
              data-testid="ai-history-count"
            >
              {t("browserAi.history.count", { count: entries.length })}
            </span>
          ) : null}
        </span>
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
      </h2>
      <p className="bp-muted" style={{ margin: "0 0 10px" }}>
        {t("browserAi.history.description")}
      </p>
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
        <ul
          style={{
            listStyle: "none",
            margin: 0,
            padding: 0,
            display: "flex",
            flexDirection: "column",
            gap: 8,
          }}
          data-testid="ai-history-list"
        >
          {entries.map((entry) => (
            <li
              key={entry.id}
              data-testid={`ai-history-item-${entry.id}`}
              style={{
                border: "1px solid var(--rf-border)",
                borderRadius: 8,
                padding: "8px 10px",
              }}
            >
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                <Typography.Text strong style={{ wordBreak: "break-word" }}>
                  {entry.title}
                </Typography.Text>
                <Tag>{workflowLabel(entry.workflow, t)}</Tag>
                <Tag color={entry.mode === "direct" ? "blue" : "default"}>
                  {t(MODE_LABEL_KEYS[entry.mode])}
                </Tag>
                <span className="bp-muted">{formatTime(entry.createdAt, locale)}</span>
              </div>
              <div className="bp-muted" style={{ marginTop: 4, wordBreak: "break-word" }}>
                {providerText(entry.provider, t)}
                {" · "}
                {entry.model || "—"}
              </div>
              <div className="bp-actions" style={{ marginTop: 6 }}>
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
    </section>
  );
}
