// SPDX-License-Identifier: Apache-2.0
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApplyQueueItem, ApplyTask, ApplyTaskDetail, CollectConfigOut } from "../types";
import { t } from "../i18n";
import ApplyPage from "./ApplyPage";
import CollectPanel from "../features/apply/CollectPanel";

const apiMocks = vi.hoisted(() => ({
  getBrowserStatus: vi.fn(),
  startBrowser: vi.fn(),
  stopBrowser: vi.fn(),
  listQueue: vi.fn(),
  createApplyTask: vi.fn(),
  reorderQueue: vi.fn(),
  removeQueueItem: vi.fn(),
  updateQueueItem: vi.fn(),
  previewGreeting: vi.fn(),
  getCurrentTask: vi.fn(),
  getTaskDetail: vi.fn(),
  getCollectTaskDetail: vi.fn(),
  pauseTask: vi.fn(),
  resumeTask: vi.fn(),
  stopTask: vi.fn(),
  listRecords: vi.fn(),
  getApplyRecord: vi.fn(),
  retryRecord: vi.fn(),
  getApplyConfig: vi.fn(),
  updateApplyConfig: vi.fn(),
  getCollectConfig: vi.fn(),
  updateCollectConfig: vi.fn(),
  createCollectTask: vi.fn(),
  listSites: vi.fn(),
  getSiteHealth: vi.fn(),
  getCollectFilterOptions: vi.fn(),
}));

vi.mock("../api/apply", () => ({
  ...apiMocks,
  QueueConflictError: class QueueConflictError extends Error {},
}));

const BROWSER = {
  state: "stopped" as const,
  port: 9333,
  profile_dir: "",
  browser_path: "",
  browser_name: "",
  logged_in_hint: "",
};

const SITES = {
  current: "boss",
  sites: [
    {
      key: "boss",
      display_name: "BOSS直聘",
      host: "zhipin.com",
      entry_url: "https://www.zhipin.com/",
      supports_collect: true,
      supports_apply: true,
    },
  ],
};

const QUEUE_ITEM: ApplyQueueItem = {
  id: 1,
  job_id: 11,
  job_title: "后端开发",
  company: "A公司",
  resume_id: null,
  resume_title: "",
  greeting: "",
  sort_order: 0,
  status: "pending",
  admission: "allow",
  hard_gate: "met",
  requires_confirm: false,
  created_at: "2026-09-17T08:00:00",
  updated_at: "2026-09-17T08:00:00",
};

function runningTask(): ApplyTask {
  return {
    id: 7,
    kind: "apply",
    status: "running",
    total: 2,
    processed: 1,
    succeeded: 1,
    failed: 0,
    skipped: 0,
    current_step: "filling",
    stop_reason: "",
    config: {},
    message: "",
    started_at: "2026-09-17T08:00:00",
    finished_at: null,
    created_at: "2026-09-17T08:00:00",
  };
}

function detail(overrides: Partial<ApplyTaskDetail> = {}): ApplyTaskDetail {
  return { ...runningTask(), items: [], ...overrides };
}

const COLLECT_CONFIG: CollectConfigOut = {
  keywords: ["后端"],
  city: "北京",
  salary_min: 20,
  experience: "",
  education: "",
  job_type: "",
  filters: {},
  per_task_limit: 20,
  interval_seconds: 6,
  interval_jitter_seconds: 3,
  defaults: {
    keywords: [],
    city: "",
    salary_min: null,
    experience: "",
    education: "",
    filters: {},
    job_type: "",
    per_task_limit: 20,
    interval_seconds: 6,
    interval_jitter_seconds: 3,
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  apiMocks.getBrowserStatus.mockResolvedValue(BROWSER);
  apiMocks.listQueue.mockResolvedValue({ items: [], total: 0, truncated: false });
  apiMocks.getCurrentTask.mockResolvedValue(null);
  apiMocks.listRecords.mockResolvedValue({ items: [], total: 0 });
  apiMocks.getApplyConfig.mockResolvedValue({});
  apiMocks.getCollectConfig.mockResolvedValue(COLLECT_CONFIG);
  apiMocks.listSites.mockResolvedValue(SITES);
  // 站点健康度：本文件不测 degraded 标记，给一份"无告警"的空列表即可（当前站点会被判为 ok）。
  apiMocks.getSiteHealth.mockResolvedValue({ sites: [] });
  apiMocks.getCollectFilterOptions.mockResolvedValue({ groups: [] });
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("ApplyPage", () => {
  it("shows an empty-state hint when the queue is empty", async () => {
    render(
      <MemoryRouter>
        <AntdApp>
          <ApplyPage />
        </AntdApp>
      </MemoryRouter>,
    );

    expect(await screen.findByText(/队列还是空的/)).toBeInTheDocument();
    // 浏览器状态条与「开始投递」入口始终在同一屏，用户不用去别处找。
    expect(screen.getByText("投递专用浏览器")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /开始投递/ })).toBeDisabled();
  });

  it("marks entries that need per-item confirmation and shows blocked ones as not-to-apply", async () => {
    apiMocks.listQueue.mockResolvedValue({
      items: [
        { ...QUEUE_ITEM, admission: "needs_confirm", requires_confirm: true },
        { ...QUEUE_ITEM, id: 2, job_id: 12, job_title: "算法工程", admission: "block" },
        { ...QUEUE_ITEM, id: 3, job_id: 13, job_title: "未分析岗", admission: null },
      ],
      total: 3,
      truncated: false,
    });

    render(
      <MemoryRouter>
        <AntdApp>
          <ApplyPage />
        </AntdApp>
      </MemoryRouter>,
    );

    // 2026-11-13：「参考分 + 准入」合并成「匹配」列后，准入结论与「需逐条确认」
    // 落在**同一个** 12px 文本节点里（用「·」连接），所以这里断言完整那句；
    // 比原来的两条独立断言更强——同时钉住结论与逐条确认都还在。
    expect(await screen.findByText("需确认 · 需逐条确认")).toBeInTheDocument();
    expect(screen.getAllByText("不投").length).toBeGreaterThan(0);
    expect(screen.getByText("未分析")).toBeInTheDocument();
  });

  it("announces the current job site coming from the backend, not a hardcoded name", async () => {
    render(
      <MemoryRouter>
        <AntdApp>
          <ApplyPage />
        </AntdApp>
      </MemoryRouter>,
    );

    expect(await screen.findByText(/当前招聘网站/)).toBeInTheDocument();
    expect(screen.getByText("BOSS直聘")).toBeInTheDocument();
    expect(screen.getByText(/目前仅支持这一个招聘网站/)).toBeInTheDocument();
  });

  it("keeps pause/stop reachable and calls the stop endpoint", async () => {
    apiMocks.getCurrentTask.mockResolvedValue(runningTask());
    apiMocks.getTaskDetail.mockResolvedValue(detail());
    apiMocks.stopTask.mockResolvedValue({ ...runningTask(), status: "stopped" });
    apiMocks.getCollectTaskDetail.mockResolvedValue(detail());

    render(
      <MemoryRouter>
        <AntdApp>
          <ApplyPage />
        </AntdApp>
      </MemoryRouter>,
    );

    // 这条用例渲染的是整个投递台页面（五个面板 + 浏览器工具条），而 vitest 默认开满并行
    // worker，满载时首次渲染可能超过全局 5s 的 asyncUtilTimeout——单跑 4s、全量就超时。
    // 断言本身没问题，是预算太紧，所以这里给它一个明确的宽裕时间。
    const stop = await screen.findByRole("button", { name: /停止/ }, { timeout: 20_000 });
    expect(stop).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /暂停/ })).toBeEnabled();

    fireEvent.click(stop);

    await waitFor(() => expect(apiMocks.stopTask).toHaveBeenCalledWith(7));
  });

  it("returns to the console mid-collection and still shows the collect progress", async () => {
    // 用户开始采集后切走，再回到投递台——这条路径背后是后端 `/tasks/current`。
    // 它曾经写死只认投递批次，于是采集批次在界面上"不存在"：进度面板空着，暂停按钮也没有。
    apiMocks.getCurrentTask.mockResolvedValue({
      ...runningTask(),
      kind: "collect",
      total: 30,
      processed: 12,
      succeeded: 12,
    });
    apiMocks.getCollectTaskDetail.mockResolvedValue(
      detail({ kind: "collect", total: 30, processed: 12, succeeded: 12 }),
    );

    render(
      <MemoryRouter>
        <AntdApp>
          <ApplyPage />
        </AntdApp>
      </MemoryRouter>,
    );

    // 采集批次的状态卡现在在「自动采集」页签里（紧挨本次采集结果），先切过去。
    fireEvent.click(await screen.findByRole("tab", { name: "自动采集" }));

    expect(await screen.findByText("采集批次", {}, { timeout: 20_000 })).toBeInTheDocument();
    expect(screen.getByText(/已处理/)).toBeInTheDocument();
    // 采集跑到一半也必须能暂停——用户可能刚发现关键词写错了。
    expect(screen.getByRole("button", { name: /暂停/ })).toBeEnabled();
    expect(apiMocks.getCollectTaskDetail).toHaveBeenCalledWith(7);
  });

  it("pauses and resumes a running collect batch from the console", async () => {
    apiMocks.getCurrentTask.mockResolvedValue({ ...runningTask(), kind: "collect" });
    apiMocks.getCollectTaskDetail.mockResolvedValue(detail({ kind: "collect" }));
    apiMocks.pauseTask.mockResolvedValue({ ...runningTask(), kind: "collect", status: "paused" });

    render(
      <MemoryRouter>
        <AntdApp>
          <ApplyPage />
        </AntdApp>
      </MemoryRouter>,
    );

    // 暂停/停止按钮跟着批次状态卡一起住进了「自动采集」页签，先切过去。
    fireEvent.click(await screen.findByRole("tab", { name: "自动采集" }));
    fireEvent.click(await screen.findByRole("button", { name: /暂停/ }, { timeout: 20_000 }));

    await waitFor(() => expect(apiMocks.pauseTask).toHaveBeenCalledWith(7));
  });

  it("activates the tab from the ?tab= query, so in-page entrances can switch tabs", async () => {
    // 「去投递队列查看」这类入口走 navigate("/apply?tab=queue")：这条链路成立的前提是
    // 页签从 URL 读——tab 曾经只存在内存里，URL 参数无人解析，从采集结果点过去毫无反应。
    render(
      <MemoryRouter initialEntries={["/apply?tab=collect"]}>
        <AntdApp>
          <ApplyPage />
        </AntdApp>
      </MemoryRouter>,
    );

    expect(await screen.findByRole("tab", { name: "自动采集" })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    // 反向链路不被 URL 化破坏：点击页签仍能正常切换。
    fireEvent.click(screen.getByRole("tab", { name: "投递队列" }));
    expect(screen.getByRole("tab", { name: "投递队列" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "自动采集" })).toHaveAttribute("aria-selected", "false");
  });

  it("raises a prominent banner when the batch is circuit-breaker paused", async () => {
    apiMocks.getCurrentTask.mockResolvedValue({ ...runningTask(), status: "breaker_paused" });
    apiMocks.getTaskDetail.mockResolvedValue(
      detail({
        status: "breaker_paused",
        stop_reason: "breaker",
        message: "已因连续 3 次失败自动暂停，请查看记录并处理后点击「继续」",
      }),
    );

    render(
      <MemoryRouter>
        <AntdApp>
          <ApplyPage />
        </AntdApp>
      </MemoryRouter>,
    );

    // 熔断状态徽标用新文案（不再叫「熔断暂停」），与顶部提示条并存。
    expect(await screen.findByText("连续失败过多，已自动暂停")).toBeInTheDocument();
  });
});

describe("CollectPanel", () => {
  it("labels unmapped conditions as not-in-effect instead of silently dropping them", async () => {
    const collectTask = detail({
      kind: "collect",
      config: { unmapped_conditions: ["薪资", "学历"] },
    });

    render(
      <MemoryRouter>
        <AntdApp>
          <CollectPanel disabled={false} onStarted={vi.fn()} collectTask={collectTask} />
        </AntdApp>
      </MemoryRouter>,
    );

    // 断言范围限定在「未生效」提示条内：/薪资/ 在全页还会命中表单的「最低薪资（K）」标签，
    // 用 getByText 会命中多个元素；而且页面上现在还有一条「采集之后还有两步」的流程提示，
    // 同 role=alert，所以按**类名**定位这一条，而不是按 role。
    await screen.findByText("以下条件未生效");
    const banner = document.querySelector(".apply-collect-unmapped");
    expect(banner).toHaveTextContent("以下条件未生效");
    expect(banner).toHaveTextContent("薪资");
    expect(banner).toHaveTextContent("学历");
  });

  it("surfaces a load error instead of rendering a blank form", async () => {
    apiMocks.getCollectConfig.mockRejectedValue(new Error("加载采集条件失败"));

    render(
      <MemoryRouter>
        <AntdApp>
          <CollectPanel disabled={false} onStarted={vi.fn()} collectTask={null} />
        </AntdApp>
      </MemoryRouter>,
    );

    expect(await screen.findByText("加载采集条件失败")).toBeInTheDocument();
  });

  it("keeps site-sample saving off by default and only sends true when ticked", async () => {
    // 保存站点原文是"往磁盘写站点数据"的动作，默认必须关闭；勾了才把 true 传给后端。
    apiMocks.getCollectConfig.mockResolvedValue({ ...COLLECT_CONFIG, keywords: ["后端"] });
    apiMocks.updateCollectConfig.mockResolvedValue({ ...COLLECT_CONFIG, keywords: ["后端"] });
    apiMocks.createCollectTask.mockResolvedValue(detail({ kind: "collect" }));

    render(
      <MemoryRouter>
        <AntdApp>
          <CollectPanel disabled={false} onStarted={vi.fn()} collectTask={null} />
        </AntdApp>
      </MemoryRouter>,
    );

    // 节奏区默认折叠：先「调整」展开，才看得到保存站点原文的勾选框与说明。
    fireEvent.click(await screen.findByRole("button", { name: t("applyCollect.rhythm.adjust") }));

    // 说明文案必须存在：用户得知道"存什么、存哪、会不会外传"。
    expect(await screen.findByText(/只存到本机 backend\/data\/captures\//)).toBeInTheDocument();
    // 等表单填上关键词，否则点「开始采集」会因为"没填关键词或城市"直接返回、根本不发请求。
    await screen.findByText("后端");

    // aria-label 是给这里定位用的：antd 会给两字中文按钮自动插空格，用中文文本当查询条件会找不到。
    const box = screen.getByLabelText(
      "保存本次抓到的站点原文（用于排查解析问题）",
    ) as HTMLInputElement;
    expect(box.checked).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: /开始采集/ }));
    await waitFor(() => expect(apiMocks.createCollectTask).toHaveBeenCalledWith(false));

    apiMocks.createCollectTask.mockClear();
    fireEvent.click(box);
    fireEvent.click(screen.getByRole("button", { name: /开始采集/ }));
    await waitFor(() => expect(apiMocks.createCollectTask).toHaveBeenCalledWith(true));
  });
});
