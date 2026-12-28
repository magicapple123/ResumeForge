// SPDX-License-Identifier: Apache-2.0
/** Resumes table: desktop-style columns, compact row actions and stable row test ids. */
import { Button, Popconfirm, Table, Tag, Tooltip } from "antd";
import type { TableColumnsType } from "antd";
import {
  DeleteOutlined,
  EditOutlined,
  ExportOutlined,
  EyeOutlined,
  UndoOutlined,
} from "@ant-design/icons";
import type { HTMLAttributes } from "react";
import { useI18n } from "../../../i18n/i18nContext";
import { formatDateTime } from "../../ui/format";
import type { ResumeListView, ResumeRecordRow } from "./repository";
import { languageLabel, templateLabel } from "./resumeTemplates";

interface ResumeTableProps {
  records: ResumeRecordRow[];
  view: ResumeListView;
  busyId: number | null;
  onPreview: (record: ResumeRecordRow) => void;
  onEdit: (record: ResumeRecordRow) => void;
  onDelete: (record: ResumeRecordRow) => void;
  onRestore: (record: ResumeRecordRow) => void;
}

const EMPTY = "—";

/** Stable row renderer so adding/removing a row test id never remounts the whole tbody. */
function ResumeRow(props: HTMLAttributes<HTMLTableRowElement>) {
  const rowKey = String((props as { "data-row-key"?: string })["data-row-key"] ?? "");
  return <tr {...props} data-testid={rowKey ? `resume-card-${rowKey}` : undefined} />;
}

export default function ResumeTable({
  records,
  view,
  busyId,
  onPreview,
  onEdit,
  onDelete,
  onRestore,
}: ResumeTableProps) {
  const { t, locale } = useI18n();
  const isTrash = view === "trash";
  const columns: TableColumnsType<ResumeRecordRow> = [
    {
      title: t("browserResumes.table.resume"),
      key: "title",
      width: 300,
      render: (_, record) => (
        <div className="resumes-title-cell">
          <Button
            type="link"
            className="resumes-title-link"
            title={record.title}
            aria-label={t("browserResumes.card.previewAria", { title: record.title })}
            data-testid={`resume-open-${record.id}`}
            onClick={() => onPreview(record)}
          >
            {record.title}
          </Button>
          <div className="resumes-title-tags">
            <Tag color="blue" className="resumes-row-tag">
              {templateLabel(t, record.template)}
            </Tag>
            <Tag className="resumes-row-tag">{languageLabel(t, record.language)}</Tag>
            {isTrash ? (
              <Tag color="orange" className="resumes-row-tag">
                {t("browserResumes.table.deletedTag")}
              </Tag>
            ) : null}
          </div>
        </div>
      ),
    },
    {
      title: t("browserResumes.table.job"),
      key: "job",
      width: 220,
      render: (_, record) => {
        const jobText = [record.jobTitle.trim(), record.company.trim()].filter(Boolean).join(" · ");
        return jobText ? (
          <span className="resumes-job-text">{jobText}</span>
        ) : (
          <span className="resumes-empty-cell">{t("browserResumes.card.noJob")}</span>
        );
      },
    },
    {
      title: t("browserResumes.table.note"),
      key: "note",
      width: 180,
      render: (_, record) => {
        const rawNote = record.note.trim();
        const note = rawNote.length > 500 ? `${rawNote.slice(0, 500)}…` : rawNote;
        return note ? (
          <span className="resumes-note-cell" title={note}>
            {note}
          </span>
        ) : (
          <span className="resumes-empty-cell">{EMPTY}</span>
        );
      },
    },
    {
      title: t(isTrash ? "browserResumes.table.deletedAt" : "browserResumes.table.updatedAt"),
      key: "time",
      width: 160,
      render: (_, record) => {
        const raw = isTrash ? (record.deletedAt ?? record.updatedAt) : record.updatedAt;
        const formatted = formatDateTime(raw, locale);
        return formatted && formatted !== EMPTY ? (
          <span className="resumes-time-cell">{formatted}</span>
        ) : (
          <span className="resumes-empty-cell">{EMPTY}</span>
        );
      },
    },
    {
      title: t("browserResumes.table.actions"),
      key: "actions",
      width: 190,
      align: "right",
      render: (_, record) => {
        const busy = busyId === record.id;
        const blocked = busyId !== null && busyId !== record.id;
        const previewLabel = t("browserResumes.card.previewAria", { title: record.title });
        return (
          <div className="resumes-row-actions">
            <Tooltip title={t("browserResumes.card.preview")}>
              <Button
                type="text"
                size="small"
                className="resumes-row-action"
                icon={<EyeOutlined />}
                aria-label={previewLabel}
                data-testid={`resume-preview-${record.id}`}
                onClick={() => onPreview(record)}
              />
            </Tooltip>
            <Tooltip title={t("browserResumes.card.export")}>
              <Button
                type="text"
                size="small"
                className="resumes-row-action"
                icon={<ExportOutlined />}
                aria-label={t("browserResumes.card.exportAria", { title: record.title })}
                data-testid={`resume-export-${record.id}`}
                onClick={() => onPreview(record)}
              />
            </Tooltip>
            {!isTrash ? (
              <>
                <Tooltip title={t("browserResumes.card.edit")}>
                  <Button
                    type="text"
                    size="small"
                    className="resumes-row-action"
                    icon={<EditOutlined />}
                    aria-label={t("browserResumes.card.editAria", { title: record.title })}
                    data-testid={`resume-edit-${record.id}`}
                    onClick={() => onEdit(record)}
                  />
                </Tooltip>
                <Popconfirm
                  title={t("browserResumes.delete.title", { title: record.title })}
                  description={t("browserResumes.delete.description")}
                  okText={t("browserResumes.delete.confirm")}
                  cancelText={t("browserResumes.delete.cancel")}
                  okButtonProps={{
                    danger: true,
                    size: "large",
                    "data-testid": "resume-delete-confirm",
                  }}
                  cancelButtonProps={{ size: "large" }}
                  disabled={busyId !== null}
                  onConfirm={() => onDelete(record)}
                >
                  <Button
                    type="text"
                    size="small"
                    danger
                    className="resumes-row-action"
                    icon={<DeleteOutlined />}
                    aria-label={t("browserResumes.card.deleteAria", { title: record.title })}
                    loading={busy}
                    disabled={blocked || undefined}
                    data-testid={`resume-delete-${record.id}`}
                  />
                </Popconfirm>
              </>
            ) : (
              <Button
                type="primary"
                size="small"
                icon={<UndoOutlined />}
                className="bp-touch-target resumes-restore-button"
                aria-label={t("browserResumes.card.restoreAria", { title: record.title })}
                data-testid={`resume-restore-${record.id}`}
                loading={busy}
                disabled={blocked || undefined}
                onClick={() => onRestore(record)}
              >
                {t("browserResumes.card.restore")}
              </Button>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <Table<ResumeRecordRow>
      className="resumes-table"
      rowKey="id"
      columns={columns}
      dataSource={records}
      pagination={false}
      size="middle"
      tableLayout="fixed"
      scroll={{ x: 1050 }}
      components={{ body: { row: ResumeRow } }}
    />
  );
}
