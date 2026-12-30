// SPDX-License-Identifier: Apache-2.0
/** Manual + AI-assisted interview review editor. */
import { Alert, Button, Input, Select } from "antd";
import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import type { AiWorkflowInput, InterviewReviewResult } from "../../../core/ai/types";
import { useBrowserPlatform } from "../../../platform/context";
import { errorText } from "../../../ui/errorText";
import { useV3 } from "../../ui/context";
import LiteAiRunnerModal from "../ai/LiteAiRunnerModal";
import {
  GENERIC_JOB_VALUE,
  idFromOptionValue,
  jobSelectOptions,
  NO_SELECTION_VALUE,
  sessionSelectOptions,
} from "./liteBankRepo";
import type { InterviewSession, Json, LiteJob, ReviewRecord } from "./liteRepoShared";
import { createReview, updateReview } from "./liteReviewRepo";
import { listMessages } from "./liteSessionRepo";

interface Props {
  record: ReviewRecord | null;
  initialSessionId: number | null;
  sessions: InterviewSession[];
  jobs: LiteJob[];
  onBack: () => void;
  onSaved: () => void;
}

function textOf(value: unknown): string {
  return Array.isArray(value)
    ? value.map(String).join("\n")
    : typeof value === "string"
      ? value
      : "";
}

function lines(value: string): string[] {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export default function LiteReviewForm({
  record,
  initialSessionId,
  sessions,
  jobs,
  onBack,
  onSaved,
}: Props) {
  const platform = useBrowserPlatform();
  const { t } = useI18n();
  const { message } = useV3();
  const analysis = record?.analysis ?? {};
  const [title, setTitle] = useState(record?.title ?? "");
  const [jobKey, setJobKey] = useState(record?.job_id ? String(record.job_id) : GENERIC_JOB_VALUE);
  const [jobTitle, setJobTitle] = useState(record?.job_title ?? "");
  const [company, setCompany] = useState(record?.company ?? "");
  const [sessionKey, setSessionKey] = useState(
    initialSessionId ? String(initialSessionId) : NO_SELECTION_VALUE,
  );
  const [questions, setQuestions] = useState((record?.questions ?? []).join("\n"));
  const [material, setMaterial] = useState(record?.material ?? "");
  const [notes, setNotes] = useState(textOf(analysis.notes));
  const [intent, setIntent] = useState(textOf(analysis.intent));
  const [gaps, setGaps] = useState(textOf(analysis.gaps));
  const [strengths, setStrengths] = useState(textOf(analysis.strengths));
  const [summary, setSummary] = useState(textOf(analysis.summary));
  const [suggestions, setSuggestions] = useState((record?.suggestions ?? []).join("\n"));
  const [score, setScore] = useState(
    typeof analysis.score === "number" ? String(analysis.score) : "",
  );
  const [model, setModel] = useState(record?.model ?? "manual");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [runner, setRunner] = useState<AiWorkflowInput | null>(null);
  const prefilledRef = useRef(false);

  // Selectors carry database ids; a linked job/session that no longer exists keeps its
  // stored snapshot selectable instead of silently rebinding to a same-named row.
  const jobOptions = useMemo(() => {
    const options = jobSelectOptions(jobs, V3.lite_ai_none);
    if (jobKey !== GENERIC_JOB_VALUE && !jobs.some((item) => String(item.id) === jobKey)) {
      const snapshot = [jobTitle.trim(), company.trim()].filter(Boolean).join(" · ");
      options.splice(options.length - 1, 0, { value: jobKey, label: snapshot || `#${jobKey}` });
    }
    return options;
  }, [company, jobKey, jobTitle, jobs]);
  const sessionOptions = useMemo(() => {
    const options = sessionSelectOptions(sessions, V3.lite_rev_none, V3.lite_iv_generic);
    if (
      sessionKey !== NO_SELECTION_VALUE &&
      !sessions.some((item) => String(item.id) === sessionKey)
    ) {
      options.push({ value: sessionKey, label: `#${sessionKey}` });
    }
    return options;
  }, [sessionKey, sessions]);

  const applySession = async (id: number) => {
    const session = sessions.find((item) => item.id === id);
    if (!session) return;
    const rawState = session.report._state;
    const state = rawState && typeof rawState === "object" ? (rawState as Json) : {};
    const plan = Array.isArray(state.plan) ? state.plan.map(String).filter(Boolean) : [];
    let materialText = "";
    try {
      const msgs = await listMessages(platform.db, id);
      materialText = msgs
        .map((item, index) => `${item.role === "user" ? "C" : "I"}${index + 1}: ${item.content}`)
        .join("\n\n");
      if (plan.length === 0) {
        const asked = msgs
          .filter((item) => item.role !== "user" && item.context.kind === "question")
          .map((item) => item.content);
        if (asked.length) setQuestions(asked.join("\n"));
      } else {
        setQuestions(plan.join("\n"));
      }
    } catch {
      if (plan.length) setQuestions(plan.join("\n"));
    }
    if (materialText) setMaterial(materialText);
    setJobKey(session.job_id ? String(session.job_id) : GENERIC_JOB_VALUE);
    setJobTitle(session.job_title || "");
    setCompany(session.company || "");
    if (!title) setTitle(session.title || session.job_title || V3.lite_rev_new);
    const summaryText = textOf(session.report.summary);
    if (summaryText && !materialText) setMaterial(summaryText);
  };

  useEffect(() => {
    if (prefilledRef.current || !initialSessionId) return;
    // sessions load asynchronously after mount: only consume the one-shot prefill
    // once the target session is actually present, otherwise wait for the next load.
    if (!sessions.some((item) => item.id === initialSessionId)) return;
    prefilledRef.current = true;
    void applySession(initialSessionId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSessionId, sessions]);

  const changeJob = (key: string) => {
    setJobKey(key);
    const found = jobs.find((item) => String(item.id) === key);
    if (found) {
      setJobTitle(found.title);
      setCompany(found.company);
    }
  };

  const runAi = () => {
    if (!questions.trim() && !material.trim() && !notes.trim()) {
      message.warning(V3.lite_rev_ai_require);
      return;
    }
    const job = jobs.find((item) => String(item.id) === jobKey) ?? null;
    const input: AiWorkflowInput = {
      job: job
        ? {
            id: job.id,
            title: job.title,
            company: job.company,
            description: [job.description, job.requirements].filter(Boolean).join("\n\n"),
          }
        : jobTitle
          ? { title: jobTitle, company }
          : undefined,
      materialText: `Questions:\n${questions}\n\nNotes:\n${notes}\n\nContext:\n${material}`,
    };
    setRunner(input);
  };

  const applyAi = (result: unknown, modelName: string) => {
    const review = result as InterviewReviewResult;
    setSummary(review.summary);
    setStrengths(review.strengths.join("\n"));
    setGaps(review.weaknesses.join("\n"));
    setIntent(review.questions.join("\n"));
    setSuggestions(review.suggestions.join("\n"));
    setScore(String(review.score));
    setModel(modelName || "manual");
    setRunner(null);
    message.success(V3.lite_ai_task_saved);
  };

  const save = async () => {
    const questionList = lines(questions);
    if (questionList.length === 0 && !notes.trim() && !material.trim()) {
      message.warning(V3.lite_rev_need_content);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const numericScore = Number(score);
      const nextAnalysis: Json = {
        ...analysis,
        title: title.trim() || jobTitle || V3.lite_rev_new,
        material: material.trim(),
        notes: notes.trim(),
        intent: intent.trim(),
        gaps: gaps.trim(),
        strengths: strengths.trim(),
        summary: summary.trim(),
        score: score.trim() !== "" && Number.isFinite(numericScore) ? numericScore : undefined,
        session_id: sessionKey === NO_SELECTION_VALUE ? undefined : Number(sessionKey),
        updated_by: "lite",
      };
      const payload = {
        job_id: idFromOptionValue(jobKey),
        job_title: jobTitle.trim(),
        company: company.trim(),
        resume_id: record?.resume_id ?? null,
        resume_title: record?.resume_title ?? "",
        questions: questionList,
        analysis: nextAnalysis,
        suggestions: lines(suggestions),
        model: model || "manual",
      };
      if (record) await updateReview(platform.db, record.id, payload);
      else await createReview(platform.db, payload);
      message.success(V3.lite_rev_saved);
      onSaved();
    } catch (cause) {
      setError(errorText(t, cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <div className="row between wrap">
        <Button onClick={onBack}>{V3.lite_ai_batch_back}</Button>
        <div className="row wrap">
          <Button onClick={runAi}>{V3.lite_rev_ai}</Button>
          <Button type="primary" loading={busy} onClick={() => void save()}>
            {V3.lite_rev_save}
          </Button>
        </div>
      </div>
      {error ? <Alert type="error" showIcon title={error} /> : null}
      <div className="panel padded stack">
        <label>
          {V3.lite_rev_title}
          <Input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder={V3.lite_rev_title}
          />
        </label>
        <div className="formgrid">
          <label>
            {V3.lite_iv_job}
            <Select
              aria-label={V3.lite_iv_job}
              value={jobKey}
              options={jobOptions}
              popupMatchSelectWidth={false}
              onChange={(value: string) => changeJob(value)}
            />
          </label>
          <label>
            {V3.lite_rev_session}
            <Select
              aria-label={V3.lite_rev_session}
              value={sessionKey}
              options={sessionOptions}
              popupMatchSelectWidth={false}
              onChange={(value: string) => {
                setSessionKey(value);
                const id = idFromOptionValue(value);
                if (id !== null) void applySession(id);
              }}
            />
          </label>
        </div>
        <label>
          {V3.lite_rev_q}
          <Input.TextArea
            value={questions}
            onChange={(event) => setQuestions(event.target.value)}
            autoSize={{ minRows: 3, maxRows: 8 }}
            placeholder={V3.lite_rev_q}
          />
        </label>
        <label>
          {V3.lite_rev_material}
          <Input.TextArea
            value={material}
            onChange={(event) => setMaterial(event.target.value)}
            autoSize={{ minRows: 3, maxRows: 8 }}
            placeholder={V3.lite_rev_material}
          />
        </label>
        <label>
          {V3.lite_rev_manual_analysis}
          <Input.TextArea
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            autoSize={{ minRows: 4, maxRows: 10 }}
            placeholder={V3.lite_rev_ai_first}
          />
        </label>
      </div>
      <div className="panel padded stack">
        <div className="row wrap">
          <b>{V3.lite_ai_analysis}</b>
          {score ? (
            <span>
              {V3.lite_rev_score}: {score}
            </span>
          ) : null}
        </div>
        <label>
          {V3.lite_rev_summary}
          <Input.TextArea
            value={summary}
            onChange={(event) => setSummary(event.target.value)}
            autoSize={{ minRows: 2, maxRows: 6 }}
          />
        </label>
        <label>
          {V3.lite_rev_intent}
          <Input.TextArea
            value={intent}
            onChange={(event) => setIntent(event.target.value)}
            autoSize={{ minRows: 2, maxRows: 6 }}
          />
        </label>
        <label>
          {V3.lite_rev_gaps}
          <Input.TextArea
            value={gaps}
            onChange={(event) => setGaps(event.target.value)}
            autoSize={{ minRows: 2, maxRows: 6 }}
          />
        </label>
        <label>
          {V3.lite_rev_strengths}
          <Input.TextArea
            value={strengths}
            onChange={(event) => setStrengths(event.target.value)}
            autoSize={{ minRows: 2, maxRows: 6 }}
          />
        </label>
        <label>
          {V3.lite_rev_suggestions}
          <Input.TextArea
            value={suggestions}
            onChange={(event) => setSuggestions(event.target.value)}
            autoSize={{ minRows: 3, maxRows: 8 }}
          />
        </label>
      </div>
      {runner ? (
        <LiteAiRunnerModal
          open
          workflow="interview_review"
          input={runner}
          title={V3.lite_rev_ai}
          onClose={() => setRunner(null)}
          onResult={(result, meta) => applyAi(result, meta.model || meta.mode)}
        />
      ) : null}
    </div>
  );
}
