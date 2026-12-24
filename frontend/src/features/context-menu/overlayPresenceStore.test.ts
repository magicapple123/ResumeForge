// SPDX-License-Identifier: Apache-2.0
/**
 * 中立占用登记单测（ISSUE-004）：幂等 acquire/release、关闭事件带 kind/reason、
 * 订阅快照、测试复位。恢复判定本身在 touTouSelectionSuppression.test.ts。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  acquireOverlay,
  getOverlaySnapshot,
  hasOverlay,
  releaseOverlay,
  resetOverlayPresenceForTests,
  subscribeOverlay,
  type OverlayCloseEvent,
} from "./overlayPresenceStore";

beforeEach(() => {
  resetOverlayPresenceForTests();
});

afterEach(() => {
  resetOverlayPresenceForTests();
});

describe("overlayPresenceStore", () => {
  it("acquire 后 hasOverlay 为真，release 后归零", () => {
    expect(hasOverlay()).toBe(false);
    acquireOverlay("menu-a", "menu");
    expect(hasOverlay()).toBe(true);
    expect(getOverlaySnapshot().count).toBe(1);
    releaseOverlay("menu-a", "outside");
    expect(hasOverlay()).toBe(false);
    expect(getOverlaySnapshot().count).toBe(0);
  });

  it("同一 token 重复 acquire 幂等，不重复计数", () => {
    acquireOverlay("menu-a", "menu");
    acquireOverlay("menu-a", "menu");
    expect(getOverlaySnapshot().count).toBe(1);
    releaseOverlay("menu-a", "escape");
    expect(getOverlaySnapshot().count).toBe(0);
  });

  it("release 未占用的 token 静默返回，不抛错", () => {
    expect(() => releaseOverlay("missing", "outside")).not.toThrow();
    expect(getOverlaySnapshot().count).toBe(0);
  });

  it("订阅收到关闭事件，带 token / kind / reason", () => {
    const listener = vi.fn();
    subscribeOverlay(listener);
    acquireOverlay("card-1", "ai-card");
    releaseOverlay("card-1", "replaced");

    const events = listener.mock.calls.map(([event]) => event);
    const closeEvent = events.find(
      (event): event is OverlayCloseEvent => event !== null && event.kind === "ai-card",
    );
    expect(closeEvent).toEqual({ token: "card-1", kind: "ai-card", reason: "replaced" });
  });

  it("订阅在 acquire 时收到 null 快照通知", () => {
    const listener = vi.fn();
    subscribeOverlay(listener);
    acquireOverlay("writing-1", "writing");
    expect(listener).toHaveBeenCalledWith(null);
  });

  it("hasOverlay 按 kind 过滤", () => {
    acquireOverlay("menu-a", "menu");
    acquireOverlay("card-1", "ai-card");
    expect(hasOverlay("menu")).toBe(true);
    expect(hasOverlay("writing")).toBe(false);
    expect(hasOverlay()).toBe(true);
  });

  it("reset 清空占用与订阅者", () => {
    const listener = vi.fn();
    subscribeOverlay(listener);
    acquireOverlay("menu-a", "menu");
    const callsBeforeReset = listener.mock.calls.length;
    resetOverlayPresenceForTests();
    expect(getOverlaySnapshot().count).toBe(0);
    // 复位后订阅者也被清掉，后续事件不再触发旧监听（调用数不再增长）。
    acquireOverlay("menu-b", "menu");
    expect(listener.mock.calls.length).toBe(callsBeforeReset);
  });
});
