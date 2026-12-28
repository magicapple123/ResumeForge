// SPDX-License-Identifier: Apache-2.0
/** Read-only detail modal for an interview review, including preserved unknown analysis keys. */
import { Descriptions, Modal, Space } from "antd";
import { useI18n } from "../../../i18n/i18nContext";
import {
  analysisFocusQuestion,
  analysisFollowUps,
  analysisFramework,
  analysisHasContent,
  analysisKeyPoints,
  analysisPitfalls,
  unknownAnalysisEntries,
} from "./helpers";
import { formatSqlDateTime, relatedJobLabel, reviewTitle } from "./labels";
import type { JobOption, ReviewRecord } from "./types";

function TextList({ items }: { items: readonly string[] }) {
  return (
    <ul style={{ margin: "4px 0 0", paddingLeft: 20 }}>
      {items.map((item, index) => (
        <li key={`${index}-${item}`} style={{ marginBottom: 4, whiteSpace: "pre-wrap" }}>
          {item}
        </li>
      ))}
    </ul>
  );
}

interface Props {
  record: ReviewRecord | null;
  jobs: readonly JobOption[];
  onClose: () => void;
}

export default function ReviewDetailModal({ record, jobs, onClose }: Props) {
  const { t, locale } = useI18n();
  const title = record
    ? reviewTitle(record, t("browserInterview.review.defaultTitle"))
    : t("browserInterview.review.detail.title");
  const analysis = record?.analysis ?? {};
  const focusQuestion = analysisFocusQuestion(analysis);
  const framework = analysisFramework(analysis);
  const keyPoints = analysisKeyPoints(analysis);
  const followUps = analysisFollowUps(analysis);
  const pitfalls = analysisPitfalls(analysis);
  const unknownEntries = unknownAnalysisEntries(analysis);
  const hasAnalysis = analysisHasContent(analysis);

  const items = record
    ? [
        {
          key: "company",
          label: t("browserInterview.common.companyLabel"),
          children: record.company || t("browserInterview.common.notSet"),
        },
        {
          key: "jobTitle",
          label: t("browserInterview.review.field.jobTitle"),
          children: record.job_title || t("browserInterview.common.notSet"),
        },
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
        <div data-testid="review-detail-modal">
          <Descriptions column={1} size="small" bordered items={items} />
          <section style={{ marginTop: 16 }}>
            <h3 style={{ margin: "0 0 8px", fontSize: 15 }}>
              {t("browserInterview.review.detail.questionsTitle")}
            </h3>
            {record.questions.length === 0 ? (
              <p className="bp-muted" style={{ margin: 0 }}>
                {t("browserInterview.review.detail.questionsEmpty")}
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
              {t("browserInterview.review.analysisTitle")}
            </h3>
            {hasAnalysis ? (
              <Space orientation="vertical" size={10} style={{ width: "100%" }}>
                {focusQuestion ? (
                  <div>
                    <strong>{t("browserInterview.review.field.analysisQuestion")}</strong>
                    <p style={{ margin: "4px 0 0", whiteSpace: "pre-wrap" }}>{focusQuestion}</p>
                  </div>
                ) : null}
                {framework ? (
                  <div>
                    <strong>{t("browserInterview.review.field.framework")}</strong>
                    <p style={{ margin: "4px 0 0", whiteSpace: "pre-wrap" }}>{framework}</p>
                  </div>
                ) : null}
                {keyPoints.length ? (
                  <div>
                    <strong>{t("browserInterview.review.field.keyPoints")}</strong>
                    <TextList items={keyPoints} />
                  </div>
                ) : null}
                {followUps.length ? (
                  <div>
                    <strong>{t("browserInterview.review.field.followUp")}</strong>
                    <TextList items={followUps} />
                  </div>
                ) : null}
                {pitfalls.length ? (
                  <div>
                    <strong>{t("browserInterview.review.field.pitfalls")}</strong>
                    <TextList items={pitfalls} />
                  </div>
                ) : null}
                {unknownEntries.length ? (
                  <div>
                    <strong>{t("browserInterview.review.detail.unknownAnalysis")}</strong>
                    <pre
                      data-testid="review-unknown-analysis"
                      className="bp-scroll-x"
                      style={{ margin: "4px 0 0", whiteSpace: "pre-wrap" }}
                    >
                      {JSON.stringify(Object.fromEntries(unknownEntries), null, 2)}
                    </pre>
                  </div>
                ) : null}
              </Space>
            ) : (
              <p className="bp-muted" style={{ margin: 0 }}>
                {t("browserInterview.review.detail.analysisEmpty")}
              </p>
            )}
          </section>
          <section style={{ marginTop: 16 }}>
            <h3 style={{ margin: "0 0 8px", fontSize: 15 }}>
              {t("browserInterview.review.suggestionsTitle")}
            </h3>
            {record.suggestions.length === 0 ? (
              <p className="bp-muted" style={{ margin: 0 }}>
                {t("browserInterview.review.detail.suggestionsEmpty")}
              </p>
            ) : (
              <pre
                data-testid="review-suggestions-json"
                className="bp-scroll-x"
                style={{ margin: 0, whiteSpace: "pre-wrap" }}
              >
                {JSON.stringify(record.suggestions, null, 2)}
              </pre>
            )}
          </section>
        </div>
      ) : null}
    </Modal>
  );
}
