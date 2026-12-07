// SPDX-License-Identifier: Apache-2.0
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  PAGE_SIZE_STORAGE_PREFIX,
  readStoredPageSize,
  resolveInitialPageSize,
  usePageSizePreference,
} from "./usePageSizePreference";

const OPTIONS = [10, 20, 50, 100] as const;

function hookArgs(overrides: Partial<Parameters<typeof usePageSizePreference>[0]> = {}) {
  return {
    scope: "jobs" as const,
    options: OPTIONS,
    fallback: 10,
    urlValue: null,
    ...overrides,
  };
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("usePageSizePreference", () => {
  it("没有 URL、没有存储时用列表默认值", () => {
    const { result } = renderHook(() => usePageSizePreference(hookArgs()));
    expect(result.current[0]).toBe(10);
  });

  it("读取该 scope 的存储值", () => {
    window.localStorage.setItem(PAGE_SIZE_STORAGE_PREFIX + "jobs", "50");
    const { result } = renderHook(() => usePageSizePreference(hookArgs()));
    expect(result.current[0]).toBe(50);
  });

  it("合法 URL 优先于存储值", () => {
    window.localStorage.setItem(PAGE_SIZE_STORAGE_PREFIX + "jobs", "50");
    const { result } = renderHook(() => usePageSizePreference(hookArgs({ urlValue: 100 })));
    expect(result.current[0]).toBe(100);
  });

  it("URL 非法（不在选项内）时回落到存储值", () => {
    window.localStorage.setItem(PAGE_SIZE_STORAGE_PREFIX + "jobs", "20");
    const { result } = renderHook(() => usePageSizePreference(hookArgs({ urlValue: 37 })));
    expect(result.current[0]).toBe(20);
  });

  it("存储值非法时回落到默认值", () => {
    window.localStorage.setItem(PAGE_SIZE_STORAGE_PREFIX + "jobs", "abc");
    const { result } = renderHook(() => usePageSizePreference(hookArgs()));
    expect(result.current[0]).toBe(10);
  });

  it("setter 写 localStorage", () => {
    const { result } = renderHook(() => usePageSizePreference(hookArgs()));
    act(() => result.current[1](20));
    expect(result.current[0]).toBe(20);
    expect(window.localStorage.getItem(PAGE_SIZE_STORAGE_PREFIX + "jobs")).toBe("20");
  });

  it("setter 忽略不在选项内的值", () => {
    const { result } = renderHook(() => usePageSizePreference(hookArgs()));
    act(() => result.current[1](37));
    expect(result.current[0]).toBe(10);
    expect(window.localStorage.getItem(PAGE_SIZE_STORAGE_PREFIX + "jobs")).toBeNull();
  });

  it("localStorage 抛错时不崩，会话内仍然生效", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("denied");
    });
    const { result } = renderHook(() => usePageSizePreference(hookArgs()));
    expect(result.current[0]).toBe(10);
    act(() => result.current[1](50));
    expect(result.current[0]).toBe(50);
  });

  it("不同 scope 互不影响", () => {
    window.localStorage.setItem(PAGE_SIZE_STORAGE_PREFIX + "favorites", "20");
    const jobs = renderHook(() => usePageSizePreference(hookArgs()));
    const favorites = renderHook(() => usePageSizePreference(hookArgs({ scope: "favorites" })));
    expect(jobs.result.current[0]).toBe(10);
    expect(favorites.result.current[0]).toBe(20);
  });
});

describe("readStoredPageSize / resolveInitialPageSize", () => {
  it("存储值越界时读出 null", () => {
    window.localStorage.setItem(PAGE_SIZE_STORAGE_PREFIX + "resumes", "1000");
    expect(readStoredPageSize("resumes", OPTIONS)).toBeNull();
  });

  it("resolveInitialPageSize 遵守 URL > 存储 > 默认", () => {
    window.localStorage.setItem(PAGE_SIZE_STORAGE_PREFIX + "resumes", "50");
    expect(
      resolveInitialPageSize({
        urlValue: 20,
        scope: "resumes",
        options: OPTIONS,
        fallback: 10,
      }),
    ).toBe(20);
    expect(
      resolveInitialPageSize({
        urlValue: null,
        scope: "resumes",
        options: OPTIONS,
        fallback: 10,
      }),
    ).toBe(50);
    window.localStorage.clear();
    expect(
      resolveInitialPageSize({
        urlValue: null,
        scope: "resumes",
        options: OPTIONS,
        fallback: 10,
      }),
    ).toBe(10);
  });
});
