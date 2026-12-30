// SPDX-License-Identifier: Apache-2.0
/** Finished interview report panel extracted from the interview room. */
import { Alert, Button, Tag } from "antd";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import type { InterviewMessage, Json } from "./liteRepoShared";

interface Props {
  report: Json;
  answered: number;
  total: number;
  messages: InterviewMessage[];
  onReportRunner: () => void;
  onReview: () => void;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.map(String) : [];
}

export default function LiteRoomReport({
  report,
  answered,
  total,
  messages,
  onReportRunner,
  onReview,
}: Props) {
  const strengths = stringList(report.strengths);
  const weaknesses = stringList(report.weaknesses);
  const suggestions = stringList(report.suggestions);
  const questions = stringList(report.questions);
  return (
    <>
      <div className="stack">
        <div className="row wrap">
          <Tag color="blue" bordered={false}>
            {V3.lite_room_score}{" "}
            {typeof report.score === "number"
              ? V3.lite_score_out_of.replace(V3.lite_ph_n, String(Math.round(report.score)))
              : V3.lite_dash}
          </Tag>
          <Tag bordered={false}>
            {V3.lite_iv_answered_n
              .replace(V3.lite_ph_n, String(report.answered ?? answered))
              .replace(V3.lite_ph_m, String(total))}
          </Tag>
        </div>
        {!report.graded ? <Alert type="info" showIcon title={V3.lite_room_no_score} /> : null}
        <div>
          <b>{V3.lite_room_summary}</b>
          <p>{String(report.summary ?? "") || V3.lite_room_finished_summary}</p>
        </div>
        {strengths.length ? (
          <div>
            <b>{V3.lite_room_strengths}</b>
            <ul>
              {strengths.map((item, index) => (
                <li key={index}>{item}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {weaknesses.length ? (
          <div>
            <b>{V3.lite_room_weaknesses}</b>
            <ul>
              {weaknesses.map((item, index) => (
                <li key={index}>{item}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {suggestions.length ? (
          <div>
            <b>{V3.lite_room_suggestions}</b>
            <ul>
              {suggestions.map((item, index) => (
                <li key={index}>{item}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {questions.length ? (
          <div>
            <b>{V3.lite_room_questions}</b>
            <ul>
              {questions.map((item, index) => (
                <li key={index}>{item}</li>
              ))}
            </ul>
          </div>
        ) : null}
        <div className="row wrap">
          <Button type="primary" onClick={onReportRunner}>
            {V3.lite_room_ai_report}
          </Button>
          <Button type="primary" onClick={onReview}>
            {V3.lite_room_start_review}
          </Button>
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
