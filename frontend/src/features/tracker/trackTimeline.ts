// SPDX-License-Identifier: Apache-2.0
/**
 * 并行日程时间轴的纯日期 / 刻度 / 坐标计算（ISSUE-015 · 015-04）。
 *
 * 这里只做与渲染无关的日期算术与百分比坐标，不引用 React、不取接口数据。
 * 口径与 `trackDates.ts` 一致：所有日期按**本地年月日**处理，禁止 `new Date("YYYY-MM-DD")`
 * 那种 UTC 解析——东八区再取本地日期会差一天。空串 / 非法格式一律返回 `null`，不补造节点。
 */

/** 日程跨度：2 / 4 / 6 周，对应 14 / 28 / 42 天。 */
export type TimelineSpan = 14 | 28 | 42;

export interface TimelineSpanSpec {
  /** 跨度天数（14 / 28 / 42）。 */
  span: TimelineSpan;
  /** 周数，仅供界面展示映射。 */
  weeks: 2 | 4 | 6;
  /** 相邻刻度相差天数（2 / 4 / 7）。 */
  step: number;
  /** 刻度相对今天的偏移量（天），首项到末项正好跨满 `span` 天。 */
  baseTicks: readonly number[];
}

/**
 * 三个跨度的刻度数组，与定稿原型 `ticList` 等价：
 * - 14 天：步长 2，刻度 [-8,-6,-4,-2,0,2,4,6]
 * - 28 天：步长 4，刻度 [-20,-16,-12,-8,-4,0,4,8]
 * - 42 天：步长 7，刻度 [-28,-21,-14,-7,0,7,14]
 */
export const TIMELINE_SPANS: readonly TimelineSpanSpec[] = [
  { span: 14, weeks: 2, step: 2, baseTicks: [-8, -6, -4, -2, 0, 2, 4, 6] },
  { span: 28, weeks: 4, step: 4, baseTicks: [-20, -16, -12, -8, -4, 0, 4, 8] },
  { span: 42, weeks: 6, step: 7, baseTicks: [-28, -21, -14, -7, 0, 7, 14] },
];

const SPAN_BY_DAYS = new Map(TIMELINE_SPANS.map((spec) => [spec.span, spec]));

/** 取跨度规格；未知值回落到 28 天（与原型默认 4 周一致）。 */
export function spanSpec(span: TimelineSpan): TimelineSpanSpec {
  return SPAN_BY_DAYS.get(span) ?? TIMELINE_SPANS[1];
}

/** 是否为合法跨度值（外部传入的 number 先过一道校验）。 */
export function isTimelineSpan(value: number): value is TimelineSpan {
  return SPAN_BY_DAYS.has(value as TimelineSpan);
}

/** 去掉时分秒，只留本地年月日，避免夏令时让两天相除算出 23 小时。 */
function stripTime(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/**
 * 解析 `YYYY-MM-DD` 本地日期。
 *
 * 空 / 非字符串 / 格式不符 / 非法月日（如 13 月、31 月 40 号）一律返回 `null`——
 * 节点缺失时由界面显示「暂无日期」，绝不补造。
 */
export function parseLocalDate(value: string | null | undefined): Date | null {
  if (!value || typeof value !== "string") return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }
  return date;
}

/** 本地 Date → `YYYY-MM-DD`。 */
export function dateStamp(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/**
 * 基准日期往后推 `days` 天（可为负）。基准非法时返回 `null`。
 * 直接在 `Date` 上加减日序号，跨月 / 跨年由 Date 自身处理。
 */
export function addDaysStamp(stamp: string, days: number): string | null {
  const base = parseLocalDate(stamp);
  if (!base) return null;
  const next = new Date(base.getFullYear(), base.getMonth(), base.getDate() + days);
  return dateStamp(next);
}

/**
 * 两个本地日期相差天数：`from - to`（整数天）。任一非法返回 `null`。
 * 与 `trackDates.daysOverdue` 同口径，用 round 吸收夏令时的 23 小时。
 */
export function diffDays(from: string, to: string): number | null {
  const fromDate = parseLocalDate(from);
  const toDate = parseLocalDate(to);
  if (!fromDate || !toDate) return null;
  return Math.round((stripTime(fromDate) - stripTime(toDate)) / 86_400_000);
}

/** 刻度偏移：在基准刻度上整体叠加 `offset`（移轴后的天数偏移）。 */
export function tickOffsets(span: TimelineSpan, offset: number): number[] {
  const spec = spanSpec(span);
  return spec.baseTicks.map((tick) => tick + offset);
}

/** 刻度 → 日期字符串（`today` 缺省取调用方传入的本地今天，便于测试与跨时区）。 */
export function ticksFor(span: TimelineSpan, offset: number, today: string): string[] {
  return tickOffsets(span, offset)
    .map((tick) => addDaysStamp(today, tick))
    .filter((stamp): stamp is string => stamp !== null);
}

/** 时间窗边界（相对今天的天数差）。 */
export interface WindowBounds {
  /** 最左刻度相对今天的天数差。 */
  leftDiff: number;
  /** 最右刻度相对今天的天数差。 */
  rightDiff: number;
}

/**
 * 时间窗边界（相对今天的天数差）。
 * `leftDiff` = 最左刻度，`rightDiff` = 最右刻度；节点与竖线共用同一套坐标系。
 */
export function windowBounds(span: TimelineSpan, offset: number): WindowBounds {
  const spec = spanSpec(span);
  return {
    leftDiff: spec.baseTicks[0] + offset,
    rightDiff: spec.baseTicks[spec.baseTicks.length - 1] + offset,
  };
}

/** 把进度 `t` 夹到 `[0, 1]`。 */
function clampProgress(t: number): number {
  return Math.min(1, Math.max(0, t));
}

/**
 * 立方缓出：先快后慢，端点严格为 0 / 1，单调不减。
 * 纯函数，不引用 React 与时钟；rAF 回调里再把帧进度喂给它。
 */
export function easeOutCubic(t: number): number {
  const p = clampProgress(t);
  return 1 - Math.pow(1 - p, 3);
}

/**
 * 两组时间窗边界按进度 `t` 线性插值（左右两端各自插值，宽度随进度连续变化）。
 * `t` 为原始进度（0 → 1）；缓动由调用方在调用前用 `easeOutCubic` 施加。
 * 两端都允许是浮点天，坐标百分比仍由 `tickPercent` 按夹取规则计算。
 */
export function lerpWindow(from: WindowBounds, to: WindowBounds, t: number): WindowBounds {
  const p = clampProgress(t);
  return {
    leftDiff: from.leftDiff + (to.leftDiff - from.leftDiff) * p,
    rightDiff: from.rightDiff + (to.rightDiff - from.rightDiff) * p,
  };
}

/**
 * 坐标百分比：把窗口内的天数差映射到 0–100，两端夹取。
 * `right > left` 由规格保证，这里不做除零之外的假设。
 */
export function tickPercent(value: number, leftDiff: number, rightDiff: number): number {
  const ratio = (value - leftDiff) / (rightDiff - leftDiff);
  return Math.min(100, Math.max(0, ratio * 100));
}

/** 百分比字符串（CSS `left` 直接用）。 */
export function tickPercentText(value: number, leftDiff: number, rightDiff: number): string {
  return `${tickPercent(value, leftDiff, rightDiff).toFixed(4)}%`;
}

/**
 * 移轴：朝 `direction`（-1 更早 / 1 更晚）挪一个步长。跨度变化由调用方把 offset 归 0。
 */
export function shiftOffset(offset: number, span: TimelineSpan, direction: -1 | 1): number {
  return offset + direction * spanSpec(span).step;
}

/** `YYYY-MM-DD` → `MM/DD`（月日斜杠）。非法输入返回空串。 */
export function formatShort(stamp: string): string {
  if (!parseLocalDate(stamp)) return "";
  return `${stamp.slice(5, 7)}/${stamp.slice(8, 10)}`;
}

/** 是否为今天（本地日期相等）。 */
export function isToday(stamp: string, today: string): boolean {
  return parseLocalDate(stamp) !== null && stamp === today;
}

/** 同一天判定：两个日期都合法且相等。 */
export function sameDay(a: string, b: string): boolean {
  const aDate = parseLocalDate(a);
  const bDate = parseLocalDate(b);
  return aDate !== null && bDate !== null && aDate.getTime() === bDate.getTime();
}

/** 三个日期全部缺失（空 / 非法）：界面显示「暂无日期」，不留节点。 */
export function allMissingDates(dates: readonly string[]): boolean {
  return dates.every((date) => parseLocalDate(date) === null);
}

export interface OutsideEdges {
  /** 有有效日期落在窗口左侧以外。 */
  before: boolean;
  /** 有有效日期落在窗口右侧以外。 */
  after: boolean;
}

/**
 * 边缘箭头判定：任一有效日期 < left 标左箭头，> right 标右箭头。
 * 缺失日期不参与比较，也不会被当成"在窗口外"。
 */
export function outsideEdges(
  diffs: readonly (number | null)[],
  leftDiff: number,
  rightDiff: number,
): OutsideEdges {
  const result: OutsideEdges = { before: false, after: false };
  for (const diff of diffs) {
    if (diff === null) continue;
    if (diff < leftDiff) result.before = true;
    if (diff > rightDiff) result.after = true;
  }
  return result;
}

/** 一段轨道的左右端点坐标（百分比字符串，左用 `left`、右用 `right` 夹在窗口内）。 */
export interface TimelineSegment {
  left: string;
  right: string;
}

/**
 * 计算轨道线段在窗口内的裁剪区间。
 *
 * 与原型口径一致：任一端点缺失 / 两端同日 / 整段都在窗口左侧或右侧 → 不绘制；
 * 否则以较左端点定 `left`、较右端点定 `right`（两端各自夹取到 0–100）。
 * 线段用 `left + right` 双锚点而不是 `left + width`，端点落在窗口外时会被夹在边界上，
 * 不会按未夹取的差值把线推出时间轴列。
 */
export function segmentInWindow(
  a: number | null,
  b: number | null,
  leftDiff: number,
  rightDiff: number,
): TimelineSegment | null {
  if (a === null || b === null || a === b) return null;
  if (Math.max(a, b) < leftDiff || Math.min(a, b) > rightDiff) return null;
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  return {
    left: tickPercentText(lo, leftDiff, rightDiff),
    right: `calc(100% - ${tickPercentText(hi, leftDiff, rightDiff)})`,
  };
}

/** 节点是否落在窗口内；窗口外的节点不绘制（避免在边界上留一个被夹住的点）。 */
export function pointInWindow(diff: number | null, leftDiff: number, rightDiff: number): boolean {
  return diff !== null && diff >= leftDiff && diff <= rightDiff;
}
