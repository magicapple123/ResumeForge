// SPDX-License-Identifier: Apache-2.0
/**
 * 面试域的任务结果交回点（Q-10 · #12 轮次 / #13 改答 / #27 题目分析）。
 *
 * 三件事共用一处，因为它们是同一条链路的不同段：任务活在服务端（切页也照跑），跑完把
 * 结果放进 `ai_task.result_ref`，轮询层经 `registerAiTaskResultSink` 派发到这里；组件
 * 从 `get*Result()` 取走。
 *
 * **为什么结果里带着整场会话**：#12/#13 的业务结果本来就要落库（面试官那句话写进
 * `interview_message`），handler 顺手把刷新后的 `InterviewDetail` 一起交回来——界面据此
 * 一次更新到位，不必再多打一次 `GET /interview/{id}`。切页回来时页面会自己重拉会话，
 * 那时看到的就是完整这一轮（这正是"整轮回来"方案的关键：落库是权威，sink 只是加速）。
 *
 * 与 `claimDraftStore` 同一约定：sink 在模块顶层登记（ESM 只求值一次），组件卸载后再
 * 到达的结果不会落空。
 */
import type { DrillAnswerResult, InterviewAnalysis, InterviewDetail } from "../../types";
import { registerAiTaskResultSink } from "../../utils/aiTaskResultSink";

/** 与后端 `AI_TASK_KIND_INTERVIEW_TURN` 逐字一致。 */
export const INTERVIEW_TURN_TASK_KIND = "interview_turn";
/** 与后端 `AI_TASK_KIND_INTERVIEW_REVISE` 逐字一致。 */
export const INTERVIEW_REVISE_TASK_KIND = "interview_revise";
/** 与后端 `AI_TASK_KIND_INTERVIEW_QUESTION_ANALYSIS` 逐字一致。 */
export const INTERVIEW_ANALYSIS_TASK_KIND = "interview_question_analysis";
/** 与后端 `AI_TASK_KIND_DRILL_ANSWER` 逐字一致（面试深挖的一轮）。 */
export const DRILL_ANSWER_TASK_KIND = "drill_answer";
/** 与后端 `AI_TASK_KIND_TRANSCRIBE` 逐字一致（语音转写）。 */
export const TRANSCRIBE_TASK_KIND = "transcribe";

/** 一轮问答的任务结果（与后端 `InterviewAnswerResult` 同形）。 */
export interface InterviewTurnTaskResult {
  taskId: number;
  session: InterviewDetail;
  feedback: string;
  finished: boolean;
  needsReport: boolean;
}

/** 语音转写的任务结果（与后端 `TranscribeResult` 同形）。 */
export interface TranscribeTaskResult {
  taskId: number;
  text: string;
  providerHost: string;
}

/** 深挖一轮的任务结果（与后端 `DrillAnswerResult` 同形）。 */
export interface DrillAnswerTaskResult extends DrillAnswerResult {
  taskId: number;
}

/** 题目分析的任务结果。 */
export interface InterviewAnalysisTaskResult {
  taskId: number;
  analysis: InterviewAnalysis;
}

const turnListeners = new Set<() => void>();
const analysisListeners = new Set<() => void>();
const drillListeners = new Set<() => void>();
let turnLatest: InterviewTurnTaskResult | null = null;
let analysisLatest: InterviewAnalysisTaskResult | null = null;
let drillLatest: DrillAnswerTaskResult | null = null;
let transcribeLatest: TranscribeTaskResult | null = null;
/** 已经转写完、但当时没有组件在等的那一段文字（切页回来的语音备忘录据此接上）。 */
let pendingTranscribeText: string | null = null;
const transcribeWaiters = new Map<number, (result: TranscribeTaskResult) => void>();
const transcribeFailures = new Map<number, (error: Error) => void>();

function emit(listeners: Set<() => void>): void {
  for (const listener of listeners) listener();
}

/** 订阅"有新的一轮结果"。
 *
 * 订阅时**立刻补一次**：任务在服务端跑完时界面可能正切在别的页（订阅者已卸载），结果
 * 留在 store 里；切回来重新订阅的那一刻就该把它接上，而不是等下一次派发。
 */
export function subscribeInterviewTurnResult(listener: () => void): () => void {
  turnListeners.add(listener);
  listener();
  return () => {
    turnListeners.delete(listener);
  };
}

/** 当前待取的一轮结果；`null` = 没有。 */
export function getInterviewTurnResult(): InterviewTurnTaskResult | null {
  return turnLatest;
}

/** 取走一轮结果（写完界面后必须调用，否则会重复回填同一轮）。 */
export function clearInterviewTurnResult(taskId?: number): void {
  if (!turnLatest) return;
  if (taskId !== undefined && turnLatest.taskId !== taskId) return;
  turnLatest = null;
  emit(turnListeners);
}

/** 接收一次轮次结果（sink 本体，也供测试直接调用）。 */
export function applyInterviewTurnResult(
  taskId: number,
  data: Record<string, unknown> | null,
): void {
  const session = data?.session as InterviewDetail | undefined;
  if (!session) return;
  const finished = Boolean(data?.finished);
  turnLatest = {
    taskId,
    session,
    feedback: typeof data?.feedback === "string" ? data.feedback : "",
    finished,
    // 旧后端不带这个字段时退回看会话本身：已结束且没有报告，同样是"等用户决定"。
    needsReport:
      typeof data?.needs_report === "boolean"
        ? data.needs_report
        : finished && Object.keys(session?.report ?? {}).length === 0,
  };
  emit(turnListeners);
}

/** 订阅"有新的题目分析结果"（订阅时立刻补一次，理由同上）。 */
export function subscribeInterviewAnalysisResult(listener: () => void): () => void {
  analysisListeners.add(listener);
  listener();
  return () => {
    analysisListeners.delete(listener);
  };
}

/** 当前待取的题目分析结果；`null` = 没有。 */
export function getInterviewAnalysisResult(): InterviewAnalysisTaskResult | null {
  return analysisLatest;
}

/** 取走分析结果（写完界面后必须调用）。 */
export function clearInterviewAnalysisResult(taskId?: number): void {
  if (!analysisLatest) return;
  if (taskId !== undefined && analysisLatest.taskId !== taskId) return;
  analysisLatest = null;
  emit(analysisListeners);
}

/** 接收一次题目分析结果（sink 本体，也供测试直接调用）。 */
export function applyInterviewAnalysisResult(
  taskId: number,
  data: Record<string, unknown> | null,
): void {
  const analysis = data?.analysis as InterviewAnalysis | undefined;
  if (!analysis) return;
  analysisLatest = { taskId, analysis };
  emit(analysisListeners);
}

/** 订阅"有新的深挖结果"（订阅时立刻补一次，理由同上）。 */
export function subscribeDrillAnswerResult(listener: () => void): () => void {
  drillListeners.add(listener);
  listener();
  return () => {
    drillListeners.delete(listener);
  };
}

/** 当前待取的深挖结果；`null` = 没有。 */
export function getDrillAnswerResult(): DrillAnswerTaskResult | null {
  return drillLatest;
}

/** 取走深挖结果（写完界面后必须调用）。 */
export function clearDrillAnswerResult(taskId?: number): void {
  if (!drillLatest) return;
  if (taskId !== undefined && drillLatest.taskId !== taskId) return;
  drillLatest = null;
  emit(drillListeners);
}

/** 接收一次深挖结果（sink 本体，也供测试直接调用）。 */
export function applyDrillAnswerResult(
  taskId: number,
  data: Record<string, unknown> | null,
): void {
  const session = data?.session as DrillAnswerResult["session"] | undefined;
  if (!session) return;
  drillLatest = {
    taskId,
    status: (data?.status as DrillAnswerResult["status"]) ?? "not_covered",
    evidence_found: Array.isArray(data?.evidence_found) ? (data.evidence_found as string[]) : [],
    missing: Array.isArray(data?.missing) ? (data.missing as string[]) : [],
    contradictions: Array.isArray(data?.contradictions) ? (data.contradictions as string[]) : [],
    feedback: typeof data?.feedback === "string" ? data.feedback : "",
    finished: Boolean(data?.finished),
    session,
  };
  emit(drillListeners);
}

registerAiTaskResultSink(INTERVIEW_TURN_TASK_KIND, applyInterviewTurnResult);
registerAiTaskResultSink(INTERVIEW_REVISE_TASK_KIND, applyInterviewTurnResult);
registerAiTaskResultSink(INTERVIEW_ANALYSIS_TASK_KIND, applyInterviewAnalysisResult);
// ===== #28 语音转写 =====

/**
 * 等一次转写任务的结果。
 *
 * 两种到达顺序都要接住：
 * - 先订阅、后完成（正常路径）→ 挂在 waiter 上；
 * - 先完成、后订阅（切页回来 / 刷新恢复）→ 直接从 `transcribeLatest` 取。
 */
export function awaitTranscribeResult(taskId: number): Promise<TranscribeTaskResult> {
  if (transcribeLatest?.taskId === taskId) {
    const result = transcribeLatest;
    clearTranscribeResult(taskId);
    return Promise.resolve(result);
  }
  return new Promise((resolve, reject) => {
    transcribeWaiters.set(taskId, resolve);
    transcribeFailures.set(taskId, reject);
  });
}

/** 任务失败/被取消：让等待方 reject（而不是永远挂着）。 */
export function failTranscribeResult(taskId: number, message: string): void {
  const reject = transcribeFailures.get(taskId);
  transcribeWaiters.delete(taskId);
  transcribeFailures.delete(taskId);
  reject?.(new Error(message));
}

/** 取走转写结果（等待方已消化时也必须调，避免下次误取）。 */
export function clearTranscribeResult(taskId?: number): void {
  if (!transcribeLatest) return;
  if (taskId !== undefined && transcribeLatest.taskId !== taskId) return;
  transcribeLatest = null;
}

/** 转写成功时记下这段文字，供"切页回来"的语音备忘录接上。 */
export function consumePendingTranscribeText(): string | null {
  const text = pendingTranscribeText;
  pendingTranscribeText = null;
  return text;
}

/** 接收一次转写结果（sink 本体，也供测试直接调用）。 */
export function applyTranscribeResult(
  taskId: number,
  data: Record<string, unknown> | null,
): void {
  const text = typeof data?.text === "string" ? data.text.trim() : "";
  const result: TranscribeTaskResult = {
    taskId,
    text,
    providerHost: typeof data?.provider_host === "string" ? data.provider_host : "",
  };
  // 有等待方就直接交给它；没有（组件已卸载）就留一份，等它回来取。
  const waiter = transcribeWaiters.get(taskId);
  transcribeWaiters.delete(taskId);
  transcribeFailures.delete(taskId);
  if (waiter) {
    waiter(result);
    return;
  }
  transcribeLatest = result;
  if (text) pendingTranscribeText = text;
}

registerAiTaskResultSink(DRILL_ANSWER_TASK_KIND, applyDrillAnswerResult);
registerAiTaskResultSink(TRANSCRIBE_TASK_KIND, applyTranscribeResult);
