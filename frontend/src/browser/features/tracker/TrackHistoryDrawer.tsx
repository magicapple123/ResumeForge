// SPDX-License-Identifier: Apache-2.0
/** Read-only detail/history drawer: record fields, event timeline and linked reminders. */
import { CloseOutlined, LinkOutlined } from "@ant-design/icons";
import { Drawer, Tag } from "antd";
import type { ReactNode } from "react";
import EmptyState from "../../../components/common/EmptyState";
import ErrorState from "../../../components/common/ErrorState";
import LoadingBlock from "../../../components/common/LoadingBlock";
import { useI18n } from "../../../i18n/i18nContext";
import { errorText } from "../../ui/errorText";
import type { ReminderRow } from "./reminderRepository";
import type { JobOption, ResumeOption, TrackEventRow, TrackRow } from "./repository";
import {
  REMINDER_STATE_COLORS,
  channelLabel,
  eventSourceLabel,
  jobOptionLabel,
  reminderStateLabel,
  trackStatusColor,
  trackStatusLabel,
} from "./trackerCopy";
import {
  formatUtcStampLocal,
  isDateOverdue,
  isSafeHttpUrl,
  reminderDisplayState,
} from "./trackerUtils";

interface Props {
  open: boolean;
  track: TrackRow | null;
  jobsById: ReadonlyMap<number, JobOption>;
  resumesById: ReadonlyMap<number, ResumeOption>;
  events: TrackEventRow[] | null;
  linkedReminders: ReminderRow[];
  loading: boolean;
  error: unknown;
  now: Date;
  onRetry: () => void;
  onClose: () => void;
}

function DetailField({
  label,
  wide,
  children,
}: {
  label: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={`bp-tracker-field${wide ? " bp-tracker-field--wide" : ""}`}>
      <dt className="bp-tracker-field-label">{label}</dt>
      <dd className="bp-tracker-field-value">{children}</dd>
    </div>
  );
}

export default function TrackHistoryDrawer({
  open,
  track,
  jobsById,
  resumesById,
  events,
  linkedReminders,
  loading,
  error,
  now,
  onRetry,
  onClose,
}: Props) {
  const { t, locale } = useI18n();
  if (!track) {
    return (
      <Drawer
        open={false}
        title={t("browserTracker.history.title")}
        size="large"
        onClose={onClose}
        footer={null}
      />
    );
  }
  const company = track.company.trim() || t("browserTracker.fallback.company");
  const title = track.title.trim() || t("browserTracker.fallback.title");
  const job = track.job_id !== null ? jobsById.get(track.job_id) : undefined;
  const resume = track.resume_id !== null ? resumesById.get(track.resume_id) : undefined;
  const jobText =
    track.job_id === null
      ? ""
      : job
        ? jobOptionLabel(t, job)
        : t("browserTracker.option.jobFallback", { id: track.job_id });
  const resumeText = (() => {
    if (track.resume_id !== null) {
      const liveTitle = resume?.title?.trim();
      if (liveTitle) return liveTitle;
      if (track.resume_title.trim()) {
        return `${track.resume_title.trim()}${t("browserTracker.option.deletedSuffix")}`;
      }
      return t("browserTracker.option.resumeFallback", { id: track.resume_id });
    }
    if (track.resume_title.trim()) {
      return t("browserTracker.track.resumeHistorical", { title: track.resume_title.trim() });
    }
    return t("browserTracker.value.notSet");
  })();
  const link = track.link.trim();
  const linkSafe = isSafeHttpUrl(link);
  const nextDate = track.next_action_date.trim();
  const nextOverdue = nextDate !== "" && isDateOverdue(nextDate, now);

  return (
    <Drawer
      open={open}
      title={t("browserTracker.history.title")}
      size="large"
      onClose={onClose}
      closeIcon={<CloseOutlined data-testid="track-history-close" />}
      footer={null}
    >
      <div className="bp-tracker-history" data-testid="track-history-drawer">
        <header className="bp-tracker-history-head">
          <div className="bp-tracker-card-heading">
            <h3 className="bp-tracker-card-title">{company}</h3>
            <p className="bp-tracker-card-role">{title}</p>
          </div>
          <Tag color={trackStatusColor(track.status)}>{trackStatusLabel(t, track.status)}</Tag>
        </header>

        <section className="bp-tracker-drawer-section">
          <h3 className="bp-tracker-section-title">{t("browserTracker.history.detailsTitle")}</h3>
          <dl className="bp-tracker-detail-grid">
            <DetailField label={t("browserTracker.track.stageNote")}>
              {track.stage_note.trim() || t("browserTracker.value.notSet")}
            </DetailField>
            <DetailField label={t("browserTracker.track.appliedAt")}>
              {track.applied_at.trim() || t("browserTracker.value.notSet")}
            </DetailField>
            <DetailField label={t("browserTracker.trackForm.field.statusDate")}>
              {track.status_date.trim() || t("browserTracker.value.notSet")}
            </DetailField>
            <DetailField label={t("browserTracker.track.channel")}>
              {channelLabel(t, track.channel)}
            </DetailField>
            <DetailField label={t("browserTracker.track.nextAction")}>
              {track.next_action.trim() || t("browserTracker.value.notSet")}
            </DetailField>
            <DetailField label={t("browserTracker.track.nextActionDate")}>
              {nextDate || t("browserTracker.value.notSet")}
              {nextOverdue ? (
                <Tag color="red" className="bp-tracker-inline-tag">
                  {t("browserTracker.track.overdueDate")}
                </Tag>
              ) : null}
            </DetailField>
            {track.job_id !== null ? (
              <DetailField label={t("browserTracker.track.job")}>{jobText}</DetailField>
            ) : null}
            <DetailField label={t("browserTracker.track.resume")}>{resumeText}</DetailField>
            <DetailField label={t("browserTracker.track.link")} wide>
              {!link ? (
                t("browserTracker.value.notSet")
              ) : linkSafe ? (
                <a
                  className="bp-tracker-link"
                  href={link}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={t("browserTracker.track.linkAria", { company, title })}
                  data-testid={`track-history-link-${track.id}`}
                >
                  <LinkOutlined aria-hidden="true" />
                  <span>{link}</span>
                </a>
              ) : (
                <span className="bp-tracker-link bp-tracker-link--plain">{link}</span>
              )}
            </DetailField>
            {track.note.trim() ? (
              <DetailField label={t("browserTracker.trackForm.field.note")} wide>
                <span className="bp-tracker-pre-wrap">{track.note.trim()}</span>
              </DetailField>
            ) : null}
            {track.evidence.trim() ? (
              <DetailField label={t("browserTracker.history.evidence")} wide>
                <span className="bp-tracker-pre-wrap">{track.evidence.trim()}</span>
              </DetailField>
            ) : null}
          </dl>
        </section>

        <section className="bp-tracker-drawer-section" aria-live="polite">
          <h3 className="bp-tracker-section-title">
            {t("browserTracker.history.title")}
            {!loading && !error && events ? (
              <span className="bp-tracker-section-meta">
                <span>{t("browserTracker.history.count", { count: events.length })}</span>
                <span>{t("browserTracker.history.orderHint")}</span>
              </span>
            ) : null}
          </h3>
          {loading ? (
            <LoadingBlock tip={t("browserTracker.history.loading")} minHeight={120} />
          ) : error ? (
            <div data-testid="track-history-error">
              <ErrorState
                description={
                  <>
                    <span>{t("browserTracker.error.history")}</span>
                    <br />
                    <span>{errorText(t, error)}</span>
                  </>
                }
                onRetry={onRetry}
                retryLabel={t("browserCommon.common.retry")}
              />
            </div>
          ) : !events || events.length === 0 ? (
            <EmptyState inline description={t("browserTracker.history.empty")} />
          ) : (
            <ol className="bp-tracker-timeline">
              {events.map((event) => {
                const fromLabel = event.from_status
                  ? trackStatusLabel(t, event.from_status)
                  : t("browserTracker.history.initial");
                const toLabel = trackStatusLabel(t, event.to_status);
                return (
                  <li key={event.id} className="bp-tracker-timeline-item">
                    <div className="bp-tracker-timeline-head">
                      <span className="bp-tracker-timeline-change">
                        <span>{fromLabel}</span>
                        <span className="bp-tracker-timeline-arrow" aria-hidden="true">
                          {"\u2192"}
                        </span>
                        <span>{toLabel}</span>
                      </span>
                      <Tag color={event.user_confirmed ? "green" : "default"}>
                        {event.user_confirmed
                          ? t("browserTracker.history.confirmed")
                          : t("browserTracker.history.unconfirmed")}
                      </Tag>
                    </div>
                    <div className="bp-tracker-timeline-meta">
                      <span className="bp-tracker-inline-field">
                        <span className="bp-tracker-field-label">
                          {t("browserTracker.history.eventAt")}
                        </span>
                        <span>
                          {formatUtcStampLocal(event.event_at, locale) ||
                            t("browserTracker.value.notSet")}
                        </span>
                      </span>
                      <span className="bp-tracker-inline-field">
                        <span className="bp-tracker-field-label">
                          {t("browserTracker.history.statusDate")}
                        </span>
                        <span>{event.status_date.trim() || t("browserTracker.value.notSet")}</span>
                      </span>
                      <span className="bp-tracker-inline-field">
                        <span className="bp-tracker-field-label">
                          {t("browserTracker.history.source")}
                        </span>
                        <span>{eventSourceLabel(t, event.source)}</span>
                      </span>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        <section className="bp-tracker-drawer-section">
          <h3 className="bp-tracker-section-title">{t("browserTracker.history.remindersTitle")}</h3>
          <p className="bp-muted bp-tracker-section-note">
            {t("browserTracker.history.remindersNote")}
          </p>
          {loading || error ? null : linkedReminders.length === 0 ? (
            <EmptyState inline description={t("browserTracker.history.remindersEmpty")} />
          ) : (
            <ul className="bp-tracker-linked-reminders">
              {linkedReminders.map((reminder) => {
                const state = reminderDisplayState(reminder.status, reminder.remind_at, now);
                return (
                  <li key={reminder.id} className="bp-tracker-linked-reminder">
                    <span className="bp-tracker-linked-title">
                      {reminder.title.trim() || t("browserTracker.value.notSet")}
                    </span>
                    <span className="bp-muted">
                      {formatUtcStampLocal(reminder.remind_at, locale) ||
                        t("browserTracker.value.notSet")}
                    </span>
                    <Tag color={REMINDER_STATE_COLORS[state]}>{reminderStateLabel(t, state)}</Tag>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </Drawer>
  );
}
