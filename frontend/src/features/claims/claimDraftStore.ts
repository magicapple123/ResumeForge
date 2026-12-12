// SPDX-License-Identifier: Apache-2.0
/**
 * 台账草稿（Q-10 · #24）的任务结果与输入草稿。
 *
 * 两件事放一处，因为它们是同一个需求的上下半段：
 * 1. **结果交回**：任务跑完时后端把 `{drafts, notes}` 放进 `result_ref`，轮询层通过
 *    `registerAiTaskResultSink` 把它交回这里。组件不再拿 Promise——这正是"切页继续"
 *    的前提：任务活在服务端，界面关掉也照样跑完，重开时从这里取结果。
 * 2. **输入草稿**：切成别的页再回来，粘贴框与分类/主体不该被清空。放 sessionStorage
 *    而不是后端：它只是"这一步还没提交的输入"，刷新页面保留、关掉浏览器即失效。
 *
 * 为什么 sink 注册在模块顶层而不是组件里：ESM 模块只求值一次，而这个入口的每一次
 * 任务都是从本模块的弹窗发起的，所以模块必然已加载；反过来把它放进 `useEffect`
 * 会让"弹窗已卸载、任务刚完成"的那次派发落空。
 */
import type { ClaimPayload } from "../../types";
import { registerAiTaskResultSink } from "../../utils/aiTaskResultSink";

/** 本 kind 的后端结果形状。 */
export interface ClaimDraftTaskResult {
  taskId: number;
  drafts: ClaimPayload[];
  notes: string[];
}

/** 未提交的输入（切页回来后恢复）。 */
export interface ClaimDraftInput {
  rawText: string;
  subject: string;
  category: string;
}

/** 本任务的 kind（与后端 `AI_TASK_KIND_CLAIMS_DRAFT` 逐字一致）。 */
export const CLAIM_DRAFT_TASK_KIND = "claims_draft";

const INPUT_STORAGE_KEY = "resumeforge.claims.draft.v1";

let latest: ClaimDraftTaskResult | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

/** 订阅"有新结果"（组件卸载时退订）。 */
export function subscribeClaimDraftResult(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 当前待取的结果；`null` = 没有。 */
export function getClaimDraftResult(): ClaimDraftTaskResult | null {
  return latest;
}

/**
 * 取走结果（写完界面后必须调用，否则下次打开弹窗会再"回填"一次同样的内容）。
 *
 * 带 `taskId` 时只认那一条：两次生成交错时，晚到的旧结果不该覆盖新结果。
 */
export function clearClaimDraftResult(taskId?: number): void {
  if (!latest) return;
  if (taskId !== undefined && latest.taskId !== taskId) return;
  latest = null;
  emit();
}

/** 读回未提交的输入；没有、或存储不可用（隐私模式）返回 `null`。 */
export function readClaimDraftInput(): ClaimDraftInput | null {
  try {
    const raw = sessionStorage.getItem(INPUT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ClaimDraftInput>;
    if (typeof parsed.rawText !== "string") return null;
    return {
      rawText: parsed.rawText,
      subject: typeof parsed.subject === "string" ? parsed.subject : "",
      category: typeof parsed.category === "string" ? parsed.category : "",
    };
  } catch {
    return null;
  }
}

/** 记下未提交的输入；存储不可用时静默放弃（不能因为存草稿失败挡住生成）。 */
export function writeClaimDraftInput(input: ClaimDraftInput): void {
  try {
    sessionStorage.setItem(INPUT_STORAGE_KEY, JSON.stringify(input));
  } catch {
    /* 隐私模式 / 配额满：草稿只是便利，不该打断主流程 */
  }
}

/** 成功保存后清掉输入草稿：下一次打开应该是干净的。 */
export function clearClaimDraftInput(): void {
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
export function applyClaimDraftResult(taskId: number, data: Record<string, unknown> | null): void {
  latest = {
    taskId,
    drafts: Array.isArray(data?.drafts) ? (data.drafts as ClaimPayload[]) : [],
    notes: Array.isArray(data?.notes) ? (data.notes as string[]) : [],
  };
  emit();
}

registerAiTaskResultSink(CLAIM_DRAFT_TASK_KIND, applyClaimDraftResult);
