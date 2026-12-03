// SPDX-License-Identifier: Apache-2.0
/**
 * 多链接导入的队列内核（#17A/B）：纯逻辑，不含 React，便于直接单测。
 *
 * 三件事分开写，因为它们各自有不同的失败模式：
 * 1. `buildImportPlan` —— 把多行文本变成"要跑哪些链接"，顺带做输入去重与非法行归因；
 * 2. `classifyImportError` —— 把后端 `detail` 归成图标/分组用的分类，**原文照旧展示**；
 * 3. `UrlImportRunner` —— 真正的调度器：全局 4 / 同域 1 / 浏览器 1，取消丢弃晚到响应。
 *
 * 为什么调度不在组件里：并发额度、同域串行、取消与晚到响应都是"时序"，写进 `useState`
 * 之后只能靠假时钟去猜；抽成注入 `fetchPreview` 的类，测试直接用受控 Promise 就能验证。
 */
import type { FetchEngine, FromUrlPreview, FromUrlRow, PreviewPayload } from "./importFromUrlApi";

/** 单批链接上限，与后端 `MAX_PREVIEW_ROWS` 同一口径（200 条）。 */
export const MAX_BATCH_LINKS = 200;

/** 去重时丢弃的跟踪参数（不影响页面内容的营销/来源标记）。 */
const TRACKING_PARAMS = new Set(["from", "source", "spm", "share_token", "ref"]);
const TRACKING_PREFIXES = ["utm_"];

/** 单条链接在队列里的状态（对应界面上的 等待/抓取中/成功/失败/已取消/重复）。 */
export type UrlImportStatus =
  "waiting" | "fetching" | "success" | "failed" | "cancelled" | "duplicate";

/** 失败分类：只用于图标与分组，**后端原文必须可见**。 */
export type ImportErrorKind =
  "timeout" | "login" | "rejected" | "no_structure" | "fetch_failed" | "other";

/** 行级校验结论：空行不算错误（允许留空行）。 */
export type LineErrorKind = "invalid" | "unsupported";

export interface ParsedUrlLine {
  /** 1 起算的行号，直接展示给用户。 */
  lineNo: number;
  /** 用户写的原文（原样保留，含跟踪参数）。 */
  raw: string;
  /** 可直接请求的 URL（合法时非空）。 */
  url: string | null;
  error: LineErrorKind | null;
}

export interface PlanItem {
  id: number;
  lineNo: number;
  url: string;
  host: string;
  /** 去重用的归一化键（不是请求地址）。 */
  key: string;
  /** 与本批第几条重复（同 id）；null 表示这条要真跑。 */
  duplicateOf: number | null;
}

export interface ImportPlan {
  items: PlanItem[];
  invalid: ParsedUrlLine[];
  /** 不重复链接数：批次上限按它算（重复行不占额度）。 */
  uniqueCount: number;
  /** 超过单批上限（`MAX_BATCH_LINKS`）：整批拒绝，提示分批。 */
  overflow: boolean;
}

function isTrackingParam(name: string): boolean {
  const lower = name.toLowerCase();
  return TRACKING_PARAMS.has(lower) || TRACKING_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

/**
 * 归一化去重键：去 fragment、去跟踪参数、主机小写；**保留** id/token 类参数
 * （`?id=12` 与 `?id=13` 是两个不同岗位，不能合并）。
 *
 * 查询参数按名字排序，这样 `?a=1&b=2` 与 `?b=2&a=1` 会命中同一键；排序只影响键，
 * 真正发出去的仍是用户写的原始链接。
 */
export function normalizeUrlKey(raw: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  if (!parsed.hostname) return null;
  const params = [...parsed.searchParams.entries()]
    .filter(([name]) => !isTrackingParam(name))
    .sort(([leftName, leftValue], [rightName, rightValue]) =>
      leftName === rightName
        ? leftValue.localeCompare(rightValue)
        : leftName.localeCompare(rightName),
    );
  const search = params.length > 0 ? `?${new URLSearchParams(params).toString()}` : "";
  // 末尾斜杠不影响页面内容：`/job/1/` 与 `/job/1` 视为同一条。
  const path = parsed.pathname.replace(/\/+$/, "") || "/";
  return `${parsed.protocol}//${parsed.host.toLowerCase()}${path}${search}`;
}

/** 同域并发按 host 串行：`new URL(u).host` 已带端口，`a.com:8080` 与 `a.com` 不会互串。 */
export function hostOf(raw: string): string {
  try {
    return new URL(raw.trim()).host.toLowerCase();
  } catch {
    return "";
  }
}

/**
 * 逐行解析：空行直接跳过（既不是合法链接也不是错误），非空行给出可展示的归因。
 *
 * 判定顺序是先"能不能构造 URL"再"协议对不对"：`javascript:alert(1)` 能构造但协议不合法，
 * 归到 `unsupported`；`随便写点什么` 根本构造不出来，归到 `invalid`。
 */
export function parseUrlLines(text: string): ParsedUrlLine[] {
  const lines: ParsedUrlLine[] = [];
  text.split(/\r?\n/).forEach((rawLine, index) => {
    const raw = rawLine.trim();
    if (!raw) return;
    const lineNo = index + 1;
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      lines.push({ lineNo, raw, url: null, error: "invalid" });
      return;
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      lines.push({ lineNo, raw, url: null, error: "unsupported" });
      return;
    }
    lines.push({ lineNo, raw, url: raw, error: null });
  });
  return lines;
}

/**
 * 把多行文本变成执行计划：非法行单独归集（合法行照跑），同批重复链接只跑第一条，
 * 后续行标 `duplicateOf`。
 */
export function buildImportPlan(text: string, max = MAX_BATCH_LINKS): ImportPlan {
  const parsed = parseUrlLines(text);
  const invalid = parsed.filter((line) => line.error !== null);
  const items: PlanItem[] = [];
  const firstSeen = new Map<string, number>();
  let uniqueCount = 0;
  for (const line of parsed) {
    if (!line.url) continue;
    const key = normalizeUrlKey(line.url);
    if (!key) {
      invalid.push({ ...line, error: "invalid" });
      continue;
    }
    const seenId = firstSeen.get(key);
    if (seenId === undefined) uniqueCount += 1;
    const id = items.length + 1;
    if (seenId === undefined) firstSeen.set(key, id);
    items.push({
      id,
      lineNo: line.lineNo,
      url: line.url,
      host: hostOf(line.url),
      key,
      duplicateOf: seenId ?? null,
    });
  }
  invalid.sort((left, right) => left.lineNo - right.lineNo);
  return { items, invalid, uniqueCount, overflow: uniqueCount > max };
}

type ClassifiableError = { status?: unknown; code?: unknown; message?: unknown };

/**
 * 把一次失败归到分类（图标与分组用）。参照物是 ApiError 的 `status` / `code`，以及
 * 后端 `detail` 原文；**不吞原文**——调用方展示的始终是 `errorDetail`。
 */
export function classifyImportError(error: unknown): ImportErrorKind {
  if (typeof error === "string") return classifyByText(error);
  if (!error || typeof error !== "object") return "other";
  const candidate = error as ClassifiableError;
  if (candidate.code === "timeout") return "timeout";
  if (candidate.status === 400) return "rejected";
  if (candidate.status === 422) return "no_structure";
  if (candidate.status === 502) return "fetch_failed";
  if (candidate.status === 401 || candidate.status === 403) return "login";
  const message = typeof candidate.message === "string" ? candidate.message : "";
  return classifyByText(message);
}

/**
 * 归因用的关键词：**全部来自后端 `detail` 原文**，只参与分类，永远不展示给用户
 * （展示的始终是 `errorDetail` 原文）。因此它们是"匹配后端文案"的协议词，不该翻译。
 */
const TIMEOUT_HINT = /超时|timeout|timed out/i; // i18n-ok: 匹配后端 detail 文案
const LOGIN_HINT = /登录|login|sign in|captcha|验证码|权限|认证/i; // i18n-ok: 匹配后端 detail 文案
const REJECTED_HINT = /HTTP 400|参数不合法|不支持这个地址/i; // i18n-ok: 匹配后端 detail 文案
const NO_STRUCTURE_HINT = /没有.{0,4}岗位|未识别到岗位|不是岗位|HTTP 422/i; // i18n-ok: 匹配后端 detail 文案
const FETCH_FAILED_HINT = /HTTP 502|抓取失败|无法访问这个页面/i; // i18n-ok: 匹配后端 detail 文案

/** 文案兜底：状态码缺失时（网络层失败、旧版后端）按后端给的原文归因。 */
function classifyByText(message: string): ImportErrorKind {
  if (!message) return "other";
  if (TIMEOUT_HINT.test(message)) return "timeout";
  if (LOGIN_HINT.test(message)) return "login";
  if (REJECTED_HINT.test(message)) return "rejected";
  if (NO_STRUCTURE_HINT.test(message)) return "no_structure";
  if (FETCH_FAILED_HINT.test(message)) return "fetch_failed";
  return "other";
}

/** 取消导致的失败：AbortError（DOM）与 ApiError(code=cancelled) 都算。 */
export function isAbortLike(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { name?: unknown; code?: unknown };
  return candidate.name === "AbortError" || candidate.code === "cancelled";
}

/** 可展示的失败原文：优先 `message`，退化到 `String(error)`。 */
export function importErrorMessage(error: unknown): string {
  if (typeof error === "string") return error;
  if (error && typeof error === "object") {
    const message = (error as ClassifiableError).message;
    if (typeof message === "string" && message) return message;
  }
  return String(error);
}

/** 计数信号量：释放时把名额**直接转交**给等待者，避免"刚释放就被新来的插队"。 */
export class Semaphore {
  private active = 0;
  private readonly waiting: (() => void)[] = [];

  constructor(private readonly limit: number) {}

  acquire(): Promise<void> {
    if (this.active < this.limit) {
      this.active += 1;
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      this.waiting.push(resolve);
    });
  }

  release(): void {
    const next = this.waiting.shift();
    if (next) next();
    else this.active = Math.max(0, this.active - 1);
  }

  /** 当前占用的名额（测试与诊断用）。 */
  get current(): number {
    return this.active;
  }
}

export interface RunnerLimits {
  /** 全局轻量抓取并发（普通 HTTP 快路径）。 */
  global: number;
  /** 同域并发：同 host 的链接串行，跨域并行。 */
  perHost: number;
  /** 浏览器引擎并发：升级到 browser 的请求单独排队。 */
  browser: number;
}

export const DEFAULT_RUNNER_LIMITS: RunnerLimits = { global: 4, perHost: 1, browser: 1 };

export interface ImportRunOptions {
  engine: FetchEngine;
  limit: number;
  pages: number;
  intent: "auto" | "job_detail";
}

export interface RunnerItem {
  id: number;
  lineNo: number;
  url: string;
  host: string;
  status: UrlImportStatus;
  duplicateOf: number | null;
  /** 成功时的完整预览（行、分页、告警都在里面）；失败/等待时为 null。 */
  preview: FromUrlPreview | null;
  /** 后端给的失败原文（可直接展示）。 */
  errorDetail: string;
  errorKind: ImportErrorKind | null;
}

export type PreviewFetcher = (
  payload: PreviewPayload,
  signal?: AbortSignal,
) => Promise<FromUrlPreview>;

export interface UrlImportRunnerOptions {
  fetchPreview: PreviewFetcher;
  limits?: Partial<RunnerLimits>;
  /** 每次状态变化都回传一份新数组（调用方直接 setState）。 */
  onChange: (items: RunnerItem[]) => void;
}

/**
 * 批量抓取的调度器。
 *
 * 并发模型：每个 host 一条串行"车道"（`lanes`），车道内的每条任务再去抢全局名额；
 * 浏览器引擎额外抢一个 1 名额的信号量。这样同域严格 1 并发、跨域最多 4 并发、
 * 浏览器最多 1 并发，且**不需要**在队列里做轮询。
 *
 * 取消语义：`cancel()` 让 token 自增并 abort 在飞请求；`runOne` 在 await 之后比对 token，
 * 不一致就丢弃（晚到响应不回写），已成功的结果不回滚。
 */
export class UrlImportRunner {
  private readonly fetchPreview: PreviewFetcher;
  private readonly notify: (items: RunnerItem[]) => void;
  private readonly globalSlot: Semaphore;
  private readonly browserSlot: Semaphore;
  private readonly perHostLimit: number;
  private readonly hostSlots = new Map<string, Semaphore>();
  private readonly controllers = new Map<number, AbortController>();
  private items: RunnerItem[] = [];
  private runOptions: ImportRunOptions | null = null;
  private token = 0;
  private disposed = false;

  constructor(options: UrlImportRunnerOptions) {
    const limits: RunnerLimits = { ...DEFAULT_RUNNER_LIMITS, ...options.limits };
    this.fetchPreview = options.fetchPreview;
    this.notify = options.onChange;
    this.globalSlot = new Semaphore(Math.max(1, limits.global));
    this.browserSlot = new Semaphore(Math.max(1, limits.browser));
    this.perHostLimit = Math.max(1, limits.perHost);
  }

  /** 用一份新计划重启整批（旧批的在飞请求会被中止并丢弃）。 */
  start(plan: ImportPlan, runOptions: ImportRunOptions): void {
    this.token += 1;
    this.abortActive();
    this.runOptions = runOptions;
    this.items = plan.items.map((item) => ({
      id: item.id,
      lineNo: item.lineNo,
      url: item.url,
      host: item.host,
      status: item.duplicateOf === null ? "waiting" : "duplicate",
      duplicateOf: item.duplicateOf,
      preview: null,
      errorDetail: "",
      errorKind: null,
    }));
    this.emit();
    const token = this.token;
    for (const item of this.items) {
      if (item.status === "waiting") this.enqueue(item, token);
    }
  }

  /** 停止调度：等待中的标 cancelled、在飞的 abort；返回被取消的条数。 */
  cancel(): number {
    this.token += 1;
    this.abortActive();
    let cancelled = 0;
    this.items = this.items.map((item) => {
      if (item.status !== "waiting" && item.status !== "fetching") return item;
      cancelled += 1;
      return { ...item, status: "cancelled" as const };
    });
    if (cancelled > 0) this.emit();
    return cancelled;
  }

  /** 只重跑选中的失败项（success / cancelled / duplicate 一律不动）；返回重跑条数。 */
  retry(ids: number[]): number {
    const wanted = new Set(ids);
    const targets = this.items.filter((item) => wanted.has(item.id) && item.status === "failed");
    if (targets.length === 0) return 0;
    const targetIds = new Set(targets.map((item) => item.id));
    this.items = this.items.map((item) =>
      targetIds.has(item.id)
        ? { ...item, status: "waiting" as const, errorDetail: "", errorKind: null }
        : item,
    );
    this.emit();
    const token = this.token;
    for (const item of this.items) {
      if (targetIds.has(item.id)) this.enqueue(item, token);
    }
    return targets.length;
  }

  /** 卸载时调用：不再接受任何结果。 */
  dispose(): void {
    this.disposed = true;
    this.token += 1;
    this.abortActive();
  }

  get current(): RunnerItem[] {
    return this.items;
  }

  private abortActive(): void {
    for (const controller of this.controllers.values()) controller.abort();
    this.controllers.clear();
  }

  private emit(): void {
    if (this.disposed) return;
    this.notify([...this.items]);
  }

  private patch(id: number, patch: Partial<RunnerItem>): void {
    let changed = false;
    this.items = this.items.map((item) => {
      if (item.id !== id) return item;
      changed = true;
      return { ...item, ...patch };
    });
    if (changed) this.emit();
  }

  /** 同 host 名额：默认 1（同域串行），跨域互不影响。 */
  private hostSlotOf(host: string): Semaphore {
    const existing = this.hostSlots.get(host);
    if (existing) return existing;
    const created = new Semaphore(this.perHostLimit);
    this.hostSlots.set(host, created);
    return created;
  }

  private enqueue(item: RunnerItem, token: number): void {
    void this.runOne(item, token);
  }

  private payloadOf(item: RunnerItem): PreviewPayload {
    const options = this.runOptions as ImportRunOptions;
    return {
      url: item.url,
      engine: options.engine,
      limit: options.limit,
      intent: options.intent,
      // 单条详情只抓 1 页（分页对详情页没有意义）。
      pages: options.intent === "job_detail" ? 1 : options.pages,
    };
  }

  private async runOne(item: RunnerItem, token: number): Promise<void> {
    if (this.disposed || token !== this.token || !this.runOptions) return;
    const controller = new AbortController();
    this.controllers.set(item.id, controller);
    const browser = this.runOptions.engine === "browser";
    const hostSlot = this.hostSlotOf(item.host);
    try {
      await hostSlot.acquire();
      try {
        if (browser) await this.browserSlot.acquire();
        try {
          await this.globalSlot.acquire();
          try {
            // 抢到名额后先看这一批是否还在：取消之后排队中的任务不该再发请求。
            if (this.disposed || token !== this.token) return;
            this.patch(item.id, { status: "fetching" });
            const preview = await this.fetchPreview(this.payloadOf(item), controller.signal);
            // 晚到的响应：这一批已经被取消或替换，直接丢弃（不回写、不回滚）。
            if (this.disposed || token !== this.token) return;
            this.patch(item.id, {
              status: "success",
              preview,
              errorDetail: "",
              errorKind: null,
            });
          } finally {
            this.globalSlot.release();
          }
        } finally {
          if (browser) this.browserSlot.release();
        }
      } finally {
        hostSlot.release();
      }
    } catch (error) {
      if (this.disposed || token !== this.token) return;
      if (isAbortLike(error)) return;
      this.patch(item.id, {
        status: "failed",
        errorDetail: importErrorMessage(error),
        errorKind: classifyImportError(error),
      });
    } finally {
      this.controllers.delete(item.id);
    }
  }
}

/** 把成功项的预览行拉平成表格行所需的形状（行 key 由调用方分配）。 */
export function previewRowsOf(item: RunnerItem): FromUrlRow[] {
  return item.preview?.rows ?? [];
}
