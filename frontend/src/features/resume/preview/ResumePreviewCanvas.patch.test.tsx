// SPDX-License-Identifier: Apache-2.0
/**
 * #12 草稿预览 CSS 热更新与按页虚拟化的定向用例。
 */
import { createRef } from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ResumePreviewCanvas from "./ResumePreviewCanvas";
import { isStyleOnlyChange, markServerStyleElements, splitPreviewHtml } from "./previewHtmlPatch";

function htmlDoc(style: string, body = "<p>hi</p>") {
  return `<!doctype html><html><head><style>${style}</style></head><body>${body}</body></html>`;
}

// 与真实宿主一致：ref 对象跨重渲染保持同一引用（热更新要靠它找回容器）。
const containerRef = createRef<HTMLDivElement>();
const iframeRef = createRef<HTMLIFrameElement>();

function canvas(props: {
  html: string;
  totalVisualPages?: number;
  pageLimit?: number;
  measureOnly?: boolean;
  onIframeLoad?: (event: unknown, index: number) => void;
}) {
  return (
    <ResumePreviewCanvas
      isPanning={false}
      viewportHeight={900}
      scaledWidth={794}
      scaledHeight={1123}
      scale={1}
      totalVisualPages={props.totalVisualPages ?? 1}
      pageLimit={props.pageLimit ?? 1}
      html={props.html}
      containerRef={containerRef}
      iframeRef={iframeRef}
      onIframeLoad={(props.onIframeLoad ?? vi.fn()) as never}
      measureOnly={props.measureOnly}
    />
  );
}

/** 简单可控的 IntersectionObserver 替身：测试手动派发相交变化。 */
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

describe("previewHtmlPatch（#12）", () => {
  it("只改样式块内容时 isStyleOnlyChange 为真；正文/结构变了为假", () => {
    const a = htmlDoc(".a{font-size:10px}");
    const b = htmlDoc(".a{font-size:12px}");
    expect(isStyleOnlyChange(a, b)).toBe(true);
    expect(isStyleOnlyChange(a, htmlDoc(".a{font-size:10px}", "<p>changed</p>"))).toBe(false);
    expect(isStyleOnlyChange(a, a)).toBe(false);
    expect(splitPreviewHtml(a).styleBlocks).toEqual([".a{font-size:10px}"]);
  });

  it("只差每次渲染的 CSP nonce（版式未变）时也判为可原地热更新", () => {
    const doc = (nonce: string) =>
      `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="style-src 'nonce-${nonce}'" /><style>.a{font-size:10px}</style></head><body><p>hi</p></body></html>`;
    expect(isStyleOnlyChange(doc("a".repeat(32)), doc("b".repeat(32)))).toBe(true);
    // 正文变了（即使 nonce 不同）仍是结构变化。
    const changed = doc("b".repeat(32)).replace("<p>hi</p>", "<p>changed</p>");
    expect(isStyleOnlyChange(doc("a".repeat(32)), changed)).toBe(false);
  });
});

describe("ResumePreviewCanvas 样式热更新（#12）", () => {
  let originalIO: typeof IntersectionObserver | undefined;

  beforeEach(() => {
    originalIO = globalThis.IntersectionObserver;
    // jsdom 没有 IntersectionObserver：全部页挂载（旧行为），聚焦在热更新本身。
    // @ts-expect-error 测试环境移除
    globalThis.IntersectionObserver = undefined;
  });

  afterEach(() => {
    cleanup();
    document.body.innerHTML = "";
    // @ts-expect-error 测试环境还原
    globalThis.IntersectionObserver = originalIO;
  });

  it("只改 <style>：原地写样式，不换 srcdoc、不触发 onIframeLoad、不换 iframe 节点", () => {
    const onIframeLoad = vi.fn();
    const view = render(canvas({ html: htmlDoc(".a{color:red}"), onIframeLoad }));
    const frame = view.container.querySelector("iframe") as HTMLIFrameElement;
    fireEvent.load(frame);
    expect(onIframeLoad).toHaveBeenCalledTimes(1);
    // jsdom 不解析 srcdoc：手动把服务端 <style> 塞进 iframe 文档并打标（真实浏览器由 onLoad 打标）。
    const doc = frame.contentDocument as Document;
    const serverStyle = doc.createElement("style");
    serverStyle.textContent = ".a{color:red}";
    doc.head.appendChild(serverStyle);
    expect(markServerStyleElements(doc)).toBe(1);
    const srcdocBefore = frame.getAttribute("srcdoc");

    view.rerender(canvas({ html: htmlDoc(".a{color:blue}"), onIframeLoad }));

    expect(view.container.querySelector("iframe")).toBe(frame);
    expect(frame.getAttribute("srcdoc")).toBe(srcdocBefore);
    expect(serverStyle.textContent).toBe(".a{color:blue}");
    expect(onIframeLoad).toHaveBeenCalledTimes(1);
  });

  it("正文/结构变化：仍走整页重载（iframe 的 srcdoc 更新）", () => {
    const view = render(canvas({ html: htmlDoc(".a{color:red}") }));
    const frame = view.container.querySelector("iframe") as HTMLIFrameElement;
    fireEvent.load(frame);

    view.rerender(canvas({ html: htmlDoc(".a{color:red}", "<p>changed</p>") }));
    expect(frame.getAttribute("srcdoc")).toContain("changed");
  });
});

describe("ResumePreviewCanvas 按页虚拟化（#12）", () => {
  afterEach(() => {
    cleanup();
    document.body.innerHTML = "";
    // @ts-expect-error 清理替身
    globalThis.IntersectionObserver = undefined;
  });

  it("只挂可见页及前后各 1 页；滚近再挂载；纸面占位始终保持总页数", () => {
    // @ts-expect-error 注入替身
    globalThis.IntersectionObserver = FakeIntersectionObserver;
    FakeIntersectionObserver.instances = [];
    const view = render(
      canvas({ html: htmlDoc(".a{color:red}"), totalVisualPages: 6, pageLimit: 6 }),
    );
    const observer =
      FakeIntersectionObserver.instances[FakeIntersectionObserver.instances.length - 1];

    // 初始只认第 0 页可见 → 挂第 0、1 页（第 0 页常驻 + 相邻 1 页）。
    // #12 复测：此前首帧 state 为 null，会把 6 页 iframe 全部挂上再卸掉，这里守住不再发生。
    expect(view.container.querySelectorAll(".resume-preview-page")).toHaveLength(6);
    expect(view.container.querySelectorAll("iframe.resume-iframe")).toHaveLength(2);

    const pages = Array.from(view.container.querySelectorAll<HTMLElement>(".resume-preview-page"));
    // 第 1 页也进入视口：可见集合 {0,1} → 挂载 0,1,2。
    act(() => {
      observer.fire([{ target: pages[1], isIntersecting: true }]);
    });
    expect(view.container.querySelectorAll("iframe.resume-iframe")).toHaveLength(3);

    // 滚到第 5、6 页：相交 {0,1,4,5} → 挂载全部（0,1,2 与 3,4,5 的并集）。
    act(() => {
      observer.fire([
        { target: pages[4], isIntersecting: true },
        { target: pages[5], isIntersecting: true },
      ]);
    });
    expect(view.container.querySelectorAll("iframe.resume-iframe")).toHaveLength(6);

    // 第 1、2 页离开视口：相交 {4,5} → 挂载第 0 页（常驻）+ 3,4,5 = 4 张。
    act(() => {
      observer.fire([
        { target: pages[0], isIntersecting: false },
        { target: pages[1], isIntersecting: false },
      ]);
    });
    expect(view.container.querySelectorAll("iframe.resume-iframe")).toHaveLength(4);

    // 全部离开：只剩第 0 页常驻。
    act(() => {
      observer.fire([
        { target: pages[4], isIntersecting: false },
        { target: pages[5], isIntersecting: false },
      ]);
    });
    expect(view.container.querySelectorAll("iframe.resume-iframe")).toHaveLength(1);
    expect(view.container.querySelectorAll(".resume-preview-page")).toHaveLength(6);
  });

  it("measureOnly（精确模式测量口径）只挂第 0 页 iframe", () => {
    const view = render(
      canvas({
        html: htmlDoc(".a{color:red}"),
        totalVisualPages: 3,
        pageLimit: 3,
        measureOnly: true,
      }),
    );
    expect(view.container.querySelectorAll(".resume-preview-page")).toHaveLength(3);
    expect(view.container.querySelectorAll("iframe.resume-iframe")).toHaveLength(1);
  });
});
