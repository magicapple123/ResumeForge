// SPDX-License-Identifier: Apache-2.0
/**
 * ISSUE-001：精确模式下草稿画布被裁成 `height:0; overflow:hidden` 的测量壳保留（仍排版供测量），
 * 它里面的 iframe 不属于可见纸面。若把它算进定位/高亮，frameRect 在内容底部附近 → 左栏一聚焦
 * 字段右栏就滚到底。`framesOf` 必须过滤掉测量壳内的 iframe。
 *
 * 从 `structureHighlight.test.ts` 拆出（单文件 500 行预算），夹具与那份同源、只补了测量壳标记
 * 与同容器多帧拼装能力；原有定位/重放/选中链路用例留在原文件。
 */
import { act, render } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  paintStructureHighlight,
  REVEAL_RETRY_MS,
  revealPathInHost,
  STRUCTURE_HIGHLIGHT_STYLE_ID,
  useCanvasPathHighlight,
} from "./structureHighlight";
import { MEASURING_SHELL_SELECTOR } from "./structureHighlightReveal";

afterEach(() => {
  vi.useRealTimers();
});

/**
 * 夹具：纸面 = 外层相框（可纵向滚）+ 一帧 iframe（帧内不可滚，与生产一致）。
 *
 * 真实 div 作容器与滚动层（`getComputedStyle` / `MutationObserver` 都要真 Element），
 * 只把 iframe 元素与它的 `contentDocument` 换成夹具；`frames` 可再追加同容器的其它帧。
 */
function makePaper(options: {
  frameTop?: number;
  nodeTop?: number;
  nodePath?: string;
  /** 这个 iframe 位于精确模式的隐藏测量壳里（模拟 `[data-resume-preview-measuring="true"]`）。 */
  measuring?: boolean;
  /** 滚动容器初始 scrollTop（验证定位被跳过时读数不变）。 */
  initialScrollTop?: number;
}) {
  const doc = document.implementation.createHTMLDocument("resume");
  const innerScrollTo = vi.fn();
  Object.defineProperty(doc, "defaultView", {
    value: { innerWidth: 794, innerHeight: 1123, scrollY: 0, scrollTo: innerScrollTo },
    configurable: true,
  });
  const addNode = (path: string, top: number) => {
    const node = doc.createElement("span");
    node.setAttribute("data-resume-path", path);
    node.getBoundingClientRect = () => ({ left: 100, right: 220, top, height: 20 }) as DOMRect;
    doc.body.appendChild(node);
    return node;
  };
  if (options.nodeTop !== undefined)
    addNode(options.nodePath ?? "education.e1.school", options.nodeTop);

  let scrollTop = options.initialScrollTop ?? 0;
  const scroller = document.createElement("div");
  scroller.style.overflowY = "auto";
  Object.defineProperty(scroller, "clientHeight", { value: 598, configurable: true });
  Object.defineProperty(scroller, "scrollHeight", { value: 1872, configurable: true });
  Object.defineProperty(scroller, "scrollTop", {
    get: () => scrollTop,
    set: (next: number) => {
      scrollTop = next;
    },
    configurable: true,
  });
  scroller.getBoundingClientRect = () => ({ top: 0, left: 0, width: 800, height: 598 }) as DOMRect;
  const scrollTo = vi.fn((opts: ScrollToOptions) => {
    scrollTop = opts.top ?? 0;
  });
  (scroller as unknown as { scrollTo: typeof scrollTo }).scrollTo = scrollTo;
  document.body.appendChild(scroller);

  const frameTop = options.frameTop ?? 100;
  const frame = {
    contentDocument: doc,
    clientWidth: 794,
    clientHeight: 1123,
    // 相框被缩放：元素 925px 装 1123px 的内容 → 0.824。
    getBoundingClientRect: () =>
      ({
        left: 0,
        right: 654,
        top: frameTop,
        bottom: frameTop + 925,
        width: 654,
        height: 925,
      }) as DOMRect,
    parentElement: scroller,
    // 真实 iframe 是 DOM 元素：`framesOf` 用它判断是否位于测量壳内。非测量帧一律返回 null。
    closest: (selector: string) =>
      options.measuring && selector === MEASURING_SHELL_SELECTOR ? ({} as Element) : null,
  } as unknown as HTMLIFrameElement;

  const frames: HTMLIFrameElement[] = [frame];
  const host = document.createElement("div");
  Object.defineProperty(host, "querySelectorAll", { value: () => frames, configurable: true });
  return {
    host,
    doc,
    addNode,
    scrollTo,
    innerScrollTo,
    read: () => scrollTop,
    frame,
    frames,
  };
}

function RevealProbe({
  container,
  reveal,
}: {
  container: HTMLElement;
  reveal: { path: string; nonce: number };
}) {
  useCanvasPathHighlight({ targets: [], container, reveal });
  return null;
}

describe("structureHighlight · 精确模式隐藏测量 iframe（ISSUE-001）", () => {
  it("测量壳里的 iframe 不参与定位：过滤后无帧直接返回，host.scrollTop 保持不变", () => {
    const paper = makePaper({ nodeTop: 900, measuring: true, initialScrollTop: 420 });
    expect(MEASURING_SHELL_SELECTOR).toBe('[data-resume-preview-measuring="true"]');
    // 去掉过滤时这里会滚到 target（>400）并返回 true —— 本断言即反证。
    expect(revealPathInHost(paper.host, "education.e1.school")).toBe(false);
    expect(paper.scrollTo).not.toHaveBeenCalled();
    expect(paper.read()).toBe(420);
  });

  it("可见帧与隐藏测量帧同容器：只按可见帧定位（测量帧有目标也不滚），paint 不写测量帧文档", () => {
    const visible = makePaper({ nodeTop: undefined, initialScrollTop: 300 });
    const measuring = makePaper({ nodeTop: 900, frameTop: 1400, measuring: true });
    visible.frames.push(measuring.frame);

    expect(revealPathInHost(visible.host, "education.e1.school")).toBe(false);
    expect(visible.scrollTo).not.toHaveBeenCalled();
    expect(measuring.scrollTo).not.toHaveBeenCalled();
    expect(visible.read()).toBe(300);
    expect(measuring.read()).toBe(0);

    paintStructureHighlight(visible.host, "x { color: red; }");
    expect(visible.doc.getElementById(STRUCTURE_HIGHLIGHT_STYLE_ID)).not.toBeNull();
    expect(measuring.doc.getElementById(STRUCTURE_HIGHLIGHT_STYLE_ID)).toBeNull();
  });

  it("草稿模式（可见帧不在测量壳内）仍照常滚动定位；同容器里的测量帧被忽略", () => {
    const visible = makePaper({ nodeTop: 900 });
    const measuring = makePaper({ nodeTop: 250, frameTop: 50, measuring: true });
    visible.frames.push(measuring.frame);

    expect(revealPathInHost(visible.host, "education.e1.school")).toBe(true);
    expect(visible.scrollTo).toHaveBeenCalledTimes(1);
    expect(measuring.scrollTo).not.toHaveBeenCalled();
    expect(visible.read()).toBeGreaterThan(0);
  });

  it("useCanvasPathHighlight 的 reveal effect：只有测量帧时重试跑完也不滚容器", () => {
    vi.useFakeTimers();
    const paper = makePaper({ nodeTop: 900, measuring: true, initialScrollTop: 260 });
    render(
      createElement(RevealProbe, {
        container: paper.host,
        reveal: { path: "education.e1.school", nonce: 1 },
      }),
    );
    act(() => {
      vi.advanceTimersByTime(REVEAL_RETRY_MS * 5);
    });
    expect(paper.scrollTo).not.toHaveBeenCalled();
    expect(paper.read()).toBe(260);
  });
});
