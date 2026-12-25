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
import { verifyWithCursor } from "./smartLayoutCursorVerify";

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
  requestPick: (body: ResumeFillPickRequest, signal?: AbortSignal) => Promise<ResumeFillPickResult>;
  verifyPages?: VerifyFillPages;
  verifyBudgetMs?: number;
  /** 可注入时钟（测试复核预算耗尽分支用），默认 Date.now。 */
  now?: () => number;
  onAiPickingChange?: (active: boolean) => void;
  signal: AbortSignal;
  isCurrent: () => boolean;
}

export type SmartRunnerOutcome =
  | { kind: "aborted" }
  | { kind: "already-healthy"; fill: number }
  | { kind: "expand-not-possible" }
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

/**
 * 带真实 HTTP 中止的超时包装（P2-N3）：创建局部 AbortController 并链入外部 run signal；
 * 到点同时 `controller.abort()`（真断开底层 fetch，后端 `is_disconnected` 可立刻停模型）
 * 并 reject；外部 run 取消也直接 abort 局部 signal。收尾清理 timer 与监听器。
 */
export function withAbortTimeout<T>(
  task: (signal: AbortSignal) => Promise<T>,
  ms: number,
  outerSignal?: AbortSignal,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const local = new AbortController();
    let settled = false;
    const onOuterAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      local.abort();
      reject(TIMEOUT_REASON);
    };
    const cleanup = () => {
      clearTimeout(timer);
      outerSignal?.removeEventListener("abort", onOuterAbort);
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      local.abort();
      reject(TIMEOUT_REASON);
    }, ms);
    if (outerSignal?.aborted) {
      onOuterAbort();
      return;
    }
    outerSignal?.addEventListener("abort", onOuterAbort, { once: true });
    task(local.signal).then(
      (value) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(value);
      },
      (error) => {
        if (settled) return;
        settled = true;
        cleanup();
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
  let healthCount = 0;
  const targetHealthCount =
    direction === "tighten" && (args.aiPick || Boolean(args.verifyPages)) ? 3 : 1;
  let probed = 0;
  for (const candidate of candidates) {
    if (isStale(args)) return "aborted";
    const raw = args.measureWithProbe(candidate.css);
    if (!raw) return "no-measure";
    const outcome = measureFill(raw.usedHeight, raw.pageContentHeight, args.pageLimit);
    outcomes.push(outcome);
    probed += 1;
    if (outcome.fits && bandOf(outcome.lastFill, thresholds) === "health") healthCount += 1;
    await yieldTurn();
    if (isStale(args)) return "aborted";
    if (shouldStopProbe(direction, outcome, healthCount, thresholds, targetHealthCount, probed, 12))
      break;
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
  if (decision.kind === "expand-not-possible") return { kind: "expand-not-possible" };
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
        const picked = await withAbortTimeout(
          (pickSignal) =>
            args.requestPick(
              {
                candidates: pool.map((item) => toPickCandidate(item, plan.thresholds)),
                summary: {
                  template: layout.template,
                  page_limit: pageLimit,
                  pages_needed: current.pagesNeeded,
                },
              },
              pickSignal,
            ),
          AI_PICK_TIMEOUT_MS,
          args.signal,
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

  // 服务端 PDF 页数复核：收紧方向走「游标续测 + 完整阶梯末档回退」（P1-N2），放大方向只做可行池复核。
  let verifiedServerPages: number | null = null;
  if (decision.kind === "apply" && args.verifyPages && chosen.direction !== "expand") {
    const initialMeasured = mode === "extreme" ? measuredExtreme : measuredTighten;
    const fullLadder = mode === "extreme" ? extremeCands : tightenCands;
    const cursorVerdict = await verifyWithCursor({
      fullLadder,
      initialMeasured,
      primary: chosen,
      thresholds: plan.thresholds,
      pageLimit,
      baseConfig: layout.format_config,
      measureWithProbe: args.measureWithProbe,
      verifyPages: args.verifyPages,
      verifyBudgetMs: args.verifyBudgetMs ?? DEFAULT_VERIFY_BUDGET_MS,
      now: args.now,
      signal: args.signal,
      isCurrent: args.isCurrent,
    });
    if (cursorVerdict.kind === "aborted") return { kind: "aborted" };
    if (cursorVerdict.kind === "probe-failed") return { kind: "probe-failed" };
    chosen = cursorVerdict.candidate;
    if (mode !== "extreme" && chosen.tier === "extreme") return { kind: "aborted" };
    expectedOverflow = cursorVerdict.expectedOverflow;
    verifiedServerPages = cursorVerdict.verifiedServerPages;
  } else if (decision.kind === "apply" && args.verifyPages && chosen.direction === "expand") {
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
      ctx: createVerifyContext(args.verifyPages),
      budgetMs: args.verifyBudgetMs ?? DEFAULT_VERIFY_BUDGET_MS,
      signal: args.signal,
      shouldContinue: args.isCurrent,
    });
    if (verdict.cancelled || isStale(args)) return { kind: "aborted" };
    if (!verdict.candidate) return { kind: "expand-not-possible" };
    chosen = verdict.candidate;
    verifiedServerPages = verdict.pages;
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
