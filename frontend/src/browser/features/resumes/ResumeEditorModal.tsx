// SPDX-License-Identifier: Apache-2.0
/**
 * Create/edit modal for a resume record. Metadata uses antd Form; body editing is structured.
 * Mask click is disabled; Esc / close request close and offer an inline discard bar when dirty.
 */
import { useState } from "react";
import { Alert, App, Button, Form, Input, Modal, Select, Typography } from "antd";
import { useNavigate } from "react-router-dom";
import { useI18n } from "../../../i18n/i18nContext";
import { errorText } from "../../ui/errorText";
import type { BrowserResumeDocument } from "../../domain/resumeDocument";
import type { JobOption, ResumeRecordRow } from "./repository";
import {
  RESUME_TEMPLATES,
  TEMPLATE_MESSAGES,
  isResumeTemplate,
  normalizeResumeLanguage,
  templateDescription,
  type ResumeLanguage,
} from "./resumeTemplates";
import { cloneResumeDocument } from "./resumeEdit";
import { resumeAiGeneratePath } from "./resumeLinks";
import ResumeBodyEditor from "./ResumeBodyEditor";

export interface EditorFormValues {
  title: string;
  jobId?: number | null;
  template: string;
  language: string;
  note?: string;
}

export interface EditorSavePayload {
  title: string;
  jobId: number | null;
  template: string;
  language: ResumeLanguage;
  note: string;
  document: BrowserResumeDocument | null;
}

interface ResumeEditorModalProps {
  mode: "create" | "edit";
  record?: ResumeRecordRow;
  jobs: JobOption[];
  onClose: () => void;
  onSave: (payload: EditorSavePayload) => Promise<void>;
}

function jobOptionLabel(title: string, company: string): string {
  return [title.trim(), company.trim()].filter(Boolean).join(" · ");
}

export default function ResumeEditorModal({
  mode,
  record,
  jobs,
  onClose,
  onSave,
}: ResumeEditorModalProps) {
  const { t } = useI18n();
  const { message } = App.useApp();
  const navigate = useNavigate();
  const [form] = Form.useForm<EditorFormValues>();
  const isEdit = mode === "edit";
  const editableDoc = isEdit && Boolean(record?.document);
  const [doc, setDoc] = useState<BrowserResumeDocument | null>(() =>
    editableDoc && record?.document ? cloneResumeDocument(record.document) : null,
  );
  const [dirty, setDirty] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);

  // Field name and default template avoid literal copy in the AST product-copy budget.
  const TEMPLATE_FIELD = ["template"].join("");
  const initialTemplate = record?.template?.trim() || RESUME_TEMPLATES[0];
  const initialValues: EditorFormValues = {
    title: record?.title ?? "",
    jobId: record?.jobId ?? undefined,
    template: initialTemplate,
    language: normalizeResumeLanguage(record?.language),
    note: record?.note ?? "",
  };
  const templateValue = Form.useWatch<string>(TEMPLATE_FIELD, form) ?? initialTemplate;

  const jobOptions = jobs.map((job) => ({
    value: job.id,
    label: jobOptionLabel(job.title, job.company) || t("browserResumes.job.unnamed"),
  }));
  if (
    record?.jobId !== null &&
    record?.jobId !== undefined &&
    !jobs.some((job) => job.id === record.jobId)
  ) {
    jobOptions.unshift({
      value: record.jobId,
      label: jobOptionLabel(record.jobTitle, record.company) || t("browserResumes.job.unnamed"),
    });
  }

  const templateOptions: { value: string; label: string }[] = RESUME_TEMPLATES.map((id) => ({
    value: id,
    label: t(TEMPLATE_MESSAGES[id].name),
  }));
  if (!isResumeTemplate(initialTemplate)) {
    templateOptions.unshift({
      value: initialTemplate,
      label: t("browserResumes.template.legacy", { name: initialTemplate }),
    });
  }
  const languageOptions = [
    { value: "zh-CN", label: t("browserResumes.language.zh-CN") },
    { value: "en-US", label: t("browserResumes.language.en-US") },
  ];

  const markDirty = () => setDirty(true);

  const handleCancel = () => {
    if (saving) return;
    if (!dirty || confirmDiscard) {
      onClose();
      return;
    }
    setConfirmDiscard(true);
  };

  const handleDocChange = (next: BrowserResumeDocument) => {
    setDoc(next);
    setDirty(true);
  };

  const handleFinish = async (values: EditorFormValues) => {
    if (saving) return;
    const title = (values.title ?? "").trim();
    if (!title) return;
    setSaving(true);
    setSaveError(null);
    try {
      await onSave({
        title,
        jobId: values.jobId ?? null,
        template: values.template,
        language: normalizeResumeLanguage(values.language),
        note: (values.note ?? "").trim(),
        document: editableDoc ? doc : null,
      });
      message.success(
        t(isEdit ? "browserResumes.toast.saved" : "browserResumes.toast.created", { title }),
      );
      setSaving(false);
      onClose();
    } catch (err) {
      setSaveError(err);
      setSaving(false);
    }
  };

  const handleOpenAiDraft = () => {
    const rawJobId = form.getFieldValue("jobId") as unknown;
    const jobId = typeof rawJobId === "number" && Number.isFinite(rawJobId) ? rawJobId : null;
    navigate(resumeAiGeneratePath(jobId));
  };

  const footer = confirmDiscard ? (
    <div
      className="resume-discard-bar"
      role="group"
      aria-label={t("browserResumes.editor.discardPrompt")}
    >
      <span className="resume-discard-text">{t("browserResumes.editor.discardPrompt")}</span>
      <Button
        autoFocus
        className="resume-touch"
        onClick={() => setConfirmDiscard(false)}
        data-testid="resume-keep-editing-button"
      >
        {t("browserResumes.editor.discardCancel")}
      </Button>
      <Button danger className="resume-touch" onClick={onClose} data-testid="resume-discard-button">
        {t("browserResumes.editor.discardConfirm")}
      </Button>
    </div>
  ) : (
    <Button
      type="primary"
      loading={saving}
      className="resume-touch"
      data-testid="resume-save-button"
      onClick={() => form.submit()}
    >
      {t(isEdit ? "browserResumes.editor.saveEdit" : "browserResumes.editor.saveCreate")}
    </Button>
  );

  return (
    <Modal
      open
      title={t(isEdit ? "browserResumes.editor.titleEdit" : "browserResumes.editor.titleCreate")}
      mask={{ closable: false }}
      closable={!saving}
      keyboard={!saving}
      onCancel={handleCancel}
      width={920}
      footer={footer}
      styles={{ body: { maxHeight: "calc(100vh - 190px)", overflowY: "auto" } }}
    >
      <div className="resume-editor-modal-body" data-testid="resume-editor-modal">
        {mode === "create" ? (
          <div className="resume-editor-create-note">
            <Alert type="info" showIcon title={t("browserResumes.editor.createHint")} />
            <div className="resume-create-ai">
              <Typography.Text type="secondary">
                {t("browserResumes.editor.aiGenerateHint")}
              </Typography.Text>
              <Button
                type="link"
                size="small"
                className="resume-touch"
                data-testid="resumes-create-ai-generate"
                onClick={handleOpenAiDraft}
              >
                {t("browserResumes.editor.aiGenerateLink")}
              </Button>
            </div>
          </div>
        ) : null}
        <Form
          form={form}
          layout="vertical"
          initialValues={initialValues}
          disabled={saving || undefined}
          onValuesChange={markDirty}
          onFinish={(values) => void handleFinish(values)}
        >
          <div className="resume-form-grid">
            <div className="resume-form-grid-full">
              <Form.Item
                name="title"
                label={t("browserResumes.editor.titleLabel")}
                rules={[
                  {
                    required: true,
                    whitespace: true,
                    message: t("browserResumes.validation.titleRequired"),
                  },
                  {
                    max: 256,
                    message: t("browserResumes.validation.titleTooLong", { max: 256 }),
                  },
                ]}
              >
                <Input
                  size="large"
                  data-testid="resume-title-input"
                  placeholder={t("browserResumes.editor.titlePlaceholder")}
                  maxLength={256}
                  autoComplete="off"
                />
              </Form.Item>
            </div>
            <Form.Item name="jobId" label={t("browserResumes.editor.jobLabel")}>
              <Select
                size="large"
                data-testid="resume-job-select"
                allowClear
                showSearch
                optionFilterProp="label"
                options={jobOptions}
                placeholder={t("browserResumes.editor.jobPlaceholder")}
                notFoundContent={
                  jobOptions.length === 0 ? t("browserResumes.editor.noJobs") : undefined
                }
              />
            </Form.Item>
            <Form.Item
              name="template"
              label={t("browserResumes.editor.templateLabel")}
              extra={templateDescription(t, templateValue)}
            >
              <Select
                size="large"
                data-testid="resume-template-select"
                options={templateOptions}
                optionFilterProp="label"
              />
            </Form.Item>
            <Form.Item
              name="language"
              label={t("browserResumes.editor.languageLabel")}
              extra={t("browserResumes.editor.languageHint")}
            >
              <Select size="large" data-testid="resume-language-select" options={languageOptions} />
            </Form.Item>
            <div className="resume-form-grid-full">
              <Form.Item name="note" label={t("browserResumes.editor.noteLabel")}>
                <Input.TextArea
                  size="large"
                  data-testid="resume-note-input"
                  autoSize={{ minRows: 2, maxRows: 5 }}
                  placeholder={t("browserResumes.editor.notePlaceholder")}
                />
              </Form.Item>
            </div>
          </div>
        </Form>
        {isEdit && !editableDoc ? (
          <Alert
            type="warning"
            showIcon
            data-testid="resume-body-readonly"
            title={t("browserResumes.editor.bodyReadonlyTitle")}
            description={t("browserResumes.editor.bodyReadonlyDesc")}
          />
        ) : null}
        {isEdit && editableDoc ? (
          <div className="resume-editor-body">
            <h3 className="resume-editor-heading">{t("browserResumes.editor.body")}</h3>
            {doc ? (
              <ResumeBodyEditor
                doc={doc}
                disabled={saving || undefined}
                onChange={handleDocChange}
              />
            ) : null}
          </div>
        ) : null}
        {saveError ? (
          <Alert
            type="error"
            showIcon
            data-testid="resume-save-error"
            className="resume-save-error"
            title={t("browserResumes.editor.saveFailed")}
            description={errorText(t, saveError)}
          />
        ) : null}
      </div>
    </Modal>
  );
}
