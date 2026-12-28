// SPDX-License-Identifier: Apache-2.0
/** Application card: shows the required fields, quick status change and row actions. */
import { DeleteOutlined, EditOutlined, HistoryOutlined, LinkOutlined } from "@ant-design/icons";
import { Button, Card, Select, Tag, Tooltip } from "antd";
import { useI18n } from "../../../i18n/i18nContext";
import { TRACK_STATUSES, type TrackStatus } from "../../../types/tracker";
import type { JobOption, ResumeOption, TrackRow } from "./repository";
import {
  TRACK_STATUS_LABEL_KEYS,
  channelLabel,
  jobOptionLabel,
  trackStatusColor,
  trackStatusLabel,
} from "./trackerCopy";
import { formatUtcStampLocal, isDateOverdue, isSafeHttpUrl } from "./trackerUtils";

interface Props {
  track: TrackRow;
  now: Date;
  job?: JobOption;
  resume?: ResumeOption;
  statusBusy: boolean;
  onEdit: (track: TrackRow) => void;
  onDelete: (track: TrackRow) => void;
  onHistory: (track: TrackRow) => void;
  onQuickStatus: (track: TrackRow, next: TrackStatus) => void;
}

export default function TrackCard({
  track,
  now,
  job,
  resume,
  statusBusy,
  onEdit,
  onDelete,
  onHistory,
  onQuickStatus,
}: Props) {
  const { t, locale } = useI18n();
  const company = track.company.trim() || t("browserTracker.fallback.company");
  const title = track.title.trim() || t("browserTracker.fallback.title");
  const statusOptions = TRACK_STATUSES.map((status) => ({
    value: status,
    label: t(TRACK_STATUS_LABEL_KEYS[status]),
  }));
  const appliedDate = track.applied_at.trim();
  const nextAction = track.next_action.trim();
  const nextDate = track.next_action_date.trim();
  const nextDateOverdue = nextDate !== "" && isDateOverdue(nextDate, now);
  const link = track.link.trim();
  const linkSafe = isSafeHttpUrl(link);
  const updatedText = formatUtcStampLocal(track.updated_at, locale);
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
  const jobText =
    track.job_id === null
      ? ""
      : job
        ? jobOptionLabel(t, job)
        : t("browserTracker.option.jobFallback", { id: track.job_id });

  return (
    <Card
      className="bp-tracker-card"
      data-status={track.status}
      role="listitem"
      data-testid={`track-card-${track.id}`}
      aria-labelledby={`track-card-title-${track.id}`}
      styles={{ body: { padding: 0 } }}
    >
      <header className="bp-tracker-card-head">
        <div className="bp-tracker-card-heading">
          <h3 className="bp-tracker-card-title" id={`track-card-title-${track.id}`}>
            {company}
          </h3>
          <p className="bp-tracker-card-role">{title}</p>
          <p className="bp-tracker-card-updated">
            {t("browserTracker.track.updatedAt", {
              date: updatedText || t("browserTracker.value.notSet"),
            })}
          </p>
        </div>
        <Tag color={trackStatusColor(track.status)}>{trackStatusLabel(t, track.status)}</Tag>
      </header>

      <dl className="bp-tracker-card-meta">
        <div className="bp-tracker-field">
          <dt className="bp-tracker-field-label">{t("browserTracker.track.stageNote")}</dt>
          <dd className="bp-tracker-field-value">
            {track.stage_note.trim() || t("browserTracker.value.notSet")}
          </dd>
        </div>
        <div className="bp-tracker-field">
          <dt className="bp-tracker-field-label">{t("browserTracker.track.appliedAt")}</dt>
          <dd className="bp-tracker-field-value">
            {appliedDate || t("browserTracker.value.notSet")}
          </dd>
        </div>
        <div className="bp-tracker-field">
          <dt className="bp-tracker-field-label">{t("browserTracker.track.nextAction")}</dt>
          <dd className="bp-tracker-field-value">
            {nextAction || t("browserTracker.value.notSet")}
          </dd>
        </div>
        <div className="bp-tracker-field">
          <dt className="bp-tracker-field-label">{t("browserTracker.track.nextActionDate")}</dt>
          <dd className="bp-tracker-field-value">
            {nextDate || t("browserTracker.value.notSet")}
            {nextDateOverdue ? (
              <Tag color="red" className="bp-tracker-inline-tag">
                {t("browserTracker.track.overdueDate")}
              </Tag>
            ) : null}
          </dd>
        </div>
        <div className="bp-tracker-field">
          <dt className="bp-tracker-field-label">{t("browserTracker.track.resume")}</dt>
          <dd className="bp-tracker-field-value">{resumeText}</dd>
        </div>
        <div className="bp-tracker-field">
          <dt className="bp-tracker-field-label">{t("browserTracker.track.channel")}</dt>
          <dd className="bp-tracker-field-value">{channelLabel(t, track.channel)}</dd>
        </div>
        {track.job_id !== null ? (
          <div className="bp-tracker-field">
            <dt className="bp-tracker-field-label">{t("browserTracker.track.job")}</dt>
            <dd className="bp-tracker-field-value">{jobText}</dd>
          </div>
        ) : null}
        <div className="bp-tracker-field bp-tracker-field--wide">
          <dt className="bp-tracker-field-label">{t("browserTracker.track.link")}</dt>
          <dd className="bp-tracker-field-value">
            {!link ? (
              t("browserTracker.value.notSet")
            ) : linkSafe ? (
              <a
                className="bp-tracker-link"
                href={link}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={t("browserTracker.track.linkAria", { company, title })}
                data-testid={`track-link-${track.id}`}
              >
                <LinkOutlined aria-hidden="true" />
                <span>{link}</span>
              </a>
            ) : (
              <span className="bp-tracker-link bp-tracker-link--plain">{link}</span>
            )}
          </dd>
        </div>
      </dl>

      <div className="bp-tracker-card-actions">
        <div className="bp-tracker-quick">
          <span className="bp-tracker-quick-label">
            {t("browserTracker.track.quickStatusLabel")}
          </span>
          <Tooltip title={t("browserTracker.track.quickStatusHint")}>
            <Select
              className="bp-tracker-status-select"
              value={track.status}
              options={statusOptions}
              loading={statusBusy}
              disabled={statusBusy || undefined}
              aria-label={t("browserTracker.track.quickStatusAria", { company, title })}
              onChange={(value) => onQuickStatus(track, value as TrackStatus)}
              popupMatchSelectWidth={false}
              data-testid={`track-status-quick-${track.id}`}
            />
          </Tooltip>
        </div>
        <div className="bp-tracker-card-buttons">
          <Button
            className="bp-touch-target"
            icon={<HistoryOutlined />}
            onClick={() => onHistory(track)}
            aria-label={t("browserTracker.track.historyAria", { company, title })}
            data-testid={`track-history-${track.id}`}
          >
            {t("browserTracker.action.viewHistory")}
          </Button>
          <Button
            className="bp-touch-target"
            icon={<EditOutlined />}
            onClick={() => onEdit(track)}
            aria-label={t("browserTracker.track.editAria", { company, title })}
            data-testid={`track-edit-${track.id}`}
          >
            {t("browserTracker.action.edit")}
          </Button>
          <Button
            className="bp-touch-target"
            danger
            icon={<DeleteOutlined />}
            onClick={() => onDelete(track)}
            aria-label={t("browserTracker.track.deleteAria", { company, title })}
            data-testid={`track-delete-${track.id}`}
          >
            {t("browserTracker.action.delete")}
          </Button>
        </div>
      </div>
    </Card>
  );
}
