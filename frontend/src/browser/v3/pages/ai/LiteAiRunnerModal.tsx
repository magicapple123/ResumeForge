// SPDX-License-Identifier: Apache-2.0
/** Shared AI runner: manual prompt collaboration or direct API call with consent, cancel and history. */
import { Alert, Button, Input, Modal, Segmented } from "antd";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import type {
  AiConfig,
  AiMode,
  AiPromptBundle,
  AiWorkflowId,
  AiWorkflowInput,
  AiWorkflowResult,
} from "../../../core/ai/types";
import { useBrowserPlatform } from "../../../platform/context";
import { browserErrorKey, errorText } from "../../../ui/errorText";
import { useV3 } from "../../ui/context";
import { addTaskLog } from "./liteAiTaskLog";

export interface LiteAiResultMeta {
  rawText: string;
  model: string;
  mode: AiMode;
}

interface Props {
  open: boolean;
  workflow: AiWorkflowId;
  input: AiWorkflowInput;
  title?: string;
  initialMode?: AiMode;
  onClose: () => void;
  onResult: (result: AiWorkflowResult, meta: LiteAiResultMeta) => void;
  onHistoryChange?: () => void;
}

export default function LiteAiRunnerModal({
  open,
  workflow,
  input,
  title,
  initialMode = "manual",
  onClose,
  onResult,
  onHistoryChange,
}: Props) {
  const platform = useBrowserPlatform();
  const { t } = useI18n();
  const { message, go } = useV3();
  const [mode, setMode] = useState<AiMode>(initialMode);
  const [prompt, setPrompt] = useState<AiPromptBundle | null>(null);
  const [config, setConfig] = useState<AiConfig | null>(null);
  const [granted, setGranted] = useState(false);
  const [raw, setRaw] = useState("");
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    void (async () => {
      try {
        const [bundle, consent, loadedConfig] = await Promise.all([
          platform.ai.preparePrompt(workflow, input),
          platform.ai.getConsentState(workflow, input),
          platform.ai.getConfig().catch(() => null),
        ]);
        if (!alive) return;
        setPrompt(bundle);
        setConfig(loadedConfig);
        setGranted(consent.granted || !consent.required);
      } catch (cause) {
        if (alive) setError(errorText(t, cause));
      }
    })();
    return () => {
      alive = false;
      abortRef.current?.abort();
    };
  }, [open, platform, workflow, input, t]);

  const logMeta = (status: "failed" | "canceled", errorCode?: string) => {
    addTaskLog({
      workflow,
      title: title || "",
      jobId: input.job?.id ?? null,
      resumeId: input.resume?.id ?? null,
      mode: "direct",
      status,
      errorCode,
    });
    onHistoryChange?.();
  };

  const applyRaw = async (rawText: string, model: string, usedMode: AiMode) => {
    const parsed = platform.ai.parseResult(workflow, rawText);
    if (!parsed.ok) {
      if (usedMode === "direct") {
        // Keep the raw reply so switching to Manual Prompt can edit and re-parse it.
        setRaw(rawText);
        setError(V3.lite_ai_parse_failed_direct);
      } else {
        setError(`${t(browserErrorKey(parsed.errorCode))} ${V3.lite_ai_parse_failed}`);
      }
      return;
    }
    let resolvedModel = model;
    try {
      const config = await platform.ai.getConfig();
      if (!resolvedModel && usedMode === "direct") resolvedModel = config.model;
      await platform.ai.saveHistory({
        workflow,
        mode: usedMode,
        provider: config.provider,
        model: resolvedModel,
        title: title || V3.lite_ai_result_title,
        jobId: input.job?.id ?? null,
        resumeId: input.resume?.id ?? null,
        promptText: prompt?.promptText ?? "",
        rawText,
        result: parsed.value,
      });
      onHistoryChange?.();
    } catch {
      // History persistence must not block delivering a valid result to the caller.
    }
    message.success(V3.lite_ai_task_done);
    setRunning(false);
    onResult(parsed.value, { rawText, model: resolvedModel, mode: usedMode });
    onClose();
  };

  const copyPrompt = async () => {
    if (!prompt) return;
    try {
      await navigator.clipboard.writeText(prompt.promptText);
      message.success(V3.lite_ai_copied);
    } catch {
      setError(V3.lite_duplicate_failed);
    }
  };

  const runDirect = async (needsConsent: boolean) => {
    if (!prompt || running) return;
    setError("");
    setRunning(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      if (needsConsent) {
        await platform.ai.grantConsent(workflow, input);
        setGranted(true);
      }
      if (controller.signal.aborted) return;
      const outcome = await platform.ai.runDirect({
        workflow,
        input,
        signal: controller.signal,
      });
      if (!outcome.ok) {
        // Cancellation is already reported and logged by `cancel()`; keep the dialog quiet.
        if (outcome.errorCode === "ai.cancelled" || controller.signal.aborted) return;
        if (outcome.errorCode === "ai.parseError" && outcome.rawText) {
          // Keep the unparseable reply so switching to Manual Prompt can edit and re-parse it.
          setRaw(outcome.rawText);
          setError(V3.lite_ai_parse_failed_direct);
          logMeta("failed", outcome.errorCode);
          return;
        }
        setError(t(browserErrorKey(outcome.errorCode)));
        logMeta("failed", outcome.errorCode);
        return;
      }
      await applyRaw(outcome.rawText, outcome.model, "direct");
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(errorText(t, cause));
        logMeta("failed", "exception");
      }
    } finally {
      setRunning(false);
      abortRef.current = null;
    }
  };

  const cancel = () => {
    const wasRunning = abortRef.current !== null;
    abortRef.current?.abort();
    abortRef.current = null;
    setRunning(false);
    if (wasRunning) {
      logMeta("canceled");
      message.info(V3.lite_ai_cancel);
    }
  };

  const footer =
    mode === "manual"
      ? [
          <Button key="close" onClick={onClose}>
            {V3.lite_ai_close}
          </Button>,
          <Button
            key="parse"
            type="primary"
            data-testid="ai-runner-parse"
            disabled={!raw.trim() || !prompt}
            onClick={() => prompt && void applyRaw(raw, "", "manual")}
          >
            {V3.lite_ai_parse}
          </Button>,
        ]
      : [
          <Button key="close" data-testid="ai-runner-close" onClick={onClose} disabled={running}>
            {granted ? V3.lite_ai_close : V3.lite_cancel}
          </Button>,
          <Button
            key="run"
            type="primary"
            data-testid="ai-runner-run"
            loading={running}
            disabled={!prompt}
            onClick={() => void runDirect(!granted)}
          >
            {granted ? V3.lite_ai_send_again : V3.lite_ai_agree_send}
          </Button>,
        ];

  return (
    <Modal
      open={open}
      title={title ?? V3.lite_ai_run_title}
      onCancel={() => {
        cancel();
        onClose();
      }}
      mask={{ closable: false }}
      footer={footer}
      width={720}
      destroyOnHidden
    >
      <div className="stack">
        <div className="row between wrap">
          <Segmented
            options={[
              { label: V3.lite_ai_manual, value: "manual" },
              { label: V3.lite_ai_direct, value: "direct" },
            ]}
            value={mode}
            onChange={(value) => {
              setMode(value as AiMode);
              setError("");
            }}
          />
          <small className="muted">
            {mode === "manual" ? V3.lite_ai_manual_hint : V3.lite_ai_scope_note}
          </small>
        </div>
        {error ? (
          <div data-testid="ai-runner-error">
            <Alert type="error" showIcon title={error} />
          </div>
        ) : null}
        {!prompt ? (
          <small className="muted">{V3.lite_ai_running}</small>
        ) : (
          <>
            {mode === "manual" ? (
              <>
                <div className="row between wrap">
                  <b>{V3.lite_ai_prompt_label}</b>
                  <Button size="small" onClick={() => void copyPrompt()}>
                    {V3.lite_ai_copy_prompt}
                  </Button>
                </div>
                <Input.TextArea
                  readOnly
                  value={prompt.promptText}
                  autoSize={{ minRows: 4, maxRows: 8 }}
                  aria-label={V3.lite_ai_prompt_label}
                  data-testid="ai-runner-preview"
                />
                <b>{V3.lite_ai_paste_label}</b>
                <Input.TextArea
                  value={raw}
                  onChange={(event) => setRaw(event.target.value)}
                  placeholder={V3.lite_ai_paste_ph}
                  autoSize={{ minRows: 4, maxRows: 8 }}
                  aria-label={V3.lite_ai_paste_label}
                  data-testid="ai-runner-raw"
                />
              </>
            ) : (
              <>
                {!granted ? (
                  <>
                    <Alert
                      type="info"
                      showIcon
                      title={V3.lite_ai_consent_title}
                      description={V3.lite_ai_consent_body}
                    />
                    {config ? (
                      <div className="rule" data-testid="ai-runner-receiver">
                        <b>{V3.lite_ai_consent_title}</b>
                        <div className="stack tight">
                          <small className="muted">
                            {V3.lite_ai_provider} · {config.provider}
                          </small>
                          <small className="muted">
                            {V3.lite_ai_baseurl} · {config.baseUrl}
                          </small>
                          <small className="muted">
                            {V3.lite_ai_model} · {config.model}
                          </small>
                        </div>
                      </div>
                    ) : null}
                    <label className="stack tight">
                      <b>{V3.lite_ai_prompt_label}</b>
                      <Input.TextArea
                        readOnly
                        value={prompt.promptText}
                        autoSize={{ minRows: 3, maxRows: 6 }}
                        aria-label={V3.lite_ai_prompt_label}
                        data-testid="ai-runner-preview"
                      />
                    </label>
                  </>
                ) : null}
                <div className="rule">
                  <b>{V3.lite_ai_consent_scopes}</b>
                  <small className="muted">{prompt.scopes.join(" · ")}</small>
                </div>
                {running ? (
                  <div className="row wrap">
                    <small className="muted">{V3.lite_ai_running}</small>
                    <Button danger size="small" data-testid="ai-runner-cancel" onClick={cancel}>
                      {V3.lite_ai_cancel}
                    </Button>
                  </div>
                ) : null}
                <div className="row wrap">
                  <Button size="small" onClick={() => go("/settings?tab=ai")}>
                    {V3.lite_ai_open_settings}
                  </Button>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
