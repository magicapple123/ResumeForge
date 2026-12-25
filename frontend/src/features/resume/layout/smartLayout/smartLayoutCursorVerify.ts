// SPDX-License-Identifier: Apache-2.0
/**
 * 服务端 PDF 复核 + 游标续测（P1-N2 二次返工核心）。
 *
 * 问题背景：浏览器认为 `fits` 的前 3 档若被后端真实 PDF 分页报告全部判超页（差一页），
 * 旧实现会直接把截断数组末位（恰是刚失败过的第 3 档）当 fallback 回写，后面的第 4 档起
 * 从未实测也从未复核。本模块把候选阶梯做成**游标**：
 * 1. 先按偏好顺序复核当前已测的浏览器可行档（PDF 调用次数受 `maxPdfTries` 与总时间预算双重约束）；
 * 2. 已测候选都被 PDF 否决且预算/次数仍有余量时，**沿完整后端阶梯游标继续往后逐档实测**，
 *    每探到一档浏览器 fits 的候选就立刻送服务端 PDF 复核，直到某档同时通过浏览器与 PDF；
 * 3. 全部未通过（预算/次数耗尽或阶梯走完）需要回退时，fallback **只取完整后端阶梯末档**
 *    （调用方传入普通收紧列表则末档是普通末档；传入极限列表则末档是极限末档），绝不取截断
 *    measured 末位；fallback 若本轮未复核过且预算仍够会真复核一次，预算耗尽则用已知缓存页数
 *    （不新增慢请求）并标 `expectedOverflow: true`，绝不伪装验证成功。
 */
import type {
  ResumeFillCandidate,
  ResumeFormatConfig,
  ResumeFillThresholds,
} from "../../../../types";
import type { LayoutMeasure } from "../../../../utils/resumeLayoutMeasure";
import { measureFill, mergeFillConfig, type MeasuredFillCandidate } from "./smartLayoutPlan";
import {
  createVerifyContext,
  DEFAULT_VERIFY_BUDGET_MS,
  peekVerifyCache,
  rankCandidatePool,
  verifyPagesCached,
  type VerifyFillPages,
} from "./smartLayoutServerVerify";

/** 单次点击服务端 PDF 页数复核总请求硬上限（正常一次通过只用 1 次，边界才多用几次）。 */
export const VERIFY_MAX_TOTAL_PDF_TRIES = 8;
/** 游标续测（含首批）浏览器探针总数硬上限，防极端阶梯无限 reflow。 */
export const VERIFY_MAX_TOTAL_PROBES = 24;

export interface CursorVerifyOptions {
  /** 完整后端阶梯（普通模式只放 regular tighten；极限模式只放 extreme 候选）。 */
  fullLadder: ResumeFillCandidate[];
  /** 首批已按顺序实测过的候选（长度即 `startCursor` 游标位置）。 */
  initialMeasured: MeasuredFillCandidate[];
  primary: MeasuredFillCandidate;
  thresholds: ResumeFillThresholds;
  pageLimit: number;
  baseConfig: ResumeFormatConfig | undefined;
  measureWithProbe: (css: string) => LayoutMeasure | null;
  verifyPages: VerifyFillPages;
  verifyBudgetMs?: number;
  maxPdfTries?: number;
  maxCursorProbes?: number;
  now?: () => number;
  signal: AbortSignal;
  isCurrent: () => boolean;
}

export type CursorVerifyOutcome =
  | { kind: "aborted" }
  | { kind: "probe-failed" }
  | {
      kind: "resolved";
      candidate: MeasuredFillCandidate;
      verifiedServerPages: number | null;
      expectedOverflow: boolean;
    };

export async function verifyWithCursor(options: CursorVerifyOptions): Promise<CursorVerifyOutcome> {
  const { fullLadder, thresholds, pageLimit, signal } = options;
  const budgetMs = options.verifyBudgetMs ?? DEFAULT_VERIFY_BUDGET_MS;
  const maxPdfTries = options.maxPdfTries ?? VERIFY_MAX_TOTAL_PDF_TRIES;
  const maxProbes = options.maxCursorProbes ?? VERIFY_MAX_TOTAL_PROBES;
  const now = options.now ?? (() => Date.now());
  const ctx = createVerifyContext(options.verifyPages);
  const startedAt = now();

  const stale = () => signal.aborted || !options.isCurrent();
  const budgetLeft = () => now() - startedAt <= budgetMs;

  // 已测候选映射与游标：初批是连续从 0 测到 initialMeasured.length，游标从那里继续。
  const measuredByKey = new Map<string, MeasuredFillCandidate>();
  for (const item of options.initialMeasured) measuredByKey.set(item.key, item);
  let cursor = options.initialMeasured.length;
  let probesDone = options.initialMeasured.length;

  // 初始复核队列：首选在前，其余已测 fits 档按偏好排序（buildVerifyPool 已保证 regular 排序合理）。
  const rankedOthers = rankCandidatePool(options.initialMeasured, thresholds, "tighten");
  const rankedInitial = [
    options.primary,
    ...rankedOthers.filter((item) => item.key !== options.primary.key),
  ];
  const queue: MeasuredFillCandidate[] = [];
  const queuedKeys = new Set<string>();
  for (const item of [...rankedInitial, ...options.initialMeasured.filter((i) => i.fits)]) {
    if (!queuedKeys.has(item.key)) {
      queuedKeys.add(item.key);
      queue.push(item);
    }
  }

  let pdfTries = 0;
  const triedPdfKeys = new Set<string>();

  const tryPdf = async (
    cand: MeasuredFillCandidate,
  ): Promise<"pass" | "reject" | "unavailable" | "aborted"> => {
    triedPdfKeys.add(cand.key);
    const pages = await verifyPagesCached(
      ctx,
      mergeFillConfig(options.baseConfig, cand.config),
      signal,
    );
    pdfTries += 1;
    if (stale()) return "aborted";
    if (pages === null) return "unavailable";
    return pages <= pageLimit ? "pass" : "reject";
  };

  const isProbeCached = (index: number) => measuredByKey.has(fullLadder[index].key);
  const probeOne = async (index: number): Promise<MeasuredFillCandidate | "probe-failed"> => {
    if (isProbeCached(index)) return measuredByKey.get(fullLadder[index].key)!;
    const cand = fullLadder[index];
    const raw = options.measureWithProbe(cand.css);
    probesDone += 1;
    if (!raw) return "probe-failed";
    const outcome = measureFill(raw.usedHeight, raw.pageContentHeight, pageLimit);
    const item: MeasuredFillCandidate = { ...cand, ...outcome };
    measuredByKey.set(item.key, item);
    return item;
  };
  const nextInQueue = () => queue.find((item) => !triedPdfKeys.has(item.key));

  while (true) {
    if (stale()) return { kind: "aborted" };
    const next = nextInQueue();
    if (next) {
      if (pdfTries >= maxPdfTries || !budgetLeft()) break;
      const verdict = await tryPdf(next);
      if (verdict === "aborted") return { kind: "aborted" };
      if (verdict === "pass") {
        return {
          kind: "resolved",
          candidate: next,
          verifiedServerPages:
            peekVerifyCache(ctx, mergeFillConfig(options.baseConfig, next.config)) ?? null,
          expectedOverflow: false,
        };
      }
      if (verdict === "unavailable") {
        // 服务端复核不可用：按既有语义降级浏览器实测（候选本身浏览器已 fits），不谎报 PDF 复核通过。
        return {
          kind: "resolved",
          candidate: next,
          verifiedServerPages: null,
          expectedOverflow: false,
        };
      }
      continue; // 该候选被 PDF 否决 → 试队列里下一档
    }

    // 队列里没有还没复核过的候选了：尝试沿游标从完整阶梯续测下一档。
    if (
      cursor >= fullLadder.length ||
      pdfTries >= maxPdfTries ||
      !budgetLeft() ||
      probesDone >= maxProbes
    ) {
      break;
    }
    const probed = await probeOne(cursor);
    cursor += 1;
    if (probed === "probe-failed") return { kind: "probe-failed" };
    if (stale()) return { kind: "aborted" };
    if (probed.fits && !queuedKeys.has(probed.key)) {
      queuedKeys.add(probed.key);
      queue.push(probed);
    }
  }

  // 回退分支：完整阶梯末档（非截断 measured 末位）。浏览器侧先确保量过一次以拿到真实 lastFill。
  if (!fullLadder.length) return { kind: "aborted" };
  const fallbackCand = fullLadder[fullLadder.length - 1];
  let fallbackMeasured = measuredByKey.get(fallbackCand.key);
  if (!fallbackMeasured) {
    const raw = options.measureWithProbe(fallbackCand.css);
    if (!raw) return { kind: "probe-failed" };
    fallbackMeasured = {
      ...fallbackCand,
      ...measureFill(raw.usedHeight, raw.pageContentHeight, pageLimit),
    };
    measuredByKey.set(fallbackMeasured.key, fallbackMeasured);
  }
  if (stale()) return { kind: "aborted" };

  const mergedFallback = mergeFillConfig(options.baseConfig, fallbackCand.config);
  let knownPages = peekVerifyCache(ctx, mergedFallback);
  // fallback 未复核过且次数与预算都还有余量 → 真复核一次；预算耗尽则直接用缓存已知页数（可 undefined）。
  if (knownPages === undefined && pdfTries < maxPdfTries && budgetLeft()) {
    const verdict = await tryPdf(fallbackMeasured);
    if (verdict === "aborted") return { kind: "aborted" };
    knownPages = peekVerifyCache(ctx, mergedFallback) ?? null;
  }
  const passedPages = knownPages != null && knownPages <= pageLimit ? knownPages : null;
  return {
    kind: "resolved",
    candidate: fallbackMeasured,
    verifiedServerPages: passedPages,
    expectedOverflow: passedPages === null,
  };
}
