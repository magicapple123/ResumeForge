// SPDX-License-Identifier: Apache-2.0
/** Read-only structured result viewer for all Lite AI workflows. */
import { Alert, Input, Modal, Tag } from "antd";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import type {
  AiWorkflowId,
  AiWorkflowResult,
  AnswerGradeResult,
  InterviewPrepResult,
  InterviewReviewResult,
  InterviewTurnResult,
  JdAnalysisResult,
  JobExtractResult,
  JobMatchResult,
} from "../../../core/ai/types";
import { estimateMatchScore } from "./liteBatchRepo";

export interface ResultRecord {
  workflow: AiWorkflowId;
  title: string;
  result: AiWorkflowResult;
  mode?: string;
  model?: string;
  /** Saved prompt / raw answer of a history entry; shown read-only without re-requesting. */
  promptText?: string;
  rawText?: string;
}

interface Props {
  record: ResultRecord | null;
  onClose: () => void;
}

function lines(value: unknown): string[] {
  return Array.isArray(value) ? value.map(String).filter(Boolean) : value ? [String(value)] : [];
}

function ListSection({ label, items }: { label: string; items: string[] }) {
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

function TextSection({ label, text }: { label: string; text: string }) {
  if (!text) return null;
  return (
    <div>
      <b>{label}</b>
      <p style={{ whiteSpace: "pre-wrap" }}>{text}</p>
    </div>
  );
}

function ResultBody({ workflow, result }: { workflow: AiWorkflowId; result: AiWorkflowResult }) {
  if (workflow === "job_extract") {
    const data = result as JobExtractResult;
    return (
      <>
        <TextSection label={V3.lite_ai_extract_title_field} text={data.title} />
        <TextSection label={V3.lite_ai_extract_company} text={data.company} />
        <TextSection label={V3.lite_ai_extract_location} text={data.location} />
        <TextSection label={V3.lite_ai_extract_salary} text={data.salary} />
        <TextSection label={V3.lite_ai_extract_type} text={data.job_type} />
        {data.tags.length ? (
          <div className="row wrap">
            <b>{V3.lite_ai_extract_tags}</b>
            {data.tags.map((tag) => (
              <Tag key={tag} bordered={false}>
                {tag}
              </Tag>
            ))}
          </div>
        ) : null}
        <TextSection label={V3.lite_ai_extract_description} text={data.description} />
        <TextSection label={V3.lite_ai_extract_requirements} text={data.requirements} />
      </>
    );
  }
  if (workflow === "jd_analysis") {
    const data = result as JdAnalysisResult;
    return (
      <>
        <TextSection label={V3.lite_ai_req_summary} text={data.summary} />
        <ListSection label={V3.lite_ai_req_responsibilities} items={data.responsibilities} />
        <ListSection label={V3.lite_ai_req_must} items={data.requirements} />
        <div className="row wrap">
          {data.keywords.map((item) => (
            <Tag key={item} bordered={false}>
              {item}
            </Tag>
          ))}
        </div>
        <ListSection label={V3.lite_ai_risks} items={data.risks} />
        <ListSection label={V3.lite_ai_questions} items={data.questions} />
      </>
    );
  }
  if (workflow === "job_match") {
    const data = result as JobMatchResult;
    return (
      <>
        <div className="row wrap">
          <Tag color="blue" bordered={false}>
            {V3.lite_ai_batch_ref} {estimateMatchScore(data)}
          </Tag>
          <small className="muted">{V3.lite_ai_batch_score_note}</small>
        </div>
        <TextSection label={V3.lite_ai_match_overall} text={data.overall} />
        <ListSection label={V3.lite_ai_match_strengths} items={data.matched} />
        <ListSection label={V3.lite_ai_match_missing} items={data.gaps} />
        <ListSection label={V3.lite_ai_match_advice} items={data.suggestions} />
        <div className="row wrap">
          {data.keywords.map((item) => (
            <Tag key={item} bordered={false}>
              {item}
            </Tag>
          ))}
        </div>
      </>
    );
  }
  if (workflow === "interview_prep") {
    const data = result as InterviewPrepResult;
    return (
      <>
        {data.groups.map((group, groupIndex) => (
          <div key={groupIndex}>
            <b>{group.type}</b>
            <ol>
              {group.questions.map((item, index) => (
                <li key={index}>
                  <div>{item.question}</div>
                  {item.purpose ? <small className="muted">{item.purpose}</small> : null}
                  {item.answerHint ? <div>{item.answerHint}</div> : null}
                </li>
              ))}
            </ol>
          </div>
        ))}
        <ListSection label={V3.lite_ai_prep_checklist} items={data.checklist} />
      </>
    );
  }
  if (workflow === "answer_grade") {
    const data = result as AnswerGradeResult;
    return (
      <>
        <div className="row wrap">
          <Tag color="blue" bordered={false}>
            {V3.lite_room_score} {data.score}
          </Tag>
        </div>
        <ListSection label={V3.lite_ai_grade_strengths} items={lines(data.strengths)} />
        <ListSection label={V3.lite_ai_grade_weaknesses} items={lines(data.weaknesses)} />
        <TextSection label={V3.lite_ai_grade_suggestion} text={data.suggestion} />
        <TextSection label={V3.lite_ai_grade_improved} text={data.improved_answer} />
      </>
    );
  }
  if (workflow === "interview_turn") {
    const data = result as InterviewTurnResult;
    return (
      <>
        <TextSection label={V3.lite_ai_turn_reply} text={data.reply} />
        <TextSection label={V3.lite_ai_turn_question} text={data.question} />
      </>
    );
  }
  if (workflow === "interview_review") {
    const data = result as InterviewReviewResult;
    return (
      <>
        <div className="row wrap">
          <Tag color="blue" bordered={false}>
            {V3.lite_room_score} {data.score}
          </Tag>
        </div>
        <TextSection label={V3.lite_room_summary} text={data.summary} />
        <ListSection label={V3.lite_room_strengths} items={lines(data.strengths)} />
        <ListSection label={V3.lite_room_weaknesses} items={lines(data.weaknesses)} />
        <ListSection label={V3.lite_room_suggestions} items={lines(data.suggestions)} />
        <ListSection label={V3.lite_room_questions} items={lines(data.questions)} />
      </>
    );
  }
  return (
    <Alert
      type="info"
      showIcon
      title={V3.lite_ai_result_title}
      description={JSON.stringify(result).slice(0, 400)}
    />
  );
}

export default function LiteAiResultModal({ record, onClose }: Props) {
  return (
    <Modal
      open={record !== null}
      title={record?.title || V3.lite_ai_result_title}
      footer={null}
      onCancel={onClose}
      width={720}
    >
      {record ? (
        <div className="stack">
          <div className="row wrap">
            {record.mode ? <Tag bordered={false}>{record.mode}</Tag> : null}
            {record.model ? <Tag bordered={false}>{record.model}</Tag> : null}
          </div>
          <ResultBody workflow={record.workflow} result={record.result} />
          {record.promptText || record.rawText ? (
            <details data-testid="ai-result-saved-source">
              <summary>{V3.s_4f55ee1e}</summary>
              <div className="stack tight">
                {record.promptText ? (
                  <label className="stack tight">
                    {V3.s_24420dd7}
                    <Input.TextArea
                      readOnly
                      autoSize={{ minRows: 3, maxRows: 8 }}
                      value={record.promptText}
                      aria-label={V3.s_fad7e4c7}
                    />
                  </label>
                ) : null}
                {record.rawText ? (
                  <label className="stack tight">
                    {V3.s_5ea4d03f}
                    <Input.TextArea
                      readOnly
                      autoSize={{ minRows: 3, maxRows: 8 }}
                      value={record.rawText}
                      aria-label={V3.s_ac58c595}
                    />
                  </label>
                ) : null}
              </div>
            </details>
          ) : null}
        </div>
      ) : null}
    </Modal>
  );
}
