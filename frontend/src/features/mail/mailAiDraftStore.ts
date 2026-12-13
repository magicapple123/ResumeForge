// SPDX-License-Identifier: Apache-2.0
/**
 * 邮件 AI 起草（Q-10 · #21）的任务结果与输入草稿。
 *
 * 两件事放一处，因为它们是同一个需求的上下半段（与 `claimDraftStore` 同一形状）：
 * 1. **结果交回**：任务跑完时后端把 `{subject, body_text, outbound_preview, ...}` 放进
 *    `result_ref`，轮询层通过 `registerAiTaskResultSink` 交回这里。组件不再拿 Promise——
 *    这正是"切页继续"的前提：任务活在服务端，写信弹窗关掉也照样跑完，重开时取结果。
 * 2. **输入草稿**：切成别的页再回来，收件人 / 主题 / 写信要求不该被清空。放
 *    sessionStorage 而不是后端：它只是"这一步还没提交的输入"，刷新保留、关浏览器失效。
 *
 * sink 注册在模块顶层而不是组件里：ESM 模块只求值一次，本入口的每次任务都从这里的
 * 写信弹窗发起，所以模块必然已加载；放进 `useEffect` 会让"弹窗已卸载、任务刚完成"
 * 的那次派发落空。
 */
import { getBackgroundTasks } from "../../utils/backgroundTasks";
import { registerAiTaskResultSink } from "../../utils/aiTaskResultSink";
import type { MailAiRequirementsIn } from "./types";

/** 本 kind 的后端结果形状（`ai_task_handlers_q10.handle_mail_ai_draft` 的 result_ref）。 */
export interface MailAiDraftTaskResult {
  taskId: number;
  subject: string;
  bodyText: string;
  model: string;
  outboundPreview: Record<string, unknown> | null;
  contextUsed: string[];
  degraded: boolean;
  error: string;
}

/** 未提交的输入（切页回来后恢复）。 */
export interface MailAiDraftInput {
  to: string;
  subject: string;
  requirements: MailAiRequirementsIn;
}

/** 本任务的 kind（与后端 `AI_TASK_KIND_MAIL_AI_DRAFT` 逐字一致）。 */
export const MAIL_AI_DRAFT_TASK_KIND = "mail_ai_draft";

const INPUT_STORAGE_KEY = "resumeforge.mail.aiDraft.v1";

let latest: MailAiDraftTaskResult | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

/** 订阅"有新结果"（组件卸载时退订）。
 *
 * 订阅时**若已有待取结果就立即回放一次**：起草弹窗关掉期间任务跑完的那次派发没有
 * 订阅者，结果只能躺在 store 里——重开弹窗时靠这次回放接上。
 */
export function subscribeMailAiDraftResult(listener: () => void): () => void {
  listeners.add(listener);
  if (latest) listener();
  return () => {
    listeners.delete(listener);
  };
}

/** 当前待取的结果；`null` = 没有。 */
export function getMailAiDraftResult(): MailAiDraftTaskResult | null {
  return latest;
}

/**
 * 取走结果（回填界面后必须调用，否则下次打开弹窗会再"回填"一次同样的内容）。
 *
 * 带 `taskId` 时只认那一条：两次起草交错时，晚到的旧结果不该覆盖新结果。
 */
export function clearMailAiDraftResult(taskId?: number): void {
  if (!latest) return;
  if (taskId !== undefined && latest.taskId !== taskId) return;
  latest = null;
  emit();
}

export function emptyRequirements(): MailAiRequirementsIn {
  return { instruction: "", tone: "", length: "", language: "" };
}

function toStrings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

/** 读回未提交的输入；没有、或存储不可用（隐私模式）返回 `null`。 */
export function readMailAiDraftInput(): MailAiDraftInput | null {
  try {
    const raw = sessionStorage.getItem(INPUT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<MailAiDraftInput>;
    if (typeof parsed.to !== "string" && typeof parsed.subject !== "string") return null;
    const requirements = (parsed.requirements ?? {}) as Partial<MailAiRequirementsIn>;
    return {
      to: typeof parsed.to === "string" ? parsed.to : "",
      subject: typeof parsed.subject === "string" ? parsed.subject : "",
      requirements: {
        instruction: typeof requirements.instruction === "string" ? requirements.instruction : "",
        tone: typeof requirements.tone === "string" ? requirements.tone : "",
        length: typeof requirements.length === "string" ? requirements.length : "",
        language: typeof requirements.language === "string" ? requirements.language : "",
      },
    };
  } catch {
    return null;
  }
}

/** 记下未提交的输入；存储不可用时静默放弃（不能因为存草稿失败挡住起草）。 */
export function writeMailAiDraftInput(input: MailAiDraftInput): void {
  try {
    sessionStorage.setItem(INPUT_STORAGE_KEY, JSON.stringify(input));
  } catch {
    /* 隐私模式 / 配额满：草稿只是便利，不该打断主流程 */
  }
}

/** 起草成功写进正文后清掉输入草稿：下一次打开应该是干净的。 */
export function clearMailAiDraftInput(): void {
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
export function applyMailAiDraftResult(taskId: number, data: Record<string, unknown> | null): void {
  const preview = data?.outbound_preview;
  latest = {
    taskId,
    subject: typeof data?.subject === "string" ? data.subject : "",
    bodyText: typeof data?.body_text === "string" ? data.body_text : "",
    model: typeof data?.model === "string" ? data.model : "",
    outboundPreview:
      preview && typeof preview === "object" ? (preview as Record<string, unknown>) : null,
    contextUsed: toStrings(data?.context_used),
    degraded: Boolean(data?.degraded),
    error: typeof data?.error === "string" ? data.error : "",
  };
  emit();
}

/** 本 kind 此刻是否还有任务在跑（重开弹窗时告诉用户"结果会自己回来"）。 */
export function hasRunningMailAiDraftTask(): boolean {
  return getBackgroundTasks().some(
    (task) =>
      task.kind === MAIL_AI_DRAFT_TASK_KIND &&
      (task.status === "pending" || task.status === "running"),
  );
}

registerAiTaskResultSink(MAIL_AI_DRAFT_TASK_KIND, applyMailAiDraftResult);
