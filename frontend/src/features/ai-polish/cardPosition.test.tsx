// SPDX-License-Identifier: Apache-2.0
/**
 * AI 润色卡片的定位与拖动（ISSUE-003）。
 *
 * 三个用户可见的问题：
 * 1. 旧实现写死估算高 420、按「顶边」向上翻（y - 428），偏下字段的卡片悬在中上方、
 *    离指针近百像素；现在上翻时钉住底边，卡片底边距锚点恒为 gap。
 * 2. compose→result 变高后不重算、不重夹，底边能越出视口下沿；现在按实测尺寸跟随夹取。
 * 3. 卡片不能移动，遮住正文时只能关掉重来。现在按住标题栏可以拖动，并夹在视口内。
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import AiPolishCard from "./AiPolishCard";
import { CARD_GAP, computeCardAnchor } from "./overlayGeometry";
import type { SelectionTarget } from "./selectionTarget";

function makeTarget(): SelectionTarget {
  const textarea = document.createElement("textarea");
  textarea.value = "负责渠道投放";
  return {
    kind: "textarea",
    element: textarea,
    start: 0,
    end: 6,
    text: "负责渠道投放",
    rect: { left: 100, top: 100, width: 120, height: 20, right: 220, bottom: 120 },
  };
}

/** 固定视口：纯函数断言不依赖 jsdom 默认窗口尺寸。 */
const VIEWPORT = { width: 1200, height: 900, minTop: 8 };

describe("computeCardAnchor 纯几何", () => {
  it("下方放不下时上翻，卡片底边贴住锚点上方一个 gap（不再按 y-428 顶边翻转）", () => {
    // innerHeight=900、右键 y=700、实测高 320：下方剩余 194px 放不下 320，翻上方。
    const anchor = computeCardAnchor({
      x: 400,
      y: 700,
      size: { width: 344, height: 320 },
      viewport: VIEWPORT,
    });
    expect(anchor.side).toBe("above");
    // 底边距锚点恰为 gap：top + height === y - gap（误差 0）。
    expect(anchor.top + 320).toBe(700 - CARD_GAP);
    expect(anchor.top).toBe(700 - CARD_GAP - 320);
  });

  it("实测高 560 上翻时底边同样贴锚点上方", () => {
    const anchor = computeCardAnchor({
      x: 400,
      y: 700,
      size: { width: 344, height: 560 },
      viewport: VIEWPORT,
    });
    expect(anchor.side).toBe("above");
    expect(anchor.top + 560).toBe(700 - CARD_GAP);
  });

  it("下方可放下时钉顶边：top = y + gap，且底边不越安全底边", () => {
    const anchor = computeCardAnchor({
      x: 400,
      y: 300,
      size: { width: 344, height: 320 },
      viewport: VIEWPORT,
    });
    expect(anchor.side).toBe("below");
    expect(anchor.top).toBe(300 + CARD_GAP);
    expect(anchor.top + 320).toBeLessThanOrEqual(VIEWPORT.height - 8);
  });

  it("右侧空间不足翻到指针左侧，夹取不越左界", () => {
    const nearRight = VIEWPORT.width - 100;
    const anchor = computeCardAnchor({
      x: nearRight,
      y: 300,
      size: { width: 344, height: 320 },
      viewport: VIEWPORT,
    });
    expect(anchor.left).toBeGreaterThanOrEqual(8);
    expect(anchor.left + 344).toBeLessThanOrEqual(VIEWPORT.width - 8);
  });

  it("桌面标题栏生效时顶部不小于标题栏底边 + 边距", () => {
    const anchor = computeCardAnchor({
      x: 400,
      y: 700,
      size: { width: 344, height: 320 },
      viewport: { width: 1200, height: 900, minTop: 40 },
    });
    expect(anchor.top).toBeGreaterThanOrEqual(40);
  });
});

describe("AiPolishCard 拖动", () => {
  it("按住标题栏拖动会改变卡片位置，且不会超出视口", () => {
    render(
      <AiPolishCard
        target={makeTarget()}
        anchorPoint={{ x: 100, y: 100 }}
        initial={{ left: 100, top: 100 }}
        onClose={vi.fn()}
        onReplaced={vi.fn()}
      />,
    );
    const card = screen.getByRole("dialog", { name: "AI 润色" }) as HTMLElement;
    const head = card.querySelector(".rf-ai-polish-card-head") as HTMLElement;

    expect(card.style.left).toBe("100px");
    fireEvent.pointerDown(head, { button: 0, clientX: 110, clientY: 110 });
    fireEvent.pointerMove(head, { clientX: 310, clientY: 260 });
    fireEvent.pointerUp(head);

    expect(card.style.left).toBe("300px");
    expect(card.style.top).toBe("250px");

    // 再往左上拖过头：夹在 8px 边上，不会跑到视口外。
    fireEvent.pointerDown(head, { button: 0, clientX: 310, clientY: 260 });
    fireEvent.pointerMove(head, { clientX: -500, clientY: -500 });
    fireEvent.pointerUp(head);
    expect(card.style.left).toBe("8px");
    expect(card.style.top).toBe("8px");
  });

  it("标题栏右侧有关闭按钮，点它触发关闭回调", () => {
    const onClose = vi.fn();
    render(
      <AiPolishCard
        target={makeTarget()}
        anchorPoint={{ x: 100, y: 100 }}
        initial={{ left: 100, top: 100 }}
        onClose={onClose}
        onReplaced={vi.fn()}
      />,
    );
    const close = screen.getByRole("button", { name: "关闭" });
    fireEvent.click(close);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("AiPolishCard 变高跟随夹取", () => {
  it("下方打开时结果态变高，底边夹回安全视口内、不拉回锚点上方", async () => {
    const observers: { notify: () => void }[] = [];
    class CapturingRO {
      constructor(cb: () => void) {
        observers.push({ notify: cb });
      }
      observe(): void {}
      disconnect(): void {}
    }
    const originalRO = window.ResizeObserver;
    Object.defineProperty(window, "ResizeObserver", {
      configurable: true,
      writable: true,
      value: CapturingRO,
    });

    let measuredHeight = 320;
    const view = render(
      <AiPolishCard
        target={makeTarget()}
        anchorPoint={{ x: 300, y: 300 }}
        initial={{ left: 308, top: 306 }}
        onClose={vi.fn()}
        onReplaced={vi.fn()}
      />,
    );
    const card = screen.getByRole("dialog", { name: "AI 润色" }) as HTMLElement;
    vi.spyOn(card, "getBoundingClientRect").mockImplementation(
      () =>
        ({
          width: 344,
          height: measuredHeight,
          left: 308,
          top: 306,
          right: 652,
          bottom: 306 + measuredHeight,
        }) as DOMRect,
    );

    try {
      // 首帧量到 320：下方打开，顶边贴指针。
      observers.forEach((observer) => observer.notify());
      await waitFor(() => expect(card.style.top).toBe("306px"));

      // compose→result 变高到 560：底边被夹回安全视口内，仍留在下方。
      measuredHeight = 560;
      observers.forEach((observer) => observer.notify());
      await waitFor(() => {
        const top = Number.parseFloat(card.style.top);
        expect(top).toBeGreaterThanOrEqual(8);
        expect(top + measuredHeight).toBeLessThanOrEqual(window.innerHeight - 8);
      });
    } finally {
      Object.defineProperty(window, "ResizeObserver", {
        configurable: true,
        writable: true,
        value: originalRO,
      });
      view.unmount();
    }
  });
});
