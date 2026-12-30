// SPDX-License-Identifier: Apache-2.0
/** Lite job import: paste text or recognize a screenshot locally, review the form, then save. */
import { CloudUploadOutlined } from "@ant-design/icons";
import { Alert, Button, Form, Input, Modal, Segmented, Upload } from "antd";
import { useCallback, useEffect, useState, type ClipboardEvent } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import { JOB_RECOGNITION_SOURCES } from "../../../../types/job";
import type { JobExtractResult } from "../../../core/ai/types";
import { emptyJobInput, normalizeJobInput, type JobInput } from "../../../features/jobs/jobFields";
import { createJob } from "../../../features/jobs/repository";
import { useBrowserPlatform } from "../../../platform/context";
import { errorText } from "../../../ui/errorText";
import { LinkBtn } from "../../ui/primitives";
import { useV3 } from "../../ui/context";
import LiteAiRunnerModal from "../ai/LiteAiRunnerModal";
import { draftFromExtract, parseJobText, type JobDraft } from "./jobTextParse";
import { recognizeJobImage, type OcrPhase } from "./liteOcr";

export interface JobImportModalProps {
  open: boolean;
  onClose: () => void;
}

type AiWay = "manual" | "direct";

interface FormValues {
  title: string;
  company: string;
  location: string;
  salary: string;
  job_type: string;
  description: string;
  requirements: string;
}

function initialAiMode(): AiWay {
  try {
    return localStorage.getItem("rf.lite.ai.mode") === "direct" ? "direct" : "manual";
  } catch {
    return "manual";
  }
}

export default function JobImportModal({ open, onClose }: JobImportModalProps) {
  const platform = useBrowserPlatform();
  const { t } = useI18n();
  const { refresh, message } = useV3();
  const [way, setWay] = useState<AiWay>("manual");
  const [raw, setRaw] = useState("");
  const [aiText, setAiText] = useState("");
  const [draft, setDraft] = useState<JobDraft | null>(null);
  const [formKey, setFormKey] = useState(0);
  const [imageUrl, setImageUrl] = useState("");
  const [phase, setPhase] = useState<OcrPhase>("load");
  const [percent, setPercent] = useState(0);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    return () => {
      if (imageUrl) URL.revokeObjectURL(imageUrl);
    };
  }, [imageUrl]);

  const applyDraft = (next: JobDraft) => {
    setDraft(next);
    setFormKey((value) => value + 1);
    message.success(V3.lite_job_import_fill_done);
  };

  const runOcr = useCallback(
    async (file: Blob) => {
      setBusy(true);
      setPhase("load");
      setPercent(0);
      try {
        const text = await recognizeJobImage(file, (nextPhase, value) => {
          setPhase(nextPhase);
          setPercent(value);
        });
        if (!text.trim()) {
          message.warning(V3.lite_job_import_ocr_empty);
          return;
        }
        setRaw(text);
      } catch {
        message.error(V3.lite_job_import_ocr_fail);
      } finally {
        setBusy(false);
      }
    },
    [message],
  );

  const handleImage = useCallback(
    (file: File) => {
      if (!file.type.startsWith("image/")) {
        message.error(V3.lite_job_import_ocr_fail);
        return;
      }
      setImageUrl(URL.createObjectURL(file));
      setDraft(null);
      void runOcr(file);
    },
    [message, runOcr],
  );

  const pasteImage = (event: ClipboardEvent) => {
    const file = Array.from(event.clipboardData.files)[0];
    if (file) handleImage(file);
  };

  const dirty = Boolean(raw.trim() || aiText.trim() || imageUrl || draft);
  const requestClose = () => {
    if (busy || saving) return;
    if (!dirty) {
      onClose();
      return;
    }
    setConfirming(true);
  };

  const recognize = () => {
    const typed = raw.trim();
    const pasted = aiText.trim();
    if (!typed && !pasted) {
      message.warning(V3.lite_job_import_need_content);
      return;
    }
    applyDraft(parseJobText(pasted || typed));
  };

  const openAi = () => {
    if (!raw.trim()) {
      message.warning(V3.lite_job_import_need_content);
      return;
    }
    setAiOpen(true);
  };

  const copyPrompt = async () => {
    const prompt = `${V3.lite_job_import_prompt}${raw ? `\n${raw}` : ""}`;
    try {
      await navigator.clipboard.writeText(prompt);
      message.success(V3.lite_ai_copied);
    } catch {
      message.error(V3.lite_duplicate_failed);
    }
  };

  const save = async (values: FormValues) => {
    if (!draft || saving) return;
    if (!values.title?.trim()) {
      message.error(V3.s_9b994618);
      return;
    }
    setSaving(true);
    try {
      const input = normalizeJobInput({
        ...emptyJobInput(),
        title: values.title ?? "",
        company: values.company ?? "",
        location: values.location ?? "",
        salary: values.salary ?? "",
        job_type: values.job_type ?? "",
        description: values.description ?? "",
        requirements: values.requirements ?? "",
        recognition_source: imageUrl ? JOB_RECOGNITION_SOURCES[2] : JOB_RECOGNITION_SOURCES[1],
      } satisfies JobInput);
      const created = await createJob(platform.db, input);
      if (!created) {
        message.error(V3.s_34e2058b);
        return;
      }
      message.success(V3.lite_job_import_saved);
      refresh();
      onClose();
    } catch (error) {
      message.error(errorText(t, error));
    } finally {
      setSaving(false);
    }
  };

  const footer = draft
    ? [
        <Button key="back" disabled={busy || undefined} onClick={() => setDraft(null)}>
          {V3.lite_ai_batch_back}
        </Button>,
        <Button
          key="save"
          type="primary"
          htmlType="submit"
          form="lite-job-import-form"
          loading={saving || undefined}
        >
          {V3.lite_job_import_save}
        </Button>,
      ]
    : [
        <Button
          key="go"
          type="primary"
          loading={busy || undefined}
          onClick={way === "direct" ? openAi : recognize}
        >
          {way === "direct" ? V3.lite_job_import_ai_run : V3.lite_job_import_recognize}
        </Button>,
      ];

  const aiRunner = aiOpen ? (
    <LiteAiRunnerModal
      open
      workflow="job_extract"
      input={{ materialText: raw.trim() }}
      title={V3.lite_ai_task_job_extract}
      initialMode={initialAiMode()}
      onClose={() => setAiOpen(false)}
      onResult={(result) => {
        const data = result as JobExtractResult;
        setAiOpen(false);
        applyDraft(draftFromExtract(data));
      }}
    />
  ) : null;

  return (
    <>
      <Modal
        open={open && !aiOpen}
        title={V3.lite_job_import_title}
        onCancel={requestClose}
        mask={{ closable: false }}
        width={680}
        footer={footer}
      >
        <div className="stack" onPaste={pasteImage}>
          {confirming ? (
            <div className="row between wrap">
              <span>{V3.lite_job_import_discard}</span>
              <div className="row">
                <Button onClick={() => setConfirming(false)}>{V3.lite_cancel}</Button>
                <Button danger onClick={onClose}>
                  {V3.lite_job_import_discard_yes}
                </Button>
              </div>
            </div>
          ) : null}
          {draft === null ? (
            <>
              <Upload.Dragger
                accept="image/*"
                showUploadList={false}
                disabled={busy || undefined}
                beforeUpload={(file) => {
                  handleImage(file as unknown as File);
                  return false;
                }}
              >
                {imageUrl ? (
                  <img
                    src={imageUrl}
                    alt={V3.lite_job_import_title}
                    style={{ maxWidth: "100%", maxHeight: 125 }}
                  />
                ) : (
                  <>
                    <CloudUploadOutlined /> {V3.lite_job_import_drag}
                  </>
                )}
              </Upload.Dragger>
              {busy ? (
                <Alert
                  type="info"
                  showIcon
                  title={
                    phase === "load" ? V3.lite_job_import_ocr_load : V3.lite_job_import_ocr_run
                  }
                  description={`${Math.round(percent * 100)}%`}
                />
              ) : null}
              <Input.TextArea
                rows={4}
                value={raw}
                onChange={(event) => setRaw(event.target.value)}
                placeholder={V3.lite_job_import_paste_content}
                aria-label={V3.lite_job_import_paste_content}
              />
              <Segmented
                options={[V3.lite_ai_manual, V3.lite_ai_direct]}
                value={way === "manual" ? V3.lite_ai_manual : V3.lite_ai_direct}
                onChange={(value) => setWay(value === V3.lite_ai_direct ? "direct" : "manual")}
              />
              {way === "manual" ? (
                <>
                  <Input.TextArea
                    rows={2}
                    readOnly
                    value={`${V3.lite_job_import_prompt}${raw ? `\n${raw}` : ""}`}
                    aria-label={V3.lite_ai_prompt_label}
                  />
                  <div>
                    <LinkBtn onClick={() => void copyPrompt()}>{V3.lite_ai_copy_prompt}</LinkBtn>
                  </div>
                  <Input.TextArea
                    rows={2}
                    value={aiText}
                    onChange={(event) => setAiText(event.target.value)}
                    placeholder={V3.lite_job_import_result_ph}
                    aria-label={V3.lite_job_import_result_ph}
                  />
                </>
              ) : (
                <Alert type="info" showIcon title={V3.lite_compare_direct_note} />
              )}
            </>
          ) : (
            <>
              <p className="muted">{V3.lite_job_import_fill_hint}</p>
              <Form
                key={formKey}
                id="lite-job-import-form"
                layout="vertical"
                initialValues={draft}
                onFinish={(values) => void save(values as FormValues)}
              >
                <div className="formgrid">
                  <Form.Item
                    style={{ marginBottom: 0 }}
                    label={V3.s_f7e2b452}
                    name="title"
                    rules={[{ required: true, whitespace: true, message: V3.s_9b994618 }]}
                  >
                    <Input maxLength={128} />
                  </Form.Item>
                  <Form.Item
                    style={{ marginBottom: 0 }}
                    label={V3.lite_job_company_label}
                    name="company"
                  >
                    <Input maxLength={128} />
                  </Form.Item>
                  <Form.Item style={{ marginBottom: 0 }} label={V3.s_590157b8} name="location">
                    <Input maxLength={64} />
                  </Form.Item>
                  <Form.Item
                    style={{ marginBottom: 0 }}
                    label={V3.lite_job_type_label}
                    name="job_type"
                  >
                    <Input maxLength={32} />
                  </Form.Item>
                  <Form.Item style={{ marginBottom: 0 }} label={V3.s_6822b55e} name="salary">
                    <Input maxLength={64} />
                  </Form.Item>
                </div>
                <Form.Item style={{ marginBottom: 0 }} label={V3.s_80802bc1} name="description">
                  <Input.TextArea rows={4} />
                </Form.Item>
                <Form.Item style={{ marginBottom: 0 }} label={V3.s_1b54982f} name="requirements">
                  <Input.TextArea rows={3} />
                </Form.Item>
              </Form>
            </>
          )}
        </div>
      </Modal>
      {aiRunner}
    </>
  );
}
