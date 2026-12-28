// SPDX-License-Identifier: Apache-2.0
/** /ai: browser AI workspace with direct API calls or offline manual prompt collaboration. */
import { Alert } from "antd";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import ErrorState from "../../../components/common/ErrorState";
import LoadingBlock from "../../../components/common/LoadingBlock";
import type { MessageKey } from "../../../i18n";
import { useI18n } from "../../../i18n/i18nContext";
import { buildAiWorkflowInput, isAiInputReady } from "../../domain/aiContext";
import { parseResumeDocument, type BrowserResumeDocument } from "../../domain/resumeDocument";
import type { ProfileEntryRow } from "../../domain/profileEntries";
import { useBrowserPlatform } from "../../platform/context";
import PageHeader from "../../ui/PageHeader";
import { errorText } from "../../ui/errorText";
import { resolveAiScopes } from "../../core/ai/workflows";
import type { AiMode, AiWorkflowId, AiWorkflowInput } from "../../core/ai/types";
import { usePwaUi } from "../pwa/usePwaUi";
import {
  listAiJobs,
  listAiProfileRows,
  listAiResumes,
  type AiJobOption,
  type AiResumeOption,
} from "./aiRepository";
import {
  parseDeepLink,
  polishFieldOptions,
  profileBlockCount,
  ROUTES,
  type PolishFieldOption,
} from "./aiViewModel";
import AiConfigCard from "./AiConfigCard";
import AiConsentModal from "./AiConsentModal";
import AiHistoryCard from "./AiHistoryCard";
import AiHistoryDetailModal from "./AiHistoryDetailModal";
import AiPromptOutput from "./AiPromptOutput";
import AiResultPanel from "./AiResultPanel";
import AiWorkflowCard from "./AiWorkflowCard";
import { useAiApply } from "./useAiApply";
import { useAiConfig } from "./useAiConfig";
import { useAiHistory } from "./useAiHistory";
import { useAiRun } from "./useAiRun";
import "./ai.css";

type DataStatus = "loading" | "ready" | "error";

export default function AiPage() {
  const platform = useBrowserPlatform();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { t } = useI18n();
  const { offline } = usePwaUi(platform.pwa);
  const configApi = useAiConfig(platform, offline);
  const historyApi = useAiHistory(platform);

  const [dataStatus, setDataStatus] = useState<DataStatus>("loading");
  const [dataError, setDataError] = useState<unknown>(null);
  const [jobs, setJobs] = useState<AiJobOption[]>([]);
  const [resumes, setResumes] = useState<AiResumeOption[]>([]);
  const [profileRows, setProfileRows] = useState<ProfileEntryRow[]>([]);
  const [dataAttempt, setDataAttempt] = useState(0);
  const [workflow, setWorkflow] = useState<AiWorkflowId>("jd_analysis");
  const [mode, setMode] = useState<AiMode>("direct");
  const [jobId, setJobId] = useState<number | null>(null);
  const [resumeId, setResumeId] = useState<number | null>(null);
  const [polishFieldKey, setPolishFieldKey] = useState<string | null>(null);
  const [includeJobContext, setIncludeJobContext] = useState(false);
  const [instructions, setInstructions] = useState("");
  const initializedRef = useRef(false);

  useEffect(() => {
    let alive = true;
    setDataStatus("loading");
    setDataError(null);
    Promise.all([
      listAiJobs(platform.db),
      listAiResumes(platform.db),
      listAiProfileRows(platform.db),
    ]).then(
      ([nextJobs, nextResumes, nextProfile]) => {
        if (!alive) return;
        setJobs(nextJobs);
        setResumes(nextResumes);
        setProfileRows(nextProfile);
        setDataStatus("ready");
      },
      (caught: unknown) => {
        if (!alive) return;
        setDataError(caught);
        setDataStatus("error");
      },
    );
    return () => {
      alive = false;
    };
  }, [platform, dataAttempt]);

  const refreshResumes = useCallback(async () => {
    try {
      setResumes(await listAiResumes(platform.db));
    } catch {
      // Best-effort refresh; the applied write already succeeded.
    }
  }, [platform]);

  const selectedJob = useMemo(() => jobs.find((job) => job.id === jobId) ?? null, [jobs, jobId]);
  const selectedResume = useMemo(
    () => resumes.find((resume) => resume.id === resumeId) ?? null,
    [resumes, resumeId],
  );
  const selectedResumeDoc = useMemo<BrowserResumeDocument | null>(
    () => (selectedResume ? parseResumeDocument(selectedResume.content) : null),
    [selectedResume],
  );
  const polishFields = useMemo<PolishFieldOption[]>(
    () => polishFieldOptions(selectedResumeDoc),
    [selectedResumeDoc],
  );
  const selectedField = useMemo(
    () => polishFields.find((field) => field.key === polishFieldKey) ?? null,
    [polishFields, polishFieldKey],
  );
  const input: AiWorkflowInput = useMemo(
    () =>
      buildAiWorkflowInput({
        workflow,
        job: selectedJob,
        resume: selectedResume,
        profileRows,
        selectionText: workflow === "resume_polish" ? (selectedField?.value ?? "") : undefined,
        includeJobContext: workflow === "resume_polish" ? includeJobContext : false,
        instructions,
      }),
    [
      workflow,
      selectedJob,
      selectedResume,
      profileRows,
      selectedField,
      includeJobContext,
      instructions,
    ],
  );
  const inputKey = useMemo(() => JSON.stringify({ workflow, input }), [workflow, input]);
  const scopes = useMemo(() => resolveAiScopes(workflow, input).dataTypes, [workflow, input]);
  const profileBlocks = useMemo(() => profileBlockCount(input.profileText ?? ""), [input]);
  const ready = useMemo(() => isAiInputReady(workflow, input), [workflow, input]);
  const missing = useMemo<MessageKey[]>(() => {
    const list: MessageKey[] = [];
    const hasJob = Boolean(
      input.job && (input.job.description || input.job.requirements || input.job.title),
    );
    const hasResume = Boolean(input.resume?.text.trim());
    const hasSelection = Boolean(input.selectionText?.trim());
    if (
      workflow === "jd_analysis" ||
      workflow === "job_match" ||
      workflow === "resume_generate" ||
      workflow === "interview_prep"
    ) {
      if (!hasJob) list.push("browserAi.workbench.missingJob");
    }
    if (workflow === "resume_polish") {
      if (!hasSelection) list.push("browserAi.workbench.missingField");
      if (includeJobContext && !hasJob) list.push("browserAi.workbench.missingJob");
    }
    if ((workflow === "job_match" || workflow === "interview_prep") && !hasResume)
      list.push("browserAi.workbench.missingResume");
    if (workflow === "resume_generate" && !input.profileText?.trim())
      list.push("browserAi.workbench.missingProfile");
    return list;
  }, [workflow, input, includeJobContext]);

  // Deep links: /ai?workflow=<id>&jobId=<n>&resumeId=<n>; invalid ids are ignored by parseDeepLink.
  useEffect(() => {
    if (initializedRef.current || dataStatus !== "ready") return;
    initializedRef.current = true;
    const link = parseDeepLink(searchParams, jobs, resumes);
    setWorkflow(link.workflow);
    setJobId(link.jobId);
    setResumeId(link.resumeId);
    setIncludeJobContext(false);
    setPolishFieldKey(null);
  }, [dataStatus, searchParams, jobs, resumes]);

  useEffect(() => {
    if (workflow !== "resume_polish") return;
    if (polishFieldKey && polishFields.some((field) => field.key === polishFieldKey)) return;
    setPolishFieldKey(polishFields[0]?.key ?? null);
  }, [workflow, polishFieldKey, polishFields]);

  const run = useAiRun({
    workflow,
    offline,
    effectiveMode: offline ? "manual" : mode,
    input,
    inputKey,
    ready,
    resumeId,
    selectedResume,
    selectedField,
    configApi,
  });
  const apply = useAiApply({ result: run.result, profileRows, refreshResumes, historyApi });
  const effectiveMode: AiMode = offline ? "manual" : mode;
  const go = useCallback((path: string) => navigate(path), [navigate]);
  const handleWorkflowChange = useCallback(
    (next: AiWorkflowId) => {
      if (next === workflow) return;
      setWorkflow(next);
      setIncludeJobContext(false);
      setPolishFieldKey(null);
      run.clearOutput();
    },
    [workflow, run],
  );

  const retryPage = () => {
    setDataAttempt((value) => value + 1);
    configApi.reload();
  };
  const pageLoading = dataStatus === "loading" || configApi.status === "loading";
  const pageError = dataStatus === "error" || configApi.status === "error";
  if (pageLoading) {
    return (
      <div className="bp-page browser-ai-page" data-testid="ai-page">
        <PageHeader
          title={t("browserAi.page.title")}
          description={t("browserAi.page.description")}
        />
        <LoadingBlock tip={t("browserAi.page.loading")} />
      </div>
    );
  }
  if (pageError) {
    return (
      <div className="bp-page browser-ai-page" data-testid="ai-page">
        <PageHeader
          title={t("browserAi.page.title")}
          description={t("browserAi.page.description")}
        />
        <ErrorState
          description={
            dataError || configApi.loadError
              ? errorText(t, dataError ?? configApi.loadError)
              : t("browserAi.page.loadError")
          }
          onRetry={retryPage}
          retryLabel={t("browserCommon.common.retry")}
        />
      </div>
    );
  }
  const draft = configApi.draft;
  const config = configApi.config;
  if (!draft || !config) {
    return (
      <div className="bp-page browser-ai-page" data-testid="ai-page">
        <PageHeader
          title={t("browserAi.page.title")}
          description={t("browserAi.page.description")}
        />
        <LoadingBlock tip={t("browserAi.page.loading")} />
      </div>
    );
  }

  return (
    <div className="bp-page browser-ai-page" data-testid="ai-page">
      <PageHeader title={t("browserAi.page.title")} description={t("browserAi.page.description")} />
      {offline ? (
        <Alert
          type="warning"
          showIcon
          title={t("browserAi.page.offlineTitle")}
          description={t("browserAi.page.offlineBody")}
          data-testid="ai-offline-alert"
        />
      ) : null}
      <AiConfigCard
        draft={draft}
        keyStatus={configApi.keyStatus}
        keyInput={configApi.keyInput}
        remember={configApi.remember}
        offline={offline}
        saving={configApi.saving}
        testing={configApi.testing}
        testResult={configApi.testResult}
        configError={configApi.configError}
        dirty={configApi.dirty}
        onDraftChange={configApi.updateDraft}
        onKeyInputChange={configApi.setKeyInput}
        onRememberChange={configApi.setRemember}
        onSave={() => void configApi.save()}
        onTest={() => void configApi.test()}
        onDeleteKey={() => void configApi.deleteKey()}
      />
      <AiWorkflowCard
        workflow={workflow}
        effectiveMode={effectiveMode}
        offline={offline}
        jobs={jobs}
        resumes={resumes}
        jobId={jobId}
        resumeId={resumeId}
        polishFields={polishFields}
        polishFieldKey={polishFieldKey}
        includeJobContext={includeJobContext}
        instructions={instructions}
        profileBlocks={profileBlocks}
        missing={missing}
        scopes={scopes}
        running={run.running}
        promptBusy={run.promptBusy}
        consentState={run.consentState}
        onModeChange={setMode}
        onWorkflowChange={handleWorkflowChange}
        onJobChange={setJobId}
        onResumeChange={(next) => {
          setResumeId(next);
          setPolishFieldKey(null);
        }}
        onPolishFieldChange={setPolishFieldKey}
        onIncludeJobContextChange={setIncludeJobContext}
        onInstructionsChange={setInstructions}
        onRun={() => void run.handleRun()}
        onCancelRun={run.handleCancelRun}
        onPreparePrompt={() => void run.handlePreparePrompt()}
        onRevokeConsent={run.handleRevokeConsent}
        onNavigate={go}
      />
      <AiPromptOutput
        mode={effectiveMode}
        prompt={run.prompt}
        promptFresh={run.promptFresh}
        copying={run.copying}
        rawText={run.rawText}
        parseError={run.parseError}
        onCopyPrompt={() => void run.handleCopyPrompt()}
        onRawChange={run.handleRawChange}
        onParse={() => void run.handleParse()}
      />
      <AiResultPanel
        result={run.result}
        runError={run.runError}
        applied={apply.applied}
        appliedTitle={apply.appliedTitle}
        applyBusy={apply.applyBusy}
        applyError={apply.applyError}
        savedHistory={apply.savedHistory}
        historyBusy={apply.historyBusy}
        onSaveHistory={() => void apply.handleSaveHistory()}
        onCreateResume={() => void apply.handleCreateResume()}
        onWriteBack={() => void apply.handleWriteBack()}
        onSavePrep={() => void apply.handleSavePrep()}
        onOpenResumes={() => go(ROUTES.resumes)}
        onOpenPrep={() => go(`${ROUTES.interview}?tab=prep`)}
      />
      <AiHistoryCard
        status={historyApi.status}
        entries={historyApi.entries}
        error={historyApi.error}
        deletingId={apply.deletingHistoryId}
        clearing={apply.clearingHistory}
        onReload={historyApi.reload}
        onView={apply.setViewingEntry}
        onDelete={(entry) => void apply.handleDeleteHistory(entry)}
        onClear={apply.handleClearHistory}
      />
      <AiConsentModal
        open={run.consentOpen}
        state={run.consentSnapshot ?? run.consentState}
        provider={run.consentMeta?.provider ?? config.provider}
        baseUrl={run.consentMeta?.baseUrl ?? config.baseUrl}
        model={run.consentMeta?.model ?? config.model}
        confirming={run.consentConfirming}
        onCancel={run.handleConsentCancel}
        onConfirm={() => void run.handleConsentConfirm()}
      />
      <AiHistoryDetailModal
        entry={apply.viewingEntry}
        onClose={() => apply.setViewingEntry(null)}
      />
    </div>
  );
}
