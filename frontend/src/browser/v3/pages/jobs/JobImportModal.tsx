// SPDX-License-Identifier: Apache-2.0
/** Lite job import: paste text or recognize a screenshot locally, review the form, then save. */
import { PictureOutlined, RobotOutlined, UploadOutlined } from "@ant-design/icons";
import { Alert, Button, Form, Input, Modal, Select, Tag, Upload } from "antd";
import { useCallback, useEffect, useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import { JOB_RECOGNITION_SOURCES } from "../../../../types/job";
import type { JobExtractResult } from "../../../core/ai/types";
import {
  emptyJobInput,
  jobTypeOptions,
  normalizeJobInput,
  type JobInput,
} from "../../../features/jobs/jobFields";
import { createJob } from "../../../features/jobs/repository";
import { useBrowserPlatform } from "../../../platform/context";
import { errorText } from "../../../ui/errorText";
import { useV3 } from "../../ui/context";
import LiteAiRunnerModal from "../ai/LiteAiRunnerModal";
import { draftFromExtract, parseJobText, type JobDraft } from "./jobTextParse";
import { recognizeJobImage, type OcrPhase } from "./liteOcr";

export interface JobImportModalProps {
  open: boolean;
  onClose: () => void;
}

type ImportMode = "text" | "image";

interface FormValues {
  title: string;
  company: string;
  location: string;
  salary: string;
  job_type: string;
  description: string;
  requirements: string;
}

function initialAiMode(): "manual" | "direct" {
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
  const [mode, setMode] = useState<ImportMode>("text");
  const [raw, setRaw] = useState("");
  const [draft, setDraft] = useState<JobDraft | null>(null);
  const [formKey, setFormKey] = useState(0);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imageUrl, setImageUrl] = useState("");
  const [recognized, setRecognized] = useState("");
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
          setRecognized("");
          message.warning(V3.lite_job_import_ocr_empty);
          return;
        }
        setRecognized(text);
        applyDraft(parseJobText(text));
      } catch {
        message.error(V3.lite_job_import_ocr_fail);
      } finally {
        setBusy(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [message],
  );

  const handleImage = useCallback(
    (file: File) => {
      if (!file.type.startsWith("image/")) {
        message.error(V3.lite_job_import_ocr_fail);
        return;
      }
      setMode("image");
      setImageFile(file);
      setImageUrl(URL.createObjectURL(file));
      setDraft(null);
      setRecognized("");
      void runOcr(file);
    },
    [message, runOcr],
  );

  useEffect(() => {
    if (!open || aiOpen || mode !== "image") return;
    const onPaste = (event: ClipboardEvent) => {
      const items = Array.from(event.clipboardData?.items ?? []);
      const item = items.find((entry) => entry.type.startsWith("image/"));
      if (!item) return;
      const file = item.getAsFile();
      if (!file) return;
      event.preventDefault();
      handleImage(file);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [open, aiOpen, mode, handleImage]);

  const pasteScreenshot = async () => {
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const type = item.types.find((entry) => entry.startsWith("image/"));
        if (!type) continue;
        const blob = await item.getType(type);
        handleImage(new File([blob], "clipboard.png", { type }));
        return;
      }
      message.warning(V3.lite_job_import_need_content);
    } catch {
      message.warning(V3.lite_job_import_ocr_fail);
    }
  };

  const dirty = Boolean(raw.trim() || imageFile || draft || recognized);
  const requestClose = () => {
    if (busy || saving) return;
    if (!dirty) {
      onClose();
      return;
    }
    setConfirming(true);
  };

  const localRecognize = () => {
    const text = raw.trim();
    if (!text) {
      message.warning(V3.lite_job_import_need_content);
      return;
    }
    applyDraft(parseJobText(text));
  };

  const openAi = () => {
    if (!raw.trim()) {
      message.warning(V3.lite_job_import_need_content);
      return;
    }
    setAiOpen(true);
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
        recognition_source:
          mode === "image" ? JOB_RECOGNITION_SOURCES[2] : JOB_RECOGNITION_SOURCES[1],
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
    : null;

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
        setMode("text");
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
        width={640}
        footer={footer}
      >
        <div className="stack">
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
          <div className="row wrap">
            <Button
              type={mode === "text" ? "primary" : "default"}
              size="small"
              onClick={() => setMode("text")}
            >
              {V3.lite_job_import_text_tab}
            </Button>
            <Button
              type={mode === "image" ? "primary" : "default"}
              size="small"
              onClick={() => setMode("image")}
            >
              {V3.lite_job_import_img_tab}
            </Button>
            <span className="muted">{V3.lite_job_import_fill_hint}</span>
          </div>

          {draft === null && mode === "text" ? (
            <>
              <Input.TextArea
                rows={8}
                value={raw}
                onChange={(event) => setRaw(event.target.value)}
                placeholder={V3.lite_job_import_paste}
                aria-label={V3.lite_job_import_paste}
              />
              <div className="row wrap">
                <Button type="primary" icon={<UploadOutlined />} onClick={localRecognize}>
                  {V3.lite_job_import_recognize}
                </Button>
                <Button
                  icon={<RobotOutlined />}
                  disabled={!raw.trim() || undefined}
                  onClick={openAi}
                >
                  {V3.lite_job_import_ai_run}
                </Button>
              </div>
            </>
          ) : null}

          {draft === null && mode === "image" ? (
            <>
              <div className="row wrap">
                <Upload
                  accept="image/*"
                  showUploadList={false}
                  beforeUpload={(file) => {
                    handleImage(file as unknown as File);
                    return false;
                  }}
                >
                  <Button icon={<PictureOutlined />} disabled={busy || undefined}>
                    {V3.lite_job_import_upload}
                  </Button>
                </Upload>
                <Button disabled={busy || undefined} onClick={() => void pasteScreenshot()}>
                  {V3.lite_job_import_paste_image}
                </Button>
              </div>
              <span className="muted">{V3.lite_job_import_img_hint}</span>
              {imageUrl ? (
                <div className="stack compact">
                  <img
                    src={imageUrl}
                    alt={V3.lite_job_import_title}
                    style={{
                      maxWidth: "100%",
                      maxHeight: 200,
                      objectFit: "contain",
                      borderRadius: 8,
                    }}
                  />
                  <div className="row wrap">
                    {imageFile ? (
                      <Button
                        size="small"
                        disabled={busy || undefined}
                        onClick={() => void runOcr(imageFile)}
                      >
                        {V3.lite_job_import_retry}
                      </Button>
                    ) : null}
                    <Button
                      size="small"
                      disabled={busy || undefined}
                      onClick={() => {
                        setImageFile(null);
                        setImageUrl("");
                        setRecognized("");
                      }}
                    >
                      {V3.lite_job_import_remove_img}
                    </Button>
                  </div>
                </div>
              ) : null}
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
              {recognized ? (
                <details>
                  <summary>
                    <Tag bordered={false}>{V3.lite_job_import_recognize}</Tag>
                  </summary>
                  <pre style={{ whiteSpace: "pre-wrap", maxHeight: 160, overflow: "auto" }}>
                    {recognized}
                  </pre>
                </details>
              ) : null}
            </>
          ) : null}

          {draft !== null ? (
            <>
              <p className="muted">{V3.lite_job_import_fill_hint}</p>
              <Form
                key={formKey}
                id="lite-job-import-form"
                layout="vertical"
                initialValues={draft}
                onFinish={(values) => void save(values as FormValues)}
              >
                <div className="fields double">
                  <Form.Item
                    className="whole"
                    label={V3.s_f7e2b452}
                    name="title"
                    rules={[{ required: true, whitespace: true, message: V3.s_9b994618 }]}
                  >
                    <Input maxLength={128} />
                  </Form.Item>
                  <Form.Item label={V3.s_5d80806d} name="company">
                    <Input maxLength={128} />
                  </Form.Item>
                  <Form.Item label={V3.s_590157b8} name="location">
                    <Input maxLength={64} />
                  </Form.Item>
                  <Form.Item label={V3.s_e4e46c72} name="job_type">
                    <Select options={jobTypeOptions(t, draft.job_type)} />
                  </Form.Item>
                  <Form.Item label={V3.s_6822b55e} name="salary">
                    <Input maxLength={64} />
                  </Form.Item>
                  <Form.Item className="whole" label={V3.s_80802bc1} name="description">
                    <Input.TextArea rows={5} />
                  </Form.Item>
                  <Form.Item className="whole" label={V3.s_1b54982f} name="requirements">
                    <Input.TextArea rows={4} />
                  </Form.Item>
                </div>
              </Form>
            </>
          ) : null}
        </div>
      </Modal>
      {aiRunner}
    </>
  );
}
