// SPDX-License-Identifier: Apache-2.0
/** Centered Modal for creating a lightweight interview review (manual or pasted AI result). */
import { Alert, Button, Input, Modal, Segmented } from "antd";
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import type { AiMode } from "../../../core/ai/types";
import { copyText } from "../../../features/ai/aiViewModel";
import { useBrowserPlatform } from "../../../platform/context";
import { errorText } from "../../../ui/errorText";
import { useV3 } from "../../ui/context";
import { LinkBtn } from "../../ui/primitives";
import type { InterviewSession, Json } from "./liteRepoShared";
import { createReview } from "./liteReviewRepo";
import { listMessages } from "./liteSessionRepo";

const MODE_KEY = "rf.lite.ai.mode";

interface Props {
  open: boolean;
  session: InterviewSession | null;
  onClose: () => void;
  onSaved: () => void;
}

function readDefaultMode(): AiMode {
  return typeof localStorage !== "undefined" && localStorage.getItem(MODE_KEY) === "direct"
    ? "direct"
    : "manual";
}

export default function LiteReviewNewModal({ open, session, onClose, onSaved }: Props) {
  const platform = useBrowserPlatform();
  const { t } = useI18n();
  const { message } = useV3();
  const [material, setMaterial] = useState("");
  const [aiResult, setAiResult] = useState("");
  const [mode, setMode] = useState<AiMode>(readDefaultMode);
  const [questions, setQuestions] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const jobTitle = session?.job_title || "";
  const prompt = useMemo(() => {
    const base = V3.lite_rev_prompt;
    return jobTitle ? `${base} ${jobTitle}` : base;
  }, [jobTitle]);

  useEffect(() => {
    if (!open || !session) return;
    let alive = true;
    void (async () => {
      try {
        const msgs = await listMessages(platform.db, session.id);
        if (!alive) return;
        const asked = msgs
          .filter((item) => item.role === "assistant" && item.context?.kind === "question")
          .map((item) => item.content);
        setQuestions(asked);
      } catch {
        if (alive) setQuestions([]);
      }
    })();
    return () => {
      alive = false;
    };
  }, [open, session, platform]);

  const canSave = material.trim() !== "" || aiResult.trim() !== "";

  const copyPrompt = async () => {
    if (await copyText(prompt)) message.success(V3.lite_rev_copied);
  };

  const save = async () => {
    if (saving || !canSave) return;
    setSaving(true);
    setError("");
    try {
      const analysis: Json = {
        title: jobTitle || V3.lite_rev_standalone,
        material: material.trim(),
        notes: material.trim(),
        summary: aiResult.trim(),
        session_id: session?.id,
        updated_by: "lite",
      };
      await createReview(platform.db, {
        job_id: session?.job_id ?? null,
        job_title: jobTitle,
        company: session?.company ?? "",
        resume_id: session?.resume_id ?? null,
        resume_title: session?.resume_title ?? "",
        questions,
        analysis,
        suggestions: [],
        model: "manual",
      });
      message.success(V3.lite_rev_saved);
      onSaved();
    } catch (cause) {
      setError(errorText(t, cause));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      width={680}
      title={V3.lite_rev_new}
      footer={
        <div className="row end">
          <Button
            type="primary"
            loading={saving}
            disabled={!canSave || undefined}
            onClick={() => void save()}
          >
            {V3.lite_rev_save}
          </Button>
        </div>
      }
      onCancel={onClose}
    >
      <div className="stack">
        {jobTitle ? <b>{jobTitle}</b> : null}
        <Input.TextArea
          rows={4}
          value={material}
          onChange={(event) => setMaterial(event.target.value)}
          placeholder={V3.lite_rev_content_ph}
          aria-label={V3.lite_rev_content_ph}
        />
        <Segmented
          options={[
            { label: V3.lite_ai_manual, value: "manual" },
            { label: V3.lite_ai_direct, value: "direct" },
          ]}
          value={mode}
          onChange={(value) => setMode(value as AiMode)}
        />
        {mode === "manual" ? (
          <>
            <Input.TextArea readOnly value={prompt} rows={2} />
            <div>
              <LinkBtn onClick={() => void copyPrompt()}>{V3.lite_ai_copy_prompt}</LinkBtn>
            </div>
            <Input.TextArea
              value={aiResult}
              onChange={(event) => setAiResult(event.target.value)}
              placeholder={V3.lite_rev_ai_result_ph}
              aria-label={V3.lite_rev_ai_result_ph}
            />
          </>
        ) : (
          <Alert
            type="info"
            showIcon
            title={V3.lite_rev_direct_title}
            description={V3.lite_rev_direct_desc}
          />
        )}
        {error ? <Alert type="error" showIcon title={error} /> : null}
      </div>
    </Modal>
  );
}
