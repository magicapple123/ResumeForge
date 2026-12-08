// SPDX-License-Identifier: Apache-2.0
/**
 * Progress confirmation. Both checkboxes start UNCHECKED: recognition is a
 * suggestion, and nothing is written until the user ticks a target and applies.
 */
import { Alert, Button, Checkbox, DatePicker, Input } from "antd";
import type { Dayjs } from "dayjs";
import { useState } from "react";
import MailModal from "./MailModal";
import { useLocale } from "../../i18n/i18nContext";
import { t } from "../../i18n";
import type { MailMessageDetail, MailRecognitionConfirmIn, MailReminderDraft } from "./types";

interface Props {
  detail: MailMessageDetail;
  submitting: boolean;
  error: string;
  onClose: () => void;
  onSubmit: (payload: MailRecognitionConfirmIn) => void;
}

function reminderKind(category: MailMessageDetail["category"]): string {
  if (category === "interview") return "interview";
  if (category === "assessment") return "assessment_deadline";
  if (category === "rejection" || category === "offer") return "hr_reply";
  return "other";
}

export default function MailRecognitionConfirmModal({
  detail,
  submitting,
  error,
  onClose,
  onSubmit,
}: Props) {
  useLocale();
  const [applyTrack, setApplyTrack] = useState(false);
  const [createReminder, setCreateReminder] = useState(false);
  const [note, setNote] = useState("");
  const [remindAt, setRemindAt] = useState<Dayjs | null>(null);
  const [localError, setLocalError] = useState("");

  const { context, recognition } = detail;
  const job = context.job;
  const track = context.track;
  const selectedCount = Number(applyTrack) + Number(createReminder);
  // The backend can create a progress record from the mail itself (company/title come
  // from the linked job or the recognition record), so a missing track must not block
  // the user; only a missing stage suggestion or missing company/title can.
  const canApplyTrack = Boolean(recognition.suggested_status || track);

  const submit = () => {
    if (createReminder && !remindAt) {
      setLocalError(t("mail.recognition.reminderTimeRequired"));
      return;
    }
    setLocalError("");
    const reminder: MailReminderDraft | null = createReminder
      ? {
          title: detail.subject || t("mail.context.reminders"),
          remind_at: remindAt ? remindAt.toISOString() : null,
          kind: reminderKind(detail.category),
          note,
        }
      : null;
    onSubmit({
      apply_track: applyTrack && canApplyTrack,
      create_reminder: createReminder,
      track_id: track?.id ?? null,
      job_id: job?.id ?? null,
      note,
      reminder,
    });
  };

  return (
    <MailModal
      width={680}
      closable={!submitting}
      keyboard={!submitting}
      title={t("mail.recognition.title")}
      onCancel={submitting ? undefined : onClose}
      footer={[
        <Button key="apply" type="primary" loading={submitting} onClick={submit}>
          {selectedCount > 0
            ? t("mail.recognition.submit", { count: selectedCount })
            : t("mail.recognition.submitConfirmOnly")}
        </Button>,
      ]}
    >
      <Alert type="info" showIcon title={t("mail.recognition.intro")} />
      {job ? (
        <div className="rf-mail-recognition-job">
          {job.company} · {job.title}
        </div>
      ) : null}
      <div className="rf-mail-recognition-diff">
        <span className="rf-mail-diff-state">
          <span className="rf-mail-context-hint">{t("mail.recognition.from")}</span>
          <strong>{track?.status_label || t("mail.unknown")}</strong>
        </span>
        <span className="rf-mail-diff-arrow" aria-hidden="true">
          →
        </span>
        <span className="rf-mail-diff-state">
          <span className="rf-mail-context-hint">{t("mail.recognition.to")}</span>
          <strong>{recognition.suggested_status_label || t("mail.unknown")}</strong>
        </span>
      </div>
      <div className="rf-mail-recognition-checks">
        <Checkbox
          checked={applyTrack}
          disabled={!canApplyTrack || undefined}
          onChange={(event) => {
            setLocalError("");
            setApplyTrack(event.target.checked);
          }}
        >
          <span className="rf-mail-recognition-check-title">
            {t("mail.recognition.applyTrack")}
          </span>
          <span className="rf-mail-recognition-check-hint">
            {track ? t("mail.recognition.applyTrackHint") : t("mail.recognition.createTrackHint")}
          </span>
        </Checkbox>
        <Checkbox
          checked={createReminder}
          onChange={(event) => {
            setLocalError("");
            setCreateReminder(event.target.checked);
          }}
        >
          <span className="rf-mail-recognition-check-title">
            {t("mail.recognition.createReminder")}
          </span>
        </Checkbox>
        {createReminder ? (
          <div className="rf-mail-recognition-reminder">
            <label className="rf-mail-form-label" htmlFor="rf-mail-remind-at">
              {t("mail.recognition.reminderAt")}
            </label>
            <DatePicker
              id="rf-mail-remind-at"
              showTime
              value={remindAt}
              onChange={(value) => setRemindAt(value)}
            />
          </div>
        ) : null}
      </div>
      <label className="rf-mail-form-label" htmlFor="rf-mail-recognition-note">
        {t("mail.recognition.note")}
      </label>
      <Input.TextArea
        id="rf-mail-recognition-note"
        rows={2}
        value={note}
        maxLength={4000}
        placeholder={t("mail.recognition.notePlaceholder")}
        onChange={(event) => setNote(event.target.value)}
      />
      {selectedCount === 0 ? (
        <p className="rf-mail-context-hint">{t("mail.recognition.nothingSelected")}</p>
      ) : null}
      {localError || error ? <Alert type="error" showIcon title={localError || error} /> : null}
    </MailModal>
  );
}
