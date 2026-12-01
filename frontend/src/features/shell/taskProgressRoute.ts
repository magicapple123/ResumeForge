// SPDX-License-Identifier: Apache-2.0
import type { NavigateFunction } from "react-router-dom";
import { currentDatasetScope } from "../../api/datasetScope";
import { readActiveDatasetId } from "../../utils/datasetScope";
import type { BackgroundTask } from "../../utils/backgroundTasks.types";
import type { JobMatchBackgroundTaskView } from "../../utils/jobMatchBackgroundTasks";

export type ProgressTask =
  BackgroundTask | (JobMatchBackgroundTaskView & { kind: "job_match_batch" });

export interface TaskProgressRouteState {
  taskProgress: ProgressTask;
  datasetScope: string | null;
}

export const TASK_PROGRESS_PARAM = "background_task";

export interface TaskProgressKey {
  dataset: string;
  kind: string;
  id: number | string;
}

export function readTaskProgressKey(query: URLSearchParams): TaskProgressKey | null {
  const raw = query.get(TASK_PROGRESS_PARAM);
  if (!raw) return null;
  const [dataset, kind, id, extra] = raw.split(":");
  if (dataset !== readActiveDatasetId() || !kind || !id || extra !== undefined) return null;
  if (kind === "job_match_batch") return /^[\w-]+$/.test(id) ? { dataset, kind, id } : null;
  const numericId = Number(id);
  return /^\d+$/.test(id) && Number.isSafeInteger(numericId) && numericId > 0
    ? { dataset, kind, id: numericId }
    : null;
}

export function taskProgressPath(task: ProgressTask): string {
  switch (task.kind) {
    case "job_match":
    case "job_analysis":
    case "job_match_batch":
      return "/jobs";
    case "resume_generate":
      return "jobId" in task && task.jobId != null ? "/jobs" : "/resumes";
    case "resume_risk":
    case "resume_rewrite":
      return "/resumes";
    case "webform_fill":
      return "/webform";
    default:
      return "/assistant";
  }
}

export function openTaskProgress(navigate: NavigateFunction, task: ProgressTask): void {
  // Keep only the fields needed to render running progress in navigation state.
  const snapshot = "resultData" in task ? { ...task, resultData: null } : task;
  const state: TaskProgressRouteState = {
    taskProgress: snapshot,
    datasetScope: currentDatasetScope(),
  };
  const query = new URLSearchParams({
    [TASK_PROGRESS_PARAM]: `${readActiveDatasetId()}:${task.kind}:${task.id}`,
  });
  void navigate({ pathname: taskProgressPath(task), search: query.toString() }, { state });
}

export function matchBatchProgress(task: JobMatchBackgroundTaskView): ProgressTask {
  return { ...task, kind: "job_match_batch" };
}
