// SPDX-License-Identifier: Apache-2.0
/**
 * `measureCurrent` 纯读量高：不改变 `#resume-preview-style.textContent`、不新增任何 `<style>`。
 */
import { renderHook } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { usePreviewProbeHandle } from "./usePreviewProbeHandle";
import type { ResumePreviewHandle } from "./config";

describe("usePreviewProbeHandle measureCurrent 零副作用", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("返回真实 DOM 量高结果，且样式标签 textContent 逐字不变、无新增 style 标签", () => {
    const doc = document.implementation.createHTMLDocument("measure-current-test");
    const styleEl = doc.createElement("style");
    styleEl.id = "resume-preview-style";
    styleEl.textContent = "body { font-size: 14px; } .sec { margin-top: 8px; }";
    doc.head.appendChild(styleEl);
    const p = doc.createElement("p");
    p.textContent = "真实预览里的正文段落";
    doc.body.appendChild(p);

    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      const tag = this.tagName;
      if (
        this.hasAttribute("resumePageProbe") ||
        this.getAttribute("data-resume-page-probe") !== null
      ) {
        return {
          x: 0,
          y: 0,
          top: 0,
          left: 0,
          right: 0,
          width: 0,
          height: 1122,
          bottom: 0,
          toJSON: () => ({}),
        } as DOMRect;
      }
      const isBody = tag === "BODY";
      return {
        x: 0,
        y: 0,
        top: isBody ? 0 : 40,
        left: 0,
        right: 600,
        width: isBody ? 600 : 300,
        height: isBody ? 1122 : 50,
        bottom: isBody ? 1122 : 90,
        toJSON: () => ({}),
      } as DOMRect;
    });

    const iframeRef = { current: { contentDocument: doc } as HTMLIFrameElement | null };
    const handleRef = createRef<ResumePreviewHandle>();
    renderHook(() => {
      usePreviewProbeHandle(handleRef, iframeRef, 1);
      return null;
    });

    const styleBefore = styleEl.textContent;
    const styleCountBefore = doc.querySelectorAll("style").length;
    const measured = handleRef.current?.measureCurrent?.();
    expect(measured).not.toBeNull();
    expect(measured!.usedHeight).toBeGreaterThanOrEqual(0);
    expect(styleEl.textContent).toBe(styleBefore);
    expect(doc.querySelectorAll("style").length).toBe(styleCountBefore);
  });
});
