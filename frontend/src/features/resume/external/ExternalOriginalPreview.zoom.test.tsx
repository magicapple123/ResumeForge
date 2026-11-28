// SPDX-License-Identifier: Apache-2.0
/** #8：Ctrl+滚轮必须在预览器任意位置拦住浏览器整页缩放，到边界也不能漏。 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExternalResumeDetail } from "../../../api/externalResumes";
import { t } from "../../../i18n";

const pdfMock = vi.hoisted(() => ({ usePdfPages: vi.fn() }));

vi.mock("./usePdfPages", () => ({
  usePdfPages: pdfMock.usePdfPages,
  drawPdfPage: vi.fn().mockResolvedValue(undefined),
  drawPdfImagesOver: vi.fn().mockResolvedValue(undefined),
}));

import ExternalOriginalPreview from "./ExternalOriginalPreview";

const RECORD = {
  id: 8,
  file_id: 17,
  name: "resume.pdf",
  mime: "application/pdf",
  has_text: true,
} as ExternalResumeDetail;

const READY = {
  status: "ready" as const,
  error: "",
  pages: [{ page: 1, width: 720, height: 1000 }],
  document: null,
};

function wheel(target: Element, init: WheelEventInit): WheelEvent {
  const event = new WheelEvent("wheel", {
    bubbles: true,
    cancelable: true,
    ...init,
  });
  target.dispatchEvent(event);
  return event;
}

beforeEach(() => {
  pdfMock.usePdfPages.mockReset().mockReturnValue(READY);
});

afterEach(() => {
  cleanup();
});

describe("ExternalOriginalPreview Ctrl+滚轮", () => {
  it("在 200% 边界上继续 Ctrl+滚轮：拦住浏览器缩放，读数仍是 200%", async () => {
    render(<ExternalOriginalPreview record={RECORD} />);
    const plus = screen.getByRole("button", { name: t("externalEdit.original.zoomIn") });
    fireEvent.click(plus);
    fireEvent.click(plus);
    fireEvent.click(plus);
    await waitFor(() => {
      expect(screen.getByTestId("external-original-zoom")).toHaveTextContent("200%");
    });

    const viewer = screen.getByTestId("external-original-viewer");
    const event = wheel(viewer, { deltaY: -100, ctrlKey: true });
    expect(event.defaultPrevented).toBe(true);
    expect(screen.getByTestId("external-original-zoom")).toHaveTextContent("200%");
  });

  it("工具栏上的 Ctrl+滚轮同样被拦住（监听挂在整台预览器，不只画布）", async () => {
    render(<ExternalOriginalPreview record={RECORD} />);
    const toolbar = screen.getByTestId("external-original-toolbar");
    const down = wheel(toolbar, { deltaY: -100, ctrlKey: true });
    expect(down.defaultPrevented).toBe(true);
    await waitFor(() => {
      expect(screen.getByTestId("external-original-zoom")).toHaveTextContent("125%");
    });
  });

  it("普通滚轮不拦：long document 还要能上下翻", () => {
    render(<ExternalOriginalPreview record={RECORD} />);
    const event = wheel(screen.getByTestId("external-original-viewer"), { deltaY: -100 });
    expect(event.defaultPrevented).toBe(false);
  });

  it("加载中不拦 Ctrl+滚轮：空白预览不该吃掉浏览器缩放", () => {
    pdfMock.usePdfPages.mockReturnValue({ ...READY, status: "loading" });
    render(<ExternalOriginalPreview record={RECORD} />);
    const event = wheel(screen.getByTestId("external-original-viewer"), {
      deltaY: -100,
      ctrlKey: true,
    });
    expect(event.defaultPrevented).toBe(false);
  });
});
