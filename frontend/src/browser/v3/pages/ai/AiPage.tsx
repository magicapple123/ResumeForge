// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** AI workspace (S39/S41/S59/S60): manual prompt collaboration and direct model calls on real data. */
import { SettingOutlined } from "@ant-design/icons";
import { Button, Segmented } from "antd";
import { useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import { useI18n } from "../../../../i18n/i18nContext";
import type { AiWorkflowId } from "../../../core/ai/types";
import { isAiWorkflowId } from "../../../core/ai/workflows";
import { buildAiWorkflowInput, isAiInputReady } from "../../../domain/aiContext";
import { parseResumeDocument } from "../../../domain/resumeDocument";
import { listAiJobs, listAiProfileRows, listAiResumes } from "../../../features/ai/aiRepository";
import { polishFieldOptions } from "../../../features/ai/aiViewModel";
import { useBrowserPlatform } from "../../../platform/context";
import { errorText } from "../../../ui/errorText";
import { useV3 } from "../../ui/context";
import { useAsyncData } from "../../ui/data";
import { Action, Heading, Pick } from "../../ui/primitives";
import AiConsentPanel from "./AiConsentPanel";
import AiFormPanel from "./AiFormPanel";
import AiHistoryPanel from "./AiHistoryPanel";
import AiManualPanel from "./AiManualPanel";
import AiResultPanel from "./AiResultPanel";
import { AI_TABS, MODE_TEXT, needsResume, sampleAnswer, tabOf, workflowOfTab } from "./aiLogic";
import type { AiTab } from "./aiLogic";
import { useAiRun } from "./useAiRun";
import "./ai.css";

export default function AiPage() {
  const platform = useBrowserPlatform();
  const { t } = useI18n();
  const { go, open, small, message } = useV3();
  const place = useLocation();
  const params = useMemo(() => new URLSearchParams(place.search), [place.search]);

  const workflow = useMemo<AiWorkflowId>(() => {
    const tabValue = params.get(V3.s_tab);
    const fromTab = tabValue ? workflowOfTab(tabValue) : null;
    if (fromTab) return fromTab;
    const raw = params.get(V3.s_workflow);
    return isAiWorkflowId(raw) ? raw : "jd_analysis";
  }, [params]);
  const currentTab = tabOf(workflow);

  const data = useAsyncData(async () => {
    const [jobs, resumes, profileRows] = await Promise.all([
      listAiJobs(platform.db),
      listAiResumes(platform.db),
      listAiProfileRows(platform.db),
    ]);
    return { jobs, resumes, profileRows };
  }, [platform]);
  const jobs = data.data?.jobs ?? [];
  const resumes = data.data?.resumes ?? [];
  const profileRows = data.data?.profileRows ?? [];
  const configData = useAsyncData(() => platform.ai.getConfig(), [platform]);

  const [inited, setInited] = useState(false);
  const [jobId, setJobId] = useState<number | null>(null);
  const [resumeId, setResumeId] = useState<number | null>(null);
  const [instructions, setInstructions] = useState("");
  const [promptText, setPromptText] = useState("");

  // Deep-link defaults (`?workflow=&job_id=&resumeId=`) are applied once the real lists arrive.
  useEffect(() => {
    if (inited || !data.data) return;
    const jobParam = Number(params.get("job_id") ?? params.get("jobId") ?? "");
    const resumeParam = Number(params.get("resume_id") ?? params.get("resumeId") ?? "");
    const job = data.data.jobs.find((item) => item.id === jobParam) ?? data.data.jobs[0] ?? null;
    const resume =
      data.data.resumes.find((item) => item.id === resumeParam) ?? data.data.resumes[0] ?? null;
    setJobId(job?.id ?? null);
    setResumeId(resume?.id ?? null);
    setInited(true);
  }, [data.data, inited, params]);

  const job = jobs.find((item) => item.id === jobId) ?? null;
  const resume = resumes.find((item) => item.id === resumeId) ?? null;

  const polishTarget = useMemo(() => {
    if (workflow !== "resume_polish" || !resume) return null;
    const fields = polishFieldOptions(parseResumeDocument(resume.content));
    return (
      fields.find((field) =>
        /\u7b80\u4ecb|\u603b\u7ed3|\u81ea\u6211\u8bc4\u4ef7|summary/i.test(field.label),
      ) ??
      fields.find((field) => field.value.trim() !== "") ??
      null
    );
  }, [workflow, resume]);

  const input = useMemo(
    () =>
      buildAiWorkflowInput({
        workflow,
        job,
        resume,
        profileRows,
        selectionText: polishTarget?.value ?? "",
        includeJobContext: false,
        instructions,
      }),
    [workflow, job, resume, profileRows, polishTarget, instructions],
  );
  const ready = isAiInputReady(workflow, input);

  // The prompt always reflects the current selection, so consent never covers stale content.
  useEffect(() => {
    let alive = true;
    if (!ready) {
      setPromptText("");
      return;
    }
    void platform.ai
      .preparePrompt(workflow, input)
      .then((bundle) => {
        if (alive) setPromptText(bundle.promptText);
      })
      .catch(() => {
        if (alive) setPromptText("");
      });
    return () => {
      alive = false;
    };
  }, [platform, workflow, input, ready]);

  const run = useAiRun({
    workflow,
    input,
    ready,
    provider: configData.data?.provider ?? "",
    model: configData.data?.model ?? "",
    promptText,
    jobId: job?.id ?? null,
    jobTitle: job?.title ?? "",
    jobCompany: job?.company ?? "",
    resumeId: resume?.id ?? null,
    resumeTitle: resume?.title ?? "",
    instructions,
    polishKey: polishTarget?.key ?? null,
    polishLabel: polishTarget?.label ?? "",
    resumes,
    profileRows,
  });

  const hasResult = run.result !== null;
  useEffect(() => {
    if (!hasResult) return;
    document.querySelector(".aiResult")?.scrollIntoView({ block: "nearest" });
  }, [hasResult]);

  const applyLabel =
    workflow === "interview_prep"
      ? V3.s_64f96e53
      : workflow === "resume_generate" || workflow === "resume_polish"
        ? V3.s_7c83721d
        : V3.s_05ea9411;

  return (
    <>
      <Heading
        title={V3.s_247ce472}
        extra={
          <Action className="configure" icon={<SettingOutlined />} onClick={() => open("model")}>
            {V3.s_592dbb29}
          </Action>
        }
      />
      <div className="row between wrap aimethod">
        <Segmented
          value={MODE_TEXT[run.api]}
          onChange={(value) => run.changeApi(value === V3.s_6e24c2cc ? "direct" : "manual")}
          options={[V3.s_dd408055, V3.s_6e24c2cc]}
        />
        <span className="muted">{run.api === "manual" ? V3.s_ecb7f5e8 : V3.s_01aba8d1}</span>
      </div>
      <div className="two aiTwo">
        {small ? (
          <Pick
            label={V3.s_e1c617d6}
            className="wide"
            value={currentTab}
            onChange={(value) => {
              const next = value as AiTab;
              if (next === currentTab) return;
              run.reset();
              go(`/ai?tab=${encodeURIComponent(next)}`);
            }}
            list={AI_TABS}
          />
        ) : (
          <nav className="subnav">
            {AI_TABS.map((name) => (
              <Button
                key={name}
                type="text"
                className={name === currentTab ? "chosen" : ""}
                onClick={() => {
                  if (name === currentTab) return;
                  run.reset();
                  go(`/ai?tab=${encodeURIComponent(name)}`);
                }}
              >
                {name}
              </Button>
            ))}
          </nav>
        )}
        <div className="aiForm">
          <AiFormPanel
            small={small}
            title={small ? null : currentTab}
            jobs={jobs}
            resumes={resumes}
            loading={data.loading}
            jobId={jobId}
            hasJob={job !== null}
            needsResumeSelect={needsResume(workflow)}
            resumeId={resumeId}
            polishHint={
              workflow === "resume_polish" && resume
                ? polishTarget
                  ? V3.t_81e7b28c(polishTarget.label)
                  : V3.s_cceff168
                : null
            }
            instructions={instructions}
            api={run.api}
            ready={ready}
            copying={run.copying}
            showPrompt={run.showPrompt}
            promptText={promptText}
            loadError={data.error ? errorText(t, data.error) : null}
            onJob={(id) => {
              setJobId(id);
              run.reset();
            }}
            onResume={(id) => {
              setResumeId(id);
              run.reset();
            }}
            onInstructions={(value) => {
              setInstructions(value);
              run.invalidateConsent();
            }}
            onCopy={() => void run.copyPrompt()}
            onTogglePrompt={run.togglePrompt}
            onOpenScope={() => void run.openScope()}
            onGo={go}
          />
          {run.api === "manual" ? (
            <AiManualPanel
              small={small}
              rawText={run.rawText}
              parseError={run.parseError}
              ready={ready}
              onRaw={run.setRawText}
              onSample={() => {
                run.setRawText(sampleAnswer(workflow));
                message.info(V3.s_1c63d70b);
              }}
              onPreview={() => void run.previewManual()}
            />
          ) : run.scope ? (
            <AiConsentPanel
              config={run.scope.config}
              state={run.scope.state}
              promptText={promptText}
              agree={run.agree}
              sending={run.sending}
              runError={run.runError}
              ready={ready}
              showPrompt={run.showScopePrompt}
              onTogglePrompt={run.toggleScopePrompt}
              onAgree={run.setAgree}
              onSend={() => void run.sendDirect()}
              onCancel={run.cancelSend}
            />
          ) : null}
        </div>
      </div>

      {run.result ? (
        <AiResultPanel
          workflow={run.result.workflow}
          value={run.result.value}
          applied={run.applied}
          appliedNote={run.appliedNote}
          applying={run.applying}
          applyLabel={applyLabel}
          onChange={run.setResultValue}
          onApply={() => void run.apply()}
          onCollapse={run.collapse}
        />
      ) : null}

      <AiHistoryPanel token={run.historyToken} />
    </>
  );
}
