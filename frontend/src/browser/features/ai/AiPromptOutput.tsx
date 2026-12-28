// SPDX-License-Identifier: Apache-2.0
/** Prompt display/copy + raw model output editor + parse button (works offline in manual mode). */
import { CopyOutlined, PlayCircleOutlined } from "@ant-design/icons";
import { Alert, Button, Input, Typography } from "antd";
import { useI18n } from "../../../i18n/i18nContext";
import type { AiMode } from "../../core/ai/types";
import type { PromptState } from "./aiTypes";

export interface AiPromptOutputProps {
  mode: AiMode;
  prompt: PromptState | null;
  promptFresh: boolean;
  copying: boolean;
  rawText: string;
  parseError: boolean;
  onCopyPrompt: () => void;
  onRawChange: (value: string) => void;
  onParse: () => void;
}

export default function AiPromptOutput({
  mode,
  prompt,
  promptFresh,
  copying,
  rawText,
  parseError,
  onCopyPrompt,
  onRawChange,
  onParse,
}: AiPromptOutputProps) {
  const { t } = useI18n();
  if (mode !== "manual" && !prompt && rawText === "") return null;
  const canParse = rawText.trim() !== "";
  return (
    <section className="bp-card" data-testid="ai-prompt-output" aria-labelledby="ai-prompt-title">
      <h2 id="ai-prompt-title" className="bp-card-title">
        {t("browserAi.workbench.promptTitle")}
      </h2>
      {prompt ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {promptFresh ? (
            <span className="bp-muted" data-testid="ai-prompt-ready">
              {t("browserAi.workbench.promptReady")}
            </span>
          ) : (
            <Alert
              type="warning"
              showIcon
              title={t("browserAi.workbench.promptStale")}
              data-testid="ai-prompt-stale"
            />
          )}
          <Input.TextArea
            readOnly
            rows={8}
            value={prompt.bundle.promptText}
            aria-label={t("browserAi.workbench.promptTitle")}
            data-testid="ai-prompt-text"
            style={{
              fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
              fontSize: 12,
            }}
          />
          <div className="bp-actions">
            <Button
              icon={<CopyOutlined />}
              loading={copying}
              disabled={!promptFresh || copying || undefined}
              onClick={onCopyPrompt}
              data-testid="ai-copy-prompt"
            >
              {t("browserAi.workbench.copyPrompt")}
            </Button>
          </div>
        </div>
      ) : (
        <Typography.Paragraph type="secondary" style={{ margin: 0 }} data-testid="ai-prompt-empty">
          {t("browserAi.workbench.promptEmpty")}
        </Typography.Paragraph>
      )}
      <div style={{ height: 14 }} />
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <Typography.Text strong>{t("browserAi.workbench.rawTitle")}</Typography.Text>
        <span className="bp-muted">{t("browserAi.workbench.rawHint")}</span>
        <Input.TextArea
          rows={8}
          value={rawText}
          placeholder={t("browserAi.workbench.rawPlaceholder")}
          aria-label={t("browserAi.workbench.rawTitle")}
          onChange={(event) => onRawChange(event.target.value)}
          data-testid="ai-raw-output"
          style={{
            fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
            fontSize: 12,
          }}
        />
        <div className="bp-actions">
          <Button
            type={mode === "manual" || parseError ? "primary" : "default"}
            icon={<PlayCircleOutlined />}
            disabled={!canParse || undefined}
            onClick={onParse}
            data-testid="ai-parse-button"
          >
            {t(parseError ? "browserAi.workbench.reparse" : "browserAi.workbench.parse")}
          </Button>
        </div>
      </div>
    </section>
  );
}
