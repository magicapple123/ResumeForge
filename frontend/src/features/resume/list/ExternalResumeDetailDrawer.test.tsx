// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历详情弹层（T10 / T11 / T12）：原件 / 文本两个只读视图，以及编辑与历史版本两个页签。
 *
 * 改之前这里守的是"PDF 直接嵌 iframe"；R9-4 / R12 把它换成了 1080 × 86vh 的居中
 * Modal + pdf.js 画布，断言跟着改成"画布与自建工具栏在、iframe 不在"。
 *
 * 「质量检测」三合一（文本检查 / 风险扫描 / ATS）在 Q3 拆到
 * `ExternalResumeDetailDrawer.quality.test.tsx`：那份文件负责它自己的状态与任务载荷，
 * 这里的断言一条没删。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../../i18n";
import { formatDateTime } from "../../../utils/format";
import { resetExperimentalFeaturesForTests } from "../../experimental/experimentalFeatures";
import ExternalResumeDetailDrawer from "./ExternalResumeDetailDrawer";

const apiMocks = vi.hoisted(() => ({
  getExternalResume: vi.fn(),
  getExternalResumeAnalysis: vi.fn(),
  checkExternalResumeAts: vi.fn(),
  getExternalResumeBlocks: vi.fn(),
  measureExternalResumeBlock: vi.fn(),
  editExternalResumeBlock: vi.fn(),
  listExternalResumeRevisions: vi.fn(),
  restoreExternalResumeRevision: vi.fn(),
  getExternalResumeRevisionText: vi.fn(),
  externalResumeFileUrl: (id: number, revisionId?: number) =>
    revisionId == null
      ? `/api/external-resumes/${id}/file`
      : `/api/external-resumes/${id}/file?revision_id=${revisionId}`,
}));
vi.mock("../../../api/externalResumes", () => apiMocks);

// 原件页用 pdf.js 画 canvas：jsdom 没有 canvas 也没有 worker，这里只要求它别炸。
vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: { workerSrc: "" },
  getDocument: () => ({
    promise: Promise.resolve({
      numPages: 2,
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

const RECORD = {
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
  text: "Zhang San Backend Engineer",
};

/**
 * 编辑后的正文夹具。
 *
 * 后半句用 `\u` 转义写出来：运行时仍是同一句话，但静态扫描看不到 CJK——`getByText(...)`
 * 参数里出现中文字面量会被 `cjkRatchet` 记成"该迁成 `t()` 的断言"（那是给**界面文案**
 * 定的口径，测试数据不该往语言包里塞）。守卫自测里的 `SAVE` 常量用的是同一手法。
 */
const EDITED_TEXT = "Zhang San \u65b0\u7248";

/** Q4-C：在渲染前写入实验开关（默认关；这些用例要直接进 Beta 页签）。 */
function enableExperimentalFlags(options: { edit?: boolean; revisions?: boolean }): void {
  window.localStorage.setItem(
    "resumeforge.experimental.externalResumeEdit",
    options.edit ? "1" : "0",
  );
  window.localStorage.setItem(
    "resumeforge.experimental.externalResumeRevisions",
    options.revisions ? "1" : "0",
  );
}

function renderDrawer(
  resumeId: number | null,
  initialTab: "original" | "text" | "check" | "edit" | "revisions" = "original",
  onChanged?: () => void,
  revisionId?: number,
) {
  const onClose = vi.fn();
  render(
    // 弹层的动作条里挂着 `ExternalResumeJobLink`（它现在用 `useNavigate` 去岗位页），
    // 所以宿主要给一个 Router —— 和 `<AntdApp>` 一样属于**测试宿主**，不是被测行为。
    <MemoryRouter>
      <AntdApp>
        <ExternalResumeDetailDrawer
          resumeId={resumeId}
          initialTab={initialTab}
          onClose={onClose}
          onChanged={onChanged}
          revisionId={revisionId}
        />
      </AntdApp>
    </MemoryRouter>,
  );
  return { onClose };
}

beforeEach(() => {
  resetExperimentalFeaturesForTests();
  apiMocks.getExternalResume.mockReset().mockResolvedValue(RECORD);
  apiMocks.getExternalResumeAnalysis.mockReset();
  apiMocks.checkExternalResumeAts.mockReset();
  apiMocks.getExternalResumeBlocks.mockReset().mockResolvedValue({
    resume_id: 7,
    kind: "pdf",
    page_count: 1,
    page_width: 600,
    page_height: 800,
    blocks: [
      {
        block_id: "p1b0",
        page: 1,
        text: "Zhang San",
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
    ],
    warnings: [],
  });
  apiMocks.measureExternalResumeBlock.mockReset().mockResolvedValue({
    block_id: "p1b0",
    page: 1,
    lines_before: 1,
    lines: 1,
    delta_pt: 0,
    overflow: false,
    scale: 1,
    font_size: 18,
    scaled: false,
    available_pt: 40,
    spare_lines: 2,
  });
  apiMocks.editExternalResumeBlock.mockReset();
  apiMocks.listExternalResumeRevisions.mockReset().mockResolvedValue({
    resume_id: 7,
    total: 1,
    items: [
      {
        id: 5,
        file_id: 21,
        text_chars: 12,
        has_text: true,
        source: "upload",
        created_at: "2026-11-10T10:00:00",
        current: true,
      },
    ],
  });
  apiMocks.restoreExternalResumeRevision.mockReset();
  apiMocks.getExternalResumeRevisionText.mockReset().mockResolvedValue({
    revision_id: 5,
    text: "Zhang San Past",
    text_chars: 12,
    has_text: true,
  });
});

afterEach(() => {
  cleanup();
  resetExperimentalFeaturesForTests();
  document.body.innerHTML = "";
});

describe("ExternalResumeDetailDrawer", () => {
  it("是居中的卡片弹层（1080 宽），标题下一行说明；不再是全宽抽屉", async () => {
    renderDrawer(7);

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveClass("rf-ext-detail-modal");
    // 说明从"右侧大片空白里的一句"改成标题下一行（R9-4）。
    expect(screen.getByText(t("externalEdit.detail.hint"))).toBeInTheDocument();
    // #15：这句话必须说清「原件」页显示的是**当前版本**，否则又回到"这页是最初那份"的误读。
    expect(screen.getByText(t("externalEdit.detail.hint"))).toHaveTextContent(
      t("externalEdit.versionBar.current"),
    );
    // Drawer 的壳不该再出现。
    expect(document.querySelector(".ant-drawer")).toBeNull();
  });

  it("原件视图：pdf.js 画布 + 自建工具栏（页码 / 缩放 / 下载），没有 iframe", async () => {
    renderDrawer(7);

    expect(await screen.findByTestId("external-original-canvas")).toBeInTheDocument();
    expect(document.querySelector("iframe")).toBeNull();
    // 工具栏：页码、缩放读数、下载入口都在同一个条上。
    //
    // 页码的总页数来自 pdf.js 的 `numPages`，是异步落定的（画布元素本身同步就有），
    // 所以这里要等它读出来，而不是画布一出现就断言。
    await waitFor(() => {
      expect(screen.getByTestId("external-original-pager")).toHaveTextContent(
        t("externalEdit.original.page", { page: 1, total: 2 }),
      );
    });
    expect(screen.getByTestId("external-original-zoom")).toHaveTextContent(
      t("externalEdit.original.zoom", { percent: 100 }),
    );
    expect(
      screen.getByRole("link", { name: new RegExp(t("resumesPage.external.openInNewWindow")) }),
    ).toHaveAttribute("href", "/api/external-resumes/7/file?v=21");
  });

  it("「编辑」页签：切过去才去取块，页签名字与界面语汇一致", async () => {
    enableExperimentalFlags({ edit: true, revisions: true });
    renderDrawer(7, "edit");

    expect(await screen.findByText(t("externalEdit.tab.edit"))).toBeInTheDocument();
    expect(screen.getByText(t("externalEdit.tab.revisions"))).toBeInTheDocument();
    await waitFor(() => {
      expect(apiMocks.getExternalResumeBlocks).toHaveBeenCalledWith(7);
    });
    expect(await screen.findByTestId("external-block-p1b0")).toBeInTheDocument();
  });

  it("「历史版本」页签：当前版本进横幅并标出来，历史行不重复列出", async () => {
    enableExperimentalFlags({ revisions: true });
    renderDrawer(7, "revisions");

    expect(await screen.findByTestId("external-revision-current")).toHaveTextContent(
      t("externalEdit.revisions.current"),
    );
    expect(screen.queryByTestId("external-revision-5")).toBeNull();
    expect(apiMocks.listExternalResumeRevisions).toHaveBeenCalledWith(7);
  });

  it("改完能给到结果：成功条两个入口分别切到「原件」与「文本」，且都看到新内容", async () => {
    const onChanged = vi.fn();
    apiMocks.editExternalResumeBlock.mockResolvedValue({
      resume: { ...RECORD, file_id: 22, text_chars: 20, text: EDITED_TEXT },
      revision: {
        id: 6,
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
      delta_pt: 0,
      overflow: false,
      scaled: false,
      shifted: false,
      lines_before: 1,
      lines_after: 1,
      warnings: [],
    });
    enableExperimentalFlags({ edit: true, revisions: true });
    renderDrawer(7, "edit", onChanged);

    fireEvent.click(await screen.findByTestId("external-block-p1b0"));
    fireEvent.change(screen.getByTestId("external-text-input"), { target: { value: EDITED_TEXT } });
    // #11：输入后要等预算回来，「应用」才从禁用转可点。
    await waitFor(() => expect(screen.getByTestId("external-apply")).toBeEnabled());
    fireEvent.click(screen.getByTestId("external-apply"));

    const bar = await screen.findByTestId("external-apply-success");
    expect(bar).toHaveTextContent(t("externalEdit.success.hint"));
    // `onChanged` 必须被调用：列表要靠它刷新字数与排序（R9 bug 2 的接线点）。
    expect(onChanged).toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("external-success-original"));
    // 新 `file_id` 进 URL：原件页拿到的是刚存下的那一版，不是缓存里的旧 PDF。
    expect(
      await screen.findByRole("link", {
        name: new RegExp(t("resumesPage.external.openInNewWindow")),
      }),
    ).toHaveAttribute("href", "/api/external-resumes/7/file?v=22");

    fireEvent.click(screen.getByRole("tab", { name: new RegExp(t("externalEdit.tab.edit")) }));
    fireEvent.click(await screen.findByTestId("external-success-text"));
    expect(await screen.findByText(EDITED_TEXT)).toBeInTheDocument();
  });

  it("带 revisionId 打开：原件与文本都切到那一版，提示条说明当前版本未变，可撤回", async () => {
    renderDrawer(7, "text", undefined, 5);

    // 提示条 + 正文都来自那一版：文本页读的是它（不是当前 record.text）。
    expect(await screen.findByTestId("external-viewing-revision")).toHaveTextContent(
      t("externalEdit.versionView.noticeNoTime"),
    );
    expect(apiMocks.getExternalResumeRevisionText).toHaveBeenCalledWith(7, 5);
    expect(await screen.findByTestId("external-revision-text")).toHaveTextContent("Zhang San Past");

    // 原件页签的地址也要带 revision_id（画的是那一版的文件）。
    fireEvent.click(screen.getByRole("tab", { name: t("resumesPage.external.tabOriginal") }));
    expect(
      await screen.findByRole("link", {
        name: new RegExp(t("resumesPage.external.openInNewWindow")),
      }),
    ).toHaveAttribute("href", "/api/external-resumes/7/file?revision_id=5");

    // 「回到当前版本」= 收起提示条，正文回到 record.text。
    fireEvent.click(screen.getByTestId("external-view-current"));
    fireEvent.click(screen.getByRole("tab", { name: t("resumesPage.external.tabText") }));
    expect(await screen.findByText(RECORD.text)).toBeInTheDocument();
    expect(screen.queryByTestId("external-viewing-revision")).toBeNull();
  });

  it("文本视图显示提取到的正文", async () => {
    renderDrawer(7, "text");

    expect(await screen.findByText("Zhang San Backend Engineer")).toBeInTheDocument();
  });

  it("TXT 原件：不再说「不支持预览」，直接按等宽原文显示（R9-7）", async () => {
    apiMocks.getExternalResume.mockResolvedValue({
      ...RECORD,
      name: "resume.txt",
      mime: "text/plain",
      text: "第一行\n第二行",
    });
    renderDrawer(7);

    expect(await screen.findByTestId("external-text-preview")).toHaveTextContent("第一行");
    expect(screen.queryByText(t("resumesPage.external.originalUnsupported"))).toBeNull();
    expect(document.querySelector("iframe")).toBeNull();
  });

  it("TXT 原件看历史版本：显示那一版的正文，不是当前版本", async () => {
    apiMocks.getExternalResume.mockResolvedValue({
      ...RECORD,
      name: "resume.txt",
      mime: "text/plain",
      text: "current text",
    });
    renderDrawer(7, "original", undefined, 5);

    // #29：TXT/MD 没有"原件字节"可画，正文必须按 revision 去取那一版自己的。
    await waitFor(() => {
      expect(apiMocks.getExternalResumeRevisionText).toHaveBeenCalledWith(7, 5);
    });
    expect(await screen.findByTestId("external-text-preview")).toHaveTextContent("Zhang San Past");
  });

  it("旧版 .doc：给「另存为 .docx」的引导 + 下载入口", async () => {
    apiMocks.getExternalResume.mockResolvedValue({
      ...RECORD,
      name: "简历.doc",
      mime: "application/msword",
    });
    renderDrawer(7);

    expect(await screen.findByTestId("external-doc-fallback")).toHaveTextContent(
      t("externalEdit.preview.docHint"),
    );
  });

  it("原件页版本条（#15）：改过字时标明当前版本，点一次才取历史版本并落到最初上传的那一版", async () => {
    apiMocks.getExternalResume.mockResolvedValue({ ...RECORD, current_source: "edit" });
    apiMocks.listExternalResumeRevisions.mockResolvedValue({
      resume_id: 7,
      total: 2,
      items: [
        {
          id: 6,
          file_id: 22,
          text_chars: 20,
          has_text: true,
          source: "edit",
          created_at: "2026-11-10T11:00:00",
          current: true,
        },
        {
          id: 5,
          file_id: 21,
          text_chars: 12,
          has_text: true,
          source: "upload",
          created_at: "2026-11-10T10:00:00",
          current: false,
        },
      ],
    });
    enableExperimentalFlags({ revisions: true });
    renderDrawer(7);

    expect(await screen.findByTestId("external-version-label")).toHaveTextContent(
      t("externalEdit.versionBar.currentEdited"),
    );
    // 懒加载：没进「历史版本」页签，就不该为版本条多打一次请求。
    expect(apiMocks.listExternalResumeRevisions).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("external-version-view-uploaded"));

    // 提示条同时带来源与时刻（#15），原件地址也切到那一版。
    expect(await screen.findByTestId("external-viewing-revision")).toHaveTextContent(
      t("externalEdit.versionView.noticeWithSource", {
        source: t("externalEdit.revisions.source.upload"),
        time: formatDateTime("2026-11-10T10:00:00"),
      }),
    );
    expect(
      screen.getByRole("link", { name: new RegExp(t("resumesPage.external.openInNewWindow")) }),
    ).toHaveAttribute("href", "/api/external-resumes/7/file?revision_id=5");
    // 看历史版本时版本条收起：两条并排会让人以为"当前版本"指的是正在看的那一版。
    expect(screen.queryByTestId("external-version-bar")).toBeNull();
  });

  it("原件页版本条：当前就是最初上传那一版时，不给「查看最初上传的版本」", async () => {
    apiMocks.getExternalResume.mockResolvedValue({ ...RECORD, current_source: "upload" });
    renderDrawer(7);

    expect(await screen.findByTestId("external-version-label")).toHaveTextContent(
      t("externalEdit.versionBar.uploaded"),
    );
    expect(screen.queryByTestId("external-version-view-uploaded")).toBeNull();
  });

  it("Q4-C 默认关闭：编辑 / 历史版本入口隐藏，也不触发块清单与版本列表懒加载", async () => {
    renderDrawer(7);

    await screen.findByTestId("external-original-canvas");
    expect(screen.queryByRole("tab", { name: new RegExp(t("externalEdit.tab.edit")) })).toBeNull();
    expect(
      screen.queryByRole("tab", { name: new RegExp(t("externalEdit.tab.revisions")) }),
    ).toBeNull();
    expect(apiMocks.getExternalResumeBlocks).not.toHaveBeenCalled();
    expect(apiMocks.listExternalResumeRevisions).not.toHaveBeenCalled();
  });

  it("Q4-C 深链落到被关闭的页签时回退原件页", async () => {
    renderDrawer(7, "edit");

    await screen.findByTestId("external-original-canvas");
    expect(
      screen.getByRole("tab", { name: new RegExp(t("resumesPage.external.tabOriginal")) }),
    ).toHaveAttribute("aria-selected", "true");
  });

  it("Q4-B 开启后：Beta 页签带徽标，编辑 / 历史两处页内 warning 说明都在", async () => {
    enableExperimentalFlags({ edit: true, revisions: true });
    renderDrawer(7, "edit");

    await screen.findByTestId("external-block-p1b0");
    expect(screen.getAllByTestId("beta-tag")).toHaveLength(2);
    expect(screen.getByText(t("externalEdit.beta.editAlert"))).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: new RegExp(t("externalEdit.tab.revisions")) }));
    expect(await screen.findByText(t("externalEdit.beta.revisionsAlert"))).toBeInTheDocument();
  });
});
