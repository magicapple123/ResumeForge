// SPDX-License-Identifier: Apache-2.0
/**
 * 「本次采集结果」：勾选后选择去向（岗位广场 / 投递队列）。
 *
 * 这一块要守住几条：**采集结果不会自动入库**（必须由用户勾选）；ISSUE-005 的两条去向是
 * 可独立勾选的复选框（默认仅入队），请求体按去向带上 `queue_only`；导入结果**逐条**如实反馈。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CandidateJob } from "../../types";
import { t } from "../../i18n";
import CollectResultPanel from "./CollectResultPanel";

const apiMocks = vi.hoisted(() => ({
  listCandidateJobs: vi.fn(),
  importCandidateJobs: vi.fn(),
}));

const queueMocks = vi.hoisted(() => ({
  bulkEnqueueJobs: vi.fn(),
}));

vi.mock("../../api/candidateJob", () => ({
  listCandidateJobs: apiMocks.listCandidateJobs,
  importCandidateJobs: apiMocks.importCandidateJobs,
}));

vi.mock("./queue/bulkEnqueue", () => ({
  bulkEnqueueJobs: queueMocks.bulkEnqueueJobs,
  bulkEnqueueSummary: () => "已入队 1 个",
}));

function candidate(overrides: Partial<CandidateJob> = {}): CandidateJob {
  return {
    id: 1,
    title: "全栈工程师",
    company: "天津云际",
    location: "天津·西青区",
    salary: "23-26K",
    raw_text: "",
    description: "岗位职责：负责前后端开发。",
    requirements: "任职要求：三年经验。",
    images: [],
    note: "",
    source: "BOSS直聘",
    source_url: "https://www.zhipin.com/job_detail/x.html",
    collect_task_id: 7,
    status: "pending",
    imported_job_id: null,
    created_at: "2026-09-18T10:00:00",
    updated_at: "2026-09-18T10:00:00",
    ...overrides,
  };
}

function renderPanel(props: Partial<React.ComponentProps<typeof CollectResultPanel>> = {}) {
  return render(
    <MemoryRouter>
      <AntdApp>
        <CollectResultPanel taskId={7} {...props} />
      </AntdApp>
    </MemoryRouter>,
  );
}

/** 等待首条候选渲染到表格（结构选择器，不依赖岗位名文案）。 */
async function waitForRow() {
  await waitFor(() =>
    expect(document.querySelector(".ant-table-tbody .ant-table-row")).toBeInTheDocument(),
  );
}

beforeEach(() => {
  apiMocks.listCandidateJobs.mockReset();
  apiMocks.importCandidateJobs.mockReset();
  queueMocks.bulkEnqueueJobs.mockReset();
  queueMocks.bulkEnqueueJobs.mockResolvedValue({
    enqueued: 1,
    alreadyQueued: 0,
    unsupported: 0,
    failed: [],
  });
});

afterEach(cleanup);

describe("CollectResultPanel", () => {
  it("只按本次批次拉取待处理的候选", async () => {
    apiMocks.listCandidateJobs.mockResolvedValue([candidate()]);
    renderPanel();

    expect(await screen.findByText("全栈工程师")).toBeInTheDocument();
    expect(apiMocks.listCandidateJobs).toHaveBeenCalledWith({
      collectTaskId: 7,
      status: "pending",
    });
  });

  it("没有勾选任何岗位时不能导入", async () => {
    apiMocks.listCandidateJobs.mockResolvedValue([candidate()]);
    renderPanel();
    await screen.findByText("全栈工程师");

    expect(
      screen.getByRole("button", { name: /加入投递队列|导入选中的岗位|导入并加入投递队列/ }),
    ).toBeDisabled();
  });

  it("默认仅入队：导入标 queue_only 并入队，提示标明未进岗位广场", async () => {
    apiMocks.listCandidateJobs.mockResolvedValue([candidate({ id: 1, title: "新岗位" })]);
    apiMocks.importCandidateJobs.mockResolvedValue({
      imported: 1,
      duplicate: 0,
      invalid: 0,
      missing: 0,
      results: [{ candidate_id: 1, title: "新岗位", outcome: "imported", job_id: 11 }],
    });
    renderPanel();
    await waitForRow();

    fireEvent.click(screen.getByRole("button", { name: "全选" }));
    fireEvent.click(screen.getByRole("button", { name: "加入投递队列" }));

    await waitFor(() =>
      expect(apiMocks.importCandidateJobs).toHaveBeenCalledWith([1], { queueOnly: true }),
    );
    expect(queueMocks.bulkEnqueueJobs).toHaveBeenCalledWith([11]);
    const onlyQueueText = t("collectResult.queue.onlyQueueSuccess");
    await screen.findByText(new RegExp(onlyQueueText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  });

  it("仅导入岗位广场：queue_only=false，不入队，给出去广场入口", async () => {
    apiMocks.listCandidateJobs.mockResolvedValue([candidate({ id: 1, title: "新岗位" })]);
    apiMocks.importCandidateJobs.mockResolvedValue({
      imported: 1,
      duplicate: 0,
      invalid: 0,
      missing: 0,
      results: [{ candidate_id: 1, title: "新岗位", outcome: "imported", job_id: 11 }],
    });
    renderPanel();
    await waitForRow();

    // 勾「导入岗位广场」，取消「加入投递队列」。
    fireEvent.click(screen.getByRole("checkbox", { name: "导入岗位广场" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "加入投递队列" }));
    fireEvent.click(screen.getByRole("button", { name: "全选" }));
    fireEvent.click(screen.getByRole("button", { name: /导入选中的 1 个岗位/ }));

    await waitFor(() =>
      expect(apiMocks.importCandidateJobs).toHaveBeenCalledWith([1], { queueOnly: false }),
    );
    expect(queueMocks.bulkEnqueueJobs).not.toHaveBeenCalled();
    expect(await screen.findByRole("button", { name: "去岗位广场查看" })).toBeInTheDocument();
  });

  it("两者都勾：queue_only=false 并入队，走现有合并提示", async () => {
    apiMocks.listCandidateJobs.mockResolvedValue([candidate({ id: 1, title: "新岗位" })]);
    apiMocks.importCandidateJobs.mockResolvedValue({
      imported: 1,
      duplicate: 0,
      invalid: 0,
      missing: 0,
      results: [{ candidate_id: 1, title: "新岗位", outcome: "imported", job_id: 11 }],
    });
    renderPanel();
    await waitForRow();

    fireEvent.click(screen.getByRole("checkbox", { name: "导入岗位广场" }));
    fireEvent.click(screen.getByRole("button", { name: "全选" }));
    fireEvent.click(screen.getByRole("button", { name: "导入并加入投递队列" }));

    await waitFor(() =>
      expect(apiMocks.importCandidateJobs).toHaveBeenCalledWith([1], { queueOnly: false }),
    );
    expect(queueMocks.bulkEnqueueJobs).toHaveBeenCalledWith([11]);
    expect(await screen.findByRole("button", { name: "去投递队列查看" })).toBeInTheDocument();
  });

  it("两条去向都不勾时主按钮禁用", async () => {
    apiMocks.listCandidateJobs.mockResolvedValue([candidate()]);
    renderPanel();
    await waitForRow();
    fireEvent.click(screen.getByRole("button", { name: "全选" }));

    fireEvent.click(screen.getByRole("checkbox", { name: "加入投递队列" }));
    expect(
      screen.getByRole("button", { name: /加入投递队列|导入选中的岗位|导入并加入投递队列/ }),
    ).toBeDisabled();
  });

  it("导入后逐条反馈没进去的那几条以及原因", async () => {
    apiMocks.listCandidateJobs.mockResolvedValue([
      candidate({ id: 1, title: "新岗位" }),
      candidate({ id: 2, title: "已存在岗位", source_url: "https://example.com/2" }),
    ]);
    apiMocks.importCandidateJobs.mockResolvedValue({
      imported: 1,
      duplicate: 1,
      invalid: 0,
      missing: 0,
      results: [
        { candidate_id: 1, title: "新岗位", outcome: "imported", job_id: 11 },
        { candidate_id: 2, title: "已存在岗位", outcome: "duplicate", job_id: 12 },
      ],
    });
    renderPanel();
    await screen.findByText("新岗位");

    fireEvent.click(screen.getByRole("button", { name: "全选" }));
    fireEvent.click(screen.getByRole("button", { name: "加入投递队列" }));

    await waitFor(() =>
      expect(apiMocks.importCandidateJobs).toHaveBeenCalledWith([1, 2], { queueOnly: true }),
    );
    // 「已存在」那一条必须具名出现，而不是仅仅汇报"导入了 1 条"。
    expect(await screen.findByText(/有 1 个岗位没有新建/)).toBeInTheDocument();
    expect(screen.getByText(/已关联到已有那条/)).toBeInTheDocument();
    expect(screen.getAllByText("已存在岗位").length).toBeGreaterThan(0);
  });

  it("一条都没有时给出空态而不是一张空表", async () => {
    apiMocks.listCandidateJobs.mockResolvedValue([]);
    renderPanel();

    expect(await screen.findByText(/这次采集还没有待导入的岗位/)).toBeInTheDocument();
  });

  it("同一批次完成后按 refreshKey 重新读取结果", async () => {
    apiMocks.listCandidateJobs.mockResolvedValue([candidate()]);
    const view = renderPanel({ refreshKey: "running" });
    await screen.findByText("全栈工程师");
    expect(apiMocks.listCandidateJobs).toHaveBeenCalledTimes(1);

    view.rerender(
      <MemoryRouter>
        <AntdApp>
          <CollectResultPanel taskId={7} refreshKey="completed" />
        </AntdApp>
      </MemoryRouter>,
    );

    await waitFor(() => expect(apiMocks.listCandidateJobs).toHaveBeenCalledTimes(2));
  });

  it("切换采集批次时清空上一批的选择与去向", async () => {
    apiMocks.listCandidateJobs.mockImplementation(
      ({ collectTaskId }: { collectTaskId?: number }) => {
        const batchId = collectTaskId ?? 0;
        return Promise.resolve([
          candidate({
            id: batchId,
            collect_task_id: batchId,
            title: batchId === 7 ? "第一批岗位" : "第二批岗位",
          }),
        ]);
      },
    );
    const view = renderPanel({ taskId: 7 });
    await screen.findByText("第一批岗位");
    fireEvent.click(screen.getAllByRole("checkbox")[1]);
    expect(screen.getByRole("button", { name: /加入投递队列/ })).toBeEnabled();

    view.rerender(
      <MemoryRouter>
        <AntdApp>
          <CollectResultPanel taskId={8} />
        </AntdApp>
      </MemoryRouter>,
    );

    await screen.findByText("第二批岗位");
    expect(screen.getByRole("button", { name: /加入投递队列/ })).toBeDisabled();
  });

  it("没有批次时不渲染", () => {
    apiMocks.listCandidateJobs.mockResolvedValue([]);
    const { container } = renderPanel({ taskId: null });

    // 用类名判断而不是 toBeEmptyDOMElement：外层套了 <AntdApp>，容器里本来就有一个包装节点。
    expect(container.querySelector(".apply-collect-result")).toBeNull();
    expect(apiMocks.listCandidateJobs).not.toHaveBeenCalled();
  });
});
