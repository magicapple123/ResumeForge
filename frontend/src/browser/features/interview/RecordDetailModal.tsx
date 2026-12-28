// SPDX-License-Identifier: Apache-2.0
/** Read-only detail modal for an interview record (footer={null}, close via x/Esc/mask). */
import { Descriptions, Modal, Space, Tag } from "antd";
import { useI18n } from "../../../i18n/i18nContext";
import {
  difficultyText,
  formatSqlDateTime,
  recordTitle,
  relatedJobLabel,
  roundTypeText,
} from "./labels";
import type { ExperienceRecord, JobOption } from "./types";

interface Props {
  record: ExperienceRecord | null;
  jobs: readonly JobOption[];
  onClose: () => void;
}

export default function RecordDetailModal({ record, jobs, onClose }: Props) {
  const { t, locale } = useI18n();
  const title = record
    ? recordTitle(record, t("browserInterview.record.defaultTitle"))
    : t("browserInterview.record.detail.title");

  const items = record
    ? [
        {
          key: "company",
          label: t("browserInterview.common.companyLabel"),
          children: record.company || t("browserInterview.common.notSet"),
        },
        {
          key: "position",
          label: t("browserInterview.common.positionLabel"),
          children: record.position || t("browserInterview.common.notSet"),
        },
        {
          key: "job",
          label: t("browserInterview.common.jobLabel"),
          children: relatedJobLabel(record, jobs) || t("browserInterview.common.notLinked"),
        },
        {
          key: "round",
          label: t("browserInterview.common.roundLabel"),
          children: record.round_type
            ? roundTypeText(record.round_type, t)
            : t("browserInterview.common.notSet"),
        },
        {
          key: "date",
          label: t("browserInterview.common.dateLabel"),
          children: record.interview_date || t("browserInterview.common.notSet"),
        },
        {
          key: "difficulty",
          label: t("browserInterview.common.difficultyLabel"),
          children: record.difficulty
            ? difficultyText(record.difficulty, t)
            : t("browserInterview.common.notSet"),
        },
        {
          key: "tags",
          label: t("browserInterview.common.tagsLabel"),
          children: record.tags.length ? (
            <Space wrap size={[4, 4]}>
              {record.tags.map((tag) => (
                <Tag key={tag}>{tag}</Tag>
              ))}
            </Space>
          ) : (
            t("browserInterview.common.notSet")
          ),
        },
        {
          key: "updated",
          label: t("browserInterview.common.updatedLabel"),
          children:
            formatSqlDateTime(record.updated_at, locale) || t("browserInterview.common.notSet"),
        },
      ]
    : [];

  return (
    <Modal
      open={record != null}
      title={title}
      footer={null}
      width={720}
      onCancel={onClose}
      destroyOnHidden
      styles={{ body: { maxHeight: "72vh", overflowY: "auto" } }}
    >
      {record ? (
        <div data-testid="record-detail-modal">
          <Descriptions column={1} size="small" bordered items={items} />
          <section style={{ marginTop: 16 }}>
            <h3 style={{ margin: "0 0 8px", fontSize: 15 }}>
              {t("browserInterview.record.detail.questionsTitle")}
            </h3>
            {record.questions.length === 0 ? (
              <p className="bp-muted" style={{ margin: 0 }}>
                {t("browserInterview.record.detail.questionsEmpty")}
              </p>
            ) : (
              <ol style={{ margin: 0, paddingLeft: 20 }}>
                {record.questions.map((question, index) => (
                  <li
                    key={`${index}-${question}`}
                    style={{ marginBottom: 4, whiteSpace: "pre-wrap" }}
                  >
                    {question}
                  </li>
                ))}
              </ol>
            )}
          </section>
          <section style={{ marginTop: 16 }}>
            <h3 style={{ margin: "0 0 8px", fontSize: 15 }}>
              {t("browserInterview.record.detail.notesTitle")}
            </h3>
            {record.content.trim() ? (
              <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{record.content}</p>
            ) : (
              <p className="bp-muted" style={{ margin: 0 }}>
                {t("browserInterview.record.detail.contentEmpty")}
              </p>
            )}
          </section>
        </div>
      ) : null}
    </Modal>
  );
}
