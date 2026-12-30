// SPDX-License-Identifier: Apache-2.0
/** Lite AI collaboration hub: eight task entries, collaboration mode, unified task history and results. */
import {
  ApartmentOutlined,
  BarChartOutlined,
  CheckCircleOutlined,
  FormOutlined,
  HistoryOutlined,
  ReadOutlined,
  RobotOutlined,
  SearchOutlined,
  SettingOutlined,
} from "@ant-design/icons";
import { Segmented } from "antd";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useI18n } from "../../../../i18n/i18nContext";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import type { AiHistoryEntry, AiMode, AiWorkflowId, AiWorkflowInput } from "../../../core/ai/types";
import { useBrowserPlatform } from "../../../platform/context";
import { errorText } from "../../../ui/errorText";
import { useV3 } from "../../ui/context";
import { Action, Blank, Heading, Panel } from "../../ui/primitives";
import { listLiteJobs, listLiteResumes } from "../interview/liteBankRepo";
import type { LiteJob, LiteResume } from "../interview/liteRepoShared";
import {
  AiHistoryPanel,
  AiTaskGrid,
  type AiTaskItem,
  type AiTaskRow,
  type AnyWorkflow,
} from "./AiTaskSections";
import LiteAiResultModal, { type ResultRecord } from "./LiteAiResultModal";
import LiteAiRunnerModal from "./LiteAiRunnerModal";
import LiteAiTaskSetupModal, { type AiSetupRequest } from "./LiteAiTaskSetupModal";
import LiteJobBatchPanel from "./LiteJobBatchPanel";
import { listTaskLogs } from "./liteAiTaskLog";
import { listBatches, type BatchRecord } from "./liteBatchRepo";

interface SetupState {
  workflow: "jd_analysis" | "job_match" | "job_extract";
  jobId?: number | null;
}
interface RunnerState {
  workflow: AiWorkflowId;
  input: AiWorkflowInput;
  title: string;
}
interface BatchState {
  jobIds: number[];
  batchId?: number | null;
}
const MODE_KEY = "rf.lite.ai.mode";

export default function AiPage() {
  const platform = useBrowserPlatform();
  const { t } = useI18n();
  const { go, message } = useV3();
  const place = useLocation();
  const navigate = useNavigate();
  const [jobs, setJobs] = useState<LiteJob[]>([]);
  const [resumes, setResumes] = useState<LiteResume[]>([]);
  const [batches, setBatches] = useState<BatchRecord[]>([]);
  const [history, setHistory] = useState<AiHistoryEntry[]>([]);
  const [logs, setLogs] = useState(() => listTaskLogs());
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [mode, setMode] = useState<AiMode>(() =>
    typeof localStorage !== "undefined" && localStorage.getItem(MODE_KEY) === "direct"
      ? "direct"
      : "manual",
  );
  const [filter, setFilter] = useState(V3.lite_ai_filter_all);
  const [setup, setSetup] = useState<SetupState | null>(null);
  const [runner, setRunner] = useState<RunnerState | null>(null);
  const [resultRecord, setResultRecord] = useState<ResultRecord | null>(null);
  const [batchState, setBatchState] = useState<BatchState | null>(null);
  const handledQuery = useRef("");

  const refreshAll = async () => {
    const [entries, batchRows] = await Promise.all([
      platform.ai.listHistory(),
      listBatches(platform.db),
    ]);
    setHistory(entries);
    setBatches(batchRows);
    setLogs(listTaskLogs());
  };

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const [jobRows, resumeRows] = await Promise.all([
          listLiteJobs(platform.db),
          listLiteResumes(platform.db),
        ]);
        if (!alive) return;
        setJobs(jobRows);
        setResumes(resumeRows);
        await refreshAll();
        if (alive) setLoaded(true);
      } catch (cause) {
        if (alive) setError(errorText(t, cause));
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [platform]);

  const launchWorkflow = (
    workflow: AnyWorkflow,
    jobId?: number | null,
    resumeId?: number | null,
  ) => {
    if (workflow === "job_compare") {
      setBatchState({ jobIds: jobId ? [jobId] : jobs.slice(0, 2).map((job) => job.id) });
      return;
    }
    if (workflow === "job_extract") {
      go("/jobs?import=1");
      return;
    }
    if (workflow === "jd_analysis" || workflow === "job_match") {
      setSetup({ workflow, jobId: jobId ?? jobs[0]?.id ?? null });
      return;
    }
    if (workflow === "interview_turn") {
      go("/interview");
      return;
    }
    if (workflow === "interview_review") {
      go("/interview?tab=review&new=1");
      return;
    }
    if (workflow === "interview_prep" || workflow === "answer_grade") {
      go("/interview?tab=bank");
      return;
    }
    void resumeId;
  };

  useEffect(() => {
    if (!loaded) return;
    const key = place.search;
    if (handledQuery.current === key) return;
    handledQuery.current = key;
    const params = new URLSearchParams(key);
    const workflowRaw = params.get("workflow") as AnyWorkflow | null;
    const jobsRaw = params.get("jobs") ?? params.get("job_id") ?? params.get("jobId") ?? "";
    const jobIds = jobsRaw
      .split(",")
      .map((value) => Number(value.trim()))
      .filter((value) => Number.isFinite(value) && value > 0);
    const batchId = Number(params.get("batch") ?? "");
    let recognized = false;
    if (Number.isFinite(batchId) && batchId > 0) {
      setBatchState({ jobIds, batchId });
      recognized = true;
    } else if (
      workflowRaw === "job_compare" ||
      jobIds.length > 1 ||
      params.get("tab") === "compare"
    ) {
      setBatchState({ jobIds });
      recognized = true;
    } else if (workflowRaw === "job_extract" && params.get("mode") === "ai") {
      recognized = true;
      launchWorkflow("job_extract");
    } else if (
      workflowRaw === "jd_analysis" ||
      workflowRaw === "job_match" ||
      workflowRaw === "job_extract"
    ) {
      if (workflowRaw === "job_extract") {
        recognized = true;
        go("/jobs?import=1");
      } else {
        recognized = true;
        setSetup({ workflow: workflowRaw, jobId: jobIds[0] ?? jobs[0]?.id ?? null });
      }
    } else if (
      workflowRaw === "interview_prep" ||
      workflowRaw === "answer_grade" ||
      workflowRaw === "interview_turn" ||
      workflowRaw === "interview_review"
    ) {
      recognized = true;
      launchWorkflow(workflowRaw);
    } else if (params.get("tab") === "history") {
      recognized = true;
    }
    if (recognized) navigate("/ai", { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, place.search]);

  const changeMode = (next: AiMode) => {
    setMode(next);
    try {
      localStorage.setItem(MODE_KEY, next);
    } catch {
      // Preference persistence is best-effort; the session still honors the choice.
    }
  };

  const tasks: AiTaskItem[] = [
    {
      label: V3.lite_ai_task_job_extract,
      icon: <FormOutlined />,
      tone: "",
      onClick: () => go("/jobs?import=1"),
    },
    {
      label: V3.lite_ai_task_job_analyze,
      icon: <SearchOutlined />,
      tone: "c1",
      onClick: () => setSetup({ workflow: "jd_analysis", jobId: jobs[0]?.id ?? null }),
    },
    {
      label: V3.lite_ai_task_job_match,
      icon: <BarChartOutlined />,
      tone: "c2",
      onClick: () => setSetup({ workflow: "job_match", jobId: jobs[0]?.id ?? null }),
    },
    {
      label: V3.lite_ai_task_job_batch,
      icon: <ApartmentOutlined />,
      tone: "c3",
      onClick: () => setBatchState({ jobIds: jobs.slice(0, 2).map((job) => job.id) }),
    },
    {
      label: V3.lite_ai_task_interview_prep,
      icon: <ReadOutlined />,
      tone: "",
      onClick: () => go("/interview?tab=bank"),
    },
    {
      label: V3.lite_ai_task_interview_turn,
      icon: <RobotOutlined />,
      tone: "c1",
      onClick: () => go("/interview"),
    },
    {
      label: V3.lite_ai_task_answer_grade,
      icon: <CheckCircleOutlined />,
      tone: "c2",
      onClick: () => go("/interview?tab=bank"),
    },
    {
      label: V3.lite_ai_task_interview_review,
      icon: <HistoryOutlined />,
      tone: "c3",
      onClick: () => go("/interview?tab=review&new=1"),
    },
  ];

  const jobName = (id?: number | null) => jobs.find((job) => job.id === id)?.title ?? "";
  const resumeName = (id?: number | null) =>
    resumes.find((resume) => resume.id === id)?.title ?? "";

  const rows = useMemo<AiTaskRow[]>(() => {
    const collected: AiTaskRow[] = [];
    for (const entry of history) {
      collected.push({
        key: `h-${entry.id}`,
        title: entry.title || V3.lite_ai_result_title,
        date: entry.createdAt,
        state: "done",
        entry,
      });
    }
    for (const batch of batches) {
      collected.push({
        key: `b-${batch.id}`,
        title: V3.lite_ai_task_job_batch,
        date: batch.updated_at || batch.created_at,
        state: batch.completed_count > 0 ? "done" : "failed",
        batch,
      });
    }
    for (const log of logs) {
      collected.push({
        key: `l-${log.id}`,
        title: log.title || V3.lite_ai_result_title,
        date: log.createdAt,
        state: log.status,
        logWorkflow: log.workflow,
        logJobId: log.jobId,
      });
    }
    collected.sort((left, right) => right.date.localeCompare(left.date));
    return collected;
  }, [history, batches, logs]);

  const filteredRows = rows.filter((row) => {
    if (filter === V3.lite_ai_filter_all) return true;
    if (filter === V3.lite_ai_filter_done) return row.state === "done";
    if (filter === V3.lite_ai_filter_failed) return row.state === "failed";
    return row.state === "canceled";
  });

  const handleRetryRow = (row: AiTaskRow) => {
    if (row.logWorkflow) {
      launchWorkflow(row.logWorkflow, row.logJobId);
    } else if (row.batch) {
      setBatchState({
        jobIds: row.batch.items.map((item) => item.job_id),
        batchId: row.batch.id,
      });
    } else if (row.entry) {
      launchWorkflow(row.entry.workflow, row.entry.jobId);
    } else {
      message.info(V3.lite_ai_no_history);
    }
  };

  const handleSetupRun = (request: AiSetupRequest) => {
    setSetup(null);
    setRunner({
      workflow: request.workflow,
      input: request.input,
      title: request.title,
    });
  };

  return (
    <>
      <Heading
        title={V3.s_247ce472}
        extra={
          <Action
            className="configure"
            icon={<SettingOutlined />}
            onClick={() => go("/settings?tab=ai")}
          >
            {V3.lite_ai_open_settings}
          </Action>
        }
      />
      {error ? (
        <Panel>
          <div className="padded">
            <Blank title={error} />
          </div>
        </Panel>
      ) : null}
      {batchState ? (
        <LiteJobBatchPanel
          initialJobIds={batchState.jobIds}
          initialBatchId={batchState.batchId ?? null}
          mode={mode}
          onBack={() => setBatchState(null)}
          onChanged={() => void refreshAll()}
        />
      ) : (
        <>
          <Panel title={V3.lite_ai_method}>
            <div className="lp row wrap">
              <Segmented
                options={[
                  { label: V3.lite_ai_manual, value: "manual" },
                  { label: V3.lite_ai_direct, value: "direct" },
                ]}
                value={mode}
                onChange={(value) => changeMode(value as AiMode)}
              />
              <span className="muted">
                {mode === "direct" ? V3.lite_ai_direct : V3.lite_ai_manual_hint}
              </span>
            </div>
          </Panel>
          <AiTaskGrid tasks={tasks} />
          <AiHistoryPanel
            rows={filteredRows}
            filter={filter}
            onFilter={setFilter}
            jobName={jobName}
            resumeName={resumeName}
            onViewEntry={(entry) =>
              setResultRecord({
                workflow: entry.workflow,
                title: entry.title || V3.lite_ai_result_title,
                result: entry.result,
                mode: entry.mode === "direct" ? V3.lite_ai_direct : V3.lite_ai_manual,
                model: entry.model,
                promptText: entry.promptText,
                rawText: entry.rawText,
              })
            }
            onViewBatch={(batch) =>
              setBatchState({
                jobIds: batch.items.map((item) => item.job_id),
                batchId: batch.id,
              })
            }
            onRetry={handleRetryRow}
          />
        </>
      )}
      {setup ? (
        <LiteAiTaskSetupModal
          workflow={setup.workflow}
          jobs={jobs}
          resumes={resumes}
          initialJobId={setup.jobId ?? null}
          mode={mode}
          onClose={() => setSetup(null)}
          onRun={handleSetupRun}
        />
      ) : null}
      {runner ? (
        <LiteAiRunnerModal
          open
          workflow={runner.workflow}
          input={runner.input}
          title={runner.title}
          initialMode={mode}
          onClose={() => setRunner(null)}
          onResult={(result, meta) => {
            setResultRecord({
              workflow: runner.workflow,
              title: runner.title,
              result,
              mode: meta.mode === "direct" ? V3.lite_ai_direct : V3.lite_ai_manual,
              model: meta.model,
              rawText: meta.rawText,
            });
            void refreshAll();
          }}
          onHistoryChange={() => void refreshAll()}
        />
      ) : null}
      <LiteAiResultModal record={resultRecord} onClose={() => setResultRecord(null)} />
    </>
  );
}
