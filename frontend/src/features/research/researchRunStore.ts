// SPDX-License-Identifier: Apache-2.0
/**
 * 公司调研（Q-10 · #23）的任务结果与输入草稿。
 *
 * 三件事放一处（这是本仓调研页的"页面外记忆"）：
 *
 * 1. **结果交回**：任务跑完时后端把整屏调研（卡片 + 简报 + 用量 + 知识条目 id）放进
 *    `result_ref`，轮询层经 `registerAiTaskResultSink` 交回这里。页面不再拿 Promise——
 *    切页离开后照样跑完，回来时从这里重画（这也覆盖"刷新后从 `restoreBackgroundTasks`
 *    重放"的那条路径）；
 * 2. **已完成结果**：模块级停留（不写业务表也不写 sessionStorage：调研结果动辄几十 KB，
 *    而它本来就在 `company_research_run` 里有一份历史快照，页面重进可以用它重查）；
 * 3. **输入草稿**：公司 / 岗位 / JD 三个输入框放 sessionStorage，切页回来不该被清空。
 *
 * 为什么 sink 注册在模块顶层：每次调研都从本页发起，模块必然已加载；放进 `useEffect`
 * 会让"用户已经切走、任务刚完成"的那次派发落空——而那正是本需求要保住的情形。
 */
import type { CompanyResearchResult } from "../../api/research";
import { registerAiTaskResultSink } from "../../utils/aiTaskResultSink";

/** 本任务的 kind（与后端 `AI_TASK_KIND_RESEARCH_RUN` 逐字一致）。 */
export const RESEARCH_RUN_TASK_KIND = "research_run";

/** 未提交的输入（切页回来后恢复）。 */
export interface ResearchDraftInput {
  company: string;
  role: string;
  jd: string;
  deep: boolean;
  jobId?: number;
}

/** 本 kind 的后端结果形状。 */
export interface ResearchRunTaskResult {
  taskId: number;
  company: string;
  knowledgeEntryId: number | null;
  /** 这次跑了哪几路（`["brief"]` = 只重跑简报）：页面据此决定替换还是合并。 */
  parts: Array<"cards" | "brief">;
  result: CompanyResearchResult;
}

const INPUT_STORAGE_KEY = "resumeforge.research.draft.v1";

let latest: ResearchRunTaskResult | null = null;
/** 上一次已完成的结果：切页回来时页面用它重画（不依赖组件 state）。 */
let lastResult: CompanyResearchResult | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

/** 订阅"有新结果"（组件卸载时退订）。 */
export function subscribeResearchRunResult(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 当前待取的结果；`null` = 没有。 */
export function getResearchRunResult(): ResearchRunTaskResult | null {
  return latest;
}

/** 上一次已完成的结果（切页回来重画用）；`null` = 这次进来还没跑过。 */
export function getResearchResult(): CompanyResearchResult | null {
  return lastResult;
}

/** 页面手动清空（重新调研 / 关闭结果）时同步这里，避免切页回来又把它画出来。 */
export function clearResearchResult(): void {
  lastResult = null;
}

/**
 * 取走结果（写完界面后必须调用，否则返回页面会再"回填"一次）。
 *
 * 带 `taskId` 时只认那一条：两次调研交错时，晚到的旧结果不该覆盖新结果。
 */
export function clearResearchRunResult(taskId?: number): void {
  if (!latest) return;
  if (taskId !== undefined && latest.taskId !== taskId) return;
  latest = null;
  emit();
}

/** 读回未提交的输入；没有、或存储不可用（隐私模式）返回 `null`。 */
export function readResearchDraftInput(): ResearchDraftInput | null {
  try {
    const raw = sessionStorage.getItem(INPUT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ResearchDraftInput>;
    return {
      company: typeof parsed.company === "string" ? parsed.company : "",
      role: typeof parsed.role === "string" ? parsed.role : "",
      jd: typeof parsed.jd === "string" ? parsed.jd : "",
      deep: Boolean(parsed.deep),
      jobId: typeof parsed.jobId === "number" ? parsed.jobId : undefined,
    };
  } catch {
    return null;
  }
}

/** 记下未提交的输入；存储不可用时静默放弃。 */
export function writeResearchDraftInput(input: ResearchDraftInput): void {
  try {
    sessionStorage.setItem(INPUT_STORAGE_KEY, JSON.stringify(input));
  } catch {
    /* 隐私模式 / 配额满：草稿只是便利，不该打断主流程 */
  }
}

/** 清掉输入草稿（测试与"重新调研"用）。 */
export function clearResearchDraftInput(): void {
  try {
    sessionStorage.removeItem(INPUT_STORAGE_KEY);
  } catch {
    /* 同上 */
  }
}

/** 接收一次任务结果（sink 本体，也供测试直接调用）。 */
export function applyResearchRunResult(
  taskId: number,
  data: Record<string, unknown> | null,
): void {
  const result = (data?.result ?? null) as CompanyResearchResult | null;
  if (result === null) return;
  latest = {
    taskId,
    company: String(data?.company ?? result.company ?? ""),
    knowledgeEntryId:
      typeof data?.knowledge_entry_id === "number" ? data.knowledge_entry_id : null,
    parts: Array.isArray(data?.parts) ? (data.parts as Array<"cards" | "brief">) : ["cards", "brief"],
    result,
  };
  lastResult = result;
  emit();
}

registerAiTaskResultSink(RESEARCH_RUN_TASK_KIND, applyResearchRunResult);
