// SPDX-License-Identifier: Apache-2.0
import { Button, Modal, Progress, Space, Typography } from "antd";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { getAiTask } from "../../api/aiTasks";
import { currentDatasetScope } from "../../api/datasetScope";
import { getJobMatchBatchTask } from "../../api/jobs";
import ErrorState from "../../components/common/ErrorState";
import { useBackgroundTasks } from "../../hooks/useBackgroundTasks";
import { useJobMatchBackgroundTasks } from "../../hooks/useJobMatchBackgroundTasks";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { attachTaskUi } from "../../utils/backgroundTasks";
import { updateFromAiTask } from "../../utils/backgroundTasks.adapters";
import { isTerminalTaskStatus } from "../../utils/backgroundTasks.types";
import { jobMatchHistoryDeepLink } from "../../utils/taskDeepLinks";
import { isDocumentHidden } from "../../utils/visibility";
import {
  matchBatchProgress,
  readTaskProgressKey,
  TASK_PROGRESS_PARAM,
  type ProgressTask,
  type TaskProgressKey,
  type TaskProgressRouteState,
} from "./taskProgressRoute";

const GenerateResumeModal = lazy(() => import("../resume/generate/GenerateResumeModal"));
const REFRESH_MS = 1500;

async function fetchProgress(task: ProgressTask): Promise<ProgressTask> {
  if ("requestedCount" in task) {
    const latest = await getJobMatchBatchTask(task.id);
    return {
      ...task,
      status: latest.status,
      requestedCount: latest.requested_count,
      completedCount: latest.completed_count,
      failedCount: latest.failed_count,
      currentJobTitle: latest.current_job_title,
      message: latest.message,
      error: latest.error,
      batchId: latest.batch_id,
    };
  }
  const latest = await getAiTask(task.id);
  if (latest.kind !== task.kind) throw new Error(t("backgroundTasks.status.unknown"));
  return {
    ...task,
    ...updateFromAiTask(latest),
    label: latest.label || task.label,
    resultData: null,
    unknown: false,
  };
}

function TaskProgressDialog({ initial, onClose }: { initial: ProgressTask; onClose: () => void }) {
  useLocale();
  const navigate = useNavigate();
  const [task, setTask] = useState(initial);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const detach = "key" in initial ? attachTaskUi(initial.key) : undefined;
    let closed = false;
    let timer: number | undefined;
    const refresh = async () => {
      try {
        const latest = await fetchProgress(initial);
        if (closed) return;
        setTask(latest);
        if (isTerminalTaskStatus(latest.status)) return;
      } catch (cause) {
        if (!closed)
          setError(cause instanceof Error ? cause.message : t("backgroundTasks.status.unknown"));
        return;
      }
      schedule();
    };
    const schedule = () => {
      timer = window.setTimeout(() => {
        if (isDocumentHidden()) schedule();
        else void refresh();
      }, REFRESH_MS);
    };
    void refresh();
    return () => {
      closed = true;
      window.clearTimeout(timer);
      detach?.();
    };
  }, [attempt, initial]);

  const batch = "requestedCount" in task ? task : null;
  const result = isTerminalTaskStatus(task.status)
    ? "deepLink" in task
      ? task.deepLink
      : task.batchId === null
        ? null
        : jobMatchHistoryDeepLink()
    : null;
  const cancelText = t("backgroundTasks.toast.cancelled", { name: task.label });
  const status =
    task.error ||
    task.message ||
    (task.status === "completed"
      ? t("backgroundTasks.notice.done.title")
      : task.status === "cancelled"
        ? cancelText
        : task.status === "failed"
          ? t("backgroundTasks.status.unknown")
          : t("backgroundTasks.status.preparing"));

  return (
    <Modal open title={t("backgroundTasks.progress.title")} footer={null} onCancel={onClose}>
      <Space orientation="vertical" style={{ width: "100%" }}>
        <Typography.Text strong>{task.label}</Typography.Text>
        {error ? (
          <ErrorState
            description={error}
            onRetry={() => {
              setError("");
              setAttempt((value) => value + 1);
            }}
          />
        ) : (
          <>
            <Typography.Text type={task.status === "failed" ? "danger" : undefined}>
              {status}
            </Typography.Text>
            {"progressPercent" in task && task.progressPercent !== null ? (
              <Progress percent={task.progressPercent} />
            ) : null}
            {batch ? (
              <Typography.Text type="secondary">
                {t("backgroundTasks.progress.processed", {
                  done: batch.completedCount + batch.failedCount,
                  total: batch.requestedCount,
                })}
                {batch.currentJobTitle
                  ? ` · ${t("backgroundTasks.progress.currentJob", { title: batch.currentJobTitle })}`
                  : ""}
              </Typography.Text>
            ) : null}
            {result ? (
              <Button type="link" onClick={() => navigate(result)}>
                {t("backgroundTasks.action.view")}
              </Button>
            ) : null}
          </>
        )}
      </Space>
    </Modal>
  );
}

function initialProgress({ kind, id }: TaskProgressKey): ProgressTask {
  const label = t("backgroundTasks.progress.title");
  const pending = { label, status: "pending" as const, message: "", error: "" };
  if (typeof id === "string") {
    return {
      ...pending,
      kind: "job_match_batch",
      id,
      requestedCount: 0,
      completedCount: 0,
      failedCount: 0,
      currentJobTitle: "",
      batchId: null,
    };
  }
  return {
    ...pending,
    kind,
    id,
    key: `${kind}#${id}`,
    progressPercent: null,
    receivedChars: 0,
    resumeId: null,
    refId: null,
    deepLink: null,
    resultData: null,
    unknown: false,
  };
}

function RoutedTaskProgress({
  taskKey,
  snapshot,
  onClose,
}: {
  taskKey: TaskProgressKey;
  snapshot: ProgressTask | undefined;
  onClose: () => void;
}) {
  const tasks = useBackgroundTasks();
  const batches = useJobMatchBackgroundTasks();
  const [task] = useState(() => {
    if (snapshot?.id === taskKey.id && snapshot.kind === taskKey.kind) return snapshot;
    if (taskKey.kind === "job_match_batch") {
      const batch = batches.find((entry) => entry.id === taskKey.id);
      if (batch) return matchBatchProgress(batch);
    }
    return (
      tasks.find((entry) => entry.kind === taskKey.kind && entry.id === taskKey.id) ??
      initialProgress(taskKey)
    );
  });
  if (task.kind === "resume_generate" && typeof task.id === "number") {
    return (
      <Suspense fallback={null}>
        <GenerateResumeModal
          open
          job={null}
          initialTitle={task.label}
          reopenTaskId={task.id}
          onClose={onClose}
        />
      </Suspense>
    );
  }
  return <TaskProgressDialog initial={task} onClose={onClose} />;
}

export default function BackgroundTaskProgress() {
  const location = useLocation();
  const navigate = useNavigate();
  const state = location.state as TaskProgressRouteState | null;
  const close = useCallback(() => {
    const { pathname, search, hash } = location;
    const query = new URLSearchParams(search);
    query.delete(TASK_PROGRESS_PARAM);
    void navigate({ pathname, search: query.toString(), hash }, { replace: true, state: null });
  }, [location, navigate]);
  const taskKey = readTaskProgressKey(new URLSearchParams(location.search));
  if (!taskKey || (state?.taskProgress && state.datasetScope !== currentDatasetScope()))
    return null;
  return (
    <RoutedTaskProgress
      key={`${taskKey.dataset}:${taskKey.kind}:${taskKey.id}`}
      taskKey={taskKey}
      snapshot={state?.taskProgress}
      onClose={close}
    />
  );
}
