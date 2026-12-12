// SPDX-License-Identifier: Apache-2.0
/**
 * 个性化题库（Q-10 · #17）的任务结果与输入草稿。
 *
 * 两件事放一处，因为它们是同一个需求的上下半段：
 * 1. **结果交回**：任务跑完时后端把 `{groups, notes}` 放进 `result_ref`，轮询层通过
 *    `registerAiTaskResultSink` 把它交回这里。面板不再拿 Promise——这正是"切页继续"
 *    的前提：任务活在服务端，面板关掉也照样跑完，回来时从这里取结果。
 * 2. **输入草稿**：补充要求 / 题量档位 / 难度 / 是否参考个人资料。切页回来时这四项
 *    不该被重置成默认值（那是"我刚才调好的参数呢"最常见的抱怨）。
 *
 * 结果里**没有**岗位与简历的标题、也没有 `job_id`（后端 handler 只回题目与备注），
 * 所以发起时把这几项一起记下来，结果回来时配对补上——否则面板摘要与自动落库的历史
 * 记录都会丢掉"这份题库属于哪个岗位"。
 */
import type { QuestionBankDifficulty, QuestionBankOut, QuestionBankPerType } from "../../types";
import { registerAiTaskResultSink } from "../../utils/aiTaskResultSink";

/** 本 kind 的后端结果形状（加上发起时的岗位 / 简历标识）。 */
export interface QuestionBankTaskResult {
  taskId: number;
  jobId: number | null;
  resumeId: number | null;
  jobTitle: string;
  company: string;
  resumeTitle: string;
  groups: QuestionBankOut["groups"];
  notes: string[];
}

/** 发起任务时随任务记下的"这次生成的是哪份材料"。 */
export interface QuestionBankTaskMeta {
  jobId: number | null;
  resumeId: number | null;
  jobTitle: string;
  company: string;
  resumeTitle: string;
}

/** 未提交的生成参数（切页回来后恢复）。 */
export interface QuestionBankDraft {
  requirements: string;
  perType: QuestionBankPerType;
  difficulty: QuestionBankDifficulty;
  includeProfile: boolean;
}

/** 本任务的 kind（与后端 `AI_TASK_KIND_QUESTION_BANK` 逐字一致）。 */
export const QUESTION_BANK_TASK_KIND = "question_bank";

const INPUT_STORAGE_KEY = "resumeforge.questionBank.params.v1";

/** 三个难度值是**后端协议值**（与 `QuestionBankDifficulty` 同源），不参与翻译。 */
// i18n-ok: 协议值，不翻译
const DIFFICULTIES: readonly string[] = ["简单", "中等", "困难"];

/** 把草稿里读到的难度收敛成合法值：认不出来的按"不限"处理，绝不把脏值带进请求。 */
function normalizeDifficulty(value: unknown): QuestionBankDifficulty {
  return typeof value === "string" && DIFFICULTIES.includes(value)
    ? (value as QuestionBankDifficulty)
    : "";
}

/** 在飞任务的元信息，按 taskId 配对结果（结果本身只带题目与备注）。 */
const requests = new Map<number, QuestionBankTaskMeta>();

let latest: QuestionBankTaskResult | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

/** 订阅"有新结果"（面板卸载时退订）。 */
export function subscribeQuestionBankResult(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 当前待取的结果；`null` = 没有。 */
export function getQuestionBankResult(): QuestionBankTaskResult | null {
  return latest;
}

/**
 * 取走结果（画完界面后必须调用，否则下次打开面板会再回填一次同样的题库）。
 *
 * 带 `taskId` 时只认那一条：两轮生成交错时，晚到的旧结果不该覆盖新结果。
 */
export function clearQuestionBankResult(taskId?: number): void {
  if (!latest) return;
  if (taskId !== undefined && latest.taskId !== taskId) return;
  latest = null;
  emit();
}

/** 记下本次任务的岗位 / 简历标识（发起后、结果回来前调用）。 */
export function beginQuestionBankRequest(taskId: number, meta: QuestionBankTaskMeta): void {
  requests.set(taskId, meta);
}

/** 读回未提交的生成参数；没有、或存储不可用（隐私模式）返回 `null`。 */
export function readQuestionBankDraft(): QuestionBankDraft | null {
  try {
    const raw = sessionStorage.getItem(INPUT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<QuestionBankDraft>;
    return {
      requirements: typeof parsed.requirements === "string" ? parsed.requirements : "",
      perType: parsed.perType === "few" || parsed.perType === "many" ? parsed.perType : "normal",
      difficulty: normalizeDifficulty(parsed.difficulty),
      // 缺省就是"参考个人资料"：只有明确写了 false 才算关掉。
      includeProfile: parsed.includeProfile !== false,
    };
  } catch {
    return null;
  }
}

/** 记下未提交的生成参数；存储不可用时静默放弃（不能因为存草稿失败挡住生成）。 */
export function writeQuestionBankDraft(draft: QuestionBankDraft): void {
  try {
    sessionStorage.setItem(INPUT_STORAGE_KEY, JSON.stringify(draft));
  } catch {
    /* 隐私模式 / 配额满：草稿只是便利，不该打断主流程 */
  }
}

/** 清掉参数草稿（面板被显式"重置参数"时用）。 */
export function clearQuestionBankDraft(): void {
  try {
    sessionStorage.removeItem(INPUT_STORAGE_KEY);
  } catch {
    /* 同上 */
  }
}

/**
 * 接收一次任务结果（sink 本体，也供测试直接调用）。
 *
 * 生产路径由轮询层在任务完成时 `dispatchAiTaskResult(kind, id, result_ref)` 触发；
 * 测试直接调它，避免为了"造一次结果"而把整套轮询搬进组件测试。
 */
export function applyQuestionBankResult(
  taskId: number,
  data: Record<string, unknown> | null,
): void {
  const meta = requests.get(taskId);
  requests.delete(taskId);
  // 结果里若带了岗位 / 简历标识就以它为准（后端补齐转发后即生效）；没带则用发起时记下的。
  const text = (value: unknown, fallback: string): string =>
    typeof value === "string" && value ? value : fallback;
  const id = (value: unknown, fallback: number | null): number | null =>
    typeof value === "number" ? value : fallback;
  latest = {
    taskId,
    jobId: id(data?.job_id, meta?.jobId ?? null),
    resumeId: id(data?.resume_id, meta?.resumeId ?? null),
    jobTitle: text(data?.job_title, meta?.jobTitle ?? ""),
    company: text(data?.company, meta?.company ?? ""),
    resumeTitle: text(data?.resume_title, meta?.resumeTitle ?? ""),
    groups: Array.isArray(data?.groups) ? (data.groups as QuestionBankOut["groups"]) : [],
    notes: Array.isArray(data?.notes) ? (data.notes as string[]) : [],
  };
  emit();
}

registerAiTaskResultSink(QUESTION_BANK_TASK_KIND, applyQuestionBankResult);
