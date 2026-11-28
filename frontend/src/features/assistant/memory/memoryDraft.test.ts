// SPDX-License-Identifier: Apache-2.0
/** L-13：草稿态临时对话的 set/take/隔离。 */
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  resetAllMemoryDrafts,
  setDraftMemoryOff,
  takeDraftMemoryOff,
  useDraftMemoryOff,
} from "./memoryDraft";

afterEach(() => {
  resetAllMemoryDrafts();
});

describe("memoryDraft", () => {
  it("默认 false；set 后 hook 读到 true，take 取走即清空", () => {
    const page = renderHook(() => useDraftMemoryOff("page"));
    const floating = renderHook(() => useDraftMemoryOff("floating"));
    expect(page.result.current).toBe(false);

    act(() => setDraftMemoryOff("page", true));
    expect(page.result.current).toBe(true);
    expect(floating.result.current).toBe(false);

    act(() => {
      expect(takeDraftMemoryOff("page")).toBe(true);
    });
    expect(page.result.current).toBe(false);
    expect(takeDraftMemoryOff("page")).toBe(false);
  });

  it("surface 隔离；resetAllMemoryDrafts 清空两边", () => {
    act(() => {
      setDraftMemoryOff("page", true);
      setDraftMemoryOff("floating", true);
    });
    expect(takeDraftMemoryOff("page")).toBe(true);
    expect(takeDraftMemoryOff("floating")).toBe(true);

    act(() => setDraftMemoryOff("page", true));
    act(() => resetAllMemoryDrafts());
    expect(takeDraftMemoryOff("page")).toBe(false);
  });
});
