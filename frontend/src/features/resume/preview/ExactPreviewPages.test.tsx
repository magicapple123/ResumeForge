// SPDX-License-Identifier: Apache-2.0
/**
 * #12 精确纸面按页虚拟化：只给「可见页 ±1」挂 `<img>`，离屏页保留等高壳。
 * #12 复测回归：此前占位集合在 IO 结果上又扩了一层邻居，实际变成可见页 ±2，
 * 3 页首屏会把第 3 页也请求掉。
 */
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import ExactPreviewPages from "./ExactPreviewPages";
import type { PreviewShot } from "./previewPages";

class FakeIntersectionObserver {
  static instances: FakeIntersectionObserver[] = [];
  callback: IntersectionObserverCallback;
  observed: Element[] = [];

  constructor(callback: IntersectionObserverCallback) {
    this.callback = callback;
    FakeIntersectionObserver.instances.push(this);
  }

  observe(target: Element) {
    this.observed.push(target);
  }

  disconnect() {
    this.observed = [];
  }

  fire(entries: Array<{ target: Element; isIntersecting: boolean }>) {
    this.callback(
      entries.map((entry) => ({
        ...entry,
        intersectionRatio: entry.isIntersecting ? 1 : 0,
      })) as unknown as IntersectionObserverEntry[],
      this as unknown as IntersectionObserver,
    );
  }
}

function shot(pageCount: number): PreviewShot {
  return {
    key: "k",
    token: "token-virtual",
    pages: Array.from({ length: pageCount }, (_, index) => ({
      index,
      width: 1800,
      height: 2546,
    })),
    pagesNeeded: pageCount,
    overflow: false,
  };
}

function mountedPageIndices(container: HTMLElement): number[] {
  return Array.from(container.querySelectorAll<HTMLElement>(".exact-preview-page-shell"))
    .filter((shell) => shell.querySelector(".exact-preview-page-image"))
    .map((shell) => Number(shell.dataset.pageIndex));
}

const originalIO = globalThis.IntersectionObserver;

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  globalThis.IntersectionObserver = originalIO;
});

describe("ExactPreviewPages 按页虚拟化（#12）", () => {
  it("只挂可见页 ±1；离屏页卸载 img 但保留等高占位；第 0 页常驻", () => {
    globalThis.IntersectionObserver =
      FakeIntersectionObserver as unknown as typeof IntersectionObserver;
    FakeIntersectionObserver.instances = [];
    const { container } = render(
      <ExactPreviewPages
        resumeId={7}
        current={shot(5)}
        pageWidth={494}
        gap={8}
        stackHeight={3600}
      />,
    );
    const observer =
      FakeIntersectionObserver.instances[FakeIntersectionObserver.instances.length - 1];
    expect(container.querySelectorAll(".exact-preview-page-shell")).toHaveLength(5);
    // 初始只挂第 0、1 页（规范允许的首屏两页）。
    expect(mountedPageIndices(container)).toEqual([0, 1]);

    const shells = Array.from(container.querySelectorAll<HTMLElement>(".exact-preview-page-shell"));
    act(() => {
      observer.fire(shells.map((shell, index) => ({ target: shell, isIntersecting: index === 0 })));
    });
    // 只有第 0 页可见 → 第 0 页及其后 1 页；不能多挂第 2 页。
    expect(mountedPageIndices(container)).toEqual([0, 1]);

    // 第 1 页进入视口：可见 {0,1} → 挂 0,1,2。
    act(() => {
      observer.fire([{ target: shells[1], isIntersecting: true }]);
    });
    expect(mountedPageIndices(container)).toEqual([0, 1, 2]);

    // 滚到第 5 页（index 4）：可见 {4} → 挂第 0 页（常驻）+ 3,4。
    act(() => {
      observer.fire([
        { target: shells[0], isIntersecting: false },
        { target: shells[1], isIntersecting: false },
        { target: shells[4], isIntersecting: true },
      ]);
    });
    expect(mountedPageIndices(container)).toEqual([0, 3, 4]);
    // 离屏页仍是等高占位壳（尺寸不塌）。
    expect(shells).toHaveLength(5);
    expect(shells[1].style.height).not.toBe("");
    expect(shells[1].style.width).toBe("494px");

    // 全部离屏：只剩第 0 页常驻。
    act(() => {
      observer.fire([{ target: shells[4], isIntersecting: false }]);
    });
    expect(mountedPageIndices(container)).toEqual([0]);
  });

  it("没有 IntersectionObserver（jsdom/旧环境）退化为全部挂载", () => {
    // @ts-expect-error 测试环境移除
    globalThis.IntersectionObserver = undefined;
    const { container } = render(
      <ExactPreviewPages
        resumeId={7}
        current={shot(3)}
        pageWidth={494}
        gap={8}
        stackHeight={2100}
      />,
    );
    expect(mountedPageIndices(container)).toEqual([0, 1, 2]);
  });
});
