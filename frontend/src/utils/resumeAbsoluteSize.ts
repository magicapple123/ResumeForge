// SPDX-License-Identifier: Apache-2.0
/**
 * #7：与模板无关的绝对尺寸（照片宽高 / 姓名 / 小节标题 / 条目间距）的前端唯一口径。
 *
 * 后端对应 `resume_absolute_sizes.py`：
 * - 新键：`photo_width_em` / `photo_height_em` / `name_size_em` / `section_title_size_em` / `entry_gap_em`；
 * - 旧系数键（`photo_scale` / `name_scale` / `section_title_scale` / `entry_gap`）只在读旧数据时
 *   按**当前模板基准**换算成 em，写入时删掉旧键、写新键；
 * - 照片滑杆读数仍是百分比，但基准固定为**经典模板**（100% = 6.3×8.0em），所以同一
 *   读数在 9 套模板下对应的实际尺寸相同；未设过时读数为当前模板默认宽相对经典基准的值
 *   （如 scholar 默认宽 5.0em ≈ 79%），旁边来源提示「跟随模板」。
 */
import type { ResumeFormatConfig } from "../types";

export type LayoutConfigLike = Record<string, unknown> | null | undefined;

export type ScaleFactorKey = "name_scale" | "section_title_scale" | "entry_gap";

export const SCALE_FACTOR_KEYS: ScaleFactorKey[] = [
  "name_scale",
  "section_title_scale",
  "entry_gap",
];

/** 经典模板基准（UI 系数/百分比的固定基准）。 */
export const CLASSIC_BASE_EM = {
  photoWidth: 6.3,
  photoHeight: 8.0,
  name: 1.86,
  sectionTitle: 1.14,
  entryGap: 0.86,
} as const;

/** 新键 → 夹紧区间（与后端 `ABSOLUTE_BOUNDS` 一致）。 */
export const ABSOLUTE_SIZE_BOUNDS: Record<string, readonly [number, number]> = {
  photo_width_em: [2.52, 15.12],
  photo_height_em: [3.2, 19.2],
  name_size_em: [1.2, 2.8],
  section_title_size_em: [0.8, 1.5],
  entry_gap_em: [0.25, 1.7],
};

export const PHOTO_WIDTH_EM_KEY = "photo_width_em";
export const PHOTO_HEIGHT_EM_KEY = "photo_height_em";
export const PHOTO_SCALE_KEY = "photo_scale";

interface ScaleMeta {
  newKey: string;
  oldKey: ScaleFactorKey;
  cssVar: string;
  classicBase: number;
  defaultField: keyof TemplateSizeDefaults;
}

export const SCALE_META: Record<ScaleFactorKey, ScaleMeta> = {
  name_scale: {
    newKey: "name_size_em",
    oldKey: "name_scale",
    cssVar: "--name-em",
    classicBase: CLASSIC_BASE_EM.name,
    defaultField: "name",
  },
  section_title_scale: {
    newKey: "section_title_size_em",
    oldKey: "section_title_scale",
    cssVar: "--section-title-em",
    classicBase: CLASSIC_BASE_EM.sectionTitle,
    defaultField: "sectionTitle",
  },
  entry_gap: {
    newKey: "entry_gap_em",
    oldKey: "entry_gap",
    cssVar: "--entry-gap-em",
    classicBase: CLASSIC_BASE_EM.entryGap,
    defaultField: "entryGap",
  },
};

/** 一个模板的基准值（em）。目录缺失或旧后端时回退经典模板。 */
export interface TemplateSizeDefaults {
  photoWidth: number;
  photoHeight: number;
  name: number;
  sectionTitle: number;
  entryGap: number;
}

export const CLASSIC_TEMPLATE_SIZE_DEFAULTS: TemplateSizeDefaults = {
  photoWidth: CLASSIC_BASE_EM.photoWidth,
  photoHeight: CLASSIC_BASE_EM.photoHeight,
  name: CLASSIC_BASE_EM.name,
  sectionTitle: CLASSIC_BASE_EM.sectionTitle,
  entryGap: CLASSIC_BASE_EM.entryGap,
};

export type TemplateLayoutsLike = Record<string, unknown> | null | undefined;

function finite(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function readNumber(config: LayoutConfigLike, key: string): number | null {
  if (!config) return null;
  return finite((config as Record<string, unknown>)[key]);
}

function pickDefault(raw: unknown, fallback: number): number {
  const value = finite(raw);
  return value !== null && value > 0 ? value : fallback;
}

/**
 * 从目录 `template_layouts[template]` 取该模板的五个基准值。
 *
 * 后端目录的 `template_layouts` 实际下发全部版式键（类型里只列了三个）；旧后端或单测
 * 缺字段时各自回退到经典默认，不影响渲染。
 */
export function templateSizeDefaults(
  template: string | undefined,
  templateLayouts: TemplateLayoutsLike,
): TemplateSizeDefaults {
  const raw = templateLayouts?.[template ?? ""];
  const layout = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    photoWidth: pickDefault(layout["photo_width_ratio"], CLASSIC_BASE_EM.photoWidth),
    photoHeight: pickDefault(layout["photo_height_ratio"], CLASSIC_BASE_EM.photoHeight),
    name: pickDefault(layout["name_ratio"], CLASSIC_BASE_EM.name),
    sectionTitle: pickDefault(layout["section_title_ratio"], CLASSIC_BASE_EM.sectionTitle),
    entryGap: pickDefault(layout["entry_gap"], CLASSIC_BASE_EM.entryGap),
  };
}

export function clampAbsoluteSize(key: string, value: number): number {
  const bounds = ABSOLUTE_SIZE_BOUNDS[key];
  if (!bounds) return value;
  if (!Number.isFinite(value)) return bounds[0];
  return Math.round(Math.min(bounds[1], Math.max(bounds[0], value)) * 1000) / 1000;
}

// ===== 照片尺寸 =====

export interface ResolvedPhotoSize {
  widthEm: number;
  heightEm: number;
  /** 是否设过覆盖（新键或旧 `photo_scale` 任一存在）。 */
  customized: boolean;
}

/** 解析当前生效的照片框尺寸（em）：新键优先 → 旧系数 × 模板默认 → 模板默认。 */
export function resolvePhotoSize(
  config: LayoutConfigLike,
  defaults: TemplateSizeDefaults = CLASSIC_TEMPLATE_SIZE_DEFAULTS,
): ResolvedPhotoSize {
  const newW = readNumber(config, PHOTO_WIDTH_EM_KEY);
  const newH = readNumber(config, PHOTO_HEIGHT_EM_KEY);
  const oldScale = readNumber(config, PHOTO_SCALE_KEY);
  const customized = newW !== null || newH !== null || oldScale !== null;
  const width =
    newW !== null
      ? clampAbsoluteSize(PHOTO_WIDTH_EM_KEY, newW)
      : oldScale !== null
        ? clampAbsoluteSize(PHOTO_WIDTH_EM_KEY, oldScale * defaults.photoWidth)
        : clampAbsoluteSize(PHOTO_WIDTH_EM_KEY, defaults.photoWidth);
  const height =
    newH !== null
      ? clampAbsoluteSize(PHOTO_HEIGHT_EM_KEY, newH)
      : oldScale !== null
        ? clampAbsoluteSize(PHOTO_HEIGHT_EM_KEY, oldScale * defaults.photoHeight)
        : clampAbsoluteSize(PHOTO_HEIGHT_EM_KEY, defaults.photoHeight);
  return { widthEm: width, heightEm: height, customized };
}

/** 照片宽度（em）→ 界面百分比（固定经典基准 6.3em = 100%）。 */
export function photoWidthEmToPercent(widthEm: number): number {
  return Math.round((widthEm / CLASSIC_BASE_EM.photoWidth) * 100);
}

/** 写照片尺寸：`null` 删旧键与新键（回到随模板）；百分比 → 绝对宽高 em（按模板宽高比）。 */
export function withPhotoPercent(
  config: LayoutConfigLike,
  percent: number | null,
  defaults: TemplateSizeDefaults = CLASSIC_TEMPLATE_SIZE_DEFAULTS,
): ResumeFormatConfig {
  const next: ResumeFormatConfig = { ...(cloneConfig(config) as ResumeFormatConfig) };
  delete next[PHOTO_SCALE_KEY];
  delete next[PHOTO_WIDTH_EM_KEY];
  delete next[PHOTO_HEIGHT_EM_KEY];
  if (percent === null) return next;
  const safePercent = Number.isFinite(percent) ? Math.min(240, Math.max(40, percent)) : 100;
  const width = clampAbsoluteSize(
    PHOTO_WIDTH_EM_KEY,
    (CLASSIC_BASE_EM.photoWidth * safePercent) / 100,
  );
  const ratio = defaults.photoWidth > 0 ? defaults.photoHeight / defaults.photoWidth : 1;
  const height = clampAbsoluteSize(PHOTO_HEIGHT_EM_KEY, width * ratio);
  next[PHOTO_WIDTH_EM_KEY] = width;
  next[PHOTO_HEIGHT_EM_KEY] = height;
  return next;
}

// ===== 姓名 / 小节标题 / 条目间距 =====

/** 当前生效的系数（相对经典基准的倍数）：滑杆读数用。 */
export function resolveScaleFactor(
  config: LayoutConfigLike,
  key: ScaleFactorKey,
  defaults: TemplateSizeDefaults = CLASSIC_TEMPLATE_SIZE_DEFAULTS,
): number {
  const meta = SCALE_META[key];
  const newValue = readNumber(config, meta.newKey);
  if (newValue !== null) {
    return clampAbsoluteSize(meta.newKey, newValue) / meta.classicBase;
  }
  const oldValue = readNumber(config, key);
  if (oldValue !== null) {
    return (oldValue * defaults[meta.defaultField]) / meta.classicBase;
  }
  return defaults[meta.defaultField] / meta.classicBase;
}

/** 写系数：`null` 删新旧键；数值按「经典基准 × 系数」写绝对 em 键（并删旧键）。 */
export function withScaleFactor(
  config: LayoutConfigLike,
  key: ScaleFactorKey,
  factor: number | null,
): ResumeFormatConfig {
  const meta = SCALE_META[key];
  const next: ResumeFormatConfig = { ...(cloneConfig(config) as ResumeFormatConfig) };
  delete next[meta.oldKey];
  delete next[meta.newKey];
  if (factor === null) return next;
  if (!Number.isFinite(factor)) return next;
  next[meta.newKey] = clampAbsoluteSize(meta.newKey, meta.classicBase * factor);
  return next;
}

export function isScaleCustomized(config: LayoutConfigLike, key: ScaleFactorKey): boolean {
  const meta = SCALE_META[key];
  return readNumber(config, meta.newKey) !== null || readNumber(config, key) !== null;
}

/** 浅拷贝保留全部键（`roles` / `objects` / `photo_crop` 等域对象不能被丢掉）。 */
function cloneConfig(config: LayoutConfigLike): ResumeFormatConfig {
  const next: Record<string, unknown> = {};
  if (!config) return next as ResumeFormatConfig;
  for (const [key, value] of Object.entries(config)) next[key] = value;
  return next as ResumeFormatConfig;
}

/**
 * 把旧系数键按当前模板基准换算成新绝对键并删掉旧键（#7）。
 *
 * 渲染出口后端也会做同一换算，但**前端保存布局时**必须把旧键迁成新键：否则旧数据
 * 切模板后仍按新模板基准乘旧系数，实际尺寸会跟着模板变（正是 #7 要消灭的问题）。
 * 已有新键时忽略旧键；保留原有其它键。
 */
export function normalizeFormatConfigForTemplate(
  config: LayoutConfigLike,
  defaults: TemplateSizeDefaults = CLASSIC_TEMPLATE_SIZE_DEFAULTS,
): ResumeFormatConfig {
  const next = cloneConfig(config);
  const oldPhoto = readNumber(config, PHOTO_SCALE_KEY);
  if (oldPhoto !== null) {
    if (readNumber(next, PHOTO_WIDTH_EM_KEY) === null) {
      next[PHOTO_WIDTH_EM_KEY] = clampAbsoluteSize(
        PHOTO_WIDTH_EM_KEY,
        oldPhoto * defaults.photoWidth,
      );
    }
    if (readNumber(next, PHOTO_HEIGHT_EM_KEY) === null) {
      next[PHOTO_HEIGHT_EM_KEY] = clampAbsoluteSize(
        PHOTO_HEIGHT_EM_KEY,
        oldPhoto * defaults.photoHeight,
      );
    }
    delete next[PHOTO_SCALE_KEY];
  }
  for (const key of SCALE_FACTOR_KEYS) {
    const meta = SCALE_META[key];
    const oldValue = readNumber(config, key);
    if (oldValue === null) continue;
    if (readNumber(next, meta.newKey) === null) {
      next[meta.newKey] = clampAbsoluteSize(meta.newKey, oldValue * defaults[meta.defaultField]);
    }
    delete next[meta.oldKey];
  }
  return next;
}

/** 照片大小重置需要一起还原/删除的键（旧 + 新）。 */
export const PHOTO_SIZE_KEYS = [PHOTO_SCALE_KEY, PHOTO_WIDTH_EM_KEY, PHOTO_HEIGHT_EM_KEY] as const;

/** 某个系数重置需要一起还原/删除的键（旧 + 新）。 */
export function scaleRestoreKeys(key: ScaleFactorKey): string[] {
  return [SCALE_META[key].newKey, key];
}
