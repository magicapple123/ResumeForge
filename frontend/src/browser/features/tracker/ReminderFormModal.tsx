// SPDX-License-Identifier: Apache-2.0
/** Create/edit modal for reminder + its pending occurrence due time. */
import { CloseOutlined } from "@ant-design/icons";
import { Alert, Button, Form, Input, Modal, Select, Space } from "antd";
import { useRef, useState } from "react";
import { useDiscardGuard } from "../../../components/common/useDiscardGuard";
import { useI18n } from "../../../i18n/i18nContext";
import { REMINDER_KINDS } from "../../../types/reminder";
import { errorText } from "../../ui/errorText";
import {
  emptyReminderFormValues,
  reminderToFormValues,
  type ReminderFormValues,
} from "./formValues";
import type { ReminderInput, ReminderRow } from "./reminderRepository";
import type { JobOption, ResumeOption, TrackRow } from "./repository";
import {
  REMINDER_KIND_LABEL_KEYS,
  jobOptionLabel,
  resumeOptionLabel,
  trackOptionLabel,
} from "./trackerCopy";
import { isLocalDateTimeInput, resolveReminderStamp, utcStampToLocalInput } from "./trackerUtils";

interface Props {
  reminder: ReminderRow | null;
  tracks: readonly TrackRow[];
  jobs: readonly JobOption[];
  resumes: readonly ResumeOption[];
  onClose: () => void;
  onSave: (input: ReminderInput) => Promise<void>;
}

interface SelectOption {
  value: number;
  label: string;
  disabled?: boolean;
}

export default function ReminderFormModal({
  reminder,
  tracks,
  jobs,
  resumes,
  onClose,
  onSave,
}: Props) {
  const { t } = useI18n();
  const [form] = Form.useForm<ReminderFormValues>();
  const [initialValues] = useState<ReminderFormValues>(() =>
    reminder ? reminderToFormValues(reminder) : emptyReminderFormValues(),
  );
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  const guard = useDiscardGuard({
    open: true,
    submitting: saving,
    dirty,
    hasDraft: false,
    onCancel: onClose,
  });
  const editing = reminder !== null;
  const completed = reminder?.status === "archived";
  const initialLocal = reminder ? utcStampToLocalInput(reminder.remind_at) : "";
  const initialStamp = reminder ? reminder.remind_at : "";
  const kindOptions = REMINDER_KINDS.map((kind) => ({
    value: kind,
    label: t(REMINDER_KIND_LABEL_KEYS[kind]),
  }));

  const currentTrackId = reminder ? reminder.track_id : null;
  const trackOptions: SelectOption[] = tracks.map((track) => ({
    value: track.id,
    label: trackOptionLabel(t, track),
  }));
  if (currentTrackId != null && !tracks.some((track) => track.id === currentTrackId)) {
    trackOptions.unshift({
      value: currentTrackId,
      label: t("browserTracker.option.trackFallback", { id: currentTrackId }),
      disabled: true,
    });
  }
  const currentJobId = reminder ? reminder.job_id : null;
  const jobOptions: SelectOption[] = jobs.map((job) => ({
    value: job.id,
    label: jobOptionLabel(t, job),
  }));
  if (currentJobId != null && !jobs.some((job) => job.id === currentJobId)) {
    jobOptions.unshift({
      value: currentJobId,
      label: t("browserTracker.option.jobFallback", { id: currentJobId }),
      disabled: true,
    });
  }
  const currentResumeId = reminder ? reminder.resume_id : null;
  const resumeOptions: SelectOption[] = resumes.map((resume) => ({
    value: resume.id,
    label: resumeOptionLabel(t, resume),
  }));
  if (currentResumeId != null && !resumes.some((resume) => resume.id === currentResumeId)) {
    resumeOptions.unshift({
      value: currentResumeId,
      label: t("browserTracker.option.resumeFallback", { id: currentResumeId }),
      disabled: true,
    });
  }

  const validateRemindAt = async (_rule: unknown, value: string | undefined): Promise<void> => {
    if (!value || isLocalDateTimeInput(String(value))) return;
    throw new Error(t("browserTracker.reminderForm.invalidTime"));
  };

  const submit = async (values: ReminderFormValues): Promise<void> => {
    if (saving) return;
    const stamp = resolveReminderStamp(values.remind_at_local, initialLocal, initialStamp);
    if (!stamp) {
      form.setFields([
        { name: "remind_at_local", errors: [t("browserTracker.reminderForm.invalidTime")] },
      ]);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave({
        title: values.title.trim(),
        remind_at: stamp,
        kind: values.kind,
        note: (values.note ?? "").trim(),
        track_id: values.track_id ?? null,
        job_id: values.job_id ?? null,
        resume_id: values.resume_id ?? null,
      });
    } catch (caught) {
      setError(caught);
    } finally {
      setSaving(false);
    }
  };

  const footer = guard.confirming ? (
    <div className="bp-tracker-discard" role="alert" aria-live="assertive">
      <span className="bp-tracker-discard-text">{t("common.discard.body")}</span>
      <Space wrap>
        <Button
          ref={keepRef}
          className="bp-touch-target"
          onClick={guard.keepEditing}
          data-testid="reminder-keep-editing-button"
        >
          {t("common.action.keep-editing")}
        </Button>
        <Button
          danger
          className="bp-touch-target"
          onClick={guard.confirmDiscard}
          data-testid="reminder-discard-button"
        >
          {t("common.action.discard")}
        </Button>
      </Space>
    </div>
  ) : (
    <Space wrap>
      <Button
        className="bp-touch-target"
        onClick={guard.requestClose}
        disabled={saving || undefined}
        data-testid="reminder-cancel-button"
      >
        {t("browserCommon.common.cancel")}
      </Button>
      <Button
        type="primary"
        className="bp-touch-target"
        loading={saving}
        onClick={() => form.submit()}
        data-testid="reminder-save-button"
      >
        {t("browserTracker.action.saveReminder")}
      </Button>
    </Space>
  );

  return (
    <Modal
      open
      title={
        editing
          ? t("browserTracker.reminderForm.titleEdit")
          : t("browserTracker.reminderForm.titleCreate")
      }
      width={640}
      mask={{ closable: false }}
      keyboard={false}
      closable={saving ? false : undefined}
      closeIcon={<CloseOutlined data-testid="reminder-form-close" />}
      onCancel={guard.requestClose}
      styles={{ body: { maxHeight: "72vh", overflowY: "auto" } }}
      footer={footer}
    >
      <div data-testid="reminder-form-modal">
        {completed ? (
          <div data-testid="reminder-completed-hint" className="bp-tracker-form-alert">
            <Alert type="info" showIcon title={t("browserTracker.reminderForm.completedHint")} />
          </div>
        ) : null}
        {error ? (
          <div data-testid="reminder-save-error" className="bp-tracker-form-alert">
            <Alert type="error" showIcon title={errorText(t, error)} />
          </div>
        ) : null}
        <Form
          form={form}
          layout="vertical"
          initialValues={initialValues}
          onFinish={(values) => void submit(values)}
          onValuesChange={() => setDirty(true)}
          scrollToFirstError
          requiredMark
        >
          <Form.Item
            name="title"
            label={t("browserTracker.reminderForm.field.title")}
            rules={[
              {
                required: true,
                whitespace: true,
                message: t("browserTracker.reminderForm.required.title"),
              },
              { max: 200, message: t("browserTracker.reminderForm.max.title") },
            ]}
          >
            <Input
              size="large"
              maxLength={200}
              autoComplete="off"
              placeholder={t("browserTracker.reminderForm.placeholder.title")}
              data-testid="reminder-title-input"
            />
          </Form.Item>
          <div className="bp-form-grid">
            <Form.Item
              name="remind_at_local"
              label={t("browserTracker.reminderForm.field.remindAt")}
              extra={t("browserTracker.reminderForm.hint.time")}
              rules={[
                { required: true, message: t("browserTracker.reminderForm.required.remindAt") },
                { validator: validateRemindAt },
              ]}
            >
              <Input size="large" type="datetime-local" step={60} data-testid="reminder-at-input" />
            </Form.Item>
            <Form.Item name="kind" label={t("browserTracker.reminderForm.field.kind")}>
              <Select
                size="large"
                options={kindOptions}
                aria-label={t("browserTracker.reminderForm.field.kind")}
                data-testid="reminder-kind-select"
              />
            </Form.Item>
            <Form.Item
              name="track_id"
              label={t("browserTracker.reminderForm.field.track")}
              className="bp-full"
            >
              <Select
                size="large"
                allowClear
                showSearch
                optionFilterProp="label"
                options={trackOptions}
                placeholder={t("browserTracker.reminderForm.placeholder.track")}
                aria-label={t("browserTracker.reminderForm.field.track")}
                data-testid="reminder-track-select"
              />
            </Form.Item>
            <Form.Item
              name="job_id"
              label={t("browserTracker.reminderForm.field.job")}
              className="bp-full"
            >
              <Select
                size="large"
                allowClear
                showSearch
                optionFilterProp="label"
                options={jobOptions}
                placeholder={t("browserTracker.reminderForm.placeholder.job")}
                aria-label={t("browserTracker.reminderForm.field.job")}
                data-testid="reminder-job-select"
              />
            </Form.Item>
            <Form.Item
              name="resume_id"
              label={t("browserTracker.reminderForm.field.resume")}
              className="bp-full"
            >
              <Select
                size="large"
                allowClear
                showSearch
                optionFilterProp="label"
                options={resumeOptions}
                placeholder={t("browserTracker.reminderForm.placeholder.resume")}
                aria-label={t("browserTracker.reminderForm.field.resume")}
                data-testid="reminder-resume-select"
              />
            </Form.Item>
            <Form.Item
              name="note"
              label={t("browserTracker.reminderForm.field.note")}
              rules={[{ max: 4000, message: t("browserTracker.reminderForm.max.note") }]}
              className="bp-full"
            >
              <Input.TextArea
                rows={3}
                maxLength={4000}
                showCount
                placeholder={t("browserTracker.reminderForm.placeholder.note")}
                data-testid="reminder-note-input"
              />
            </Form.Item>
          </div>
        </Form>
      </div>
    </Modal>
  );
}
