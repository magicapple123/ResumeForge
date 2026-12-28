// SPDX-License-Identifier: Apache-2.0
/** Read-only history entry modal (shared result renderer, prompt and raw output). */
import { Collapse, Descriptions, Modal, Tag, Typography } from "antd";
import { useI18n } from "../../../i18n/i18nContext";
import type { AiHistoryEntry } from "../../core/ai/types";
import { MODE_LABEL_KEYS, providerText, workflowLabel } from "./aiCopy";
import { formatTime } from "./aiViewModel";
import AiResultView from "./AiResultView";

const PRE_STYLE: React.CSSProperties = {
  margin: 0,
  whiteSpace: "pre-wrap",
  wordBreak: "break-word",
  fontSize: 12,
  lineHeight: 1.55,
  fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
};

export default function AiHistoryDetailModal({
  entry,
  onClose,
}: {
  entry: AiHistoryEntry | null;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  return (
    <Modal
      open={entry !== null}
      title={t("browserAi.history.detailTitle")}
      footer={null}
      onCancel={onClose}
      width={720}
      styles={{ body: { maxHeight: "68vh", overflowY: "auto" } }}
      data-testid="ai-history-detail-modal"
    >
      {entry ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <Descriptions
            size="small"
            column={1}
            bordered
            items={[
              {
                key: "workflow",
                label: t("browserAi.history.metaWorkflow"),
                children: workflowLabel(entry.workflow, t),
              },
              {
                key: "mode",
                label: t("browserAi.history.metaMode"),
                children: <Tag>{t(MODE_LABEL_KEYS[entry.mode])}</Tag>,
              },
              {
                key: "provider",
                label: t("browserAi.history.metaProvider"),
                children: providerText(entry.provider, t),
              },
              {
                key: "model",
                label: t("browserAi.history.metaModel"),
                children: entry.model || "—",
              },
              {
                key: "time",
                label: t("browserAi.history.metaTime"),
                children: formatTime(entry.createdAt, locale) || "—",
              },
              {
                key: "job",
                label: t("browserAi.history.metaJob"),
                children:
                  entry.jobId != null
                    ? t("browserAi.history.jobRef", { id: entry.jobId })
                    : t("browserAi.history.none"),
              },
              {
                key: "resume",
                label: t("browserAi.history.metaResume"),
                children:
                  entry.resumeId != null
                    ? t("browserAi.history.resumeRef", { id: entry.resumeId })
                    : t("browserAi.history.none"),
              },
            ]}
          />
          <Typography.Title level={5} style={{ margin: 0 }}>
            {t("browserAi.history.result")}
          </Typography.Title>
          <AiResultView
            workflow={entry.workflow}
            result={entry.result}
            testId="ai-history-result-view"
          />
          <Collapse
            items={[
              {
                key: "prompt",
                label: t("browserAi.history.prompt"),
                children: entry.promptText ? (
                  <pre style={PRE_STYLE} data-testid="ai-history-prompt-text">
                    {entry.promptText}
                  </pre>
                ) : (
                  <span className="bp-muted">{t("browserAi.history.noPrompt")}</span>
                ),
              },
              {
                key: "raw",
                label: t("browserAi.history.raw"),
                children: entry.rawText ? (
                  <pre style={PRE_STYLE} data-testid="ai-history-raw-text">
                    {entry.rawText}
                  </pre>
                ) : (
                  <span className="bp-muted">{t("browserAi.history.noRaw")}</span>
                ),
              },
            ]}
          />
        </div>
      ) : null}
    </Modal>
  );
}
