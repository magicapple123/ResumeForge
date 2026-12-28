// SPDX-License-Identifier: Apache-2.0
/** Read-only job preview: footer is null and closing is always lossless. */
import { Alert, Descriptions, Modal, Space, Tag, Typography } from "antd";
import { useI18n } from "../../../i18n/i18nContext";
import { formatDateTime } from "../../ui/format";
import {
  isHttpUrl,
  jobRecognitionLabel,
  jobStatusColor,
  jobStatusLabel,
  jobTypeLabel,
} from "./jobFields";
import type { JobRecord } from "./repository";

export default function JobDetailModal({
  job,
  onClose,
}: {
  job: JobRecord | null;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const none = t("browserJobs.detail.none");
  const textOrNone = (value: string) => value || none;
  const favoriteTime = job?.favorited_at ? formatDateTime(job.favorited_at, locale) : "";
  const favoriteValue = job?.favorited_at
    ? `${favoriteTime}${job.favorited_at_estimated ? ` · ${t("browserJobs.detail.favoriteTimeUnknown")}` : ""}`
    : none;
  const metaItems = job
    ? [
        {
          key: "status",
          label: t("browserJobs.detail.status"),
          children: <Tag color={jobStatusColor(job.status)}>{jobStatusLabel(job.status, t)}</Tag>,
        },
        {
          key: "jobType",
          label: t("browserJobs.detail.jobType"),
          children: job.job_type ? jobTypeLabel(job.job_type, t) : none,
        },
        {
          key: "company",
          label: t("browserJobs.detail.company"),
          children: textOrNone(job.company),
        },
        {
          key: "location",
          label: t("browserJobs.detail.location"),
          children: textOrNone(job.location),
        },
        {
          key: "salary",
          label: t("browserJobs.detail.salary"),
          children: textOrNone(job.salary),
        },
        {
          key: "originSource",
          label: t("browserJobs.detail.originSource"),
          children: textOrNone(job.origin_source),
        },
        {
          key: "recognitionSource",
          label: t("browserJobs.detail.recognitionSource"),
          children: textOrNone(jobRecognitionLabel(job.recognition_source, t)),
        },
        {
          key: "sourceUrl",
          label: t("browserJobs.detail.sourceUrl"),
          children: job.source_url ? (
            isHttpUrl(job.source_url) ? (
              <Typography.Link
                className="jobs-detail-link"
                href={job.source_url}
                target="_blank"
                rel="noopener noreferrer"
              >
                {job.source_url}
              </Typography.Link>
            ) : (
              <span className="jobs-detail-link">{job.source_url}</span>
            )
          ) : (
            none
          ),
        },
        {
          key: "postedAt",
          label: t("browserJobs.detail.postedAt"),
          children: textOrNone(job.posted_at),
        },
        {
          key: "createdAt",
          label: t("browserJobs.detail.createdAt"),
          children: textOrNone(formatDateTime(job.created_at, locale)),
        },
        {
          key: "updatedAt",
          label: t("browserJobs.detail.updatedAt"),
          children: textOrNone(formatDateTime(job.updated_at, locale)),
        },
        {
          key: "favoritedAt",
          label: t("browserJobs.detail.favoritedAt"),
          children: favoriteValue,
        },
        ...(job.deleted_at
          ? [
              {
                key: "deletedAt",
                label: t("browserJobs.detail.deletedAt"),
                children: formatDateTime(job.deleted_at, locale),
              },
            ]
          : []),
        {
          key: "keywords",
          label: t("browserJobs.detail.keywords"),
          children:
            job.keywords.length > 0 ? (
              <Space wrap size={[4, 4]}>
                {job.keywords.map((keyword, index) => (
                  <Tag key={`${keyword.name}-${index}`}>{keyword.name}</Tag>
                ))}
              </Space>
            ) : (
              none
            ),
        },
        {
          key: "noteImages",
          label: t("browserJobs.detail.noteImages"),
          children:
            job.note_images.length > 0
              ? t("browserJobs.detail.noteImagesValue", { count: job.note_images.length })
              : none,
        },
      ]
    : [];
  const textSections = job
    ? [
        {
          key: "description",
          label: t("browserJobs.detail.description"),
          value: job.description,
        },
        {
          key: "requirements",
          label: t("browserJobs.detail.requirements"),
          value: job.requirements,
        },
        {
          key: "additionalInfo",
          label: t("browserJobs.detail.additionalInfo"),
          value: job.additional_info,
        },
        {
          key: "note",
          label: t("browserJobs.detail.note"),
          value: job.note,
        },
      ]
    : [];
  return (
    <Modal
      open={job !== null}
      onCancel={onClose}
      title={job?.title || t("browserJobs.detail.title")}
      footer={null}
      width="min(720px, calc(100vw - 24px))"
      styles={{ body: { maxHeight: "72vh", overflowY: "auto" } }}
    >
      {job ? (
        <div className="jobs-detail" data-testid="job-detail-modal">
          {job.queue_only ? (
            <Alert
              type="info"
              showIcon
              title={t("browserJobs.detail.queueOnly")}
              description={t("browserJobs.detail.queueOnlyHint")}
              data-testid="job-detail-queue-only"
            />
          ) : null}
          <Descriptions size="small" column={1} items={metaItems} />
          {textSections.map((section) => (
            <section key={section.key}>
              <h3 className="jobs-detail-section-title">{section.label}</h3>
              <p
                className={
                  section.value ? "jobs-detail-text" : "jobs-detail-text jobs-detail-empty"
                }
              >
                {section.value || none}
              </p>
            </section>
          ))}
        </div>
      ) : null}
    </Modal>
  );
}
