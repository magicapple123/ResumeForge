// SPDX-License-Identifier: Apache-2.0
/** Create/edit modal for an application_track row (links, resume snapshot, status dates). */
import { CloseOutlined } from "@ant-design/icons";
import { Alert, Button, Form, Input, Modal, Select, Space } from "antd";
import { useRef, useState } from "react";
import { useDiscardGuard } from "../../../components/common/useDiscardGuard";
import { useI18n } from "../../../i18n/i18nContext";
import { TRACK_CHANNELS, TRACK_STATUSES } from "../../../types/tracker";
import { errorText } from "../../ui/errorText";
import { emptyTrackFormValues, trackToFormValues, type TrackFormValues } from "./formValues";
import type { JobOption, ResumeOption, TrackRow } from "./repository";
import { TrackDuplicateError } from "./repository";
import {
  TRACK_CHANNEL_LABEL_KEYS,
  TRACK_STATUS_LABEL_KEYS,
  jobOptionLabel,
  resumeOptionLabel,
} from "./trackerCopy";
import { MAX_TRACK_LINK_CHARS, trackLinkErrorKey } from "./trackerUtils";

interface Props {
  track: TrackRow | null;
  jobs: readonly JobOption[];
  resumes: readonly ResumeOption[];
  onClose: () => void;
  onSave: (values: TrackFormValues) => Promise<void>;
  onEditExisting: (trackId: number) => void;
}

interface SelectOption {
  value: number;
  label: string;
  disabled?: boolean;
}

export default function TrackFormModal({
  track,
  jobs,
  resumes,
  onClose,
  onSave,
  onEditExisting,
}: Props) {
  const { t } = useI18n();
  const [form] = Form.useForm<TrackFormValues>();
  const [initialValues] = useState<TrackFormValues>(() =>
    track ? trackToFormValues(track) : emptyTrackFormValues(),
  );
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [duplicate, setDuplicate] = useState<TrackDuplicateError | null>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  const guard = useDiscardGuard({
    open: true,
    submitting: saving,
    dirty,
    hasDraft: false,
    onCancel: onClose,
  });
  const editing = track !== null;
  const statusOptions = TRACK_STATUSES.map((status) => ({
    value: status,
    label: t(TRACK_STATUS_LABEL_KEYS[status]),
  }));
  const channelOptions = TRACK_CHANNELS.map((channel) => ({
    value: channel,
    label: t(TRACK_CHANNEL_LABEL_KEYS[channel]),
  }));

  const currentJobId = track ? track.job_id : null;
  const currentResumeId = track ? track.resume_id : null;
  const currentResumeTitle = track ? track.resume_title.trim() : "";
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
  const resumeOptions: SelectOption[] = resumes.map((resume) => ({
    value: resume.id,
    label: resumeOptionLabel(t, resume),
  }));
  if (currentResumeId != null && !resumes.some((resume) => resume.id === currentResumeId)) {
    resumeOptions.unshift({
      value: currentResumeId,
      label: currentResumeTitle
        ? `${currentResumeTitle}${t("browserTracker.option.deletedSuffix")}`
        : t("browserTracker.option.resumeFallback", { id: currentResumeId }),
      disabled: true,
    });
  }

  const handleResumeChange = (value: number | null | undefined) => {
    if (value == null) return; // clearing keeps the historical title snapshot
    const selected = resumes.find((resume) => resume.id === value);
    if (selected) form.setFieldValue("resume_title", selected.title.trim());
  };

  const validateLink = async (_rule: unknown, value: string | undefined): Promise<void> => {
    const key = trackLinkErrorKey(value);
    if (key) throw new Error(t(key, { max: MAX_TRACK_LINK_CHARS }));
  };

  const submit = async (values: TrackFormValues): Promise<void> => {
    if (saving) return;
    setSaving(true);
    setError(null);
    setDuplicate(null);
    try {
      await onSave(values);
    } catch (caught) {
      if (caught instanceof TrackDuplicateError) setDuplicate(caught);
      else setError(caught);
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
          data-testid="track-keep-editing-button"
        >
          {t("common.action.keep-editing")}
        </Button>
        <Button
          danger
          className="bp-touch-target"
          onClick={guard.confirmDiscard}
          data-testid="track-discard-button"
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
        data-testid="track-cancel-button"
      >
        {t("browserCommon.common.cancel")}
      </Button>
      <Button
        type="primary"
        className="bp-touch-target"
        loading={saving}
        onClick={() => form.submit()}
        data-testid="track-save-button"
      >
        {t("browserTracker.action.saveTrack")}
      </Button>
    </Space>
  );

  return (
    <Modal
      open
      title={
        editing
          ? t("browserTracker.trackForm.titleEdit")
          : t("browserTracker.trackForm.titleCreate")
      }
      width={720}
      mask={{ closable: false }}
      keyboard={false}
      closable={saving ? false : undefined}
      closeIcon={<CloseOutlined data-testid="track-form-close" />}
      onCancel={guard.requestClose}
      styles={{ body: { maxHeight: "72vh", overflowY: "auto" } }}
      footer={footer}
    >
      <div data-testid="track-form-modal">
        {duplicate ? (
          <div data-testid="track-duplicate-alert" className="bp-tracker-form-alert">
            <Alert
              type="warning"
              showIcon
              title={t(
                duplicate.existingDeleted
                  ? "browserTracker.trackForm.duplicateDeleted"
                  : "browserTracker.trackForm.duplicate",
              )}
              action={
                duplicate.existingDeleted ? undefined : (
                  <Button
                    size="small"
                    onClick={() => onEditExisting(duplicate.existingId)}
                    data-testid="track-edit-existing-button"
                  >
                    {t("browserTracker.action.editExisting")}
                  </Button>
                )
              }
            />
          </div>
        ) : null}
        {error ? (
          <div data-testid="track-save-error" className="bp-tracker-form-alert">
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
          <div className="bp-form-grid">
            <Form.Item
              name="company"
              label={t("browserTracker.trackForm.field.company")}
              rules={[
                {
                  required: true,
                  whitespace: true,
                  message: t("browserTracker.trackForm.required.company"),
                },
                { max: 128, message: t("browserTracker.trackForm.max.company") },
              ]}
            >
              <Input
                size="large"
                maxLength={128}
                autoComplete="off"
                placeholder={t("browserTracker.trackForm.placeholder.company")}
                data-testid="track-company-input"
              />
            </Form.Item>
            <Form.Item
              name="title"
              label={t("browserTracker.trackForm.field.title")}
              rules={[
                {
                  required: true,
                  whitespace: true,
                  message: t("browserTracker.trackForm.required.title"),
                },
                { max: 128, message: t("browserTracker.trackForm.max.title") },
              ]}
            >
              <Input
                size="large"
                maxLength={128}
                autoComplete="off"
                placeholder={t("browserTracker.trackForm.placeholder.title")}
                data-testid="track-title-input"
              />
            </Form.Item>
            <Form.Item
              name="status"
              label={t("browserTracker.trackForm.field.status")}
              rules={[{ required: true, message: t("browserTracker.trackForm.required.status") }]}
            >
              <Select
                size="large"
                options={statusOptions}
                aria-label={t("browserTracker.trackForm.field.status")}
                data-testid="track-status-select"
              />
            </Form.Item>
            <Form.Item
              name="channel"
              label={t("browserTracker.trackForm.field.channel")}
              rules={[{ required: true, message: t("browserTracker.trackForm.required.channel") }]}
            >
              <Select
                size="large"
                options={channelOptions}
                aria-label={t("browserTracker.trackForm.field.channel")}
                data-testid="track-channel-select"
              />
            </Form.Item>
            <Form.Item
              name="stage_note"
              label={t("browserTracker.trackForm.field.stageNote")}
              rules={[{ max: 64, message: t("browserTracker.trackForm.max.stageNote") }]}
            >
              <Input
                size="large"
                maxLength={64}
                placeholder={t("browserTracker.trackForm.placeholder.stageNote")}
                data-testid="track-stage-note-input"
              />
            </Form.Item>
            <Form.Item
              name="applied_at"
              label={t("browserTracker.trackForm.field.appliedAt")}
              extra={t("browserTracker.trackForm.hint.dates")}
            >
              <Input size="large" type="date" data-testid="track-applied-at-input" />
            </Form.Item>
            <Form.Item
              name="status_date"
              label={t("browserTracker.trackForm.field.statusDate")}
              extra={t("browserTracker.trackForm.hint.statusDate")}
            >
              <Input size="large" type="date" data-testid="track-status-date-input" />
            </Form.Item>
            <Form.Item
              name="next_action"
              label={t("browserTracker.trackForm.field.nextAction")}
              rules={[{ max: 255, message: t("browserTracker.trackForm.max.nextAction") }]}
            >
              <Input
                size="large"
                maxLength={255}
                placeholder={t("browserTracker.trackForm.placeholder.nextAction")}
                data-testid="track-next-action-input"
              />
            </Form.Item>
            <Form.Item
              name="next_action_date"
              label={t("browserTracker.trackForm.field.nextActionDate")}
            >
              <Input size="large" type="date" data-testid="track-next-action-date-input" />
            </Form.Item>
            <Form.Item
              name="job_id"
              label={t("browserTracker.trackForm.field.job")}
              className="bp-full"
            >
              <Select
                size="large"
                allowClear
                showSearch
                optionFilterProp="label"
                options={jobOptions}
                placeholder={t("browserTracker.trackForm.placeholder.job")}
                aria-label={t("browserTracker.trackForm.field.job")}
                data-testid="track-job-select"
              />
            </Form.Item>
            <Form.Item
              name="resume_id"
              label={t("browserTracker.trackForm.field.resume")}
              extra={t("browserTracker.trackForm.hint.resume")}
              className="bp-full"
            >
              <Select
                size="large"
                allowClear
                showSearch
                optionFilterProp="label"
                options={resumeOptions}
                placeholder={t("browserTracker.trackForm.placeholder.resume")}
                aria-label={t("browserTracker.trackForm.field.resume")}
                onChange={handleResumeChange}
                data-testid="track-resume-select"
              />
            </Form.Item>
            <Form.Item
              name="link"
              label={t("browserTracker.trackForm.field.link")}
              extra={t("browserTracker.trackForm.hint.link")}
              rules={[{ validator: validateLink }]}
              className="bp-full"
            >
              <Input
                size="large"
                maxLength={MAX_TRACK_LINK_CHARS}
                inputMode="url"
                autoComplete="off"
                placeholder={t("browserTracker.trackForm.placeholder.link")}
                data-testid="track-link-input"
              />
            </Form.Item>
            <Form.Item
              name="note"
              label={t("browserTracker.trackForm.field.note")}
              rules={[{ max: 4000, message: t("browserTracker.trackForm.max.note") }]}
              className="bp-full"
            >
              <Input.TextArea
                rows={3}
                maxLength={4000}
                showCount
                placeholder={t("browserTracker.trackForm.placeholder.note")}
                data-testid="track-note-input"
              />
            </Form.Item>
            <Form.Item name="resume_title" hidden>
              <Input />
            </Form.Item>
          </div>
        </Form>
      </div>
    </Modal>
  );
}
