// SPDX-License-Identifier: Apache-2.0
/** Centered modal for creating a lightweight interview review through the shared AI runner. */
import { Alert, Button, Input, Modal, Segmented, Select, Tag } from "antd";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import type {
  AiJobInput,
  AiMode,
  AiWorkflowInput,
  AiWorkflowResult,
  InterviewReviewResult,
} from "../../../core/ai/types";
import { resumeAiTextFromContent } from "../../../domain/resumeDocument";
import { useBrowserPlatform } from "../../../platform/context";
import { errorText } from "../../../ui/errorText";
import { useV3 } from "../../ui/context";
import LiteAiRunnerModal, { type LiteAiResultMeta } from "../ai/LiteAiRunnerModal";
import {
  jobSelectOptions,
  NO_RESUME_VALUE,
  GENERIC_JOB_VALUE,
  NO_SELECTION_VALUE,
  resumeSelectOptions,
  sessionOptionLabel,
  sessionSelectOptions,
} from "./liteBankRepo";
import type { InterviewSession, LiteJob, LiteResume } from "./liteRepoShared";
import {
  buildReviewAiInput,
  createReview,
  reviewQuestionList,
  reviewRecordFromResult,
  reviewScopeSummary,
  type ReviewScopeKey,
} from "./liteReviewRepo";
import { jobInputOf, resumeInputOf, transcript } from "./liteRoomDraft";
import { listMessages } from "./liteSessionRepo";

const MODE_KEY = "rf.lite.ai.mode";
const SESSION_JOB_VALUE = "session-job";
const SESSION_RESUME_VALUE = "session-resume";

interface Props {
  open: boolean;
  sessions: InterviewSession[];
  jobs: LiteJob[];
  resumes: LiteResume[];
  initialSessionId: number | null;
  onClose: () => void;
  onSaved: () => void;
}

function readDefaultMode(): AiMode {
  return typeof localStorage !== "undefined" && localStorage.getItem(MODE_KEY) === "direct"
    ? "direct"
    : "manual";
}

function buildJobInput(job: LiteJob): AiJobInput {
  return {
    id: job.id,
    title: job.title,
    company: job.company,
    description: [job.description, job.requirements, job.additional_info]
      .map((part) => part.trim())
      .filter(Boolean)
      .join("\n\n"),
  };
}

function defaultJobKey(session: InterviewSession, jobs: LiteJob[]): string {
  if (session.job_id !== null && jobs.some((job) => job.id === session.job_id)) {
    return String(session.job_id);
  }
  if (session.job_title.trim() || session.job_material_text.trim()) return SESSION_JOB_VALUE;
  return GENERIC_JOB_VALUE;
}

function defaultResumeKey(session: InterviewSession, resumes: LiteResume[]): string {
  if (session.resume_id !== null && resumes.some((resume) => resume.id === session.resume_id)) {
    return String(session.resume_id);
  }
  if (session.resume_material_text.trim()) return SESSION_RESUME_VALUE;
  return NO_RESUME_VALUE;
}

function scopeLabel(key: ReviewScopeKey): string {
  if (key === "job") return V3.lite_iv_job;
  if (key === "resume") return V3.lite_iv_resume;
  if (key === "session") return V3.lite_room_transcript;
  return V3.lite_rev_material;
}

function LinesBlock({ label, items }: { label: string; items: string[] }) {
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

export default function LiteReviewNewModal({
  open,
  sessions,
  jobs,
  resumes,
  initialSessionId,
  onClose,
  onSaved,
}: Props) {
  const platform = useBrowserPlatform();
  const { t } = useI18n();
  const { message } = useV3();
  const [title, setTitle] = useState("");
  const [sessionKey, setSessionKey] = useState(NO_SELECTION_VALUE);
  const [jobKey, setJobKey] = useState(GENERIC_JOB_VALUE);
  const [resumeKey, setResumeKey] = useState(NO_RESUME_VALUE);
  const [questions, setQuestions] = useState("");
  const [material, setMaterial] = useState("");
  const [mode, setMode] = useState<AiMode>(readDefaultMode);
  const [transcriptText, setTranscriptText] = useState("");
  const [messageCount, setMessageCount] = useState(0);
  const [runner, setRunner] = useState<{ input: AiWorkflowInput; title: string } | null>(null);
  const [result, setResult] = useState<InterviewReviewResult | null>(null);
  const [meta, setMeta] = useState<LiteAiResultMeta | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const initializedRef = useRef(false);
  const loadSeqRef = useRef(0);
  const questionsTouchedRef = useRef(false);

  const selectSession = (value: string) => {
    const sessionId = value === NO_SELECTION_VALUE ? null : Number(value);
    const session =
      sessionId === null ? null : (sessions.find((row) => row.id === sessionId) ?? null);
    loadSeqRef.current += 1;
    setSessionKey(value);
    setResult(null);
    setMeta(null);
    setError("");
    setTranscriptText("");
    setMessageCount(0);
    if (!session) {
      setJobKey(GENERIC_JOB_VALUE);
      setResumeKey(NO_RESUME_VALUE);
      return;
    }
    setJobKey(defaultJobKey(session, jobs));
    setResumeKey(defaultResumeKey(session, resumes));
    if (!title.trim()) setTitle(session.title || session.job_title || "");
    const seq = loadSeqRef.current;
    void listMessages(platform.db, session.id)
      .then((messages) => {
        if (loadSeqRef.current !== seq) return;
        setTranscriptText(transcript(messages));
        setMessageCount(messages.length);
        const asked = messages
          .filter((item) => item.role === "assistant" && item.context?.kind === "question")
          .map((item) => item.content.trim())
          .filter(Boolean);
        if (!questionsTouchedRef.current) setQuestions(asked.join("\n"));
      })
      .catch(() => {
        if (loadSeqRef.current !== seq) return;
        setTranscriptText("");
        setMessageCount(0);
      });
  };

  useEffect(() => {
    if (!open || initializedRef.current) return;
    if (initialSessionId !== null) {
      if (!sessions.some((item) => item.id === initialSessionId)) return;
      initializedRef.current = true;
      selectSession(String(initialSessionId));
      return;
    }
    initializedRef.current = true;
    // selectSession is intentionally only invoked for the one-shot initial prefill.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialSessionId, sessions]);

  const session =
    sessionKey === NO_SELECTION_VALUE
      ? null
      : (sessions.find((item) => String(item.id) === sessionKey) ?? null);
  const job = jobs.find((item) => String(item.id) === jobKey) ?? null;
  const resume = resumes.find((item) => String(item.id) === resumeKey) ?? null;
  const usingSessionJob = jobKey === SESSION_JOB_VALUE && session !== null;
  const usingSessionResume = resumeKey === SESSION_RESUME_VALUE && session !== null;
  const jobInput = job ? buildJobInput(job) : usingSessionJob ? jobInputOf(session) : undefined;
  const resumeInput = resume
    ? { id: resume.id, title: resume.title, text: resumeAiTextFromContent(resume.content) }
    : usingSessionResume
      ? resumeInputOf(session)
      : undefined;
  const jobTitle = job?.title || (usingSessionJob ? session?.job_title || "" : "");
  const company = job?.company || (usingSessionJob ? session?.company || "" : "");
  const resumeTitle = resume?.title || (usingSessionResume ? session?.resume_title || "" : "");
  const resumeId = resume?.id ?? (usingSessionResume ? (session?.resume_id ?? null) : null);
  const sessionId = session?.id ?? null;

  const jobOptions = jobSelectOptions(jobs, V3.lite_ai_none);
  if (session && jobKey === SESSION_JOB_VALUE) {
    const label =
      [session.job_title.trim(), session.company.trim()].filter(Boolean).join(" · ") ||
      `#${session.id}`;
    jobOptions.splice(jobOptions.length - 1, 0, { value: SESSION_JOB_VALUE, label });
  }
  const resumeOptions = resumeSelectOptions(resumes, V3.lite_ai_none);
  if (session && resumeKey === SESSION_RESUME_VALUE) {
    resumeOptions.push({
      value: SESSION_RESUME_VALUE,
      label: session.resume_title.trim() || `#${session.id}`,
    });
  }
  const sessionOptions = sessionSelectOptions(sessions, V3.lite_rev_no_session, V3.lite_iv_generic);
  if (
    sessionKey !== NO_SELECTION_VALUE &&
    !sessions.some((item) => String(item.id) === sessionKey)
  ) {
    sessionOptions.push({ value: sessionKey, label: `#${sessionKey}` });
  }

  const questionList = reviewQuestionList(questions);
  const reviewInput = buildReviewAiInput({
    job: jobInput,
    resume: resumeInput,
    transcript: transcriptText,
    material,
    questions: questionList,
  });
  const scopeItems = reviewScopeSummary(reviewInput, {
    transcript: transcriptText,
    material,
    questions: questionList,
  });
  const canRun = (reviewInput.materialText ?? "").trim() !== "";
  const displayTitle = title.trim() || jobTitle || session?.title || V3.lite_rev_standalone;

  const scopeDetail = (key: ReviewScopeKey, detail: string): string => {
    if (key === "session") {
      const name = session ? sessionOptionLabel(session, V3.lite_iv_generic) : "";
      return [name, String(messageCount)].filter(Boolean).join(" · ");
    }
    return detail;
  };

  const openRunner = () => {
    if (!canRun || saving) return;
    setError("");
    setRunner({ input: reviewInput, title: displayTitle });
  };

  const onRunnerResult = (value: AiWorkflowResult, resultMeta: LiteAiResultMeta) => {
    setRunner(null);
    setResult(value as InterviewReviewResult);
    setMeta(resultMeta);
    setError("");
  };

  const save = async () => {
    if (!result || !meta || saving) return;
    setSaving(true);
    setError("");
    try {
      const payload = reviewRecordFromResult(result, {
        title: displayTitle,
        jobId: job?.id ?? (usingSessionJob ? (session?.job_id ?? null) : null),
        jobTitle,
        company,
        resumeId,
        resumeTitle,
        sessionId,
        material,
        questions: questionList,
        model: meta.model || meta.mode,
      });
      await createReview(platform.db, payload);
      message.success(V3.lite_rev_saved);
      onSaved();
    } catch (cause) {
      setError(errorText(t, cause));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Modal
        open={open}
        width={720}
        title={V3.lite_rev_new_title}
        footer={
          <div className="row end">
            <Button onClick={onClose} disabled={saving}>
              {V3.lite_cancel}
            </Button>
            {result ? (
              <Button
                type="primary"
                loading={saving}
                data-testid="review-save"
                onClick={() => void save()}
              >
                {V3.lite_rev_save}
              </Button>
            ) : (
              <Button
                type="primary"
                disabled={!canRun || undefined}
                data-testid="review-run"
                onClick={openRunner}
              >
                {V3.lite_rev_ai}
              </Button>
            )}
          </div>
        }
        onCancel={onClose}
      >
        <div className="stack">
          {result && meta ? (
            <>
              <Alert type="success" showIcon title={V3.lite_ai_task_done} />
              <div className="panel padded stack" data-testid="review-result">
                <div className="row wrap">
                  <b>{V3.lite_rev_detail_title}</b>
                  <Tag color="blue" bordered={false}>
                    {V3.lite_room_score} {result.score}
                  </Tag>
                  <Tag bordered={false}>{meta.model || meta.mode}</Tag>
                </div>
                <div>
                  <b>{V3.lite_rev_summary}</b>
                  <div style={{ whiteSpace: "pre-wrap" }}>{result.summary}</div>
                </div>
                <LinesBlock label={V3.lite_rev_strengths} items={result.strengths} />
                <LinesBlock label={V3.lite_rev_gaps} items={result.weaknesses} />
                <LinesBlock label={V3.lite_rev_suggestions} items={result.suggestions} />
                <LinesBlock label={V3.lite_rev_questions} items={result.questions} />
                <div className="row wrap">
                  <Button
                    size="small"
                    disabled={saving}
                    onClick={() => {
                      setResult(null);
                      setMeta(null);
                    }}
                  >
                    {V3.lite_ai_run_again}
                  </Button>
                </div>
              </div>
              {error ? (
                <Alert type="error" showIcon data-testid="review-error" title={error} />
              ) : null}
            </>
          ) : (
            <>
              <label className="stack tight">
                <small className="muted">{V3.lite_rev_title_label}</small>
                <Input
                  value={title}
                  data-testid="review-title"
                  placeholder={V3.lite_rev_title_label}
                  onChange={(event) => setTitle(event.target.value)}
                />
              </label>
              <div className="formgrid">
                <label className="stack tight">
                  <small className="muted">{V3.lite_rev_from_session}</small>
                  <Select
                    aria-label={V3.lite_rev_from_session}
                    value={sessionKey}
                    options={sessionOptions}
                    popupMatchSelectWidth={false}
                    onChange={(value: string) => selectSession(value)}
                  />
                </label>
                <label className="stack tight">
                  <small className="muted">{V3.lite_iv_job}</small>
                  <Select
                    aria-label={V3.lite_iv_job}
                    value={jobKey}
                    options={jobOptions}
                    popupMatchSelectWidth={false}
                    onChange={(value: string) => setJobKey(value)}
                  />
                </label>
                <label className="stack tight">
                  <small className="muted">{V3.lite_iv_resume}</small>
                  <Select
                    aria-label={V3.lite_iv_resume}
                    value={resumeKey}
                    options={resumeOptions}
                    popupMatchSelectWidth={false}
                    onChange={(value: string) => setResumeKey(value)}
                  />
                </label>
              </div>
              {session ? (
                <small className="muted">
                  {V3.lite_room_transcript} · {messageCount}
                </small>
              ) : null}
              <label className="stack tight">
                <small className="muted">{V3.lite_rev_material}</small>
                <Input.TextArea
                  rows={4}
                  value={material}
                  data-testid="review-material"
                  onChange={(event) => setMaterial(event.target.value)}
                  placeholder={V3.lite_rev_material_ph}
                  aria-label={V3.lite_rev_material}
                />
              </label>
              <label className="stack tight">
                <small className="muted">{V3.lite_rev_q}</small>
                <Input.TextArea
                  value={questions}
                  data-testid="review-questions"
                  onChange={(event) => {
                    questionsTouchedRef.current = true;
                    setQuestions(event.target.value);
                  }}
                  autoSize={{ minRows: 2, maxRows: 6 }}
                  placeholder={V3.lite_rev_questions_ph}
                  aria-label={V3.lite_rev_q}
                />
              </label>
              <div className="row between wrap">
                <Segmented
                  options={[
                    { label: V3.lite_ai_manual, value: "manual" },
                    { label: V3.lite_ai_direct, value: "direct" },
                  ]}
                  value={mode}
                  onChange={(value) => {
                    setMode(value as AiMode);
                    setError("");
                  }}
                />
                <small className="muted">
                  {mode === "manual" ? V3.lite_ai_manual_hint : V3.lite_compare_direct_note}
                </small>
              </div>
              <div className="rule" data-testid="review-scope">
                <b>{V3.lite_ai_consent_scopes}</b>
                <div className="row wrap">
                  {scopeItems.map((item) => (
                    <Tag
                      key={item.key}
                      color={item.present ? "blue" : undefined}
                      bordered={false}
                      data-testid={`review-scope-${item.key}`}
                    >
                      {scopeLabel(item.key)}
                      {item.present
                        ? scopeDetail(item.key, item.detail)
                          ? ` · ${scopeDetail(item.key, item.detail)}`
                          : ""
                        : ` · ${item.key === "session" ? V3.lite_rev_none : V3.lite_ai_none}`}
                    </Tag>
                  ))}
                </div>
                {!canRun ? <small className="muted">{V3.lite_rev_ai_require}</small> : null}
              </div>
              {error ? (
                <Alert type="error" showIcon data-testid="review-error" title={error} />
              ) : null}
            </>
          )}
        </div>
      </Modal>
      {runner ? (
        <LiteAiRunnerModal
          open
          workflow="interview_review"
          input={runner.input}
          title={runner.title}
          initialMode={mode}
          onClose={() => setRunner(null)}
          onResult={onRunnerResult}
        />
      ) : null}
    </>
  );
}
