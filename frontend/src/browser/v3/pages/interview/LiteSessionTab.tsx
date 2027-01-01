// SPDX-License-Identifier: Apache-2.0
/** Mock interview setup, unfinished session resume and recent practice list. */
import { HistoryOutlined, PlusOutlined } from "@ant-design/icons";
import { Alert, App, Button, Input, Select } from "antd";
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import type { AiWorkflowInput, InterviewPrepResult } from "../../../core/ai/types";
import { useBrowserPlatform } from "../../../platform/context";
import { resumeAiTextFromContent } from "../../../domain/resumeDocument";
import { errorText } from "../../../ui/errorText";
import { useV3 } from "../../ui/context";
import LiteAiRunnerModal from "../ai/LiteAiRunnerModal";
import {
  bankForJob,
  builtinQuestions,
  GENERIC_JOB_VALUE,
  jobOptionLabel,
  jobSelectOptions,
  listBanks,
  listLiteJobs,
  listLiteResumes,
  NO_RESUME_VALUE,
  resolveRounds,
  resumeSelectOptions,
  roundOptions,
  roundValueFor,
  uniqueQuestions,
  type RoundPlan,
} from "./liteBankRepo";
import { LiteActiveSessionCard, LiteHistoryModal, LiteRecentSessions } from "./LiteSessionLists";
import type { BankRecord, LiteJob, LiteResume } from "./liteRepoShared";
import { addMessage, createSession, deleteSession, listSessions } from "./liteSessionRepo";
import type { InterviewSession } from "./liteRepoShared";

interface Picked {
  code: string;
  label: string;
}

interface GenRunner {
  input: AiWorkflowInput;
  source: string;
  spec: RoundPlan;
}

function labelOf(options: Picked[], code: string): string {
  return (options.find((item) => item.code === code) ?? options[0]).label;
}

/** Select options keyed by the stable code, so only the label is ever displayed. */
function optionsOf(items: Picked[]): { value: string; label: string }[] {
  return items.map((item) => ({ value: item.code, label: item.label }));
}

export default function LiteSessionTab({ initialJobId }: { initialJobId?: number | null } = {}) {
  const platform = useBrowserPlatform();
  const { t } = useI18n();
  const { go, message } = useV3();
  const { modal } = App.useApp();
  const [jobs, setJobs] = useState<LiteJob[]>([]);
  const [resumes, setResumes] = useState<LiteResume[]>([]);
  const [banks, setBanks] = useState<BankRecord[]>([]);
  const [sessions, setSessions] = useState<InterviewSession[]>([]);
  const [jobKey, setJobKey] = useState("");
  const [resumeKey, setResumeKey] = useState(NO_RESUME_VALUE);
  const [typeCode, setTypeCode] = useState("comprehensive");
  const [styleCode, setStyleCode] = useState("strict");
  const [diffCode, setDiffCode] = useState("medium");
  const [rounds, setRounds] = useState("6");
  const [source, setSource] = useState("builtin");
  const [focus, setFocus] = useState("");
  const [histOpen, setHistOpen] = useState(false);
  const [runner, setRunner] = useState<GenRunner | null>(null);
  const [error, setError] = useState("");

  const typeOptions: Picked[] = useMemo(
    () => [
      { code: "comprehensive", label: V3.lite_iv_type_comprehensive },
      { code: "technical", label: V3.lite_iv_type_technical },
      { code: "project", label: V3.lite_iv_type_project },
      { code: "star", label: V3.lite_iv_type_star },
      { code: "hr", label: V3.lite_iv_type_hr },
      { code: "case", label: V3.lite_iv_type_case },
      { code: "english", label: V3.lite_iv_type_english },
      { code: "stress", label: V3.lite_iv_type_stress },
    ],
    [],
  );
  const styleOptions: Picked[] = useMemo(
    () => [
      { code: "strict", label: V3.lite_iv_style_strict },
      { code: "gentle", label: V3.lite_iv_style_gentle },
      { code: "probe", label: V3.lite_iv_style_probe },
      { code: "pressure", label: V3.lite_iv_style_pressure },
    ],
    [],
  );
  const diffOptions: Picked[] = useMemo(
    () => [
      { code: "easy", label: V3.lite_iv_diff_easy },
      { code: "medium", label: V3.lite_iv_diff_medium },
      { code: "hard", label: V3.lite_iv_diff_hard },
    ],
    [],
  );

  const reloadSessions = async () => {
    setSessions(await listSessions(platform.db, { limit: 60 }));
  };

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const [jobRows, resumeRows, bankRows, sessionRows] = await Promise.all([
          listLiteJobs(platform.db),
          listLiteResumes(platform.db),
          listBanks(platform.db),
          listSessions(platform.db, { limit: 60 }),
        ]);
        if (!alive) return;
        setJobs(jobRows);
        setResumes(resumeRows);
        setBanks(bankRows);
        setSessions(sessionRows);
        setJobKey((prev) => {
          if (prev) return prev;
          // Deep link from a job card (?job=<id>): preselect that exact job id, never a name match.
          const linked =
            initialJobId != null ? jobRows.find((job) => job.id === initialJobId) : null;
          if (linked) return String(linked.id);
          return jobRows[0] ? String(jobRows[0].id) : GENERIC_JOB_VALUE;
        });
      } catch (cause) {
        if (alive) setError(errorText(t, cause));
      }
    })();
    return () => {
      alive = false;
    };
  }, [initialJobId, platform, t]);

  // Selections are resolved strictly by database id: a missing id means "no selection",
  // never a silent fallback to another entry that happens to share the same title.
  const selectedJob = jobs.find((job) => String(job.id) === jobKey) ?? null;
  const selectedResume = resumes.find((resume) => String(resume.id) === resumeKey) ?? null;
  const bank = bankForJob(banks, selectedJob?.id ?? null);
  const jobLabel = selectedJob ? jobOptionLabel(selectedJob) : V3.lite_iv_generic;
  const jobOptions = useMemo(() => jobSelectOptions(jobs, V3.lite_iv_generic), [jobs]);
  const resumeOptions = useMemo(
    () => resumeSelectOptions(resumes, V3.lite_iv_no_resume),
    [resumes],
  );
  const jobValue = selectedJob ? String(selectedJob.id) : GENERIC_JOB_VALUE;
  const resumeValue = selectedResume ? String(selectedResume.id) : NO_RESUME_VALUE;
  const sourceLabels: Picked[] = [
    { code: "builtin", label: V3.lite_iv_source_builtin },
    ...(bank ? [{ code: "bank", label: V3.lite_iv_source_bank }] : []),
    { code: "manual", label: V3.lite_iv_source_manual },
    { code: "direct", label: V3.lite_iv_source_direct },
  ];
  const effectiveSource = source === "bank" && !bank ? "builtin" : source;
  const builtinBank = useMemo(() => builtinQuestions(typeCode), [typeCode]);
  const bankQuestions = useMemo(() => (bank ? uniqueQuestions(bank.groups) : []), [bank]);
  // Rounds that can really be completed: null for AI-generated plans (no fixed bank cap).
  const available =
    effectiveSource === "bank"
      ? bankQuestions.length
      : effectiveSource === "builtin"
        ? builtinBank.length
        : null;
  const roundValue = roundValueFor(rounds, available);

  const startSession = async (
    plan: string[],
    usedSource: string,
    model: string,
    spec: RoundPlan,
  ) => {
    if (plan.length === 0) {
      message.error(V3.lite_iv_bank_empty);
      return;
    }
    const jobText = selectedJob
      ? [selectedJob.description, selectedJob.requirements, selectedJob.additional_info]
          .filter((item) => item.trim() !== "")
          .join("\n\n")
      : "";
    const resumeText = selectedResume ? resumeAiTextFromContent(selectedResume.content) : "";
    const aiMode = usedSource === "manual" || usedSource === "direct";
    // AI turns keep asking dynamically, so the chosen rounds are honoured; offline
    // practice never announces more rounds than the plan really contains.
    const total = aiMode ? spec.rounds : Math.min(spec.rounds, plan.length);
    const questions = plan.slice(0, total);
    const id = await createSession(platform.db, {
      title: `${jobLabel} ${labelOf(typeOptions, typeCode)}`,
      job_id: selectedJob?.id ?? null,
      job_title: selectedJob?.title ?? V3.lite_iv_generic,
      company: selectedJob?.company ?? "",
      resume_id: selectedResume?.id ?? null,
      resume_title: selectedResume?.title ?? "",
      job_material_name: selectedJob?.title ?? V3.lite_iv_generic,
      job_material_text: jobText,
      resume_material_name: selectedResume?.title ?? "",
      resume_material_text: resumeText,
      duration_seconds: 0,
      interview_type: labelOf(typeOptions, typeCode),
      difficulty: labelOf(diffOptions, diffCode),
      interviewer_style: labelOf(styleOptions, styleCode),
      rounds: total,
      rounds_min: aiMode ? spec.roundsMin : null,
      persona: "",
      focus: focus.trim(),
      model,
      report: {
        source: usedSource,
        answered: 0,
        total,
        _state: {
          plan: questions,
          currentIndex: 0,
          askedFollowUp: false,
          elapsed: 0,
          answeredCount: 0,
          done: false,
          paused: false,
          rev: 0,
        },
      },
    });
    await addMessage(platform.db, id, {
      role: "assistant",
      content: questions[0],
      context: { kind: "question", index: 0 },
    });
    go(`/interview?tab=session&session=${id}`);
  };

  const start = () => {
    setError("");
    const spec = resolveRounds(roundValue, available);
    if (effectiveSource === "bank") {
      void startSession(bankQuestions.slice(0, spec.rounds), "bank", bank?.model || "manual", spec);
      return;
    }
    if (effectiveSource === "builtin") {
      void startSession(builtinBank.slice(0, spec.rounds), "builtin", "builtin", spec);
      return;
    }
    const input: AiWorkflowInput = {
      job: selectedJob
        ? {
            id: selectedJob.id,
            title: selectedJob.title,
            company: selectedJob.company,
            description: [
              selectedJob.description,
              selectedJob.requirements,
              selectedJob.additional_info,
            ]
              .filter((item) => item.trim() !== "")
              .join("\n\n"),
          }
        : undefined,
      resume: selectedResume
        ? {
            id: selectedResume.id,
            title: selectedResume.title,
            text: resumeAiTextFromContent(selectedResume.content),
          }
        : undefined,
      instructions: `count=${spec.rounds}; type=${labelOf(typeOptions, typeCode)}; style=${labelOf(styleOptions, styleCode)}; difficulty=${labelOf(diffOptions, diffCode)}; focus=${focus.trim()}`,
    };
    setRunner({
      input,
      source: effectiveSource,
      spec,
    });
  };

  const activeSession = sessions.find((item) => item.status === "active") ?? null;
  const recent = sessions.slice(0, 6);
  const answeredText = (() => {
    if (!activeSession) return "";
    const raw = activeSession.report._state;
    const state = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    return V3.lite_iv_answered_n
      .replace(V3.lite_ph_n, String(Number(state.answeredCount) || 0))
      .replace(V3.lite_ph_m, String(activeSession.rounds || 1));
  })();

  const removeSession = (item: InterviewSession) => {
    modal.confirm({
      title: V3.lite_iv_delete_session_title,
      content: V3.lite_iv_delete_session_body.replace(
        V3.lite_ph_name,
        item.title || item.job_title || V3.lite_iv_generic,
      ),
      okText: V3.lite_iv_delete_session_confirm,
      cancelText: V3.lite_cancel,
      okButtonProps: { danger: true },
      onOk: async () => {
        await deleteSession(platform.db, item.id);
        message.success(V3.lite_iv_delete_session_confirm);
        await reloadSessions();
      },
    });
  };

  const openSession = (item: InterviewSession) => {
    setHistOpen(false);
    go(`/interview?tab=session&session=${item.id}`);
  };

  return (
    <div className="homecols">
      <div className="panel">
        <div className="panelhead">
          <b>{V3.lite_iv_setup}</b>
        </div>
        <div className="padded stack" data-dirty-ignore>
          {error ? <Alert type="error" showIcon title={error} /> : null}
          <div className="formgrid">
            <label>
              {V3.lite_iv_job}
              <Select
                aria-label={V3.lite_iv_job}
                value={jobValue}
                options={jobOptions}
                popupMatchSelectWidth={false}
                onChange={(value: string) => {
                  setJobKey(value);
                  if (source === "bank") setSource("builtin");
                }}
              />
            </label>
            <label>
              {V3.lite_iv_resume}
              <Select
                aria-label={V3.lite_iv_resume}
                value={resumeValue}
                options={resumeOptions}
                popupMatchSelectWidth={false}
                onChange={(value: string) => {
                  const found = resumes.find((resume) => String(resume.id) === value);
                  setResumeKey(found ? String(found.id) : NO_RESUME_VALUE);
                }}
              />
            </label>
            <label>
              {V3.lite_iv_type}
              <Select
                aria-label={V3.lite_iv_type}
                value={typeCode}
                options={optionsOf(typeOptions)}
                popupMatchSelectWidth={false}
                onChange={(value: string) => setTypeCode(value)}
              />
            </label>
            <label>
              {V3.lite_iv_style}
              <Select
                aria-label={V3.lite_iv_style}
                value={styleCode}
                options={optionsOf(styleOptions)}
                popupMatchSelectWidth={false}
                onChange={(value: string) => setStyleCode(value)}
              />
            </label>
            <label>
              {V3.lite_iv_difficulty}
              <Select
                aria-label={V3.lite_iv_difficulty}
                value={diffCode}
                options={optionsOf(diffOptions)}
                popupMatchSelectWidth={false}
                onChange={(value: string) => setDiffCode(value)}
              />
            </label>
            <label>
              {V3.lite_iv_rounds}
              <Select
                aria-label={V3.lite_iv_rounds}
                value={roundValue}
                options={roundOptions(available, V3.lite_iv_round_auto)}
                popupMatchSelectWidth={false}
                onChange={(value: string) => setRounds(value)}
              />
            </label>
            <label>
              {V3.lite_iv_source}
              <Select
                aria-label={V3.lite_iv_source}
                value={effectiveSource}
                options={optionsOf(sourceLabels)}
                popupMatchSelectWidth={false}
                onChange={(value: string) => setSource(value)}
              />
            </label>
          </div>
          <Input.TextArea
            value={focus}
            onChange={(event) => setFocus(event.target.value)}
            placeholder={V3.lite_iv_focus_ph}
            autoSize={{ minRows: 2, maxRows: 5 }}
            aria-label={V3.lite_iv_focus_ph}
          />
          <div className="row wrap between">
            <span className="muted">{V3.lite_iv_text_hint}</span>
            <Button type="primary" icon={<PlusOutlined />} onClick={start}>
              {V3.lite_iv_start}
            </Button>
          </div>
        </div>
      </div>
      <div className="stack">
        <div className="row end">
          <Button icon={<HistoryOutlined />} onClick={() => setHistOpen(true)}>
            {V3.lite_iv_history}
          </Button>
        </div>
        <LiteActiveSessionCard
          session={activeSession}
          answeredText={answeredText}
          onOpen={openSession}
        />
        <LiteRecentSessions items={recent} onOpen={openSession} onRemove={removeSession} />
      </div>
      <LiteHistoryModal
        open={histOpen}
        items={sessions}
        onOpen={openSession}
        onClose={() => setHistOpen(false)}
      />
      {runner ? (
        <LiteAiRunnerModal
          open
          workflow="interview_prep"
          input={runner.input}
          title={V3.lite_iv_start}
          onClose={() => setRunner(null)}
          onResult={(result, meta) => {
            const prep = result as InterviewPrepResult;
            const plan = prep.groups
              .flatMap((group) => group.questions.map((item) => item.question))
              .filter((item) => item.trim() !== "")
              .slice(0, runner.spec.rounds);
            setRunner(null);
            if (plan.length === 0) {
              message.error(V3.lite_iv_empty_sessions);
              return;
            }
            void startSession(plan, runner.source, meta.model || meta.mode, runner.spec);
          }}
        />
      ) : null}
    </div>
  );
}
