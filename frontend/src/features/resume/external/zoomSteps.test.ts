// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { DEFAULT_ZOOM_INDEX, ZOOM_STEPS, isZoomGesture, nextZoomIndex } from "./zoomSteps";

describe("nextZoomIndex", () => {
  it("向上滚（deltaY < 0）放大一档", () => {
    expect(nextZoomIndex(0, -1)).toBe(1);
    expect(nextZoomIndex(2, -120)).toBe(3);
  });

  it("向下滚（deltaY > 0）缩小一档", () => {
    expect(nextZoomIndex(3, 1)).toBe(2);
    expect(nextZoomIndex(1, 120)).toBe(0);
  });

  it("边界处不再越界", () => {
    expect(nextZoomIndex(0, 1)).toBe(0);
    expect(nextZoomIndex(ZOOM_STEPS.length - 1, -1)).toBe(ZOOM_STEPS.length - 1);
  });

  it("deltaY = 0（纯横向滚动）时不动", () => {
    expect(nextZoomIndex(DEFAULT_ZOOM_INDEX, 0)).toBe(DEFAULT_ZOOM_INDEX);
  });
});

describe("isZoomGesture", () => {
  it("Ctrl / Cmd 按住时是缩放手势", () => {
    expect(isZoomGesture({ deltaY: -100, ctrlKey: true, metaKey: false })).toBe(true);
    expect(isZoomGesture({ deltaY: 100, ctrlKey: false, metaKey: true })).toBe(true);
  });

  it("没按 Ctrl / Cmd 的普通滚轮不是缩放手势", () => {
    expect(isZoomGesture({ deltaY: -100, ctrlKey: false, metaKey: false })).toBe(false);
    expect(isZoomGesture({ deltaY: 0, ctrlKey: false, metaKey: false })).toBe(false);
  });
});
