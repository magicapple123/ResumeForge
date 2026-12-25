// SPDX-License-Identifier: Apache-2.0
/**
 * 智能排版的**服务端页数复核**（ISSUE-011 实机发现 + 架构审查加固）。
 *
 * 浏览器 DOM 测量与后端 PDF 引擎在接近满页时会差一页：浏览器量到放得下，PDF 分页报告却
 * 说 `pages_needed=2`。画布页数与导出 PDF 都以 `pagination/report` 为准，所以这里：
 * - 只复核排序后最靠前的几档（`maxTries` 默认 3），并设**总时间预算**（`budgetMs`），
 *   防止串行 PDF 渲染把一次点击拖成十几秒；
 * - 每轮循环前后都检查 `signal.aborted` / `shouldContinue()`（runId 失效）与 AbortSignal：
 *   旧 run 一旦失效立刻停止发新请求，绝不继续跑完剩余档位或写回旧结果；
 * - 服务端不可用（返回 null / 抛错 / 非正数）→ 降级为浏览器测量（`pages: null`），不误报；
 * - 收紧方向全部超页 → 回退最紧档并标 `exhausted`，由上层如实提示「仍超出上限」。
 */
import type { ResumeFillThresholds, ResumeFormatConfig } from "../../../../types";
import { bandOf, mergeFillConfig, type MeasuredFillCandidate } from "./smartLayoutPlan";

export type VerifyFillPages = (
  config: ResumeFormatConfig,
  signal?: AbortSignal,
) => Promise<number | null>;

export interface VerifyContext {
  verify: VerifyFillPages;
  cache: Map<string, number | null>;
}

/** 单次点击候选服务端复核的默认时间预算（毫秒）：叠加浏览器实测仍守住常规 ≤1.5s。 */
export const DEFAULT_VERIFY_BUDGET_MS = 1200;

export function createVerifyContext(verify: VerifyFillPages): VerifyContext {
  return { verify, cache: new Map() };
}

/** 只读缓存 peek（不发请求）：fallback 预算耗尽分支用它取已知页数，绝不额外打慢请求。 */
export function peekVerifyCache(
  ctx: VerifyContext,
  config: ResumeFormatConfig,
): number | null | undefined {
  return ctx.cache.get(stableConfigKey(config));
}

/** 稳定序列化 config（排序键名），保证同一份配置不管键顺序如何都命中缓存。 */
function stableConfigKey(config: ResumeFormatConfig): string {
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(config ?? {}).sort()) sorted[key] = config[key];
  return JSON.stringify(sorted);
}

/** 同一次点击内按最终 config 缓存（候选复核与写回后复核共用一次结果）。 */
export async function verifyPagesCached(
  ctx: VerifyContext,
  config: ResumeFormatConfig,
  signal?: AbortSignal,
): Promise<number | null> {
  const key = stableConfigKey(config);
  if (ctx.cache.has(key)) return ctx.cache.get(key) ?? null;
  let pages: number | null;
  try {
    pages = signal?.aborted ? null : await ctx.verify(config, signal);
  } catch {
    pages = null;
  }
  const normalized =
    typeof pages === "number" && Number.isFinite(pages) && pages > 0 ? Math.round(pages) : null;
  ctx.cache.set(key, normalized);
  return normalized;
}

function distanceToBand(fill: number, thresholds: ResumeFillThresholds): number {
  if (fill < thresholds.sparse) return thresholds.sparse - fill;
  if (fill > thresholds.dense) return fill - thresholds.dense;
  return 0;
}

/**
 * 服务端复核候选的偏好排序（与 `pickTighten` / `pickExpand` 同口径）：
 * - 收紧：健康带（带内末页更饱满者优先）→ 可接受带；`sparse`（过紧导致末页很空）与越页档不进池。
 * - 放大：离健康带距离小者优先；距离相同（如都在带内）取靠后（放得更大）的那档。
 */
export function rankCandidatePool(
  measured: MeasuredFillCandidate[],
  thresholds: ResumeFillThresholds,
  direction: "tighten" | "expand",
): MeasuredFillCandidate[] {
  const scored = measured
    .map((item, index) => ({ item, index }))
    .filter((entry) =>
      direction === "expand"
        ? entry.item.fits
        : entry.item.fits && bandOf(entry.item.lastFill, thresholds) !== "sparse",
    );
  if (direction === "expand") {
    scored.sort(
      (a, b) =>
        distanceToBand(a.item.lastFill, thresholds) - distanceToBand(b.item.lastFill, thresholds) ||
        b.index - a.index,
    );
  } else {
    const score = (item: MeasuredFillCandidate) =>
      bandOf(item.lastFill, thresholds) === "health" ? 0 : 1;
    scored.sort(
      (a, b) =>
        score(a.item) - score(b.item) || b.item.lastFill - a.item.lastFill || a.index - b.index,
    );
  }
  return scored.map((entry) => entry.item);
}

export interface ChooseVerifiedOptions {
  /** 规则 / AI 挑出的首选档；无论如何先复核它。 */
  primary: MeasuredFillCandidate;
  /** 其余可行候选（已按偏好排序），首选被服务端否决时按序补位。 */
  others: MeasuredFillCandidate[];
  /** 所有复核候选都超页时的回退档；null = 不写回（如放大方向）。 */
  fallbackCandidate: MeasuredFillCandidate | null;
  pageLimit: number;
  baseConfig: ResumeFormatConfig | undefined;
  ctx: VerifyContext;
  /** 最多复核多少档首选+补位候选（默认 3，防整列逐个排 PDF）。 */
  maxTries?: number;
  /** 复核总时间预算（毫秒，默认 1200ms）；超时停止发新请求，走既有回退分支。 */
  budgetMs?: number;
  /** 可注入时钟（测试预算边界用），默认 Date.now。 */
  now?: () => number;
  signal?: AbortSignal;
  /** 返回 false 表示 runId 已失效（外部 layout / measure 变化）。 */
  shouldContinue?: () => boolean;
}

export interface ChooseVerifiedResult {
  candidate: MeasuredFillCandidate | null;
  /** 服务端给的页数；null = 服务端不可用（已降级为浏览器测量）。 */
  pages: number | null;
  /** 所有试过的候选都被服务端判为超页。 */
  exhausted: boolean;
  /** 仅取消路径出现：runId 失效或 signal 中止，调用方必须丢弃结果、不写回。 */
  cancelled?: boolean;
}

function isStale(options: ChooseVerifiedOptions): boolean {
  return Boolean(options.signal?.aborted) || options.shouldContinue?.() === false;
}

export async function chooseVerifiedCandidate(
  options: ChooseVerifiedOptions,
): Promise<ChooseVerifiedResult> {
  const { primary, others, fallbackCandidate, pageLimit, baseConfig, ctx } = options;
  const maxTries = options.maxTries ?? 3;
  const budgetMs = options.budgetMs ?? DEFAULT_VERIFY_BUDGET_MS;
  const now = options.now ?? (() => Date.now());
  const startedAt = now();
  const ordered = [primary, ...others.filter((item) => item.key !== primary.key)];
  let tries = 0;

  for (const candidate of ordered) {
    if (isStale(options))
      return { candidate: null, pages: null, exhausted: false, cancelled: true };
    if (tries >= maxTries || now() - startedAt > budgetMs) break;
    tries += 1;
    const pages = await verifyPagesCached(
      ctx,
      mergeFillConfig(baseConfig, candidate.config),
      options.signal,
    );
    if (isStale(options))
      return { candidate: null, pages: null, exhausted: false, cancelled: true };
    // 服务端不可用 → 立刻降级为当前候选（浏览器已实测可行），不做多余补位。
    if (pages === null) return { candidate, pages: null, exhausted: false };
    if (pages <= pageLimit) return { candidate, pages, exhausted: false };
  }

  if (!fallbackCandidate) return { candidate: null, pages: null, exhausted: true };
  if (isStale(options)) return { candidate: null, pages: null, exhausted: false, cancelled: true };
  // 预算已耗尽时不为回退档再发一次慢请求；直接用最后已知页数（未知则降级浏览器测量）。
  if (now() - startedAt > budgetMs) {
    const pages = ctx.cache.get(
      stableConfigKey(mergeFillConfig(baseConfig, fallbackCandidate.config)),
    );
    return { candidate: fallbackCandidate, pages: pages ?? null, exhausted: true };
  }
  const pages = await verifyPagesCached(
    ctx,
    mergeFillConfig(baseConfig, fallbackCandidate.config),
    options.signal,
  );
  if (isStale(options)) return { candidate: null, pages: null, exhausted: false, cancelled: true };
  if (pages !== null && pages <= pageLimit) {
    return { candidate: fallbackCandidate, pages, exhausted: false };
  }
  return { candidate: fallbackCandidate, pages, exhausted: true };
}
