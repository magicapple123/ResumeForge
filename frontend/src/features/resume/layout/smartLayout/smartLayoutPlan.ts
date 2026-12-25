// SPDX-License-Identifier: Apache-2.0
/**
 * 「智能排版」的纯计算：实测结果怎么判、候选怎么选、版式怎么合并。
 *
 * 不碰 DOM、不发请求、不读语言包——所有阈值从后端响应 `thresholds` 传入，前端不写死
 * 0.82 / 0.96 / 0.70。hook（useSmartLayout）只负责按这里的结论走流程。
 */
import type {
  ResumeFillCandidate,
  ResumeFillEffect,
  ResumeFillPickCandidate,
  ResumeFillThresholds,
  ResumeFormatConfig,
  ResumeLayout,
} from "../../../../types";
import { fontTiers, layoutToFontPx } from "../../../../utils/resumeFontScale";

/** 与旧「自动一页」同一条容差：0.5px 内的超出不算超页（亚像素舍入）。 */
export const FITS_TOLERANCE_PX = 0.5;

/** 分边页边距四键：智能排版会摘掉它们、拉平为统一的 page_padding。 */
export const PAGE_MARGIN_SIDE_KEYS = [
  "page_padding_top",
  "page_padding_right",
  "page_padding_bottom",
  "page_padding_left",
] as const;

export interface FillProbeOutcome {
  /** 需要几页（已扣除 0.5px 容差后向上取整，至少 1）。 */
  pagesNeeded: number;
  /** 末页填充率（0~1）。 */
  lastFill: number;
  /** 是否不超页：`usedHeight <= pageContentHeight * pageLimit + 0.5`。 */
  fits: boolean;
}

/** 末页填充率三档：健康带 / 可接受带 / 内容较少。 */
export type FillBand = "health" | "acceptable" | "sparse";

export interface MeasuredFillCandidate extends ResumeFillCandidate {
  pagesNeeded: number;
  lastFill: number;
  fits: boolean;
}

export function measureFill(
  usedHeight: number,
  pageContentHeight: number,
  pageLimit: number,
): FillProbeOutcome {
  if (!(pageContentHeight > 0) || !Number.isFinite(usedHeight) || usedHeight < 0) {
    return { pagesNeeded: 1, lastFill: 0, fits: false };
  }
  const limit = Math.max(1, pageLimit);
  const fits = usedHeight <= pageContentHeight * limit + FITS_TOLERANCE_PX;
  const pagesNeeded = Math.max(1, Math.ceil((usedHeight - FITS_TOLERANCE_PX) / pageContentHeight));
  const rawFill = usedHeight / pageContentHeight - (pagesNeeded - 1);
  const lastFill = Math.min(1, Math.max(0, rawFill));
  return { pagesNeeded, lastFill, fits };
}

export function bandOf(lastFill: number, thresholds: ResumeFillThresholds): FillBand {
  if (lastFill < thresholds.min_acceptable) return "sparse";
  if (lastFill < thresholds.sparse) return "acceptable";
  // 健康带严格限定 [sparse, dense]（0.82~0.96）：超过 dense 的临界满页不算健康优选，
  // 归为非健康优选池（FillBand 仍保持三值，避免界面把 99% 误渲染成「内容较少」）。
  if (lastFill <= thresholds.dense) return "health";
  return "acceptable";
}

/** 把一批候选与它们的实测结果绑在一起（顺序保持后端给的原顺序）。 */
export function withMeasurements(
  candidates: ResumeFillCandidate[],
  results: (FillProbeOutcome | null)[],
): MeasuredFillCandidate[] {
  const out: MeasuredFillCandidate[] = [];
  candidates.forEach((candidate, index) => {
    const measured = results[index];
    if (measured) out.push({ ...candidate, ...measured });
  });
  return out;
}

/** 收紧方向：优先 [sparse,dense] 健康带内末页最饱满者；带外优先 acceptable，全 >dense 则取最接近安全边的一档。 */
export function pickTighten(
  measured: MeasuredFillCandidate[],
  thresholds: ResumeFillThresholds,
): MeasuredFillCandidate | null {
  const fitting = measured.filter((item) => item.fits);
  if (fitting.length === 0) return null;
  const inBand = fitting.filter((item) => bandOf(item.lastFill, thresholds) === "health");
  if (inBand.length > 0) {
    let best = inBand[0];
    for (const item of inBand.slice(1)) {
      if (item.lastFill > best.lastFill + 1e-9) best = item;
    }
    return best;
  }
  const acceptable = fitting.filter((item) => item.lastFill < thresholds.sparse);
  if (acceptable.length > 0) {
    let best = acceptable[0];
    for (const item of acceptable.slice(1)) {
      if (item.lastFill > best.lastFill + 1e-9) best = item;
    }
    return best;
  }
  // 全部 fits 都高于 dense（>0.96 临界满）：挑离 dense 安全边最近（lastFill 最小）的一档，防只剩一行溢出。
  let closest = fitting[0];
  for (const item of fitting.slice(1)) {
    if (item.lastFill < closest.lastFill - 1e-9) closest = item;
  }
  return closest;
}

function distanceToTargetBand(fill: number, thresholds: ResumeFillThresholds): number {
  if (fill < thresholds.sparse) return thresholds.sparse - fill;
  if (fill > thresholds.dense) return fill - thresholds.dense;
  return 0;
}

/**
 * 放大方向：在不越页的候选里取末页最接近目标带的最大档。
 *
 * 距离相同（都在带内，或都离带一样近）时取靠后的那一档——它放大得更多、更接近铺满；
 * 但绝不越过 `pageLimit`（只有 `fits` 的候选有资格）。
 */
export function pickExpand(
  measured: MeasuredFillCandidate[],
  thresholds: ResumeFillThresholds,
): MeasuredFillCandidate | null {
  const fitting = measured.filter((item) => item.fits);
  if (fitting.length === 0) return null;
  let best = fitting[0];
  let bestDistance = distanceToTargetBand(best.lastFill, thresholds);
  for (const item of fitting.slice(1)) {
    const distance = distanceToTargetBand(item.lastFill, thresholds);
    if (distance <= bestDistance + 1e-9) {
      best = item;
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * 逐档实测的提前停止判据（利用阶梯单调性压缩耗时，守住常规 ≤1.5s / 极限 ≤3s 预算）：
 *
 * - 收紧：收满 `targetHealthCount` 个 **health 带内** fits 候选即停（不是任意 fits 就收满），
 *   同时受 `maxProbes` 探针总数硬上限保护（默认 12 档，防全 acceptable 时扫完整条阶梯）。
 * - 放大阶梯每档 `usedHeight` 单调不减：**首档越页即停**（契约写死：后续放大档高度只增不减），
 *   或末页达到 `dense` 上限即停；同样受 `maxProbes` 保护。
 */
export function shouldStopProbe(
  direction: "tighten" | "expand",
  outcome: FillProbeOutcome,
  healthCount: number,
  thresholds: ResumeFillThresholds,
  targetHealthCount: number,
  probedCount = 1,
  maxProbes = 12,
): boolean {
  const capped = probedCount > 0 && probedCount >= maxProbes;
  if (direction === "tighten") {
    return healthCount >= Math.max(1, targetHealthCount) || capped;
  }
  return outcome.lastFill >= thresholds.dense || !outcome.fits || capped;
}

export interface CurrentFillState {
  fits: boolean;
  pagesNeeded: number;
  lastFill: number;
}

export type SmartLayoutDecision =
  | { kind: "already-healthy"; fill: number }
  | { kind: "apply"; candidate: MeasuredFillCandidate; band: FillBand }
  | { kind: "expand-not-possible" }
  | { kind: "need-extreme"; missingPages: number }
  | {
      kind: "exhausted-overflow";
      candidate: MeasuredFillCandidate | null;
      overPages: number;
      extreme: boolean;
    };

export interface SmartLayoutInput {
  current: CurrentFillState;
  /** 常规收紧档的实测结果（没有则为空数组）。 */
  tighten: MeasuredFillCandidate[];
  /** 极限收紧档的实测结果（只有用户确认后才有）。 */
  extreme: MeasuredFillCandidate[];
  /** 放大档的实测结果。 */
  expand: MeasuredFillCandidate[];
  thresholds: ResumeFillThresholds;
  pageLimit: number;
  extremeAvailable: boolean;
  extremeTried: boolean;
}

/**
 * 规则主决策：当前这一版是不是已经好？超页怎么收？偏空怎么放？还是得进极限确认？
 *
 * 多页（长 CV）只看总高度与**末页**填充率，不为了凑满上限页数硬撑放大。
 */
export function decideSmartLayout(input: SmartLayoutInput): SmartLayoutDecision {
  const { current, thresholds, pageLimit } = input;
  const limit = Math.max(1, pageLimit);
  const currentFits = current.fits && current.pagesNeeded <= limit;
  const currentBand = bandOf(current.lastFill, thresholds);

  // 手册 §3.3：只有落在健康带（lastFill >= sparse）才算“已经排好”；
  // 0.70~0.82 的“可接受带”仍偏空，点击后要继续尝试放大，不能直接报 already-healthy。
  if (currentFits && currentBand === "health") {
    return { kind: "already-healthy", fill: current.lastFill };
  }

  if (!currentFits || current.pagesNeeded > limit || input.extremeTried) {
    // 分支优先级硬防线：用户已确认进入极限档时，必须真正从极限阶梯里选，
    // 绝不能先判常规 `pickTighten` 而落回常规地板（嘴上极限、手上存常规参数的旧 bug）。
    if (input.extremeTried) {
      const deep = pickTighten(input.extreme, thresholds);
      if (deep) return { kind: "apply", candidate: deep, band: bandOf(deep.lastFill, thresholds) };
      const tightest =
        input.extreme[input.extreme.length - 1] ?? input.tighten[input.tighten.length - 1] ?? null;
      const pages = tightest ? tightest.pagesNeeded : current.pagesNeeded;
      return {
        kind: "exhausted-overflow",
        candidate: tightest,
        overPages: Math.max(1, pages - limit),
        extreme: Boolean(tightest && tightest.tier === "extreme"),
      };
    }

    const regular = pickTighten(input.tighten, thresholds);
    if (regular)
      return { kind: "apply", candidate: regular, band: bandOf(regular.lastFill, thresholds) };

    if (input.extremeAvailable) {
      const tightest = input.tighten[input.tighten.length - 1] ?? null;
      const pages = tightest ? tightest.pagesNeeded : current.pagesNeeded;
      return { kind: "need-extreme", missingPages: Math.max(1, pages - limit) };
    }

    const tightest = input.tighten[input.tighten.length - 1] ?? null;
    const pages = tightest ? tightest.pagesNeeded : current.pagesNeeded;
    return {
      kind: "exhausted-overflow",
      candidate: tightest,
      overPages: Math.max(1, pages - limit),
      extreme: false,
    };
  }

  // 不超页但末页太空：往大里放，到上限仍太少就如实说。
  const expanded = pickExpand(input.expand, thresholds);
  if (!expanded) return { kind: "expand-not-possible" };
  return { kind: "apply", candidate: expanded, band: bandOf(expanded.lastFill, thresholds) };
}

/**
 * 合并候选版式到当前草稿：只叠 format_config，其它字段由调用方原样带回。
 *
 * 分边页边距四键必须先删掉——候选的 `page_padding` 要拉平生效，旧的四边键留着会盖掉它。
 */
export function mergeFillConfig(
  current: ResumeFormatConfig | undefined,
  candidateConfig: ResumeFormatConfig,
): ResumeFormatConfig {
  const next: ResumeFormatConfig = { ...(current ?? {}) };
  for (const key of PAGE_MARGIN_SIDE_KEYS) delete next[key];
  return { ...next, ...candidateConfig };
}

/**
 * AI 挑选的候选池：只收实测可行（不超页且末页不退到"内容较少"）的档，最多 3 个；
 * 收紧方向带内的排前面，放大方向离目标带最近的排前面。不足 2 个时调用方不应调模型。
 */
export function feasibleForPick(
  measured: MeasuredFillCandidate[],
  thresholds: ResumeFillThresholds,
  limit = 3,
): MeasuredFillCandidate[] {
  const feasible = measured.filter(
    (item) => item.fits && bandOf(item.lastFill, thresholds) !== "sparse",
  );
  const scored = feasible.map((item, index) => ({
    item,
    index,
    score:
      item.direction === "expand"
        ? distanceToTargetBand(item.lastFill, thresholds)
        : bandOf(item.lastFill, thresholds) === "health"
          ? 0
          : 1,
  }));
  // 同分时更饱满的排前面（放大档里就是"放得最多的那档"）。
  scored.sort(
    (a, b) => a.score - b.score || b.item.lastFill - a.item.lastFill || a.index - b.index,
  );
  return scored.slice(0, limit).map((entry) => entry.item);
}

/** 一档候选的"可读性备注"（只是给模型的一句人话，不含正文）。 */
export function readabilityOf(
  item: MeasuredFillCandidate,
  thresholds: ResumeFillThresholds,
): string {
  const band = bandOf(item.lastFill, thresholds);
  const percent = Math.round(item.lastFill * 100);
  // 这三句会随候选摘要发给 AI 挑选模型（prompt 素材），不进入界面。
  if (band === "health") return `末页占用 ${percent}%，饱满均衡`; // i18n-ok: 发给模型的候选备注（prompt 素材），不进入界面
  if (band === "acceptable") return `末页占用 ${percent}%，略空但自然`; // i18n-ok: 发给模型的候选备注（prompt 素材），不进入界面
  return `末页占用 ${percent}%，偏空`; // i18n-ok: 发给模型的候选备注（prompt 素材），不进入界面
}

/** 拼给 `/layout/fill-plan/pick` 的候选摘要（纯数值 + 一句备注，不带正文/CSS）。 */
export function toPickCandidate(
  item: MeasuredFillCandidate,
  thresholds: ResumeFillThresholds,
): ResumeFillPickCandidate {
  return {
    key: item.key,
    label: item.label,
    direction: item.direction,
    tier: item.tier,
    changes: item.changes.map((change) => ({ ...change })),
    pages_needed: item.pagesNeeded,
    last_fill: Math.round(item.lastFill * 1000) / 1000,
    readability: readabilityOf(item, thresholds),
  };
}

/** 效果数值统一保留两位小数以内，避免 5.000000001px 这类噪音。 */
export function tidyNumber(value: number): number {
  return Math.round(value * 100) / 100;
}

function readNumber(value: unknown): number | null {
  const num = typeof value === "string" ? Number(value) : value;
  return typeof num === "number" && Number.isFinite(num) ? num : null;
}

/**
 * 一档候选真正写回后的效果数值（字号 / 行高 / 区块间距 / 页边距）。
 *
 * 极限提示必须报**实际应用的这一档**，不能拿 `plan.extreme_effect`（极限地板）：
 * 实测里第一档能塞下的极限候选往往只动了一点页边距，字号仍是 12px 多，
 * 拿地板值（5px）当常驻黄条会让用户以为字被压到了 5px（ISSUE-011 实机发现）。
 */
export function effectOfCandidate(
  layout: ResumeLayout,
  config: ResumeFormatConfig | undefined,
  fallback: ResumeFillEffect | null,
): ResumeFillEffect {
  const merged: ResumeFormatConfig = { ...(layout.format_config ?? {}), ...(config ?? {}) };
  return {
    font_px: layoutToFontPx({ ...layout, format_config: merged }, fontTiers()),
    line_height: readNumber(merged.line_height) ?? fallback?.line_height ?? 0,
    page_padding: readNumber(merged.page_padding) ?? fallback?.page_padding ?? 0,
    section_gap: readNumber(merged.section_gap) ?? fallback?.section_gap ?? 0,
  };
}

export function effectText(effect: ResumeFillEffect | null | undefined): {
  fontPx: number;
  lineHeight: number;
  gap: number;
  padding: number;
} {
  return {
    fontPx: tidyNumber(effect?.font_px ?? 0),
    lineHeight: tidyNumber(effect?.line_height ?? 0),
    gap: tidyNumber(effect?.section_gap ?? 0),
    padding: tidyNumber(effect?.page_padding ?? 0),
  };
}
