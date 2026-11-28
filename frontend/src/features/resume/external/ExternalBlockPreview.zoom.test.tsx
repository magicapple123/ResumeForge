// SPDX-License-Identifier: Apache-2.0
/**
 * 编辑页左栏「原件」（#10）：Ctrl+滚轮缩放接入共用钩子。
 *
 * - ready 状态下 Ctrl+滚轮被拦住浏览器缩放，页脚出现百分比读数；
 * - 双击预览回到 fit-width（100%），页脚不再显示百分比；
 * - 非手势滚轮放行（不拦截普通滚动）。
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExternalResumeBlock } from "../../../api/externalResumeEdits";
import type { ExternalResumeDetail } from "../../../api/externalResumes";

const pdfMock = vi.hoisted(() => ({ usePdfPages: vi.fn() }));

vi.mock("./usePdfPages", () => ({
  usePdfPages: pdfMock.usePdfPages,
  drawPdfPage: vi.fn().mockResolvedValue(undefined),
  drawPdfImagesOver: vi.fn().mockResolvedValue(undefined),
}));

import ExternalBlockPreview from "./ExternalBlockPreview";

const RECORD = {
  id: 8,
  file_id: 17,
  name: "resume.pdf",
  mime: "application/pdf",
  has_text: true,
} as ExternalResumeDetail;

const BLOCK: ExternalResumeBlock = {
  block_id: "p1b0",
  page: 1,
  text: "示例正文",
  editable: true,
  reason: "",
  x0: 50,
  y0: 50,
  x1: 550,
  y1: 200,
  size: 12,
  leading: 18,
  align: "left",
};

const READY = {
  status: "ready" as const,
  error: "",
  pages: [{ page: 1, width: 720, height: 1000 }],
  document: null,
};

function wheel(target: Element, init: WheelEventInit): WheelEvent {
  const event = new WheelEvent("wheel", { bubbles: true, cancelable: true, ...init });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

beforeEach(() => {
  pdfMock.usePdfPages.mockReset().mockReturnValue(READY);
});

afterEach(() => {
  cleanup();
});

describe("ExternalBlockPreview 左栏缩放", () => {
  it("Ctrl+滚轮：拦住浏览器缩放，两档后页脚出现 150%", () => {
    render(<ExternalBlockPreview record={RECORD} block={BLOCK} pageWidth={600} pageHeight={800} />);
    const container = screen.getByTestId("external-block-page");

    const first = wheel(container, { deltaY: -100, ctrlKey: true });
    expect(first.defaultPrevented).toBe(true);
    const second = wheel(container, { deltaY: -100, ctrlKey: true });
    expect(second.defaultPrevented).toBe(true);

    expect(screen.getByTestId("external-block-page-hint")).toHaveTextContent("150%");
  });

  it("双击预览回到 fit-width：页脚不再显示百分比", () => {
    render(<ExternalBlockPreview record={RECORD} block={BLOCK} pageWidth={600} pageHeight={800} />);
    const container = screen.getByTestId("external-block-page");

    wheel(container, { deltaY: -100, ctrlKey: true });
    wheel(container, { deltaY: -100, ctrlKey: true });
    expect(screen.getByTestId("external-block-page-hint")).toHaveTextContent("150%");

    act(() => {
      fireEvent.doubleClick(container);
    });
    expect(screen.getByTestId("external-block-page-hint")).not.toHaveTextContent("%");
  });

  it("到 200% 边界继续 Ctrl+滚轮：仍拦住浏览器缩放，读数不变", () => {
    render(<ExternalBlockPreview record={RECORD} block={BLOCK} pageWidth={600} pageHeight={800} />);
    const container = screen.getByTestId("external-block-page");
    for (let i = 0; i < 3; i += 1) wheel(container, { deltaY: -100, ctrlKey: true });

    const edge = wheel(container, { deltaY: -100, ctrlKey: true });
    expect(edge.defaultPrevented).toBe(true);
    expect(screen.getByTestId("external-block-page-hint")).toHaveTextContent("200%");
  });

  it("普通滚轮不拦：左栏照常上下滚动", () => {
    render(<ExternalBlockPreview record={RECORD} block={BLOCK} pageWidth={600} pageHeight={800} />);
    const event = wheel(screen.getByTestId("external-block-page"), { deltaY: -100 });
    expect(event.defaultPrevented).toBe(false);
  });
});
