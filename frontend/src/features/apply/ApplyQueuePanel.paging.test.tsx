// SPDX-License-Identifier: Apache-2.0
/**
 * 投递队列分页、筛选与跨页批量操作的回归测试。
 *
 * 从 ApplyQueuePanel.test.tsx 拆出（500 行预算守卫）：本文件聚焦列表行为——
 * 分页器、刷新反馈、状态/准入筛选、跨页全选与批量移出。徽标语义与右键菜单
 * 见 ApplyQueuePanel.test.tsx。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApplyQueueItem } from "../../types";
import { ContextMenuHost } from "../context-menu/ContextMenuHost";
import { t } from "../../i18n";
import ApplyQueuePanel from "./ApplyQueuePanel";

const apiMocks = vi.hoisted(() => ({
  listQueue: vi.fn(),
  createApplyTask: vi.fn(),
  getBrowserStatus: vi.fn(),
  reorderQueue: vi.fn(),
  removeQueueItem: vi.fn(),
  updateQueueItem: vi.fn(),
  previewGreeting: vi.fn(),
  listResumes: vi.fn(),
}));

vi.mock("../../api/apply", () => ({
  listQueue: apiMocks.listQueue,
  createApplyTask: apiMocks.createApplyTask,
  getBrowserStatus: apiMocks.getBrowserStatus,
  reorderQueue: apiMocks.reorderQueue,
  removeQueueItem: apiMocks.removeQueueItem,
  updateQueueItem: apiMocks.updateQueueItem,
  previewGreeting: apiMocks.previewGreeting,
  QueueConflictError: class QueueConflictError extends Error {},
}));

vi.mock("../../api/resumes", () => ({
  listResumes: apiMocks.listResumes,
}));

/** #14 的补充接口：分页/筛选用例不关心体检与话术，给一组"干净"的默认值。 */
const extrasMocks = vi.hoisted(() => ({
  runQueuePreflight: vi.fn(),
  getGreetingTemplates: vi.fn(),
  getApplySummary: vi.fn(),
}));

vi.mock("../../api/applyExtras", () => ({
  runQueuePreflight: extrasMocks.runQueuePreflight,
  getGreetingTemplates: extrasMocks.getGreetingTemplates,
  getApplySummary: extrasMocks.getApplySummary,
}));

const BASE_ITEM: ApplyQueueItem = {
  id: 1,
  job_id: 11,
  job_title: "后端开发",
  company: "A公司",
  resume_id: null,
  resume_title: "",
  greeting: "",
  sort_order: 0,
  status: "pending",
  admission: null,
  hard_gate: null,
  requires_confirm: false,
  created_at: "2026-09-17T08:00:00",
  updated_at: "2026-09-17T08:00:00",
};

/** P2-2：GET /queue 响应改为 {items, total, truncated}，mock 统一从条目数组组装。 */
function queueList(items: ApplyQueueItem[]): {
  items: ApplyQueueItem[];
  total: number;
  truncated: boolean;
} {
  return { items, total: items.length, truncated: false };
}

beforeEach(() => {
  vi.clearAllMocks();
  apiMocks.listQueue.mockResolvedValue(queueList([]));
  apiMocks.listResumes.mockResolvedValue({ items: [], total: 0 });
  // 浏览器默认已启动：绝大多数用例不关心浏览器前置检查这一层。
  apiMocks.getBrowserStatus.mockResolvedValue({ state: "running" });
  // 体检默认"干净"：这些用例不测体检，但要保证"开始投递"不会被确认弹层拦住。
  extrasMocks.runQueuePreflight.mockResolvedValue({
    items: [],
    summary: { blocking: 0, warnings: 0 },
  });
  extrasMocks.getGreetingTemplates.mockResolvedValue({ templates: [] });
});

/** 统一挂载方式：空态与体检抽屉都含 `<Link>`，必须有 Router 上下文。 */
function renderPanel() {
  return render(
    <MemoryRouter>
      <AntdApp>
        <ContextMenuHost>
          <ApplyQueuePanel disabled={false} onStarted={vi.fn()} />
        </ContextMenuHost>
      </AntdApp>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("ApplyQueuePanel 分页与刷新", () => {
  it("队列超过 10 条时出现分页器，一页只显示 10 条", async () => {
    // 此前 50 条一页且单页隐藏，队列长时整屏塞满、等于没有分页。
    apiMocks.listQueue.mockResolvedValue(
      queueList(
        Array.from({ length: 11 }, (_, index) => ({
          ...BASE_ITEM,
          id: index + 1,
          job_id: index + 1,
          job_title: `岗位 ${index + 1}`,
        })),
      ),
    );

    renderPanel();

    expect(await screen.findByText("岗位 1")).toBeInTheDocument();
    expect(document.querySelectorAll(".ant-table-tbody tr.ant-table-row")).toHaveLength(10);

    // 翻到第二页能看到第 11 条。
    fireEvent.click(within(screen.getByTitle("2")).getByText("2"));
    expect(await screen.findByText("岗位 11")).toBeInTheDocument();
  });

  it("点刷新时按钮进入 loading 态（点击有可感知反馈）", async () => {
    let resolveQueue: (list: ReturnType<typeof queueList>) => void = () => {};
    apiMocks.listQueue.mockImplementation(
      () => new Promise<ReturnType<typeof queueList>>((resolve) => (resolveQueue = resolve)),
    );

    renderPanel();

    // 首次加载走骨架屏（data 为空），按钮随后才出现。
    resolveQueue(queueList([{ ...BASE_ITEM }]));
    const refresh = await screen.findByRole("button", { name: /刷新/ });
    await waitFor(() => expect(refresh).not.toHaveClass("ant-btn-loading"));

    // 再点刷新：请求挂起期间按钮保持转圈——此前点击毫无反馈，用户会以为没点上。
    apiMocks.listQueue.mockImplementation(
      () => new Promise<ReturnType<typeof queueList>>((resolve) => (resolveQueue = resolve)),
    );
    fireEvent.click(refresh);
    expect(refresh).toHaveClass("ant-btn-loading");

    resolveQueue(queueList([{ ...BASE_ITEM }]));
    await waitFor(() => expect(refresh).not.toHaveClass("ant-btn-loading"));
  });
});

describe("ApplyQueuePanel 每页条数偏好（Q1）", () => {
  afterEach(() => {
    window.localStorage.clear();
  });

  const manyItems = (count: number) =>
    queueList(
      Array.from({ length: count }, (_, index) => ({
        ...BASE_ITEM,
        id: index + 1,
        job_id: index + 1,
        job_title: `岗位 ${index + 1}`,
      })),
    );

  it("按本地存储的条数展示（50 条 → 12 条一页显示完）", async () => {
    window.localStorage.setItem("resumeforge.pageSize.applyQueue", "50");
    apiMocks.listQueue.mockResolvedValue(manyItems(12));

    renderPanel();

    await waitFor(() =>
      expect(document.querySelectorAll(".ant-table-tbody tr.ant-table-row")).toHaveLength(12),
    );
  });

  it("用户切换条数后写入本地偏好", async () => {
    apiMocks.listQueue.mockResolvedValue(manyItems(11));

    renderPanel();
    await waitFor(() =>
      expect(document.querySelectorAll(".ant-table-tbody tr.ant-table-row")).toHaveLength(10),
    );

    const select = document.querySelector(".ant-pagination-options .ant-select") as Element;
    fireEvent.mouseDown(select);
    fireEvent.click(await screen.findByRole("option", { name: /^20/ }));

    await waitFor(() =>
      expect(window.localStorage.getItem("resumeforge.pageSize.applyQueue")).toBe("20"),
    );
  });
});

describe("ApplyQueuePanel 筛选、跨页全选与批量移出", () => {
  const withStatus = (id: number, title: string, status: ApplyQueueItem["status"]) => ({
    ...BASE_ITEM,
    id,
    job_id: id,
    job_title: title,
    status,
  });

  it("按状态筛选只显示对应条目，计数同时给出总数与筛选数", async () => {
    apiMocks.listQueue.mockResolvedValue(
      queueList([withStatus(1, "待投岗位", "pending"), withStatus(2, "已投岗位", "done")]),
    );

    renderPanel();

    expect(await screen.findByText("待投岗位")).toBeInTheDocument();
    expect(screen.getByText(/共 2 个岗位/)).toBeInTheDocument();

    // antd Select 交互按 CollectSiteFilters.test 的已验证模式：mouseDown(combobox, {button:0})
    // 打开下拉，option 用 .ant-select-item-option 作用域定位（不按 role 找，虚拟列表 name 不稳）。
    fireEvent.mouseDown(await screen.findByRole("combobox", { name: "按状态筛选" }), {
      button: 0,
    });
    const pendingOption = await screen.findByText(
      (content, element) => content === "待投递" && !!element?.closest(".ant-select-item-option"),
    );
    fireEvent.click(pendingOption);

    expect(screen.getByText("待投岗位")).toBeInTheDocument();
    expect(screen.queryByText("已投岗位")).not.toBeInTheDocument();
    expect(screen.getByText(/筛选出 1 个/)).toBeInTheDocument();
  });

  it("按准入筛选支持「未分析」（admission 为空的条目）", async () => {
    apiMocks.listQueue.mockResolvedValue(
      queueList([
        { ...BASE_ITEM, id: 1, job_title: "可投岗位", admission: "allow" },
        { ...BASE_ITEM, id: 2, job_title: "未分析岗位", admission: null, requires_confirm: false },
      ]),
    );

    renderPanel();

    await screen.findByText("未分析岗位");

    fireEvent.mouseDown(await screen.findByRole("combobox", { name: "按准入筛选" }), {
      button: 0,
    });
    const unanalyzedOption = await screen.findByText(
      (content, element) => content === "未分析" && !!element?.closest(".ant-select-item-option"),
    );
    fireEvent.click(unanalyzedOption);

    expect(screen.getByText("未分析岗位")).toBeInTheDocument();
    expect(screen.queryByText("可投岗位")).not.toBeInTheDocument();
  });

  it("「全选队列」跨页选中全部可投条目，计数显示已选数量", async () => {
    // 11 条：若只选当前页会是 10——这条断言守住跨页语义。
    apiMocks.listQueue.mockResolvedValue(
      queueList(
        Array.from({ length: 11 }, (_, index) =>
          withStatus(index + 1, `岗位 ${index + 1}`, "pending"),
        ),
      ),
    );

    renderPanel();

    fireEvent.click(await screen.findByRole("button", { name: "全选队列" }));
    expect(await screen.findByText(/已选 11 个/)).toBeInTheDocument();
  });

  it("批量移出逐条调用移出接口，完成后清空选择并给出账目", async () => {
    apiMocks.listQueue.mockResolvedValue(
      queueList([withStatus(1, "移出甲", "pending"), withStatus(2, "移出乙", "pending")]),
    );
    apiMocks.removeQueueItem.mockResolvedValue(undefined);

    renderPanel();

    await screen.findByText("移出甲");
    fireEvent.click(screen.getByRole("button", { name: "全选队列" }));
    fireEvent.click(screen.getByRole("button", { name: "移出所选" }));

    // 确认按钮在 Popconfirm 浮层里（两字按钮名会被插空格，用正则匹配）。
    const popoverTitle = await screen.findByText("把选中的岗位移出队列？");
    fireEvent.click(
      within(popoverTitle.closest(".ant-popover") as HTMLElement).getByRole("button", {
        name: /移\s*出/,
      }),
    );

    await waitFor(() => expect(apiMocks.removeQueueItem).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("已把 2 个岗位移出队列")).toBeInTheDocument();
    expect(screen.getByText(/已选 0 个/)).toBeInTheDocument();
  });

  it("「只看收藏」开关只留下收藏的条目（14B）", async () => {
    apiMocks.listQueue.mockResolvedValue(
      queueList([
        { ...BASE_ITEM, id: 1, job_id: 1, job_title: "收藏岗位", favorite: true },
        { ...BASE_ITEM, id: 2, job_id: 2, job_title: "普通岗位", favorite: false },
      ]),
    );

    renderPanel();

    // 行文本从 DOM 读，不用 ByText 写中文（i18n 棘轮只降不升）。
    const rowTexts = () =>
      [...document.querySelectorAll(".ant-table-tbody tr.ant-table-row")].map(
        (row) => row.textContent ?? "",
      );
    await waitFor(() => expect(rowTexts()).toHaveLength(2));

    fireEvent.click(screen.getByRole("switch", { name: t("applyQueue.filter.favoriteOnly") }));

    await waitFor(() => expect(rowTexts()).toHaveLength(1));
    expect(rowTexts()[0]).toContain("收藏岗位");
  });
});
