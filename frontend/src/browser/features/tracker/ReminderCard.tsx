// SPDX-License-Identifier: Apache-2.0
/** Reminder card: state tag, occurrence status, linked entities and row actions. */
import { CheckOutlined, DeleteOutlined, EditOutlined, RedoOutlined } from "@ant-design/icons";
import { Button, Card, Tag } from "antd";
import { useI18n } from "../../../i18n/i18nContext";
import type { ReminderRow } from "./reminderRepository";
import type { JobOption, ResumeOption, TrackRow } from "./repository";
import {
  REMINDER_STATE_COLORS,
  jobOptionLabel,
  occurrenceLabel,
  reminderKindLabel,
  reminderStateLabel,
  resumeOptionLabel,
  trackOptionLabel,
} from "./trackerCopy";
import { formatUtcStampLocal, reminderDisplayState } from "./trackerUtils";

interface Props {
  reminder: ReminderRow;
  now: Date;
  track?: TrackRow;
  job?: JobOption;
  resume?: ResumeOption;
  busy: boolean;
  onEdit: (reminder: ReminderRow) => void;
  onDelete: (reminder: ReminderRow) => void;
  onComplete: (reminder: ReminderRow) => void;
  onReopen: (reminder: ReminderRow) => void;
}

export default function ReminderCard({
  reminder,
  now,
  track,
  job,
  resume,
  busy,
  onEdit,
  onDelete,
  onComplete,
  onReopen,
}: Props) {
  const { t, locale } = useI18n();
  const title = reminder.title.trim() || t("browserTracker.value.notSet");
  const state = reminderDisplayState(reminder.status, reminder.remind_at, now);
  const stateText = reminderStateLabel(t, state);
  const dueText =
    formatUtcStampLocal(reminder.remind_at, locale) || t("browserTracker.value.notSet");
  const isCompleted = reminder.status === "archived";
  const linked: { key: string; label: string; value: string }[] = [];
  if (reminder.track_id !== null) {
    linked.push({
      key: "track",
      label: t("browserTracker.reminder.track"),
      value: track
        ? trackOptionLabel(t, track)
        : t("browserTracker.option.trackFallback", { id: reminder.track_id }),
    });
  }
  if (reminder.job_id !== null) {
    linked.push({
      key: "job",
      label: t("browserTracker.reminder.job"),
      value: job
        ? jobOptionLabel(t, job)
        : t("browserTracker.option.jobFallback", { id: reminder.job_id }),
    });
  }
  if (reminder.resume_id !== null) {
    linked.push({
      key: "resume",
      label: t("browserTracker.reminder.resume"),
      value: resume
        ? resumeOptionLabel(t, resume)
        : t("browserTracker.option.resumeFallback", { id: reminder.resume_id }),
    });
  }

  return (
    <Card
      className="bp-tracker-card bp-tracker-reminder-card"
      data-state={state}
      role="listitem"
      data-testid={`reminder-card-${reminder.id}`}
      aria-labelledby={`reminder-card-title-${reminder.id}`}
      styles={{ body: { padding: 0 } }}
    >
      <header className="bp-tracker-card-head">
        <div className="bp-tracker-card-heading">
          <h3 className="bp-tracker-card-title" id={`reminder-card-title-${reminder.id}`}>
            {title}
          </h3>
          <p className="bp-tracker-card-role">{reminderKindLabel(t, reminder.kind)}</p>
        </div>
        <Tag
          color={REMINDER_STATE_COLORS[state]}
          aria-label={t("browserTracker.reminder.stateAria", { state: stateText })}
          data-testid={`reminder-state-${reminder.id}`}
        >
          {stateText}
        </Tag>
      </header>

      <dl className="bp-tracker-card-meta">
        <div className="bp-tracker-field">
          <dt className="bp-tracker-field-label">{t("browserTracker.reminder.due")}</dt>
          <dd className="bp-tracker-field-value">{dueText}</dd>
        </div>
        <div className="bp-tracker-field">
          <dt className="bp-tracker-field-label">{t("browserTracker.reminder.occurrenceLabel")}</dt>
          <dd className="bp-tracker-field-value" data-testid={`reminder-occurrence-${reminder.id}`}>
            {occurrenceLabel(t, reminder.occurrence_status)}
          </dd>
        </div>
        {linked.map((item) => (
          <div className="bp-tracker-field" key={item.key}>
            <dt className="bp-tracker-field-label">{item.label}</dt>
            <dd className="bp-tracker-field-value">{item.value}</dd>
          </div>
        ))}
        {reminder.note.trim() ? (
          <div className="bp-tracker-field bp-tracker-field--wide">
            <dt className="bp-tracker-field-label">{t("browserTracker.reminder.note")}</dt>
            <dd className="bp-tracker-field-value bp-tracker-pre-wrap">{reminder.note.trim()}</dd>
          </div>
        ) : null}
      </dl>

      <div className="bp-tracker-card-actions">
        <div className="bp-tracker-card-buttons">
          {isCompleted ? (
            <Button
              className="bp-touch-target"
              icon={<RedoOutlined />}
              loading={busy}
              onClick={() => onReopen(reminder)}
              aria-label={t("browserTracker.reminder.reopenAria", { title })}
              data-testid={`reminder-reopen-${reminder.id}`}
            >
              {t("browserTracker.action.reopen")}
            </Button>
          ) : (
            <Button
              className="bp-touch-target"
              type="primary"
              icon={<CheckOutlined />}
              loading={busy}
              onClick={() => onComplete(reminder)}
              aria-label={t("browserTracker.reminder.completeAria", { title })}
              data-testid={`reminder-complete-${reminder.id}`}
            >
              {t("browserTracker.action.complete")}
            </Button>
          )}
          <Button
            className="bp-touch-target"
            icon={<EditOutlined />}
            onClick={() => onEdit(reminder)}
            aria-label={t("browserTracker.reminder.editAria", { title })}
            data-testid={`reminder-edit-${reminder.id}`}
          >
            {t("browserTracker.action.edit")}
          </Button>
          <Button
            className="bp-touch-target"
            danger
            icon={<DeleteOutlined />}
            onClick={() => onDelete(reminder)}
            aria-label={t("browserTracker.reminder.deleteAria", { title })}
            data-testid={`reminder-delete-${reminder.id}`}
          >
            {t("browserTracker.action.delete")}
          </Button>
        </div>
      </div>
    </Card>
  );
}
