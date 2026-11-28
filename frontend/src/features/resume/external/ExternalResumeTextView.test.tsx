// SPDX-License-Identifier: Apache-2.0
/**
 * 文本页重排（#14）：块文本与全文一致时按标题 / 正文重排；缺字回退原始 `<pre>`；
 * 历史版本走 revision blocks。断言走 class / testid，不在测试里写中文 ByText。
 */
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ExternalResumeDetail } from "../../../api/externalResumes";
import { ExternalResumeTextView } from "./ExternalResumeTextView";

const editsApi = vi.hoisted(() => ({ getExternalResumeBlocks: vi.fn() }));
vi.mock("../../../api/externalResumeEdits", () => editsApi);
const blocksApi = editsApi.getExternalResumeBlocks;

function record(overrides: Partial<ExternalResumeDetail> = {}): ExternalResumeDetail {
  return {
    id: 7,
    file_id: 70,
    name: "resume.pdf",
    mime: "application/pdf",
    text_chars: 20,
    has_text: true,
    job_id: null,
    job_title: "",
    favorite: false,
    favorited_at: null,
    note: "",
    created_at: "2026-11-10T10:00:00",
    updated_at: "2026-11-10T10:00:00",
    warnings: [],
    text: "教育经历\n天津工业大学\n软件专业",
    ...overrides,
  };
}

function blocksFixture() {
  return {
    resume_id: 7,
    kind: "pdf" as const,
    page_count: 1,
    page_width: 595,
    page_height: 842,
    warnings: [],
    blocks: [
      {
        block_id: "b1",
        page: 1,
        text: "教育经历",
        editable: true,
        reason: "",
        x0: 0,
        y0: 0,
        x1: 100,
        y1: 10,
        size: 16,
        leading: 16,
        align: "left",
      },
      {
        block_id: "b2",
        page: 1,
        text: "天津工业大学\n软件专业",
        editable: true,
        reason: "",
        x0: 0,
        y0: 10,
        x1: 200,
        y1: 20,
        size: 12,
        leading: 14,
        align: "left",
      },
    ],
  };
}

afterEach(cleanup);

describe("ExternalResumeTextView · 段落重排（#14）", () => {
  it("块文本拼回全文一致：标题加粗，正文内换行按 CJK 合并", async () => {
    blocksApi.mockResolvedValue(blocksFixture());
    const { container } = render(<ExternalResumeTextView resumeId={7} record={record()} />);

    await waitFor(() => expect(blocksApi).toHaveBeenCalled());
    const title = container.querySelector(".rf-ext-text-title");
    const body = container.querySelector(".rf-ext-text-body");
    expect(title?.textContent).toBe("教育经历");
    expect(body?.textContent).toBe("天津工业大学软件专业");
    expect(screen.queryByTestId("external-revision-text")).toBeNull();
  });

  it("块文本缺字：回退原始 `<pre>`，不做猜测性重排", async () => {
    blocksApi.mockResolvedValue({ ...blocksFixture(), blocks: blocksFixture().blocks.slice(0, 1) });
    const { container } = render(<ExternalResumeTextView resumeId={7} record={record()} />);

    await waitFor(() => expect(blocksApi).toHaveBeenCalled());
    const pre = container.querySelector("pre.rf-ext-text-pre");
    expect(pre?.textContent).toBe(record().text);
    expect(container.querySelector(".rf-ext-text-doc")).toBeNull();
  });

  it("历史版本：按 revision blocks 渲染", async () => {
    blocksApi.mockResolvedValue(blocksFixture());
    const { container } = render(
      <ExternalResumeTextView
        resumeId={7}
        record={record()}
        revisionId={31}
        fallback={<div data-testid="revision-fallback" />}
      />,
    );

    await waitFor(() => expect(blocksApi).toHaveBeenCalledWith(7, 31));
    await waitFor(() => expect(container.querySelector(".rf-ext-text-title")).not.toBeNull());
    expect(screen.queryByTestId("revision-fallback")).toBeNull();
  });

  it("历史版本块接口失败：走 fallback", async () => {
    blocksApi.mockRejectedValue(new Error("blocks unavailable"));
    render(
      <ExternalResumeTextView
        resumeId={7}
        record={record()}
        revisionId={31}
        fallback={<div data-testid="revision-fallback" />}
      />,
    );

    expect(await screen.findByTestId("revision-fallback")).toBeInTheDocument();
  });
});
