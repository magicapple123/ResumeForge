// SPDX-License-Identifier: Apache-2.0
/** Prompt display/copy + raw model output editor + parse button (works offline in manual mode). */
import { CopyOutlined, FileTextOutlined, PlayCircleOutlined } from "@ant-design/icons";
import { Alert, Button, Card, Divider, Input, Space, Typography } from "antd";
import { useI18n } from "../../../i18n/i18nContext";
import type { AiMode } from "../../core/ai/types";
import type { PromptState } from "./aiTypes";
import AiCardHeading from "./AiCardHeading";

const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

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
    <Card
      data-testid="ai-prompt-output"
      aria-labelledby="ai-prompt-title"
      title={
        <AiCardHeading
          id="ai-prompt-title"
          icon={<FileTextOutlined />}
          title={t("browserAi.workbench.promptTitle")}
        />
      }
    >
      <div className="browser-ai-stack">
        <div className="browser-ai-stack browser-ai-stack-sm">
          {prompt ? (
            <>
              {promptFresh ? (
                <span className="browser-ai-field-help" data-testid="ai-prompt-ready">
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
                style={{ fontFamily: MONO, fontSize: 12 }}
              />
              <Space wrap size={[8, 8]}>
                <Button
                  icon={<CopyOutlined />}
                  loading={copying}
                  disabled={!promptFresh || copying || undefined}
                  onClick={onCopyPrompt}
                  data-testid="ai-copy-prompt"
                >
                  {t("browserAi.workbench.copyPrompt")}
                </Button>
              </Space>
            </>
          ) : (
            <Typography.Text type="secondary" data-testid="ai-prompt-empty">
              {t("browserAi.workbench.promptEmpty")}
            </Typography.Text>
          )}
        </div>
        <Divider className="browser-ai-divider" />
        <div className="browser-ai-stack browser-ai-stack-sm">
          <Typography.Text strong>{t("browserAi.workbench.rawTitle")}</Typography.Text>
          <span className="browser-ai-field-help">{t("browserAi.workbench.rawHint")}</span>
          <Input.TextArea
            rows={8}
            value={rawText}
            placeholder={t("browserAi.workbench.rawPlaceholder")}
            aria-label={t("browserAi.workbench.rawTitle")}
            onChange={(event) => onRawChange(event.target.value)}
            data-testid="ai-raw-output"
            style={{ fontFamily: MONO, fontSize: 12 }}
          />
          <Space wrap size={[8, 8]}>
            <Button
              type={mode === "manual" || parseError ? "primary" : "default"}
              icon={<PlayCircleOutlined />}
              disabled={!canParse || undefined}
              onClick={onParse}
              data-testid="ai-parse-button"
            >
              {t(parseError ? "browserAi.workbench.reparse" : "browserAi.workbench.parse")}
            </Button>
          </Space>
        </div>
      </div>
    </Card>
  );
}
