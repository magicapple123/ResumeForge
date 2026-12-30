// SPDX-License-Identifier: Apache-2.0
/** Mock interview setup, unfinished session resume and recent practice list. */
import { HistoryOutlined, PlusOutlined } from "@ant-design/icons";
import { Alert, App, Button, Input } from "antd";
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import type { AiWorkflowInput, InterviewPrepResult } from "../../../core/ai/types";
import { useBrowserPlatform } from "../../../platform/context";
import { resumeAiTextFromContent } from "../../../domain/resumeDocument";
import { errorText } from "../../../ui/errorText";
import { useV3 } from "../../ui/context";
import LiteAiRunnerModal from "../ai/LiteAiRunnerModal";
import { flattenQuestions, listBanks, listLiteJobs, listLiteResumes } from "./liteBankRepo";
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
}

function labelOf(options: Picked[], code: string): string {
  return (options.find((item) => item.code === code) ?? options[0]).label;
}

function codeOf(options: Picked[], label: string): string {
  return (options.find((item) => item.label === label) ?? options[0]).code;
}

function builtinQuestions(): string[] {
  return [
    V3.lite_iv_builtin_1,
    V3.lite_iv_builtin_2,
    V3.lite_iv_builtin_3,
    V3.lite_iv_builtin_4,
    V3.lite_iv_builtin_5,
    V3.lite_iv_builtin_6,
    V3.lite_iv_builtin_7,
    V3.lite_iv_builtin_8,
  ];
}

export default function LiteSessionTab() {
  const platform = useBrowserPlatform();
  const { t } = useI18n();
  const { go, message } = useV3();
  const { modal } = App.useApp();
  const [jobs, setJobs] = useState<LiteJob[]>([]);
  const [resumes, setResumes] = useState<LiteResume[]>([]);
  const [banks, setBanks] = useState<BankRecord[]>([]);
  const [sessions, setSessions] = useState<InterviewSession[]>([]);
  const [jobKey, setJobKey] = useState("");
  const [resumeKey, setResumeKey] = useState("none");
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
        setJobKey((prev) => prev || (jobRows[0] ? String(jobRows[0].id) : "generic"));
      } catch (cause) {
        if (alive) setError(errorText(t, cause));
      }
    })();
    return () => {
      alive = false;
    };
  }, [platform, t]);

  const selectedJob = jobs.find((job) => String(job.id) === jobKey) ?? null;
  const selectedResume = resumes.find((resume) => String(resume.id) === resumeKey) ?? null;
  const bank = banks.find(
    (item) =>
      (selectedJob && item.job_id === selectedJob.id) ||
      item.job_title === (selectedJob?.title || V3.lite_iv_generic),
  );
  const jobLabel = selectedJob?.title || V3.lite_iv_generic;
  const jobOptions = [...jobs.map((job) => job.title), V3.lite_iv_generic];
  const resumeOptions = [V3.lite_iv_no_resume, ...resumes.map((resume) => resume.title)];
  const sourceLabels: Picked[] = [
    { code: "builtin", label: V3.lite_iv_source_builtin },
    ...(bank ? [{ code: "bank", label: V3.lite_iv_source_bank }] : []),
    { code: "manual", label: V3.lite_iv_source_manual },
    { code: "direct", label: V3.lite_iv_source_direct },
  ];
  const effectiveSource = source === "bank" && !bank ? "builtin" : source;
  const roundOptions = Array.from({ length: 8 }, (_, index) => String(index + 3));

  const startSession = async (plan: string[], usedSource: string, model: string) => {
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
    const total = Number(rounds) || plan.length;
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
      persona: "",
      focus: focus.trim(),
      model,
      report: {
        source: usedSource,
        answered: 0,
        total,
        _state: {
          plan,
          currentIndex: 0,
          askedFollowUp: false,
          elapsed: 0,
          answeredCount: 0,
          done: false,
        },
      },
    });
    await addMessage(platform.db, id, {
      role: "assistant",
      content: plan[0],
      context: { kind: "question", index: 0 },
    });
    go(`/interview?tab=session&session=${id}`);
  };

  const start = () => {
    setError("");
    const roundsCount = Number(rounds) || 6;
    if (effectiveSource === "bank") {
      const plan = bank
        ? flattenQuestions(bank.groups)
            .map((item) => item.question)
            .slice(0, roundsCount)
        : [];
      void startSession(plan, "bank", bank?.model || "manual");
      return;
    }
    if (effectiveSource === "builtin") {
      void startSession(builtinQuestions().slice(0, roundsCount), "builtin", "builtin");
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
      instructions: `count=${roundsCount}; type=${labelOf(typeOptions, typeCode)}; style=${labelOf(styleOptions, styleCode)}; difficulty=${labelOf(diffOptions, diffCode)}; focus=${focus.trim()}`,
    };
    setRunner({
      input,
      source: effectiveSource,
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
              <select
                className="wide"
                value={jobLabel}
                onChange={(event) => {
                  const found = jobs.find((job) => job.title === event.target.value);
                  setJobKey(found ? String(found.id) : "generic");
                  if (source === "bank") setSource("builtin");
                }}
              >
                {jobOptions.map((label, index) => (
                  <option key={`${label}-${index}`} value={label}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {V3.lite_iv_resume}
              <select
                className="wide"
                value={selectedResume ? selectedResume.title : V3.lite_iv_no_resume}
                onChange={(event) => {
                  if (event.target.value === V3.lite_iv_no_resume) setResumeKey("none");
                  else {
                    const found = resumes.find((resume) => resume.title === event.target.value);
                    setResumeKey(found ? String(found.id) : "none");
                  }
                }}
              >
                {resumeOptions.map((label, index) => (
                  <option key={`${label}-${index}`} value={label}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {V3.lite_iv_type}
              <select
                className="wide"
                value={labelOf(typeOptions, typeCode)}
                onChange={(event) => setTypeCode(codeOf(typeOptions, event.target.value))}
              >
                {typeOptions.map((item) => (
                  <option key={item.code} value={item.label}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {V3.lite_iv_style}
              <select
                className="wide"
                value={labelOf(styleOptions, styleCode)}
                onChange={(event) => setStyleCode(codeOf(styleOptions, event.target.value))}
              >
                {styleOptions.map((item) => (
                  <option key={item.code} value={item.label}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {V3.lite_iv_difficulty}
              <select
                className="wide"
                value={labelOf(diffOptions, diffCode)}
                onChange={(event) => setDiffCode(codeOf(diffOptions, event.target.value))}
              >
                {diffOptions.map((item) => (
                  <option key={item.code} value={item.label}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {V3.lite_iv_rounds}
              <select
                className="wide"
                value={rounds}
                onChange={(event) => setRounds(event.target.value)}
              >
                {roundOptions.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {V3.lite_iv_source}
              <select
                className="wide"
                value={labelOf(sourceLabels, effectiveSource)}
                onChange={(event) => setSource(codeOf(sourceLabels, event.target.value))}
              >
                {sourceLabels.map((item) => (
                  <option key={item.code} value={item.label}>
                    {item.label}
                  </option>
                ))}
              </select>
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
              .slice(0, Number(rounds) || 6);
            setRunner(null);
            if (plan.length === 0) {
              message.error(V3.lite_iv_empty_sessions);
              return;
            }
            void startSession(plan, runner.source, meta.model || meta.mode);
          }}
        />
      ) : null}
    </div>
  );
}
