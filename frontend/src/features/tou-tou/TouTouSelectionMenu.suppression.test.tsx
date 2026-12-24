// SPDX-License-Identifier: Apache-2.0
/**
 * 划词条抑制状态机组件级测试（ISSUE-004）：
 * - 占用打开即抑制，在途定时器/rAF 被取消；
 * - 抑制期 selectionchange / 左键 mouseup / 卡内划字都不复活；
 * - 仅菜单 Esc 且选区未变恢复一次；其余路径（外部点击、点菜单项、卡片 Esc）不恢复；
 * - 占用不泄漏，卸载/替换后新手势可正常浮出。
 */
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import TouTouSelectionMenu, { SELECTION_DEBOUNCE_MS } from "./TouTouSelectionMenu";
import {
  acquireOverlay,
  getOverlaySnapshot,
  releaseOverlay,
  resetOverlayPresenceForTests,
} from "../context-menu/overlayPresenceStore";

const REAL_RECT = HTMLElement.prototype.getBoundingClientRect;

function rect(top: number, left: number, width: number, height: number): DOMRect {
  return {
    top,
    left,
    right: left + width,
    bottom: top + height,
    width,
    height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

function stubSelection(text: string, anchor: Node) {
  const range = {
    getClientRects: () => [rect(100, 40, 40, 17)],
    getBoundingClientRect: () => rect(100, 40, 40, 17),
    toString: () => text,
    collapsed: false,
  } as unknown as Range;
  const selection = {
    anchorNode: anchor,
    focusNode: anchor,
    isCollapsed: false,
    rangeCount: 1,
    toString: () => text,
    getRangeAt: () => range,
  } as unknown as Selection;
  vi.spyOn(window, "getSelection").mockReturnValue(selection);
}

function mountParagraph(text: string): Text {
  const paragraph = document.createElement("p");
  paragraph.textContent = text;
  document.body.appendChild(paragraph);
  return paragraph.firstChild as Text;
}

function mountBar() {
  return render(<TouTouSelectionMenu enabled onAction={vi.fn()} />);
}

async function showBar(): Promise<HTMLElement> {
  fireEvent.mouseUp(document);
  return waitFor(() => {
    const found = document.querySelector<HTMLElement>(".tt-selection-bar");
    if (!found) throw new Error("selection bar not mounted yet");
    return found;
  });
}

const bar = () => document.querySelector(".tt-selection-bar");

function fireSelectionChange() {
  document.dispatchEvent(new Event("selectionchange"));
}

const acquire = (token: string, kind: "menu" | "ai-card" | "writing") =>
  act(() => acquireOverlay(token, kind));
const release = (token: string, reason: Parameters<typeof releaseOverlay>[1]) =>
  act(() => releaseOverlay(token, reason));

function settle(): Promise<void> {
  return act(async () => {
    await new Promise((resolve) => setTimeout(resolve, SELECTION_DEBOUNCE_MS + 60));
  });
}

/** 等一帧 rAF + 状态刷新，让鼠标手势排程的浮条落盘。 */
function flushUi(): Promise<void> {
  return act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 60));
  });
}

beforeEach(() => {
  resetOverlayPresenceForTests();
});

afterEach(() => {
  document.querySelectorAll("p").forEach((node) => node.remove());
  HTMLElement.prototype.getBoundingClientRect = REAL_RECT;
  resetOverlayPresenceForTests();
  vi.restoreAllMocks();
});

describe("TouTouSelectionMenu 抑制状态机（ISSUE-004）", () => {
  it("在途定时器反证：排上 debounce 后打开菜单，推进时间浮条不出现，且不拦截原生右键", async () => {
    const anchor = mountParagraph("你好世界");
    stubSelection("你好", anchor);
    mountBar();

    // 不发左键 mouseup：只触发 selectionchange，排上 200ms debounce。
    fireSelectionChange();

    // 右键 mousedown + contextmenu：进入抑制（不 preventDefault）。
    fireEvent.mouseDown(document.body, { button: 2 });
    const contextMenuEvent = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    document.body.dispatchEvent(contextMenuEvent);
    expect(contextMenuEvent.defaultPrevented).toBe(false);

    await settle();
    expect(bar()).toBeNull();
  });

  it("抑制期不复活：占用期间 selectionchange / 左键 mouseup / 同签名再触发都不弹浮条", async () => {
    const anchor = mountParagraph("你好世界");
    stubSelection("你好", anchor);
    mountBar();
    await showBar();

    acquire("menu-a", "menu");
    await waitFor(() => expect(bar()).toBeNull());

    fireSelectionChange();
    // 在菜单/卡片按钮上派发左键 mouseup（旧代码只豁免 .tt-selection-bar 内目标）。
    fireEvent.mouseUp(document.body, { button: 0 });
    fireSelectionChange();

    await settle();
    expect(bar()).toBeNull();

    release("menu-a", "programmatic");
  });

  it("菜单 Esc 取消、选区原样未变：恢复一次，还焦 selectionchange 不重复挂载", async () => {
    const anchor = mountParagraph("你好世界");
    stubSelection("你好", anchor);
    mountBar();
    await showBar();

    acquire("menu-a", "menu");
    await waitFor(() => expect(bar()).toBeNull());

    release("menu-a", "escape");
    const recovered = await waitFor(() => {
      const found = bar();
      if (!found) throw new Error("bar not recovered");
      return found;
    });
    expect(recovered).toBeInTheDocument();

    // 菜单卸载还焦触发的同签名 selectionchange 不应再挂第二次。
    fireSelectionChange();
    await settle();
    expect(document.querySelectorAll(".tt-selection-bar")).toHaveLength(1);
  });

  it("点外部关闭菜单：不自动恢复，同签名 selectionchange 仍不弹；新选区手势后正常出现", async () => {
    const anchor = mountParagraph("你好世界");
    stubSelection("你好", anchor);
    mountBar();
    await showBar();

    acquire("menu-a", "menu");
    release("menu-a", "outside");
    await settle();
    expect(bar()).toBeNull();

    // 同签名 selectionchange 被门闩压住。
    fireSelectionChange();
    await settle();
    expect(bar()).toBeNull();

    // 新一次左键拖选手势（选区已变）后正常浮出。
    stubSelection("世界", anchor);
    fireEvent.mouseUp(document);
    await flushUi();
    expect(bar()).toBeInTheDocument();
  });

  it("AI 卡片按 Esc 关闭也不恢复浮条（卡片 Esc 不被误当成菜单取消）", async () => {
    const anchor = mountParagraph("你好世界");
    stubSelection("你好", anchor);
    mountBar();
    await showBar();

    acquire("card-1", "ai-card");
    release("card-1", "escape");
    await settle();
    expect(bar()).toBeNull();

    fireSelectionChange();
    await settle();
    expect(bar()).toBeNull();
  });

  it("占用不泄漏：卡片→写作→全部释放后，新手势可正常浮出", async () => {
    const anchor = mountParagraph("你好世界");
    stubSelection("你好", anchor);
    mountBar();
    await showBar();

    acquire("card-1", "ai-card");
    acquire("writing-1", "writing");
    expect(getOverlaySnapshot().count).toBe(2);
    // 卡片先关，写作弹窗还在占用。
    release("card-1", "programmatic");
    expect(bar()).toBeNull();
    // 写作弹窗关闭。
    release("writing-1", "programmatic");
    expect(getOverlaySnapshot().count).toBe(0);

    stubSelection("你好", anchor);
    fireEvent.mouseUp(document);
    await flushUi();
    expect(bar()).toBeInTheDocument();
  });

  it("菜单点菜单项（action）关闭不恢复", async () => {
    const anchor = mountParagraph("你好世界");
    stubSelection("你好", anchor);
    mountBar();
    await showBar();

    acquire("menu-a", "menu");
    release("menu-a", "action");
    await settle();
    expect(bar()).toBeNull();
  });
});
