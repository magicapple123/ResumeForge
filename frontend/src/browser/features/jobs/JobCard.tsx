// SPDX-License-Identifier: Apache-2.0
import { Button, Tag } from "antd";
import {
  DeleteOutlined,
  EditOutlined,
  EyeOutlined,
  RobotOutlined,
  StarFilled,
  StarOutlined,
  ThunderboltOutlined,
  UndoOutlined,
} from "@ant-design/icons";
import { useI18n } from "../../../i18n/i18nContext";
import { formatDateTime } from "../../ui/format";
import {
  jobExcerpt,
  jobRecognitionLabel,
  jobStatusColor,
  jobStatusLabel,
  jobTypeLabel,
} from "./jobFields";
import type { JobRecord, JobView } from "./repository";

interface JobCardProps {
  job: JobRecord;
  view: JobView;
  busy: boolean;
  onOpen: (job: JobRecord) => void;
  onEdit: (job: JobRecord) => void;
  onDelete: (job: JobRecord) => void;
  onRestore: (job: JobRecord) => void;
  onToggleFavorite: (job: JobRecord) => void;
  onAiAnalyze: (job: JobRecord) => void;
  onAiMatch: (job: JobRecord) => void;
}

export default function JobCard({
  job,
  view,
  busy,
  onOpen,
  onEdit,
  onDelete,
  onRestore,
  onToggleFavorite,
  onAiAnalyze,
  onAiMatch,
}: JobCardProps) {
  const { t, locale } = useI18n();
  const active = view === "active";
  const excerpt = jobExcerpt(job);
  const updatedAt = formatDateTime(job.updated_at, locale);
  const deletedAt = formatDateTime(job.deleted_at, locale);
  const favoriteAria = job.favorite
    ? t("browserJobs.action.unfavoriteAria", { title: job.title })
    : t("browserJobs.action.favoriteAria", { title: job.title });
  return (
    <article
      className="bp-card jobs-card"
      data-testid={`job-card-${job.id}`}
      aria-label={job.title}
    >
      <div className="jobs-card-head">
        <h3 className="jobs-card-title">{job.title}</h3>
        {active ? (
          <Button
            type="text"
            icon={job.favorite ? <StarFilled /> : <StarOutlined />}
            className="bp-touch-target jobs-favorite-button"
            disabled={busy || undefined}
            aria-pressed={job.favorite}
            aria-label={favoriteAria}
            data-testid={`job-favorite-${job.id}`}
            onClick={() => onToggleFavorite(job)}
          >
            {job.favorite ? t("browserJobs.action.unfavorite") : t("browserJobs.action.favorite")}
          </Button>
        ) : null}
      </div>
      <div className="jobs-card-tags">
        <Tag color={jobStatusColor(job.status)}>{jobStatusLabel(job.status, t)}</Tag>
        {job.job_type ? <Tag>{jobTypeLabel(job.job_type, t)}</Tag> : null}
        {job.queue_only ? <Tag color="purple">{t("browserJobs.card.queueOnly")}</Tag> : null}
        {job.origin_source ? (
          <Tag>{t("browserJobs.card.source", { source: job.origin_source })}</Tag>
        ) : null}
      </div>
      <div className="jobs-card-meta">
        {job.company ? <span>{job.company}</span> : null}
        {job.location ? <span>{job.location}</span> : null}
        {job.salary ? <span>{job.salary}</span> : null}
        {job.recognition_source ? (
          <span>
            {t("browserJobs.card.recognition", {
              source: jobRecognitionLabel(job.recognition_source, t),
            })}
          </span>
        ) : null}
        {!active && deletedAt ? (
          <span>{t("browserJobs.card.deletedAt", { time: deletedAt })}</span>
        ) : null}
        {updatedAt ? <span>{t("browserJobs.card.updatedAt", { time: updatedAt })}</span> : null}
      </div>
      <p className={excerpt ? "jobs-card-excerpt" : "jobs-card-excerpt jobs-card-excerpt-empty"}>
        {excerpt || t("browserJobs.card.noDescription")}
      </p>
      <div className="jobs-card-actions">
        <Button
          icon={<EyeOutlined />}
          className="bp-touch-target"
          disabled={busy || undefined}
          aria-label={t("browserJobs.action.openAria", { title: job.title })}
          data-testid={`job-open-${job.id}`}
          onClick={() => onOpen(job)}
        >
          {t("browserJobs.action.open")}
        </Button>
        {active ? (
          <>
            <Button
              icon={<EditOutlined />}
              className="bp-touch-target"
              disabled={busy || undefined}
              aria-label={t("browserJobs.action.editAria", { title: job.title })}
              data-testid={`job-edit-${job.id}`}
              onClick={() => onEdit(job)}
            >
              {t("browserJobs.action.edit")}
            </Button>
            <Button
              icon={<RobotOutlined />}
              className="bp-touch-target"
              disabled={busy || undefined}
              aria-label={t("browserJobs.action.aiAnalyzeAria", { title: job.title })}
              data-testid={`job-ai-analyze-${job.id}`}
              onClick={() => onAiAnalyze(job)}
            >
              {t("browserJobs.action.aiAnalyze")}
            </Button>
            <Button
              icon={<ThunderboltOutlined />}
              className="bp-touch-target"
              disabled={busy || undefined}
              aria-label={t("browserJobs.action.aiMatchAria", { title: job.title })}
              data-testid={`job-ai-match-${job.id}`}
              onClick={() => onAiMatch(job)}
            >
              {t("browserJobs.action.aiMatch")}
            </Button>
            <Button
              danger
              icon={<DeleteOutlined />}
              className="bp-touch-target"
              disabled={busy || undefined}
              aria-label={t("browserJobs.action.deleteAria", { title: job.title })}
              data-testid={`job-delete-${job.id}`}
              onClick={() => onDelete(job)}
            >
              {t("browserJobs.action.delete")}
            </Button>
          </>
        ) : (
          <Button
            type="primary"
            icon={<UndoOutlined />}
            className="bp-touch-target"
            disabled={busy || undefined}
            aria-label={t("browserJobs.action.restoreAria", { title: job.title })}
            data-testid={`job-restore-${job.id}`}
            onClick={() => onRestore(job)}
          >
            {t("browserJobs.action.restore")}
          </Button>
        )}
      </div>
    </article>
  );
}
