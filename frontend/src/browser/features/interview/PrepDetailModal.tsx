// SPDX-License-Identifier: Apache-2.0
/** Read-only detail modal for a manual interview prep set (footer={null}, close via x/Esc/mask). */
import { Descriptions, Modal, Space, Tag } from "antd";
import EmptyState from "../../../components/common/EmptyState";
import { useI18n } from "../../../i18n/i18nContext";
import { prepQuestionCount } from "./helpers";
import { formatSqlDateTime, prepTitle, prepTypeText, relatedJobLabel } from "./labels";
import type { JobOption, PrepRecord } from "./types";

interface Props {
  record: PrepRecord | null;
  jobs: readonly JobOption[];
  onClose: () => void;
}

export default function PrepDetailModal({ record, jobs, onClose }: Props) {
  const { t, locale } = useI18n();
  const title = record
    ? prepTitle(record, t("browserInterview.prep.defaultTitle"))
    : t("browserInterview.prep.detail.title");
  const total = record ? prepQuestionCount(record.groups) : 0;

  const items = record
    ? [
        {
          key: "job",
          label: t("browserInterview.common.jobLabel"),
          children: relatedJobLabel(record, jobs) || t("browserInterview.common.notLinked"),
        },
        {
          key: "resume",
          label: t("browserInterview.common.resumeLabel"),
          children: record.resume_title || t("browserInterview.common.notLinked"),
        },
        {
          key: "updated",
          label: t("browserInterview.common.updatedLabel"),
          children:
            formatSqlDateTime(record.updated_at, locale) || t("browserInterview.common.notSet"),
        },
        {
          key: "counts",
          label: t("browserInterview.prep.typeCounts"),
          children: (
            <Space wrap size={[4, 4]}>
              {record.groups.map((group) => (
                <Tag key={group.type}>
                  {prepTypeText(group.type, t)} {group.questions.length}
                </Tag>
              ))}
            </Space>
          ),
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
        <div data-testid="prep-detail-modal">
          <Descriptions column={1} size="small" bordered items={items} />
          <div style={{ marginTop: 16 }}>
            {total === 0 ? (
              <EmptyState inline description={t("browserInterview.prep.detail.noQuestions")} />
            ) : (
              record.groups.map((group) => (
                <section key={group.type} style={{ marginBottom: 16 }}>
                  <h3 style={{ margin: "0 0 8px", fontSize: 15 }}>
                    {prepTypeText(group.type, t)}
                    <span className="bp-muted"> {group.questions.length}</span>
                  </h3>
                  {group.questions.length === 0 ? (
                    <p className="bp-muted" style={{ margin: 0 }}>
                      {t("browserInterview.prep.groupEmpty")}
                    </p>
                  ) : (
                    <Space orientation="vertical" size={8} style={{ width: "100%" }}>
                      {group.questions.map((item, index) => (
                        <div
                          key={`${group.type}-${index}`}
                          className="bp-card"
                          style={{ padding: 10 }}
                        >
                          <div style={{ fontWeight: 600 }}>
                            {index + 1}. {item.question}
                          </div>
                          {item.purpose ? (
                            <p style={{ margin: "6px 0 0", whiteSpace: "pre-wrap" }}>
                              <span className="bp-muted">
                                {t("browserInterview.prep.field.purpose")}:{" "}
                              </span>
                              {item.purpose}
                            </p>
                          ) : null}
                          {item.answer_hint ? (
                            <p style={{ margin: "4px 0 0", whiteSpace: "pre-wrap" }}>
                              <span className="bp-muted">
                                {t("browserInterview.prep.field.answerHint")}:{" "}
                              </span>
                              {item.answer_hint}
                            </p>
                          ) : null}
                        </div>
                      ))}
                    </Space>
                  )}
                </section>
              ))
            )}
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
