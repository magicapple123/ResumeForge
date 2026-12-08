// SPDX-License-Identifier: Apache-2.0
import { App as AntdApp } from "antd";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import ExternalResumePanel from "./ExternalResumePanel";

const navigateMock = vi.hoisted(() => vi.fn());
const apiMocks = vi.hoisted(() => ({
  listExternalResumes: vi.fn(),
  uploadExternalResume: vi.fn(),
  deleteExternalResume: vi.fn(),
  getExternalResume: vi.fn(),
  getExternalResumeAnalysis: vi.fn(),
  setExternalResumeFavorite: vi.fn(),
  externalResumeFileUrl: (id: number) => `/api/external-resumes/${id}/file`,
}));
const trashMocks = vi.hoisted(() => ({ restoreTrashItem: vi.fn(), restoreTrashItems: vi.fn() }));
const jobMocks = vi.hoisted(() => ({ listJobs: vi.fn(), getJob: vi.fn() }));

vi.mock("../../api/externalResumes", () => apiMocks);
vi.mock("../../api/trash", () => trashMocks);
vi.mock("../../api/jobs", () => jobMocks);
vi.mock("react-router-dom", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-router-dom")>();
  return { ...actual, useNavigate: () => navigateMock };
});

function externalResume(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    file_id: 11,
    name: "external-a.txt",
    mime: "text/plain",
    text_chars: 120,
    has_text: true,
    job_id: null,
    job_title: "",
    created_at: "2026-11-10T10:00:00",
    updated_at: "2026-11-10T10:00:00",
    warnings: [],
    ...overrides,
  };
}

function renderPanel(variant: "card" | "bare" = "card", initialEntry = "/") {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <AntdApp>
        <ExternalResumePanel variant={variant} />
      </AntdApp>
    </MemoryRouter>,
  );
}

/** 把当前 `location.search` 打出来：排序必须**写回 URL**（刷新/分享才保持）。 */
function LocationProbe() {
  return <div data-testid="location">{useLocation().search}</div>;
}

beforeEach(() => {
  navigateMock.mockReset();
  apiMocks.listExternalResumes
    .mockReset()
    .mockResolvedValue({ items: [], total: 0, page: 1, page_size: 100 });
  apiMocks.deleteExternalResume.mockReset().mockResolvedValue(undefined);
  apiMocks.uploadExternalResume.mockReset();
  apiMocks.setExternalResumeFavorite.mockReset();
  jobMocks.listJobs.mockReset().mockResolvedValue({ items: [], total: 0 });
  jobMocks.getJob.mockReset().mockResolvedValue(null);
  trashMocks.restoreTrashItem.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("ExternalResumePanel", () => {
  it("allows concurrent favorites and rolls back only the failed row", async () => {
    apiMocks.listExternalResumes.mockResolvedValue({
      items: [externalResume(), externalResume({ id: 2, name: "external-b.txt" })],
      total: 2,
      page: 1,
      page_size: 100,
    });
    let rejectFirst!: (error: Error) => void;
    let resolveSecond!: () => void;
    const first = new Promise<void>((_resolve, reject) => {
      rejectFirst = reject;
    });
    const second = new Promise<void>((resolve) => {
      resolveSecond = resolve;
    });
    apiMocks.setExternalResumeFavorite.mockReturnValueOnce(first).mockReturnValueOnce(second);
    renderPanel();
    const star = (file: string, favorite: boolean) =>
      within(screen.getByRole("row", { name: new RegExp(file) })).getByRole("button", {
        name: t(favorite ? "resumes.list.favoriteRemove" : "resumes.list.favoriteAdd"),
      });
    await screen.findByText("external-a.txt");
    fireEvent.click(star("external-a", false));
    fireEvent.click(star("external-a", true));
    expect(star("external-b", false)).toBeEnabled();
    fireEvent.click(star("external-b", false));
    expect(apiMocks.setExternalResumeFavorite.mock.calls).toEqual([
      [1, true],
      [2, true],
    ]);
    await act(async () => {
      resolveSecond();
      rejectFirst(new Error("test failure"));
    });
    expect(star("external-a", false)).toBeEnabled();
    expect(star("external-b", true)).toBeEnabled();
  });

  it("没有外部简历时给空态，空态里自带上传主按钮", async () => {
    renderPanel();

    expect(await screen.findByText(t("resumesPage.external.empty"))).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: t("resumesPage.external.upload") }),
    ).toBeInTheDocument();
  });

  it("文件行显示名称与提取状态；「外部」标签只留在区块标题上", async () => {
    apiMocks.listExternalResumes.mockResolvedValue({
      items: [
        externalResume(),
        externalResume({ id: 2, name: "scan-file.pdf", has_text: false, text_chars: 0 }),
      ],
      total: 2,
      page: 1,
      page_size: 100,
    });
    renderPanel();

    expect(await screen.findByText("external-a.txt")).toBeInTheDocument();
    // 副行的状态排第一：正常件写实际字数，扫描件写「未提取到文字 · 扫描件或图片型 PDF」。
    expect(
      screen.getByText(t("resumesPage.external.extractedChars", { count: 120 })),
    ).toBeInTheDocument();
    expect(screen.getByText("scan-file.pdf")).toBeInTheDocument();
    expect(screen.getByText(t("resumesPage.external.scanStatus"))).toBeInTheDocument();
    // 每一行都有一个类型徽标（这两份都是 .pdf / .txt）。
    expect(screen.getByText("TXT")).toBeInTheDocument();
    expect(screen.getByText("PDF")).toBeInTheDocument();
    // 「外部」标签不再逐行重复：整页都是外部简历，只在标题上出现一次。
    expect(screen.getAllByText(t("resumesPage.external.tag"))).toHaveLength(1);
    // 只读快照的说明必须在区块上写清（否则用户会点进去找编辑）。
    expect(screen.getByText(t("resumesPage.external.subtitle"))).toBeInTheDocument();
  });

  it("删除直接执行（不弹确认），Toast 里的撤销会调回收站恢复并刷新列表", async () => {
    apiMocks.listExternalResumes
      .mockResolvedValueOnce({ items: [externalResume()], total: 1, page: 1, page_size: 100 })
      .mockResolvedValue({ items: [], total: 0, page: 1, page_size: 100 });
    renderPanel();

    await screen.findByText("external-a.txt");
    fireEvent.click(screen.getByRole("button", { name: t("common.rowActions.more") }));
    fireEvent.click(
      await screen.findByRole("menuitem", { name: t("resumesPage.external.delete") }),
    );

    await waitFor(() => expect(apiMocks.deleteExternalResume).toHaveBeenCalledWith(1));
    fireEvent.click(await screen.findByRole("button", { name: t("toast.undo.label") }));

    await waitFor(() =>
      expect(trashMocks.restoreTrashItem).toHaveBeenCalledWith("external_resume", 1),
    );
    // 撤销 + 删除各触发一次刷新（列表至少被重取两次）。
    await waitFor(() => expect(apiMocks.listExternalResumes.mock.calls.length).toBeGreaterThan(1));
  });

  it("「用于面试」跳到带 externalResumeId 的面试图（预填由设定卡负责）", async () => {
    apiMocks.listExternalResumes.mockResolvedValue({
      items: [externalResume()],
      total: 1,
      page: 1,
      page_size: 100,
    });
    renderPanel();

    fireEvent.click(
      await screen.findByRole("button", { name: t("resumesPage.external.useForInterview") }),
    );

    expect(navigateMock).toHaveBeenCalledWith("/interview?externalResumeId=1");
  });

  it("没有文字层的简历：「用于面试」置灰，并说明要先在面试页上传原件", async () => {
    apiMocks.listExternalResumes.mockResolvedValue({
      items: [externalResume({ has_text: false, text_chars: 0 })],
      total: 1,
      page: 1,
      page_size: 100,
    });
    renderPanel();

    const button = await screen.findByRole("button", {
      name: t("resumesPage.external.useForInterview"),
    });
    // 置灰是"不许点"，说明是"为什么"——两者必须同时存在，只灰不说等于没提示。
    expect(button).toBeDisabled();
    fireEvent.mouseEnter(button.parentElement as HTMLElement);
    expect(
      await screen.findByText(t("resumesPage.external.noTextForInterview")),
    ).toBeInTheDocument();
    expect(navigateMock).not.toHaveBeenCalled();
  });
});

describe("ExternalResumePanel · bare 变体（07-1 空白行）", () => {
  const uploadName = () => new RegExp(t("resumesPage.external.upload"));

  it("标题行由面板渲染在卡片之外，上传按钮与标题同一行", async () => {
    apiMocks.listExternalResumes.mockResolvedValue({
      items: [externalResume()],
      total: 1,
      page: 1,
      page_size: 100,
    });
    const { container } = renderPanel("bare");

    await screen.findByText("external-a.txt");
    const header = container.querySelector(".external-resume-header");
    expect(header).not.toBeNull();
    // 标题与按钮同属标题行；卡片头不存在（§1.9），按钮也不再占卡片里的一整行。
    expect(header?.querySelector("h4")?.textContent).toBe(t("resumesPage.external.title"));
    expect(header?.querySelector("button")).not.toBeNull();
    expect(container.querySelectorAll(".ant-card-head")).toHaveLength(0);
    expect(screen.getAllByRole("button", { name: uploadName() })).toHaveLength(1);
  });

  it("空列表时标题行不放按钮：只留空态那一颗", async () => {
    const { container } = renderPanel("bare");

    await screen.findByText(t("resumesPage.external.empty"));
    const header = container.querySelector(".external-resume-header");
    expect(header).not.toBeNull();
    expect(header?.querySelector("button")).toBeNull();
    expect(screen.getAllByRole("button", { name: uploadName() })).toHaveLength(1);
  });
});

/**
 * 文件行与批量选择（整改 #3）：勾选列默认不在 DOM 里、两个入口（整行右键 / 行尾 ⋯）
 * 效果一致、批量删除逐条调接口且只刷新一次列表。
 */
describe("ExternalResumePanel · 文件行与批量选择（#3）", () => {
  /** 右键打开行菜单并返回最近弹出的菜单容器（与简历中心折叠表同一套做法）。 */
  async function openRowMenu(target: HTMLElement): Promise<HTMLElement> {
    fireEvent.contextMenu(target);
    return waitFor(() => {
      const menus = document.querySelectorAll<HTMLElement>(".ant-dropdown");
      const menu = menus[menus.length - 1];
      if (!menu) throw new Error("context menu did not open");
      return menu;
    });
  }

  const rowOf = (name: string): HTMLElement => {
    const row = screen.getByText(name).closest("tr");
    if (!row) throw new Error("row not found");
    return row;
  };

  /** 点行尾「⋯」打开下拉，返回最近弹出的菜单容器。 */
  async function openMoreMenu(index = 0): Promise<HTMLElement> {
    fireEvent.click(screen.getAllByRole("button", { name: t("common.rowActions.more") })[index]);
    return waitFor(() => {
      const menus = document.querySelectorAll<HTMLElement>(".ant-dropdown");
      const menu = menus[menus.length - 1];
      if (!menu) throw new Error("more menu did not open");
      return menu;
    });
  }

  function twoItems() {
    apiMocks.listExternalResumes.mockResolvedValue({
      items: [
        externalResume(),
        externalResume({ id: 2, name: "second-a.txt", mime: "text/plain" }),
      ],
      total: 2,
      page: 1,
      page_size: 100,
    });
  }

  it("默认不进多选态：勾选列**不挂载**，也没有批量条", async () => {
    twoItems();
    const { container } = renderPanel();

    await screen.findByText("external-a.txt");
    const table = container.querySelector(".external-resume-files");
    expect(table).not.toBeNull();
    // T09 / R9-1：旧做法是让勾选列常驻 DOM 再 `visibility: collapse`，但 Chrome 下
    // `<col>` 即使 collapse 仍参与表头背景绘制宽度，表格左缘因此永远多一条白带。
    // #2 起勾选列是自绘的（组头不能有勾选框），非多选态同样根本不存在。
    expect(container.querySelectorAll(".ant-table-selection-column")).toHaveLength(0);
    expect(table?.classList.contains("is-selecting")).toBe(false);
    expect(screen.queryByRole("toolbar")).toBeNull();
  });

  it("整行右键有「批量选择」，点了才出现批量条与勾选框", async () => {
    twoItems();
    const { container } = renderPanel();

    await screen.findByText("external-a.txt");
    const menu = await openRowMenu(rowOf("external-a.txt"));
    fireEvent.click(within(menu).getByText(t("common.action.batchSelect")));

    await waitFor(() =>
      expect(
        container.querySelector(".external-resume-files")?.classList.contains("is-selecting"),
      ).toBe(true),
    );
    expect(screen.getByRole("toolbar")).toBeInTheDocument();
    // 表头全选 + 两行各一个勾选框 + 批量条上的「全选本页」。
    expect(screen.getAllByRole("checkbox").length).toBe(4);
  });

  it("行尾「⋯」里也有「批量选择」：入口两处，效果一致", async () => {
    twoItems();
    renderPanel();

    await screen.findByText("external-a.txt");
    const menu = await openMoreMenu();
    fireEvent.click(within(menu).getByText(t("common.action.batchSelect")));

    expect(await screen.findByRole("toolbar")).toBeInTheDocument();
  });

  it("批量删除：确认后逐条删（没有批量端点）并只刷新一次列表", async () => {
    apiMocks.listExternalResumes
      .mockResolvedValueOnce({
        items: [
          externalResume(),
          externalResume({ id: 2, name: "second-a.txt", mime: "text/plain" }),
        ],
        total: 2,
        page: 1,
        page_size: 100,
      })
      .mockResolvedValue({ items: [], total: 0, page: 1, page_size: 100 });
    renderPanel();

    await screen.findByText("external-a.txt");
    const menu = await openMoreMenu();
    fireEvent.click(within(menu).getByText(t("common.action.batchSelect")));
    // 按 `aria-label`（= 文件名）取，不按下标：批量条上的「全选本页」也是一个 checkbox，
    // 它和表头那颗的挂载先后取决于渲染批次，按下标取会随渲染次数漂移（条目 4 实证：
    // 子行常驻后表格渲染次数变少，`[1]/[2]` 就从"两行文件"漂成了"表头 + 第一行"）。
    fireEvent.click(await screen.findByRole("checkbox", { name: "external-a.txt" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "second-a.txt" }));

    fireEvent.click(
      await screen.findByRole("button", { name: t("common.batchBar.deleteSelected") }),
    );
    // 先确认一次（文案里带份数）——确认按钮是弹窗里最后那颗按钮（antd 会在两个汉字
    // 之间插一个空格，所以按 role+name 匹配不可靠，直接取确认区最后一颗）。
    expect(
      (await screen.findAllByText(t("resumesPage.external.batchDelete.title", { count: 2 })))
        .length,
    ).toBeGreaterThan(0);
    const confirmButtons = await waitFor(() => {
      const buttons = document.querySelectorAll<HTMLButtonElement>(
        ".ant-modal-confirm-btns button",
      );
      if (buttons.length === 0) throw new Error("confirm buttons not found");
      return buttons;
    });
    fireEvent.click(confirmButtons[confirmButtons.length - 1]);

    await waitFor(() => expect(apiMocks.deleteExternalResume).toHaveBeenCalledTimes(2));
    expect(apiMocks.deleteExternalResume).toHaveBeenCalledWith(1);
    expect(apiMocks.deleteExternalResume).toHaveBeenCalledWith(2);
    // 逐条删完只重取一次列表（每条都刷会把 100 条翻十遍）。
    await waitFor(() => expect(apiMocks.listExternalResumes).toHaveBeenCalledTimes(2));
    expect(
      await screen.findByText(t("resumesPage.external.batchDelete.done", { count: 2 })),
    ).toBeInTheDocument();
  });
});

/**
 * 关联岗位（整改 #4 / #5）：普通点击留在列表，只有 Ctrl＋单击才在同一窗口去
 * `/jobs?job_id=N`（外部组头是展开控件，普通点击照旧展开）。三条分支：有关联 → 组合键
 * 跳转；岗位被删（`job_id` 为空）→ 破折号；岗位名为空但 id 有值 → 纯文本 `#id`，不给死链。
 */
describe("ExternalResumePanel · 关联岗位的 Ctrl＋单击（#5）", () => {
  function oneItem(overrides: Record<string, unknown>) {
    apiMocks.listExternalResumes.mockResolvedValue({
      items: [externalResume(overrides)],
      total: 1,
      page: 1,
      page_size: 100,
    });
  }

  it("普通点击岗位名留在列表，Ctrl＋单击才跳岗位详情", async () => {
    oneItem({ job_id: 7, job_title: "Backend Engineer" });
    renderPanel();

    const link = await screen.findByRole("button", { name: "Backend Engineer" });
    fireEvent.click(link);
    expect(navigateMock).not.toHaveBeenCalled();

    fireEvent.click(link, { ctrlKey: true });
    expect(navigateMock).toHaveBeenCalledWith("/jobs?job_id=7");
  });

  it("岗位已删（job_id 为空）不给链接，只显示破折号", async () => {
    oneItem({ job_id: null, job_title: "" });
    renderPanel();

    await screen.findByText("external-a.txt");
    // 岗位列不出现任何可点的东西——死链比"没有链接"更糟。备注列上线后页面里会有
    // 多个「—」，这里只要求"至少一个岗位占位"，不锁死数量。
    expect(screen.queryByRole("button", { name: "#7" })).toBeNull();
    expect(screen.getAllByText("—").length).toBeGreaterThan(0);
  });

  it("岗位名为空但 id 有值：纯文本 #id + 已删除提示，不再给死链（#39b）", async () => {
    oneItem({ job_id: 9, job_title: "" });
    renderPanel();

    await screen.findByText("external-a.txt");
    expect(screen.getByText("#9")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "#9" })).toBeNull();
    expect(navigateMock).not.toHaveBeenCalled();
  });
});

describe("ExternalResumePanel · 排序写回 URL（R9-3）", () => {
  function oneItem() {
    apiMocks.listExternalResumes.mockResolvedValue({
      items: [externalResume()],
      total: 1,
      page: 1,
      page_size: 20,
    });
  }

  it("URL 上的 sort/order 被下推给接口（刷新后顺序保持）", async () => {
    oneItem();
    renderPanel("card", "/?sort=job_title&order=asc");

    await waitFor(() =>
      expect(apiMocks.listExternalResumes).toHaveBeenCalledWith(
        expect.objectContaining({ sort: "job_title", order: "asc" }),
      ),
    );
  });

  it("点「文件」列头把 sort/order 写回 URL 并重取", async () => {
    oneItem();
    render(
      <MemoryRouter initialEntries={["/"]}>
        <AntdApp>
          <ExternalResumePanel />
          <LocationProbe />
        </AntdApp>
      </MemoryRouter>,
    );

    fireEvent.click(
      await screen.findByRole("columnheader", {
        name: new RegExp(t("resumesPage.external.column.file")),
      }),
    );

    await waitFor(() =>
      expect(apiMocks.listExternalResumes).toHaveBeenLastCalledWith(
        expect.objectContaining({ sort: "name", order: "asc" }),
      ),
    );
    const search = screen.getByTestId("location").textContent ?? "";
    expect(search).toContain("sort=name");
    expect(search).toContain("order=asc");
  });

  it("URL 上的非法排序回落默认，不发出去换 422", async () => {
    oneItem();
    renderPanel("card", "/?sort=drop%20table&order=asc");

    await waitFor(() =>
      expect(apiMocks.listExternalResumes).toHaveBeenCalledWith(
        expect.objectContaining({ sort: "created_at", order: "desc" }),
      ),
    );
  });
});
