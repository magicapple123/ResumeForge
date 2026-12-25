// SPDX-License-Identifier: Apache-2.0
/**
 * 「智能排版」的单轮候选搜索流程（不依赖 React 状态，方便单测与竞态控制）：
 *
 * 方向感知的逐档实测（超页只量收紧、偏空只量放大，按单调性提前停）
 * → 规则 `decideSmartLayout` → 可选 AI 在 2~3 个实测可行档里挑（超时/异常回落规则）
 * → 可选服务端 PDF 页数复核（**常规可行档永远排在极限档前面**，带 runId/AbortSignal 与总预算）。
 *
 * 红线：
 * - `mode === "normal"` 绝不产出 `tier === "extreme"` 的候选（极限档必须先确认）；
 * - 本模块**不写草稿、不发 PATCH**，只返回建议结果，由 hook 决定写回与写回后自检。
 */
import type { LayoutMeasure } from "../../../../utils/resumeLayoutMeasure";
import type {
  ResumeFillEffect,
  ResumeFillPickRequest,
  ResumeFillPickResult,
  ResumeFillPlan,
  ResumeFillThresholds,
  ResumeLayout,
} from "../../../../types";
import {
  bandOf,
  decideSmartLayout,
  feasibleForPick,
  type FillBand,
  type FillProbeOutcome,
  measureFill,
  type MeasuredFillCandidate,
  shouldStopProbe,
  toPickCandidate,
  withMeasurements,
} from "./smartLayoutPlan";
import {
  chooseVerifiedCandidate,
  createVerifyContext,
  DEFAULT_VERIFY_BUDGET_MS,
  rankCandidatePool,
  type VerifyFillPages,
} from "./smartLayoutServerVerify";

/** 前端侧 AI pick 硬超时：略大于后端 5s 预算，超时按失败回落规则，不无限转圈。 */
export const AI_PICK_TIMEOUT_MS = 6500;

export interface SmartRunnerArgs {
  mode: "normal" | "extreme";
  layout: ResumeLayout;
  plan: ResumeFillPlan;
  pageLimit: number;
  currentMeasure: LayoutMeasure;
  measureWithProbe: (css: string) => LayoutMeasure | null;
  aiPick: boolean;
  requestPick: (body: ResumeFillPickRequest) => Promise<ResumeFillPickResult>;
  verifyPages?: VerifyFillPages;
  verifyBudgetMs?: number;
  onAiPickingChange?: (active: boolean) => void;
  signal: AbortSignal;
  isCurrent: () => boolean;
}

export type SmartRunnerOutcome =
  | { kind: "aborted" }
  | { kind: "already-healthy"; fill: number }
  | { kind: "too-sparse"; fill: number }
  | { kind: "cannot-fit"; over: number }
  | { kind: "need-extreme"; missingPages: number; effect: ResumeFillEffect | null }
  | { kind: "probe-failed" }
  | {
      kind: "apply";
      candidate: MeasuredFillCandidate;
      expectedBand: FillBand;
      expectedOverflow: boolean;
      aiFallback: boolean;
      /** 本轮 `chooseVerifiedCandidate` 刚实测通过（≤上限）的服务端 PDF 页数；未复核/存疑为 null。 */
      verifiedServerPages: number | null;
    };

function isStale(args: SmartRunnerArgs): boolean {
  return args.signal.aborted || !args.isCurrent();
}

function yieldTurn(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** 超时 reject 哨兵（Symbol 不带用户文案；调用方 catch 后统一回落规则）。 */
const TIMEOUT_REASON: unique symbol = Symbol("AI_PICK_TIMEOUT");

/** AI pick 超时包装：到点 reject 由调用方统一走 catch 回落，不阻塞排版主流程。 */
export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(TIMEOUT_REASON), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/**
 * 构造服务端复核候选组：补位顺序显式保证「常规可行档优先于极限档」，
 * 且 normal 模式（用户尚未确认极限）绝不把极限档放进池子或回退档。
 */
export function buildVerifyPool(
  chosen: MeasuredFillCandidate,
  pools: {
    tighten: MeasuredFillCandidate[];
    extreme: MeasuredFillCandidate[];
    expand: MeasuredFillCandidate[];
  },
  mode: "normal" | "extreme",
  thresholds: ResumeFillThresholds,
): { others: MeasuredFillCandidate[]; fallbackCandidate: MeasuredFillCandidate | null } {
  if (chosen.direction === "expand") {
    const ranked = rankCandidatePool(pools.expand, thresholds, "expand").filter(
      (item) => item.key !== chosen.key,
    );
    return { others: ranked, fallbackCandidate: null };
  }
  const regularRanked = rankCandidatePool(pools.tighten, thresholds, "tighten");
  const extremeRanked =
    mode === "extreme" ? rankCandidatePool(pools.extreme, thresholds, "tighten") : [];
  const merged: MeasuredFillCandidate[] = [];
  for (const item of [...regularRanked, ...extremeRanked]) {
    if (item.key !== chosen.key && !merged.some((m) => m.key === item.key)) merged.push(item);
  }
  const fallback =
    mode === "extreme"
      ? (pools.extreme[pools.extreme.length - 1] ?? pools.tighten[pools.tighten.length - 1] ?? null)
      : (pools.tighten[pools.tighten.length - 1] ?? null);
  return { others: merged, fallbackCandidate: fallback };
}

/** 实测一组候选（按后端原顺序 + 单调性提前停止 + 档间让出主线程 + runId/AbortSignal 守卫）。 */
async function measureCandidates(
  args: SmartRunnerArgs,
  candidates: ResumeFillPlan["candidates"],
  direction: "tighten" | "expand",
  thresholds: ResumeFillThresholds,
): Promise<MeasuredFillCandidate[] | "aborted" | "no-measure"> {
  const outcomes: FillProbeOutcome[] = [];
  let fittingCount = 0;
  const targetFits = direction === "tighten" && (args.aiPick || Boolean(args.verifyPages)) ? 3 : 1;
  for (const candidate of candidates) {
    if (isStale(args)) return "aborted";
    const raw = args.measureWithProbe(candidate.css);
    if (!raw) return "no-measure";
    const outcome = measureFill(raw.usedHeight, raw.pageContentHeight, args.pageLimit);
    outcomes.push(outcome);
    if (outcome.fits) fittingCount += 1;
    await yieldTurn();
    if (isStale(args)) return "aborted";
    if (shouldStopProbe(direction, outcome, fittingCount, thresholds, targetFits)) break;
  }
  return withMeasurements(candidates.slice(0, outcomes.length), outcomes);
}

export async function runSmartLayoutPlan(args: SmartRunnerArgs): Promise<SmartRunnerOutcome> {
  const { plan, pageLimit, mode, layout } = args;
  const current = measureFill(
    args.currentMeasure.usedHeight,
    args.currentMeasure.pageContentHeight,
    pageLimit,
  );
  const currentOverflow = !current.fits || current.pagesNeeded > pageLimit;
  const currentBand = bandOf(current.lastFill, plan.thresholds);

  // 已经在健康带内：只取计划核对阈值，不必逐档注入探针，直接报“当前已排好”。
  if (mode === "normal" && !currentOverflow && currentBand === "health") {
    return { kind: "already-healthy", fill: current.lastFill };
  }

  const tightenCands = plan.candidates.filter(
    (item) => item.direction === "tighten" && item.tier === "regular",
  );
  const extremeCands = plan.candidates.filter((item) => item.tier === "extreme");
  const expandCands = plan.candidates.filter((item) => item.direction === "expand");

  // 方向感知：超页只量收紧（极限模式只量极限档，常规档上一轮已经试过）；
  // 不超页但末页 <0.82 只量放大。不相关方向不浪费 reflow。
  let measuredTighten: MeasuredFillCandidate[] = [];
  let measuredExtreme: MeasuredFillCandidate[] = [];
  let measuredExpand: MeasuredFillCandidate[] = [];
  if (mode === "extreme") {
    const result = await measureCandidates(args, extremeCands, "tighten", plan.thresholds);
    if (result === "aborted") return { kind: "aborted" };
    if (result === "no-measure") return { kind: "probe-failed" };
    measuredExtreme = result;
  } else if (currentOverflow) {
    const result = await measureCandidates(args, tightenCands, "tighten", plan.thresholds);
    if (result === "aborted") return { kind: "aborted" };
    if (result === "no-measure") return { kind: "probe-failed" };
    measuredTighten = result;
  } else {
    const result = await measureCandidates(args, expandCands, "expand", plan.thresholds);
    if (result === "aborted") return { kind: "aborted" };
    if (result === "no-measure") return { kind: "probe-failed" };
    measuredExpand = result;
  }
  if (isStale(args)) return { kind: "aborted" };

  const decision = decideSmartLayout({
    current,
    tighten: measuredTighten,
    extreme: measuredExtreme,
    expand: measuredExpand,
    thresholds: plan.thresholds,
    pageLimit,
    extremeAvailable: plan.extreme_available,
    extremeTried: mode === "extreme",
  });

  if (decision.kind === "already-healthy") return { kind: "already-healthy", fill: decision.fill };
  if (decision.kind === "too-sparse") return { kind: "too-sparse", fill: decision.fill };
  if (decision.kind === "need-extreme") {
    return {
      kind: "need-extreme",
      missingPages: decision.missingPages,
      effect: plan.extreme_effect,
    };
  }

  let chosen = decision.candidate;
  if (!chosen) {
    return {
      kind: "cannot-fit",
      over: decision.kind === "exhausted-overflow" ? decision.overPages : 1,
    };
  }
  let expectedOverflow = decision.kind === "exhausted-overflow";
  let aiFallback = false;

  // 可选 AI：只在 ≥2 个实测可行档之间挑；任何失败/超时/越池 key 都回落规则。
  // 非 AI 模式或服务端复核换档都不得置 aiFallback（防误报「AI 没选出结果」）。
  if (decision.kind === "apply" && args.aiPick && !isStale(args)) {
    const poolSource =
      chosen.direction === "expand"
        ? measuredExpand
        : mode === "extreme"
          ? measuredExtreme
          : measuredTighten;
    const pool = feasibleForPick(poolSource, plan.thresholds, 3);
    if (pool.length >= 2) {
      args.onAiPickingChange?.(true);
      try {
        const picked = await withTimeout(
          args.requestPick({
            candidates: pool.map((item) => toPickCandidate(item, plan.thresholds)),
            summary: {
              template: layout.template,
              page_limit: pageLimit,
              pages_needed: current.pagesNeeded,
            },
          }),
          AI_PICK_TIMEOUT_MS,
        );
        if (isStale(args)) return { kind: "aborted" };
        const match = pool.find((item) => item.key === picked?.choice);
        if (match) chosen = match;
        else aiFallback = true;
      } catch {
        if (isStale(args)) return { kind: "aborted" };
        aiFallback = true;
      } finally {
        args.onAiPickingChange?.(false);
      }
    }
  }

  // 服务端 PDF 页数复核（候选池：常规优先于极限；预算、maxTries、AbortSignal 三重收敛）。
  let verifiedServerPages: number | null = null;
  if (decision.kind === "apply" && args.verifyPages) {
    const ctx = createVerifyContext(args.verifyPages);
    const verifyPool = buildVerifyPool(
      chosen,
      { tighten: measuredTighten, extreme: measuredExtreme, expand: measuredExpand },
      mode,
      plan.thresholds,
    );
    const verdict = await chooseVerifiedCandidate({
      primary: chosen,
      others: verifyPool.others,
      fallbackCandidate: verifyPool.fallbackCandidate,
      pageLimit,
      baseConfig: layout.format_config,
      ctx,
      budgetMs: args.verifyBudgetMs ?? DEFAULT_VERIFY_BUDGET_MS,
      signal: args.signal,
      shouldContinue: args.isCurrent,
    });
    if (verdict.cancelled || isStale(args)) return { kind: "aborted" };
    if (!verdict.candidate) {
      // 放大档全部被服务端判超页：不写回任何改动，如实报内容较少。
      return { kind: "too-sparse", fill: current.lastFill };
    }
    chosen = verdict.candidate;
    // 双保险：常规模式（未经确认）绝不落极限候选。
    if (mode !== "extreme" && chosen.tier === "extreme") return { kind: "aborted" };
    expectedOverflow = verdict.exhausted || (verdict.pages != null && verdict.pages > pageLimit);
    if (!verdict.exhausted && verdict.pages != null && verdict.pages <= pageLimit) {
      // chooseVerifiedCandidate 验证的 config 与最终写回的 merged 完全一致（同一 chosen.config 合并）。
      verifiedServerPages = verdict.pages;
    }
  }

  return {
    kind: "apply",
    candidate: chosen,
    expectedBand: bandOf(chosen.lastFill, plan.thresholds),
    expectedOverflow,
    aiFallback,
    verifiedServerPages,
  };
}
