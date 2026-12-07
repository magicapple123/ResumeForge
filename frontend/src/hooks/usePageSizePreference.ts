// SPDX-License-Identifier: Apache-2.0
/**
 * 列表「每页条数」的用户偏好（Q1）。
 *
 * 背景：`pageSize` 以前只活在组件 state 与当前 URL 里。从侧栏离开再回来时查询串是空的，
 * 于是每次都回到默认条数。这里按**页面**（scope）各记一份到 localStorage：
 *
 * - 初始化优先级：合法 URL `page_size` > 该 scope 的合法存储值 > 列表默认值；
 * - 「合法」= 正整数且在该列表的选项集合内——非法值一律回落，避免 antd Select
 *   出现「值不在选项里」；
 * - setter 只在用户主动切换时写存储；隐私模式下 localStorage 抛错就退化为会话内生效；
 * - 只记条数，不记页码（重新进入列表仍从第 1 页开始）。
 *
 * 仓库既有 UI 偏好（主题 / 侧栏 / 语言）都走 localStorage，这里沿用同一范式，
 * 不写后端、不加设置页开关。
 */
import { useCallback, useState } from "react";

/** 每个列表一份偏好，互不影响。 */
export type PageSizeScope = "jobs" | "resumes" | "favorites" | "externalResumes" | "applyQueue";

export const PAGE_SIZE_STORAGE_PREFIX = "resumeforge.pageSize.";

/** 岗位 / 简历 / 收藏 / 队列共用的条数选项（显式写死 antd 默认口径）。 */
export const DEFAULT_PAGE_SIZE_OPTIONS: readonly number[] = [10, 20, 50, 100];

export function isAllowedPageSize(value: number, options: readonly number[]): boolean {
  return Number.isSafeInteger(value) && options.includes(value);
}

/** 读该 scope 的存储值；缺失 / 非法 / 读写被禁都返回 null。 */
export function readStoredPageSize(
  scope: PageSizeScope,
  options: readonly number[],
): number | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(PAGE_SIZE_STORAGE_PREFIX + scope);
    if (raw === null) return null;
    const parsed = Number(raw);
    return isAllowedPageSize(parsed, options) ? parsed : null;
  } catch {
    // 隐私模式 / 存储被禁：不抛错，按「没有偏好」处理。
    return null;
  }
}

/** 写该 scope 的存储值；非法值忽略，存储抛错时静默降级为会话内生效。 */
export function writeStoredPageSize(
  scope: PageSizeScope,
  value: number,
  options: readonly number[],
): void {
  if (!isAllowedPageSize(value, options)) return;
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PAGE_SIZE_STORAGE_PREFIX + scope, String(value));
  } catch {
    /* 存储不可用：本次会话内仍然生效。 */
  }
}

/** URL > 存储 > 默认，三层回落。 */
export function resolveInitialPageSize(args: {
  urlValue: number | null | undefined;
  scope: PageSizeScope;
  options: readonly number[];
  fallback: number;
}): number {
  const { urlValue, scope, options, fallback } = args;
  if (urlValue !== null && urlValue !== undefined && isAllowedPageSize(urlValue, options)) {
    return urlValue;
  }
  const stored = readStoredPageSize(scope, options);
  if (stored !== null) return stored;
  return options.includes(fallback) ? fallback : (options[0] ?? fallback);
}

export interface PageSizePreferenceArgs {
  scope: PageSizeScope;
  /** 必须是模块级常量：它同时是合法性判据与分页器选项。 */
  options: readonly number[];
  fallback: number;
  /** 当前 URL 里的 `page_size`（非整数 / 缺省传 null）。 */
  urlValue?: number | null;
}

/** `[pageSize, setPageSize]`：setter 只接受选项内的整数，并同步写 localStorage。 */
export function usePageSizePreference({
  scope,
  options,
  fallback,
  urlValue = null,
}: PageSizePreferenceArgs): [number, (next: number) => void] {
  const [pageSize, setPageSizeState] = useState(() =>
    resolveInitialPageSize({ urlValue, scope, options, fallback }),
  );

  const setPageSize = useCallback(
    (next: number) => {
      if (!isAllowedPageSize(next, options)) return;
      setPageSizeState(next);
      writeStoredPageSize(scope, next, options);
    },
    [scope, options],
  );

  return [pageSize, setPageSize];
}
