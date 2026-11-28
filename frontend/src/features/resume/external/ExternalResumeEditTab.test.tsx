// SPDX-License-Identifier: Apache-2.0
/**
 * 「编辑」页签的编排：取块 → 选块 → 应用 → **用服务端返回的文件重取块与预览**。
 *
 * 守三件事：
 * 1. 应用时带上正确的 `block_id` / `text`，并把服务端返回的 `resume` 交回外层（`file_id` 变了）；
 * 2. 应用后重新拉一次 `blocks`（几何可能变了，不能拿旧的继续画）；
 * 3. 预算溢出时先弹一次确认，确认后**一次**写入就带 `shift_below`，不再有第二次下移提交。
 *
 * 422（扫描件 / 转曲 / 加密）不走这页的逻辑，只给原因与下载引导 —— 这是"宁可拒绝"那条。
 *
 * 失败还要分「原件读不到」与「原件不存在」：404 说明文件已不在本机（副本库里 2 份
 * 外部简历就是这样），此时不许说"原件不受影响"、也不给重试与下载（两个都不可能成功）；
 * 非 404 的临时错误才保留"重试"与"原件不受影响"。两个分支各有用例钉住文案 key。
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { App as AntdApp } from "antd";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../../api/client";
import type { ExternalResumeBlocks, ExternalResumeDetail } from "../../../api/externalResumes";
import { t } from "../../../i18n";
import { ExternalResumeEditTab } from "./ExternalResumeEditTab";

const apiMocks = vi.hoisted(() => ({
  getExternalResumeBlocks: vi.fn(),
  editExternalResumeBlock: vi.fn(),
  measureExternalResumeBlock: vi.fn(),
  listExternalResumeRevisions: vi.fn(),
  externalResumeFileUrl: (id: number) => `/api/external-resumes/${id}/file`,
}));
vi.mock("../../../api/externalResumes", () => apiMocks);

vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: { workerSrc: "" },
  getDocument: () => ({
    promise: Promise.resolve({
      numPages: 1,
      getPage: async () => ({
        getViewport: ({ scale }: { scale: number }) => ({
          width: 600 * scale,
          height: 800 * scale,
        }),
        render: () => ({ promise: Promise.resolve() }),
        cleanup: () => undefined,
      }),
    }),
    destroy: () => Promise.resolve(),
  }),
}));
vi.mock("pdfjs-dist/build/pdf.worker.min.mjs?url", () => ({ default: "pdf-worker-url" }));

/**
 * 后端给的失败句子（`ApiError.message`）。用 ASCII 常量而不是抄一份中文：这些句子
 * 来自服务端、不是界面文案，测试要断言的是"原样展示"，与 i18n 无关。
 */
const UNSUPPORTED_MESSAGE = "pdf_no_text_layer: no text layer in this PDF";
const MISSING_MESSAGE = "the file of this revision no longer exists";
const TRANSIENT_MESSAGE = "502: upstream temporarily unavailable";

const RECORD: ExternalResumeDetail = {
  id: 7,
  file_id: 21,
  name: "外部简历.pdf",
  mime: "application/pdf",
  text_chars: 12,
  has_text: true,
  job_id: null,
  job_title: "",
  created_at: "2026-11-10T10:00:00",
  updated_at: "2026-11-10T10:00:00",
  warnings: [],
  text: "旧标题 正文说明",
};

function blocksWith(title: string): ExternalResumeBlocks {
  return {
    resume_id: 7,
    kind: "pdf",
    page_count: 1,
    page_width: 600,
    page_height: 800,
    blocks: [
      {
        block_id: "p1b0",
        page: 1,
        text: title,
        editable: true,
        reason: "",
        x0: 60,
        y0: 700,
        x1: 360,
        y1: 720,
        size: 18,
        leading: 22,
        align: "left",
      },
      {
        block_id: "p1b1",
        page: 1,
        text: "正文说明",
        editable: true,
        reason: "",
        x0: 60,
        y0: 600,
        x1: 360,
        y1: 612,
        size: 10,
        leading: 14,
        align: "left",
      },
    ],
    warnings: [],
  };
}

const EDIT_RESULT = {
  resume: { ...RECORD, file_id: 22, text_chars: 20, updated_at: "2026-11-10T11:00:00" },
  revision: {
    id: 3,
    file_id: 22,
    text_chars: 20,
    has_text: true,
    source: "edit",
    created_at: "2026-11-10T11:00:00",
    current: true,
  },
  kind: "pdf",
  block_id: "p1b0",
  page: 1,
  delta_pt: 23.4,
  overflow: true,
  scaled: false,
  shifted: false,
  lines_before: 2,
  lines_after: 3,
  warnings: [],
};

function tab(record: ExternalResumeDetail, onRecordChange = vi.fn()) {
  return (
    <AntdApp>
      <ExternalResumeEditTab resumeId={7} record={record} onRecordChange={onRecordChange} />
    </AntdApp>
  );
}

function renderTab(onRecordChange = vi.fn()) {
  const view = render(tab(RECORD, onRecordChange));
  /** 外层收到新详情后会重渲（`file_id` 变 = 块清单要重取）：测试里手动模拟这一步。 */
  const applyRecord = (next: ExternalResumeDetail) => view.rerender(tab(next, onRecordChange));
  return { onRecordChange, applyRecord };
}

beforeEach(() => {
  apiMocks.getExternalResumeBlocks.mockReset();
  apiMocks.editExternalResumeBlock.mockReset();
  apiMocks.measureExternalResumeBlock.mockReset();
  apiMocks.measureExternalResumeBlock.mockResolvedValue({
    block_id: "p1b0",
    page: 1,
    lines_before: 1,
    lines: 1,
    delta_pt: 0,
    overflow: false,
    scale: 1,
    font_size: 18,
    scaled: false,
    available_pt: 100,
    spare_lines: 3,
  });
  apiMocks.listExternalResumeRevisions
    .mockReset()
    .mockResolvedValue({ resume_id: 7, total: 4, items: [] });
});

afterEach(() => {
  cleanup();
});

describe("ExternalResumeEditTab", () => {
  it("选块 → 改字 → 应用：带对的 block_id/text，交回新详情，并重取块", async () => {
    apiMocks.getExternalResumeBlocks
      .mockResolvedValueOnce(blocksWith("旧标题"))
      .mockResolvedValue(blocksWith("新标题"));
    apiMocks.editExternalResumeBlock.mockResolvedValue(EDIT_RESULT);

    const { onRecordChange, applyRecord } = renderTab();
    fireEvent.click(await screen.findByTestId("external-block-p1b0"));

    const input = screen.getByTestId("external-text-input");
    expect(input).toHaveValue("旧标题");
    fireEvent.change(input, { target: { value: "新标题" } });
    // 输入停下后先出预算，预算回来「应用」才可点（#11：不在预算未知时盲写）。
    await waitFor(() => expect(screen.getByTestId("external-apply")).toBeEnabled());
    expect(apiMocks.measureExternalResumeBlock).toHaveBeenCalledWith(
      7,
      "p1b0",
      "新标题",
      expect.any(AbortSignal),
    );
    fireEvent.click(screen.getByTestId("external-apply"));

    await waitFor(() => {
      expect(apiMocks.editExternalResumeBlock).toHaveBeenCalledWith(7, {
        block_id: "p1b0",
        text: "新标题",
        shift_below: 0,
      });
    });
    expect(onRecordChange).toHaveBeenCalledWith(EDIT_RESULT.resume);
    // 外层换上服务端返回的详情（`file_id` 变）之后才重取块：热区与原文都换成新结果。
    applyRecord(EDIT_RESULT.resume);
    await waitFor(() => {
      expect(apiMocks.getExternalResumeBlocks).toHaveBeenCalledTimes(2);
    });
  });

  it("预算溢出：点「应用」只弹一次确认，确认后一次写入带 shift_below", async () => {
    apiMocks.getExternalResumeBlocks
      .mockResolvedValueOnce(blocksWith("旧标题"))
      .mockResolvedValue(blocksWith("新标题"));
    apiMocks.measureExternalResumeBlock.mockResolvedValueOnce({
      block_id: "p1b0",
      page: 1,
      lines_before: 1,
      lines: 3,
      delta_pt: 23.4,
      overflow: true,
      scale: 1,
      font_size: 18,
      scaled: false,
      available_pt: 10,
      spare_lines: 0,
    });
    apiMocks.editExternalResumeBlock.mockResolvedValue(EDIT_RESULT);

    const { applyRecord } = renderTab();
    fireEvent.click(await screen.findByTestId("external-block-p1b0"));
    fireEvent.change(screen.getByTestId("external-text-input"), { target: { value: "新标题" } });
    await waitFor(() => expect(screen.getByTestId("external-apply")).toBeEnabled());

    fireEvent.click(screen.getByTestId("external-apply"));
    expect(apiMocks.editExternalResumeBlock).not.toHaveBeenCalled();
    expect(await screen.findByText(t("externalEdit.budget.confirmOk"))).toBeInTheDocument();
    fireEvent.click(screen.getByText(t("externalEdit.budget.confirmOk")));

    await waitFor(() => {
      expect(apiMocks.editExternalResumeBlock).toHaveBeenCalledTimes(1);
      expect(apiMocks.editExternalResumeBlock).toHaveBeenCalledWith(7, {
        block_id: "p1b0",
        text: "新标题",
        shift_below: 24,
      });
    });
    applyRecord(EDIT_RESULT.resume);
    // 一次写入就已经是新版本；重取块只是为了换预览，不再有第二次「下移」提交。
    await waitFor(() => {
      expect(apiMocks.getExternalResumeBlocks).toHaveBeenCalledTimes(2);
    });
    expect(apiMocks.editExternalResumeBlock).toHaveBeenCalledTimes(1);
  });

  it("能力探测失败（422）：说清原因、给下载引导，不画编辑器", async () => {
    apiMocks.getExternalResumeBlocks.mockRejectedValue(new ApiError(UNSUPPORTED_MESSAGE, 422));

    renderTab();
    const alert = await screen.findByTestId("external-edit-failure-unsupported");
    expect(alert).toHaveTextContent(UNSUPPORTED_MESSAGE);
    expect(alert).toHaveTextContent(t("externalEdit.unsupported.title"));
    expect(
      screen.getByRole("link", { name: new RegExp(t("externalEdit.download")) }),
    ).toHaveAttribute("href", "/api/external-resumes/7/file?v=21");
    expect(screen.queryByTestId("external-editor")).toBeNull();
  });

  it("原件文件已不在本机（404）：说要重新上传或从历史版本下载，绝不说「原件不受影响」", async () => {
    apiMocks.getExternalResumeBlocks.mockRejectedValue(new ApiError(MISSING_MESSAGE, 404));

    renderTab();
    const alert = await screen.findByTestId("external-edit-failure-missing");
    expect(alert).toHaveTextContent(t("externalEdit.blocksMissingTitle"));
    expect(alert).toHaveTextContent(MISSING_MESSAGE);
    // 正文说明必须换成"原件已不在本机"这一套，不能沿用"网络/服务暂时不可用"那句。
    expect(screen.getByText(t("externalEdit.blocksMissingHint"))).toBeInTheDocument();
    expect(screen.queryByText(t("externalEdit.blocksFailedHint"))).toBeNull();
    // 文件没了，「重试」与「下载原件」都不会成功：两个按钮都不该出现。
    expect(screen.queryByTestId("external-retry")).toBeNull();
    expect(screen.queryByRole("link", { name: new RegExp(t("externalEdit.download")) })).toBeNull();
  });

  it("网络/服务临时出错（500）：保留「重试」与「原件不受影响」", async () => {
    apiMocks.getExternalResumeBlocks
      .mockRejectedValueOnce(new ApiError(TRANSIENT_MESSAGE, 500))
      .mockResolvedValue(blocksWith("旧标题"));

    renderTab();
    const alert = await screen.findByTestId("external-edit-failure-transient");
    expect(alert).toHaveTextContent(t("externalEdit.blocksFailed"));
    expect(screen.getByText(t("externalEdit.blocksFailedHint"))).toBeInTheDocument();
    // 临时错误不能误报成"原件没了"。
    expect(screen.queryByText(t("externalEdit.blocksMissingHint"))).toBeNull();

    fireEvent.click(screen.getByTestId("external-retry"));
    await waitFor(() => {
      expect(apiMocks.getExternalResumeBlocks).toHaveBeenCalledTimes(2);
    });
    expect(await screen.findByTestId("external-block-p1b0")).toBeInTheDocument();
  });

  it("应用成功后出成功条：第 N 版 · M 字，两个入口分别切到「原件」与「文本」", async () => {
    apiMocks.getExternalResumeBlocks
      .mockResolvedValueOnce(blocksWith("旧标题"))
      .mockResolvedValue(blocksWith("新标题"));
    apiMocks.editExternalResumeBlock.mockResolvedValue(EDIT_RESULT);
    const onGotoTab = vi.fn();

    render(
      <AntdApp>
        <ExternalResumeEditTab
          resumeId={7}
          record={RECORD}
          onRecordChange={vi.fn()}
          onGotoTab={onGotoTab}
        />
      </AntdApp>,
    );
    fireEvent.click(await screen.findByTestId("external-block-p1b0"));
    fireEvent.change(screen.getByTestId("external-text-input"), { target: { value: "新标题" } });
    await waitFor(() => expect(screen.getByTestId("external-apply")).toBeEnabled());
    fireEvent.click(screen.getByTestId("external-apply"));

    // 成功条是 R11 的核心：「改完看不到结果」= 没有入口指向新版本。
    const bar = await screen.findByTestId("external-apply-success");
    expect(bar).toHaveTextContent(
      t("externalEdit.success.title", { version: 4, chars: EDIT_RESULT.resume.text_chars }),
    );
    fireEvent.click(screen.getByTestId("external-success-original"));
    expect(onGotoTab).toHaveBeenCalledWith("original");
    fireEvent.click(screen.getByTestId("external-success-text"));
    expect(onGotoTab).toHaveBeenCalledWith("text");
  });

  it("右栏把这一段的原文灰底只读地摆出来（不用回头去左栏找）", async () => {
    apiMocks.getExternalResumeBlocks.mockResolvedValue(blocksWith("旧标题"));

    renderTab();
    fireEvent.click(await screen.findByTestId("external-block-p1b0"));

    expect(screen.getByTestId("external-original-text")).toHaveTextContent("旧标题");
    // 输入框的初值 = 原文；改过之后可以「重置」回原文。
    const input = screen.getByTestId("external-text-input");
    expect(input).toHaveValue("旧标题");
    fireEvent.change(input, { target: { value: "改了" } });
    fireEvent.click(screen.getByTestId("external-reset"));
    expect(screen.getByTestId("external-text-input")).toHaveValue("旧标题");
  });

  it("左栏是原件：选中一块后画出它所在的页并把那一段框出来（T11 三栏）", async () => {
    apiMocks.getExternalResumeBlocks.mockResolvedValue(blocksWith("旧标题"));

    renderTab();
    // 还没选块：原件列只给一句"先在左边点一段"，不画空页面。
    expect(await screen.findByTestId("external-edit-origin")).toBeInTheDocument();
    expect(screen.getByTestId("external-block-preview-empty")).toBeInTheDocument();

    fireEvent.click(await screen.findByTestId("external-block-p1b0"));
    expect(await screen.findByTestId("external-block-page")).toBeInTheDocument();
    // 高亮框用的是百分比定位（bbox → 页面内百分比），与旧热区同一套换算，缩放不用重算。
    const highlight = screen.getByTestId("external-block-highlight");
    expect(highlight.getAttribute("style")).toContain("left");
    expect(highlight.getAttribute("style")).toContain("width");
    // 只读：这一列不是按钮，也不接受点击（选块仍然只在清单里）。
    expect(highlight.closest("button")).toBeNull();
  });

  it("没有可编辑的块时给一句说明，而不是一块空白", async () => {
    apiMocks.getExternalResumeBlocks.mockResolvedValue({ ...blocksWith("x"), blocks: [] });

    renderTab();
    expect(await screen.findByTestId("external-blocks-empty")).toHaveTextContent(
      t("externalEdit.blocksEmpty"),
    );
  });

  // #28 的回归：恢复旧版只换详情（`file_id` 变），页签不会重新挂载。
  it("新 file_id 到来时重取块，并把不在新清单里的旧选中清掉", async () => {
    apiMocks.getExternalResumeBlocks.mockResolvedValue(blocksWith("旧标题"));
    const { applyRecord } = renderTab();
    fireEvent.click(await screen.findByTestId("external-block-p1b0"));
    expect(screen.getByTestId("external-text-input")).toHaveValue("旧标题");

    // 恢复上传版：新版本的段落 id 与旧版不同（这里只剩一段，且没有 p1b0）。
    apiMocks.getExternalResumeBlocks.mockResolvedValue({
      ...blocksWith("恢复后的标题"),
      blocks: [{ ...blocksWith("恢复后的标题").blocks[0], block_id: "p1b7" }],
    });
    applyRecord({ ...RECORD, file_id: 30, text: "恢复后的正文" });

    await waitFor(() => {
      expect(apiMocks.getExternalResumeBlocks).toHaveBeenCalledTimes(2);
    });
    expect(await screen.findByTestId("external-panel-empty")).toBeInTheDocument();
    expect(screen.queryByTestId("external-text-input")).toBeNull();
  });

  // #13 L2：块清单体检不通过时不装作正常，给一条能直接去恢复的提示。
  it("块清单体检不通过（#13 L2）：出「可能已损坏」并给「去历史版本」入口", async () => {
    apiMocks.getExternalResumeBlocks.mockResolvedValue({
      ...blocksWith("旧标题"),
      health: { ok: false, single_char_ratio: 0.92, block_count: 917 },
    });
    const onGotoTab = vi.fn();

    render(
      <ExternalResumeEditTab
        resumeId={7}
        record={RECORD}
        onRecordChange={vi.fn()}
        onGotoTab={onGotoTab}
      />,
    );

    const alert = await screen.findByTestId("external-health-damaged");
    expect(alert).toHaveTextContent(t("externalEdit.health.damagedTitle"));
    fireEvent.click(within(alert).getByRole("button", { name: t("externalEdit.health.restore") }));
    expect(onGotoTab).toHaveBeenCalledWith("revisions");
  });

  it("块清单体检通过时不出这条提示（正常简历不被误报）", async () => {
    apiMocks.getExternalResumeBlocks.mockResolvedValue({
      ...blocksWith("旧标题"),
      health: { ok: true, single_char_ratio: 0.04, block_count: 25 },
    });

    renderTab();
    await screen.findByTestId("external-block-p1b0");
    expect(screen.queryByTestId("external-health-damaged")).toBeNull();
  });

  // #13：超时 ≠ 失败——后端可能已经写完；界面必须重取块并引导去看历史版本。
  it("改字超时（#13）：重取块清单，并提示去历史版本确认是否已生成新版本", async () => {
    apiMocks.getExternalResumeBlocks
      .mockResolvedValueOnce(blocksWith("旧标题"))
      .mockResolvedValue(blocksWith("旧标题"));
    apiMocks.editExternalResumeBlock.mockRejectedValue(
      new ApiError("请求超时，请重试", undefined, { code: "timeout", retryable: false }),
    );
    const onGotoTab = vi.fn();

    render(
      <AntdApp>
        <ExternalResumeEditTab
          resumeId={7}
          record={RECORD}
          onRecordChange={vi.fn()}
          onGotoTab={onGotoTab}
        />
      </AntdApp>,
    );
    fireEvent.click(await screen.findByTestId("external-block-p1b0"));
    fireEvent.change(screen.getByTestId("external-text-input"), { target: { value: "新标题" } });
    await waitFor(() => expect(screen.getByTestId("external-apply")).toBeEnabled());
    fireEvent.click(screen.getByTestId("external-apply"));

    const alert = await screen.findByTestId("external-edit-timeout");
    expect(alert).toHaveTextContent(t("externalEdit.timeout.title"));
    // 超时之后必须重新读块清单：不能停在"界面说失败、数据已变"。
    await waitFor(() => {
      expect(apiMocks.getExternalResumeBlocks).toHaveBeenCalledTimes(2);
    });
    fireEvent.click(
      within(alert).getByRole("button", { name: t("externalEdit.timeout.openHistory") }),
    );
    expect(onGotoTab).toHaveBeenCalledWith("revisions");
  });
});
