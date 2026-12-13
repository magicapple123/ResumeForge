// SPDX-License-Identifier: Apache-2.0
/**
 * 岗位 URL 批量抓取（Q-10 · #14）的任务结果、输入草稿与"正在跑的那一批"。
 *
 * 三件事放一处，因为它们是同一个需求的三个时间点（与 `claims/claimDraftStore.ts` 同构）：
 *
 * 1. **结果交回**：任务跑完时后端把 `{rows, failed, total, requested, entries}` 放进
 *    `result_ref`，轮询层通过 `registerAiTaskResultSink` 交回这里。组件不再拿 Promise——
 *    这正是"切页继续"的前提：抓取活在服务端，弹窗关掉也照样跑完，重开时从这里取结果。
 * 2. **正在跑的那一批**：切页会卸载弹窗，`useState` 里的逐链接状态跟着没了；任务却还在
 *    服务端跑。把这一批的"输入链接 + 批次号 + 任务键"放模块级，回来时能把进度列表和
 *    「停止抓取」按钮原样接上（而且停止仍然作用在**同一个服务端任务**上）。
 * 3. **输入草稿**：切成别的页再回来，粘贴的链接列表与抓取参数不该被清空。放 sessionStorage
 *    而不是后端：它只是"这一步还没提交的输入"，刷新页面保留、关掉浏览器即失效。
 *
 * 为什么 sink 注册在模块顶层：ESM 模块只求值一次，而每一次批量抓取都是从本模块的弹窗
 * 发起的，所以模块必然已加载；放进 `useEffect` 会让"弹窗已卸载、任务刚完成"的那次派发落空。
 */
import type { FetchEngine, FromUrlRow, FromUrlStopReason } from "./importFromUrlApi";
import { registerAiTaskResultSink } from "../../utils/aiTaskResultSink";

/** 本任务的 kind（与后端 `AI_TASK_KIND_JOB_URL_IMPORT` 逐字一致）。 */
export const JOB_URL_IMPORT_TASK_KIND = "job_url_import";

/** 一条输入链接的抓取诊断（后端 `entries[i]`），用来显示"抓了几页、识别出几条"。 */
export interface JobUrlImportEntry {
  index: number;
  /** 用户写的原始链接。 */
  url: string;
  /** 后端实际抓的那一页（可能经过跳转）。 */
  pageUrl: string;
  engine: string;
  method: string;
  fetchedOn: string;
  count: number;
  warnings: string[];
  pagesRequested: number;
  pagesFetched: number;
  truncated: boolean;
  stopReason: FromUrlStopReason;
}

/** 整批里某一条链接失败：`url` 是输入里那一条，`message` 是可直接展示的原因。 */
export interface JobUrlImportFailure {
  url: string;
  message: string;
}

/** 本 kind 的后端结果形状（`rows` 与 `/from-url/preview` 的 `rows` 同形）。 */
export interface JobUrlImportTaskResult {
  taskId: number;
  rows: FromUrlRow[];
  failed: JobUrlImportFailure[];
  entries: JobUrlImportEntry[];
  total: number;
  requested: number;
}

/** 未提交的输入（切页回来后恢复）。 */
export interface JobUrlImportDraft {
  text: string;
  engine: FetchEngine;
  limit: number | null;
  pages: number;
}

/** 计划里的一条输入链接（与服务端 payload 的 `urls` 顺序一一对应）。 */
export interface JobUrlImportPlanItem {
  id: number;
  lineNo: number;
  url: string;
  host: string;
  duplicateOf: number | null;
}

/** 正在服务端跑的那一批：回来时用它把逐链接进度与「停止抓取」接上。 */
export interface JobUrlImportActive {
  taskId: number;
  /** 任务登记表主键（`job_url_import#<id>`），取消与"有人在看"都用它。 */
  key: string;
  batchId: number;
  plan: JobUrlImportPlanItem[];
}

/**
 * 一次"没有结果可交回"的收尾（失败 / 被取消）。
 *
 * 为什么要单独记：用户切页时弹窗被卸载，任务的 `onFinished` 回调再也收不到结果；
 * 回来时若不把"这一批已经失败了"记在模块级，界面会永远停在「等待」。
 */
export interface JobUrlImportSettle {
  taskId: number;
  status: "failed" | "canceled";
  message: string;
}

export const INPUT_STORAGE_KEY = "resumeforge.jobs.urlImport.v1";

let latest: JobUrlImportTaskResult | null = null;
let active: JobUrlImportActive | null = null;
let settle: JobUrlImportSettle | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

/** 订阅"有新结果 / 新任务状态"（组件卸载时退订）。 */
export function subscribeJobUrlImport(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 当前待取的结果；`null` = 没有。 */
export function getJobUrlImportResult(): JobUrlImportTaskResult | null {
  return latest;
}

/**
 * 取走结果（写完界面后必须调用，否则下次打开弹窗会再"回填"一次同样的内容）。
 *
 * 带 `taskId` 时只认那一条：两次抓取交错时，晚到的旧结果不该覆盖新结果。
 */
export function clearJobUrlImportResult(taskId?: number): void {
  if (!latest) return;
  if (taskId !== undefined && latest.taskId !== taskId) return;
  latest = null;
  emit();
}

/** 记下"这一批正在服务端跑"；`null` = 没有在跑的批次。 */
export function setJobUrlImportActive(next: JobUrlImportActive | null): void {
  active = next;
  emit();
}

/** 当前正在跑的那一批（切页回来时据此接上进度与取消）。 */
export function getJobUrlImportActive(): JobUrlImportActive | null {
  return active;
}

/** 任务结束（成功/失败/取消）后清掉；只清自己那一条，避免把新的一批误清。 */
export function clearJobUrlImportActive(taskId?: number): void {
  if (!active) return;
  if (taskId !== undefined && active.taskId !== taskId) return;
  active = null;
  emit();
}

/** 记下"这一批以失败/取消收尾"（没有结果可交回）；`null` = 清掉。 */
export function setJobUrlImportSettle(next: JobUrlImportSettle | null): void {
  settle = next;
  emit();
}

/** 上一次没有结果可交回的收尾（切页回来时据此把逐链接状态收尾，而不是永远「等待」）。 */
export function getJobUrlImportSettle(): JobUrlImportSettle | null {
  return settle;
}

/** 测试用：清掉模块级三步状态（结果 / 在跑的那一批 / 失败收尾），避免用例之间互染。 */
export function resetJobUrlImportState(): void {
  latest = null;
  active = null;
  settle = null;
  emit();
}

/** 读回未提交的输入；没有、或存储不可用（隐私模式）返回 `null`。 */
export function readJobUrlImportDraft(): JobUrlImportDraft | null {
  try {
    const raw = sessionStorage.getItem(INPUT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<JobUrlImportDraft>;
    if (typeof parsed.text !== "string") return null;
    // 草稿里允许回放的四种方式：deepseek 是显式选项，回放时不能被悄悄降级成 auto。
    const engine: FetchEngine =
      parsed.engine === "http" || parsed.engine === "browser" || parsed.engine === "deepseek"
        ? parsed.engine
        : "auto";
    return {
      text: parsed.text,
      engine,
      limit: typeof parsed.limit === "number" ? parsed.limit : null,
      pages: typeof parsed.pages === "number" ? parsed.pages : 1,
    };
  } catch {
    return null;
  }
}

/** 记下未提交的输入；存储不可用时静默放弃（不能因为存草稿失败挡住抓取）。 */
export function writeJobUrlImportDraft(draft: JobUrlImportDraft): void {
  try {
    sessionStorage.setItem(INPUT_STORAGE_KEY, JSON.stringify(draft));
  } catch {
    /* 隐私模式 / 配额满：草稿只是便利，不该打断主流程 */
  }
}

/** 导入成功后清掉输入草稿：下一次打开应该是干净的。 */
export function clearJobUrlImportDraft(): void {
  try {
    sessionStorage.removeItem(INPUT_STORAGE_KEY);
  } catch {
    /* 同上 */
  }
}

function entriesOf(value: unknown): JobUrlImportEntry[] {
  if (!Array.isArray(value)) return [];
  return value.map((raw, index) => {
    const item = (raw ?? {}) as Partial<JobUrlImportEntry>;
    return {
      index: typeof item.index === "number" ? item.index : index,
      url: typeof item.url === "string" ? item.url : "",
      pageUrl: typeof item.pageUrl === "string" ? item.pageUrl : "",
      engine: typeof item.engine === "string" ? item.engine : "",
      method: typeof item.method === "string" ? item.method : "",
      fetchedOn: typeof item.fetchedOn === "string" ? item.fetchedOn : "",
      count: typeof item.count === "number" ? item.count : 0,
      warnings: Array.isArray(item.warnings) ? (item.warnings as string[]) : [],
      pagesRequested: typeof item.pagesRequested === "number" ? item.pagesRequested : 1,
      pagesFetched: typeof item.pagesFetched === "number" ? item.pagesFetched : 1,
      truncated: Boolean(item.truncated),
      stopReason: (item.stopReason as FromUrlStopReason | undefined) ?? "no_next",
    };
  });
}

function failuresOf(value: unknown): JobUrlImportFailure[] {
  if (!Array.isArray(value)) return [];
  return value.map((raw) => {
    const item = (raw ?? {}) as Partial<JobUrlImportFailure>;
    return {
      url: typeof item.url === "string" ? item.url : "",
      message: typeof item.message === "string" ? item.message : "",
    };
  });
}

/**
 * 接收一次任务结果（sink 本体，也供测试直接调用）。
 *
 * 后端 `result_ref` 的键是蛇形（`page_url` / `pages_fetched` / `stop_reason`）：在这里
 * 一次性翻译成前端字段，界面层不需要知道后端的命名。
 */
export function applyJobUrlImportResult(
  taskId: number,
  data: Record<string, unknown> | null,
): void {
  const rawEntries = Array.isArray(data?.entries) ? data?.entries : [];
  latest = {
    taskId,
    rows: Array.isArray(data?.rows) ? (data.rows as FromUrlRow[]) : [],
    failed: failuresOf(data?.failed),
    entries: entriesOf(
      rawEntries.map((raw) => {
        const item = (raw ?? {}) as Record<string, unknown>;
        return {
          index: item.index,
          url: item.url,
          pageUrl: item.page_url,
          engine: item.engine,
          method: item.method,
          fetchedOn: item.fetched_on,
          count: item.count,
          warnings: item.warnings,
          pagesRequested: item.pages_requested,
          pagesFetched: item.pages_fetched,
          truncated: item.truncated,
          stopReason: item.stop_reason,
        };
      }),
    ),
    total: typeof data?.total === "number" ? data.total : 0,
    requested: typeof data?.requested === "number" ? data.requested : 0,
  };
  clearJobUrlImportActive(taskId);
  settle = null;
  emit();
}

registerAiTaskResultSink(JOB_URL_IMPORT_TASK_KIND, applyJobUrlImportResult);
