// SPDX-License-Identifier: Apache-2.0
/** R09: finished interview report — overall score, four dimensions, evidence and Q&A. */
import { Alert, Button, Tag } from "antd";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import {
  REPORT_DIM_KEYS,
  evidenceForPair,
  formatDuration,
  qaPairsOf,
  readReportView,
  type ReportDimKey,
} from "./liteReport";
import type { InterviewMessage, Json } from "./liteRepoShared";

const DIM_LABELS: Record<ReportDimKey, string> = {
  professional: V3.lite_report_dim_professional,
  delivery: V3.lite_report_dim_delivery,
  match: V3.lite_report_dim_match,
  depth: V3.lite_report_dim_depth,
};

interface Props {
  report: Json;
  answered: number;
  total: number;
  messages: InterviewMessage[];
  /** Effective practice seconds; falls back to report._state.elapsed / report.duration_seconds. */
  durationSeconds?: number;
  onReportRunner: () => void;
  onReview: () => void;
}

function reportDuration(report: Json, durationSeconds?: number): number {
  if (typeof durationSeconds === "number" && Number.isFinite(durationSeconds)) {
    return durationSeconds;
  }
  const state =
    report._state && typeof report._state === "object" && !Array.isArray(report._state)
      ? (report._state as Json)
      : {};
  return Number(report.duration_seconds ?? state.elapsed ?? 0);
}

function StringList({ label, items }: { label: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div>
      <b>{label}</b>
      <ul>
        {items.map((item, index) => (
          <li key={index}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

export default function LiteRoomReport({
  report,
  answered,
  total,
  messages,
  durationSeconds,
  onReportRunner,
  onReview,
}: Props) {
  const view = readReportView(report);
  const pairs = qaPairsOf(messages);
  const hasAnswers = pairs.length > 0 || view.rounds.some((round) => round.answer.trim() !== "");
  const scored = view.graded && view.score !== null && hasAnswers;
  const shownAnswered = report.answered ?? answered;
  return (
    <>
      <div className="stack" data-testid="room-report">
        <div className="row wrap">
          <Tag color={scored ? "blue" : "default"} bordered={false} data-testid="report-score">
            {V3.lite_room_score}{" "}
            {scored
              ? V3.lite_score_out_of.replace(V3.lite_ph_n, String(view.score))
              : V3.lite_grade_unscored}
          </Tag>
          <Tag bordered={false}>
            {V3.lite_iv_answered_n
              .replace(V3.lite_ph_n, String(shownAnswered))
              .replace(V3.lite_ph_m, String(total))}
          </Tag>
          <Tag bordered={false} data-testid="report-duration">
            {V3.lite_report_duration} {formatDuration(reportDuration(report, durationSeconds))}
          </Tag>
        </div>
        {!hasAnswers ? <Alert type="info" showIcon title={V3.lite_report_no_answers} /> : null}
        {hasAnswers && !scored ? (
          <Alert type="info" showIcon title={V3.lite_room_no_score} />
        ) : null}
        <div data-testid="report-dims">
          <b>{V3.lite_report_dims_title}</b>
          <div className="stack compact">
            {REPORT_DIM_KEYS.map((key) => (
              <div className="row between" key={key} data-testid={`report-dim-${key}`}>
                <small>{DIM_LABELS[key]}</small>
                <b>
                  {scored && view.dimensions[key] !== null
                    ? String(view.dimensions[key])
                    : V3.lite_dash}
                </b>
              </div>
            ))}
          </div>
        </div>
        <div>
          <b>{V3.lite_room_summary}</b>
          <p>{view.summary || V3.lite_room_finished_summary}</p>
        </div>
        <div data-testid="report-basis">
          <b>{V3.lite_report_basis}</b>
          {view.basis.length > 0 ? (
            <ul>
              {view.basis.map((item, index) => (
                <li key={index}>{item}</li>
              ))}
            </ul>
          ) : (
            <p>{V3.lite_dash}</p>
          )}
        </div>
        <StringList label={V3.lite_room_strengths} items={view.strengths} />
        <StringList label={V3.lite_room_weaknesses} items={view.weaknesses} />
        <StringList label={V3.lite_room_suggestions} items={view.suggestions} />
        <div data-testid="report-focus">
          <b>{V3.lite_report_focus}</b>
          {view.focus.length > 0 ? (
            <ul>
              {view.focus.map((item, index) => (
                <li key={index}>{item}</li>
              ))}
            </ul>
          ) : (
            <p>{V3.lite_dash}</p>
          )}
        </div>
        <StringList label={V3.lite_room_questions} items={view.questions} />
        <div className="row wrap">
          <Button type="primary" onClick={onReportRunner}>
            {V3.lite_room_ai_report}
          </Button>
          <Button type="primary" onClick={onReview}>
            {V3.lite_room_start_review}
          </Button>
        </div>
        <div className="rule" data-testid="report-qa">
          <b>{V3.lite_report_qa}</b>
          {pairs.length === 0 ? (
            <p>{V3.lite_dash}</p>
          ) : (
            <div className="stack compact">
              {pairs.map((pair) => {
                const evidence = evidenceForPair(pair, view);
                return (
                  <div key={pair.order} data-testid={`report-qa-${pair.order}`}>
                    <div>
                      <b>{V3.lite_room_role_ai}</b> {pair.question || V3.lite_dash}
                    </div>
                    <div>
                      <b>{V3.lite_room_role_user}</b> {pair.answer}
                    </div>
                    {evidence.evidence ? (
                      <Tag color="gold" bordered={false}>
                        {V3.lite_report_evidence}
                      </Tag>
                    ) : null}
                    {evidence.feedback ? (
                      <small className="muted">{evidence.feedback}</small>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
      {messages.length > 0 ? (
        <div className="rule">
          <b>{V3.lite_room_transcript}</b>
          <div className="stack">
            {messages.map((item) => (
              <small key={item.id} style={{ whiteSpace: "pre-wrap" }}>
                {item.role === "user" ? V3.lite_room_role_user : V3.lite_room_role_ai}:{" "}
                {item.content}
              </small>
            ))}
          </div>
        </div>
      ) : null}
    </>
  );
}
