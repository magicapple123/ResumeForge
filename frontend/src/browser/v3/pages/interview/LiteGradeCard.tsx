// SPDX-License-Identifier: Apache-2.0
/** R09: five-dimension grade card for one question (score, dims, summary, lists, sample). */
import { Alert, Tag } from "antd";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import { GRADE_DIM_KEYS, readGradeView, type GradeDimKey } from "./liteGrade";
import type { Json } from "./liteRepoShared";

const DIM_LABELS: Record<GradeDimKey, string> = {
  relevance: V3.lite_grade_dim_relevance,
  structure: V3.lite_grade_dim_structure,
  evidence: V3.lite_grade_dim_evidence,
  job: V3.lite_grade_dim_job,
  delivery: V3.lite_grade_dim_delivery,
};

interface Props {
  grade: Json;
  /** Stale record: kept on disk but none of its scores may be shown as current. */
  stale: boolean;
}

function TextBlock({ label, text, pre }: { label: string; text: string; pre?: boolean }) {
  return (
    <div>
      <small>{label}</small>
      <p style={pre ? { whiteSpace: "pre-wrap" } : undefined}>{text || V3.lite_dash}</p>
    </div>
  );
}

function ListBlock({ label, items }: { label: string; items: string[] }) {
  return (
    <div>
      <small>{label}</small>
      {items.length > 0 ? (
        <ul>
          {items.map((item, index) => (
            <li key={index}>{item}</li>
          ))}
        </ul>
      ) : (
        <p>{V3.lite_dash}</p>
      )}
    </div>
  );
}

export default function LiteGradeCard({ grade, stale }: Props) {
  const view = readGradeView(grade);
  if (!view) return null;
  const showScore = !stale && view.score !== null;
  return (
    <div className="stack compact" data-testid="grade-card">
      {stale ? <Alert type="warning" showIcon title={V3.lite_grade_stale} /> : null}
      <div className="row wrap">
        <Tag color={showScore ? "blue" : "default"} bordered={false} data-testid="grade-score">
          {V3.lite_iv_bank_grade_score}{" "}
          {showScore
            ? V3.lite_score_out_of.replace(V3.lite_ph_n, String(view.score))
            : V3.lite_grade_unscored}
        </Tag>
      </div>
      <div data-testid="grade-dims">
        <small>{V3.lite_grade_dims_title}</small>
        <div className="stack compact">
          {GRADE_DIM_KEYS.map((key) => (
            <div className="row between" key={key} data-testid={`grade-dim-${key}`}>
              <small>{DIM_LABELS[key]}</small>
              <b>{stale || view.dimensions[key] === null ? V3.lite_dash : view.dimensions[key]}</b>
            </div>
          ))}
        </div>
      </div>
      <TextBlock label={V3.lite_grade_summary} text={view.summary} />
      <ListBlock label={V3.lite_grade_strengths} items={view.strengths} />
      <ListBlock label={V3.lite_grade_weaknesses} items={view.weaknesses} />
      <ListBlock label={V3.lite_grade_suggestions} items={view.suggestions} />
      <TextBlock label={V3.lite_grade_sample} text={view.improved} pre />
    </div>
  );
}
