// SPDX-License-Identifier: Apache-2.0
/** Jobs table: desktop-style columns, compact row actions and stable row test ids. */
import { Button, Table, Tag, Tooltip } from "antd";
import type { TableColumnsType } from "antd";
import {
  DeleteOutlined,
  EditOutlined,
  RobotOutlined,
  StarFilled,
  StarOutlined,
  ThunderboltOutlined,
  UndoOutlined,
} from "@ant-design/icons";
import type { HTMLAttributes } from "react";
import { useI18n } from "../../../i18n/i18nContext";
import { formatDateTime, parseSqlUtc } from "../../ui/format";
import {
  jobExcerpt,
  jobRecognitionLabel,
  jobStatusColor,
  jobStatusLabel,
  jobTypeLabel,
} from "./jobFields";
import type { JobRecord, JobView } from "./repository";

interface JobTableProps {
  jobs: JobRecord[];
  view: JobView;
  busyId: number | null;
  onOpen: (job: JobRecord) => void;
  onEdit: (job: JobRecord) => void;
  onDelete: (job: JobRecord) => void;
  onRestore: (job: JobRecord) => void;
  onToggleFavorite: (job: JobRecord) => void;
  onAiAnalyze: (job: JobRecord) => void;
  onAiMatch: (job: JobRecord) => void;
}

const EMPTY = "—";

/** Compact date for the narrow Posted column; full date/time stays in the tooltip and Details. */
function compactDate(value: string, locale: string): string {
  const date = parseSqlUtc(value);
  if (Number.isNaN(date.getTime())) return value.trim();
  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/** Long JDs/notes can be up to 200k characters; previews stay short, full text lives in Details. */
function previewText(value: string, max = 400): string {
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

/** Stable row renderer so adding/removing a row test id never remounts the whole tbody. */
function JobRow(props: HTMLAttributes<HTMLTableRowElement>) {
  const rowKey = String((props as { "data-row-key"?: string })["data-row-key"] ?? "");
  return <tr {...props} data-testid={rowKey ? `job-card-${rowKey}` : undefined} />;
}

export default function JobTable({
  jobs,
  view,
  busyId,
  onOpen,
  onEdit,
  onDelete,
  onRestore,
  onToggleFavorite,
  onAiAnalyze,
  onAiMatch,
}: JobTableProps) {
  const { t, locale } = useI18n();
  const active = view === "active";
  const columns: TableColumnsType<JobRecord> = [
    ...(active
      ? [
          {
            title: <span className="jobs-col-nowrap">{t("browserJobs.table.favorite")}</span>,
            key: "favorite",
            width: 72,
            align: "center" as const,
            render: (_: unknown, job: JobRecord) => {
              const favoriteAria = job.favorite
                ? t("browserJobs.action.unfavoriteAria", { title: job.title })
                : t("browserJobs.action.favoriteAria", { title: job.title });
              return (
                <Tooltip
                  title={
                    job.favorite
                      ? t("browserJobs.action.unfavorite")
                      : t("browserJobs.action.favorite")
                  }
                >
                  <Button
                    type="text"
                    size="small"
                    className={`jobs-row-action jobs-favorite-button${job.favorite ? " is-favorite" : ""}`}
                    icon={job.favorite ? <StarFilled /> : <StarOutlined />}
                    aria-label={favoriteAria}
                    aria-pressed={job.favorite}
                    disabled={busyId === job.id || undefined}
                    data-testid={`job-favorite-${job.id}`}
                    onClick={() => onToggleFavorite(job)}
                  />
                </Tooltip>
              );
            },
          },
        ]
      : []),
    {
      title: t("browserJobs.table.job"),
      key: "title",
      width: 236,
      render: (_, job) => {
        const excerpt = previewText(jobExcerpt(job));
        return (
          <div className="jobs-title-cell">
            <div className="jobs-title-line">
              <Button
                type="link"
                className="jobs-title-link"
                title={job.title}
                aria-label={t("browserJobs.action.openAria", { title: job.title })}
                disabled={busyId === job.id || undefined}
                data-testid={`job-open-${job.id}`}
                onClick={() => onOpen(job)}
              >
                {job.title}
              </Button>
              {job.queue_only ? (
                <Tag color="purple" className="jobs-row-tag">
                  {t("browserJobs.card.queueOnly")}
                </Tag>
              ) : null}
            </div>
            {job.origin_source || job.recognition_source ? (
              <div className="jobs-title-meta">
                {job.origin_source ? (
                  <Tag className="jobs-row-tag">
                    {t("browserJobs.card.source", { source: job.origin_source })}
                  </Tag>
                ) : null}
                {job.recognition_source ? (
                  <Tag className="jobs-row-tag">
                    {t("browserJobs.card.recognition", {
                      source: jobRecognitionLabel(job.recognition_source, t),
                    })}
                  </Tag>
                ) : null}
              </div>
            ) : null}
            {excerpt ? (
              <span className="jobs-title-excerpt" title={excerpt}>
                {excerpt}
              </span>
            ) : null}
          </div>
        );
      },
    },
    {
      title: t("browserJobs.table.company"),
      dataIndex: "company",
      key: "company",
      width: 104,
      render: (value: string) =>
        value ? (
          <span className="jobs-cell-ellipsis" title={value}>
            {value}
          </span>
        ) : (
          <span className="jobs-empty-cell">{EMPTY}</span>
        ),
    },
    {
      title: t("browserJobs.table.location"),
      key: "location",
      width: 84,
      render: (_, job) => (
        <div className="jobs-stack-cell">
          <span
            className={job.location ? "jobs-cell-ellipsis" : "jobs-empty-cell"}
            title={job.location || undefined}
          >
            {job.location || EMPTY}
          </span>
          {job.salary ? (
            <span className="jobs-cell-sub jobs-cell-ellipsis" title={job.salary}>
              {job.salary}
            </span>
          ) : null}
        </div>
      ),
    },
    {
      title: t("browserJobs.table.jobType"),
      dataIndex: "job_type",
      key: "job_type",
      width: 104,
      render: (value: string) =>
        value ? (
          <Tag className="jobs-row-tag">{jobTypeLabel(value, t)}</Tag>
        ) : (
          <span className="jobs-empty-cell">{EMPTY}</span>
        ),
    },
    {
      title: t("browserJobs.table.status"),
      dataIndex: "status",
      key: "status",
      width: 84,
      render: (value: string) => (
        <Tag color={jobStatusColor(value)} className="jobs-row-tag">
          {jobStatusLabel(value, t)}
        </Tag>
      ),
    },
    {
      title: t("browserJobs.table.note"),
      dataIndex: "note",
      key: "note",
      width: 156,
      render: (value: string) => {
        const note = previewText((value ?? "").trim());
        return note ? (
          <span className="jobs-note-cell" title={note}>
            {note}
          </span>
        ) : (
          <span className="jobs-empty-cell">{EMPTY}</span>
        );
      },
    },
    {
      title: t(active ? "browserJobs.table.postedAt" : "browserJobs.table.deletedAt"),
      key: "time",
      width: 96,
      render: (_, job) => {
        if (!active) {
          if (!job.deleted_at) return <span className="jobs-empty-cell">{EMPTY}</span>;
          return (
            <span
              className="jobs-time-cell jobs-cell-ellipsis"
              title={formatDateTime(job.deleted_at, locale)}
            >
              {compactDate(job.deleted_at, locale)}
            </span>
          );
        }
        const posted = job.posted_at.trim();
        const updatedFull = formatDateTime(job.updated_at, locale);
        const primary = posted || compactDate(job.updated_at, locale);
        const title = posted
          ? `${posted} · ${t("browserJobs.card.updatedAt", { time: updatedFull })}`
          : updatedFull;
        return (
          <span className="jobs-time-cell jobs-cell-ellipsis" title={title}>
            {primary}
          </span>
        );
      },
    },
    {
      title: t("browserJobs.table.actions"),
      key: "actions",
      width: 142,
      align: "right" as const,
      render: (_, job) => {
        const busy = busyId === job.id;
        if (!active) {
          return (
            <div className="jobs-row-actions">
              <Button
                type="primary"
                size="small"
                icon={<UndoOutlined />}
                className="bp-touch-target jobs-restore-button"
                aria-label={t("browserJobs.action.restoreAria", { title: job.title })}
                disabled={busy || undefined}
                data-testid={`job-restore-${job.id}`}
                onClick={() => onRestore(job)}
              >
                {t("browserJobs.action.restore")}
              </Button>
            </div>
          );
        }
        return (
          <div className="jobs-row-actions">
            <Tooltip title={t("browserJobs.action.edit")}>
              <Button
                type="text"
                size="small"
                className="jobs-row-action"
                icon={<EditOutlined />}
                aria-label={t("browserJobs.action.editAria", { title: job.title })}
                disabled={busy || undefined}
                data-testid={`job-edit-${job.id}`}
                onClick={() => onEdit(job)}
              />
            </Tooltip>
            <Tooltip title={t("browserJobs.action.aiAnalyze")}>
              <Button
                type="text"
                size="small"
                className="jobs-row-action"
                icon={<RobotOutlined />}
                aria-label={t("browserJobs.action.aiAnalyzeAria", { title: job.title })}
                disabled={busy || undefined}
                data-testid={`job-ai-analyze-${job.id}`}
                onClick={() => onAiAnalyze(job)}
              />
            </Tooltip>
            <Tooltip title={t("browserJobs.action.aiMatch")}>
              <Button
                type="text"
                size="small"
                className="jobs-row-action"
                icon={<ThunderboltOutlined />}
                aria-label={t("browserJobs.action.aiMatchAria", { title: job.title })}
                disabled={busy || undefined}
                data-testid={`job-ai-match-${job.id}`}
                onClick={() => onAiMatch(job)}
              />
            </Tooltip>
            <Tooltip title={t("browserJobs.action.delete")}>
              <Button
                type="text"
                size="small"
                danger
                className="jobs-row-action"
                icon={<DeleteOutlined />}
                aria-label={t("browserJobs.action.deleteAria", { title: job.title })}
                disabled={busy || undefined}
                data-testid={`job-delete-${job.id}`}
                onClick={() => onDelete(job)}
              />
            </Tooltip>
          </div>
        );
      },
    },
  ];

  return (
    <Table<JobRecord>
      className="jobs-table"
      rowKey="id"
      columns={columns}
      dataSource={jobs}
      pagination={false}
      size="middle"
      tableLayout="fixed"
      scroll={{ x: 1078 }}
      components={{ body: { row: JobRow } }}
    />
  );
}
