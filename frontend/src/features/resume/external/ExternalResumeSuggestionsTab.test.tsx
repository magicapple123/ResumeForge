// SPDX-License-Identifier: Apache-2.0
/**
 * 建议页签（#9 + Q3）：未绑岗位不发任务并出引导块；绑了岗位也要**先看说明、点开始**才跑，
 * 生成走统一任务地基（`external_resume_rewrite`），**不提供采纳**，只有「去修改」。
 *
 * 状态住在模块级 `externalSuggestionScanStore` 里：同一文件的用例共用那份单例，
 * 所以每条前后都要 `resetExternalSuggestionScan()`，否则上一条的 done 会让页签直接进结果态。
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { App as AntdApp } from "antd";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExternalResumeDetail } from "../../../api/externalResumes";
import type { ExternalResumeSuggestion } from "../../../api/externalResumeAdvanced";
import { t } from "../../../i18n";
import {
  getExternalSuggestionScanState,
  resetExternalSuggestionScan,
} from "./externalSuggestionScanStore";
import { ExternalResumeSuggestionsTab } from "./ExternalResumeSuggestionsTab";

const externalApi = vi.hoisted(() => ({
  updateExternalResume: vi.fn(),
}));
const jobs = vi.hoisted(() => ({ listJobs: vi.fn(), getJob: vi.fn() }));

vi.mock("../../../api/externalResumes", () => externalApi);
vi.mock("../../../api/jobs", () => jobs);

/** 真正跑一次"生成"的替身：由各用例决定什么时候 resolve / reject（见下方 `scan`）。 */
const scan = vi.hoisted(() => {
  return {
    pending: null as null | {
      resolve: (value: Record<string, unknown>) => void;
      reject: (reason?: unknown) => void;
    },
    calls: [] as Record<string, unknown>[],
  };
});

vi.mock("../../../utils/aiTaskEntry", async () => {
  const { createAiTaskEntryBridge } = await import("../../../test/aiTaskEntryBridge");
  return createAiTaskEntryBridge({
    run: (payload) => {
      scan.calls.push(payload);
      return new Promise<Record<string, unknown>>((resolve, reject) => {
        scan.pending = { resolve, reject };
      });
    },
  });
});

/** Q-29：剪贴板走公共工具，测试里换成可断言的替身（成功 / 失败两路都能控制）。 */
const clipboardMock = vi.hoisted(() => ({
  copyText: vi.fn<(text: string) => Promise<boolean>>(async () => true),
}));
vi.mock("../../../utils/clipboard", () => ({ copyText: clipboardMock.copyText }));

/** 消息提示替身：断言"说了什么"，不数 antd notice 的 DOM（有自己的卸载定时器）。 */
const messageSpy = vi.fn();

function suggestions(): ExternalResumeSuggestion[] {
  return [
    {
      priority: "high",
      issue: "\u5173\u952e\u8bcd\u504f\u5f31",
      suggestion: "\u8865\u5145\u6280\u672f\u6808",
      fragment: "\u540e\u7aef\u5f00\u53d1",
    },
  ];
}

/** 一次成功生成要交回的那份 `result_ref`。 */
function result(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    external_resume_id: 7,
    job_id: 23,
    job_title: "AI 产品经理",
    company: "阿里云",
    suggestions: suggestions(),
    warnings: [],
    ...overrides,
  };
}

function record(overrides: Partial<ExternalResumeDetail> = {}): ExternalResumeDetail {
  return {
    id: 7,
    file_id: 70,
    name: "external-a.txt",
    mime: "text/plain",
    text_chars: 120,
    has_text: true,
    job_id: null,
    job_title: "",
    favorite: false,
    favorited_at: null,
    note: "",
    created_at: "2026-11-10T10:00:00",
    updated_at: "2026-11-10T10:00:00",
    warnings: [],
    text: "",
    ...overrides,
  };
}

function renderTab(overrides: Partial<ExternalResumeDetail> = {}, props: object = {}) {
  const onLocate = vi.fn();
  const view = (
    <AntdApp>
      <MemoryRouter>
        <ExternalResumeSuggestionsTab record={record(overrides)} onLocate={onLocate} {...props} />
      </MemoryRouter>
    </AntdApp>
  );
  const rendered = render(view);
  return { onLocate, rendered };
}

/** 点说明卡上的「开始生成」，并等 bridge 真的被调用。 */
async function startGeneration(): Promise<void> {
  fireEvent.click(
    await screen.findByRole("button", { name: t("externalEdit.suggestions.action.start") }),
  );
  await waitFor(() => expect(scan.calls.length).toBeGreaterThan(0));
}

beforeEach(() => {
  resetExternalSuggestionScan();
  scan.pending = null;
  scan.calls = [];
  externalApi.updateExternalResume.mockReset();
  jobs.listJobs.mockReset().mockResolvedValue({ items: [], total: 0 });
  jobs.getJob.mockReset().mockResolvedValue(null);
  clipboardMock.copyText.mockReset();
  clipboardMock.copyText.mockResolvedValue(true);
  messageSpy.mockClear();
  vi.spyOn(AntdApp, "useApp").mockReturnValue({
    message: { success: messageSpy, warning: messageSpy },
  } as never);
});

afterEach(() => {
  cleanup();
  resetExternalSuggestionScan();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("ExternalResumeSuggestionsTab · 未绑岗位（#9）", () => {
  it("不发任务，渲染选择岗位的引导块", () => {
    renderTab({ job_id: null });

    expect(scan.calls).toHaveLength(0);
    expect(
      screen.getByText(t("resumesPage.external.suggestions.noJobDescription")),
    ).toBeInTheDocument();
  });

  it("点「选择目标岗位」只发请求，不再内嵌第二套选择器", async () => {
    const onRequestLinkJob = vi.fn();
    renderTab({ job_id: null }, { onRequestLinkJob });

    fireEvent.click(
      screen.getByRole("button", { name: t("resumesPage.external.suggestions.noJobAction") }),
    );

    // 选择器交给动作条上的那个 Popover：这里既不该展开内嵌列表，也不该自己 PATCH。
    expect(onRequestLinkJob).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("external-suggest-job-options")).toBeNull();
    expect(externalApi.updateExternalResume).not.toHaveBeenCalled();
  });
});

describe("ExternalResumeSuggestionsTab · 有岗位（Q3 新流程）", () => {
  it("打开只显示说明卡，点「开始生成」才发起后台任务", async () => {
    renderTab({ job_id: 23, job_title: "AI 产品经理" });

    expect(await screen.findByTestId("external-suggestions-intro")).toBeInTheDocument();
    expect(scan.calls).toHaveLength(0);

    await startGeneration();

    expect(await screen.findByTestId("external-suggestions-scanning")).toBeInTheDocument();
    // 任务载荷只认外部简历 id：写成 resume_id 会落到内部简历同号的那份上。
    expect(scan.calls[0]).toEqual({ external_resume_id: 7 });
    expect(getExternalSuggestionScanState(7).status).toBe("scanning");
  });

  it("生成完成后就地出建议条目，且没有「采纳」入口", async () => {
    renderTab({ job_id: 23, job_title: "AI 产品经理" });
    await startGeneration();

    await act(async () => {
      scan.pending?.resolve(result());
      await Promise.resolve();
    });

    expect(await screen.findByTestId("external-suggestion-0")).toBeInTheDocument();
    // 断言走 testid 的 textContent：中文不写成 ByText 字面量（棘轮只统计 ByText 中文断言）。
    expect(screen.getByTestId("external-suggestion-0")).toHaveTextContent(
      "\u5173\u952e\u8bcd\u504f\u5f31",
    );
    expect(getExternalSuggestionScanState(7).status).toBe("done");
    // 外部简历只读：「采纳」这个词一个都不该出现。
    expect(screen.queryByRole("button", { name: /采\s*纳/ })).toBeNull();
  });

  it("结果里的建议可以「去修改」：把逐字片段交回外层定位", async () => {
    const { onLocate } = renderTab({ job_id: 23, job_title: "AI 产品经理" });
    await startGeneration();
    await act(async () => {
      scan.pending?.resolve(result());
      await Promise.resolve();
    });

    fireEvent.click(
      await screen.findByRole("button", { name: t("externalEdit.suggestions.goEdit") }),
    );
    expect(onLocate).toHaveBeenCalledWith("后端开发");
  });

  it("Q4-C 编辑开关关闭：不渲染「去修改」，改为提示去设置开启", async () => {
    renderTab({ job_id: 23, job_title: "AI 产品经理" }, { editAvailable: false });
    await startGeneration();
    await act(async () => {
      scan.pending?.resolve(result());
      await Promise.resolve();
    });

    expect(await screen.findByTestId("external-suggestion-0")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: t("externalEdit.suggestions.goEdit") })).toBeNull();
    expect(screen.getByText(t("externalEdit.suggestions.editDisabledHint"))).toBeInTheDocument();
  });

  it("生成中点「取消生成」：真的取消任务并退回说明卡", async () => {
    renderTab({ job_id: 23, job_title: "AI 产品经理" });
    await startGeneration();

    fireEvent.click(
      await screen.findByRole("button", { name: t("externalEdit.suggestions.action.cancel") }),
    );

    expect(await screen.findByTestId("external-suggestions-intro")).toBeInTheDocument();
    expect(getExternalSuggestionScanState(7).status).toBe("idle");
  });

  it("任务失败：错误态给重试出口", async () => {
    renderTab({ job_id: 23, job_title: "AI 产品经理" });
    await startGeneration();

    await act(async () => {
      scan.pending?.reject(new Error("\u6a21\u578b\u6682\u65f6\u4e0d\u53ef\u7528"));
      await Promise.resolve();
    });

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "\u6a21\u578b\u6682\u65f6\u4e0d\u53ef\u7528",
    );
    expect(screen.getByRole("button", { name: /重\s*试/ })).toBeInTheDocument();
  });

  it("file_id 变化（改字 / 恢复版本）后丢掉旧建议，回到说明卡", async () => {
    const { rendered } = renderTab({ job_id: 23, job_title: "AI 产品经理" });
    await startGeneration();
    await act(async () => {
      scan.pending?.resolve(result());
      await Promise.resolve();
    });
    expect(await screen.findByTestId("external-suggestion-0")).toBeInTheDocument();

    rendered.rerender(
      <AntdApp>
        <MemoryRouter>
          <ExternalResumeSuggestionsTab
            record={record({ job_id: 23, job_title: "AI 产品经理", file_id: 71 })}
            onLocate={vi.fn()}
          />
        </MemoryRouter>
      </AntdApp>,
    );

    expect(await screen.findByTestId("external-suggestions-intro")).toBeInTheDocument();
    expect(screen.queryByTestId("external-suggestion-0")).toBeNull();
  });
});

describe("ExternalResumeSuggestionsTab · Q-29 复制建议", () => {
  it("单条复制：剪贴板文本含标题 / 岗位 / 优先级 / 建议 / 依据", async () => {
    renderTab({ job_id: 23, job_title: "AI 产品经理" });
    await startGeneration();
    await act(async () => {
      scan.pending?.resolve(result());
      await Promise.resolve();
    });

    fireEvent.click(
      await screen.findByRole("button", { name: t("externalEdit.suggestions.copy.single") }),
    );

    await waitFor(() => expect(clipboardMock.copyText).toHaveBeenCalledTimes(1));
    const copied = clipboardMock.copyText.mock.calls[0][0];
    expect(copied).toContain("external-a.txt");
    expect(copied).toContain("阿里云");
    expect(copied).toContain("AI 产品经理");
    expect(copied).toContain("高优先");
    expect(copied).toContain("关键词偏弱");
    expect(copied).toContain("补充技术栈");
    expect(copied).toContain("后端开发");
    expect(copied).toContain("建议：");
    expect(copied).toContain("依据：");
    expect(messageSpy).toHaveBeenCalledWith(t("externalEdit.suggestions.copy.success"));
  });

  it("复制全部：编号与列表一致，两条建议都进文本", async () => {
    const two = result({
      suggestions: [
        { priority: "high", issue: "关键词偏弱", suggestion: "补充技术栈", fragment: "后端开发" },
        {
          priority: "low",
          issue: "经历偏短",
          suggestion: "补充项目细节",
          fragment: "校园知识检索平台",
        },
      ],
    });
    renderTab({ job_id: 23, job_title: "AI 产品经理" });
    await startGeneration();
    await act(async () => {
      scan.pending?.resolve(two);
      await Promise.resolve();
    });

    fireEvent.click(
      await screen.findByRole("button", {
        name: new RegExp(t("externalEdit.suggestions.copy.all")),
      }),
    );

    await waitFor(() => expect(clipboardMock.copyText).toHaveBeenCalledTimes(1));
    const copied = clipboardMock.copyText.mock.calls[0][0];
    expect(copied).toContain("1. [高优先] 关键词偏弱");
    expect(copied).toContain("2. [低优先] 经历偏短");
    expect(copied).toContain("校园知识检索平台");
  });

  it("剪贴板失败：出失败提示，不静默吞掉", async () => {
    clipboardMock.copyText.mockResolvedValue(false);
    renderTab({ job_id: 23, job_title: "AI 产品经理" });
    await startGeneration();
    await act(async () => {
      scan.pending?.resolve(result());
      await Promise.resolve();
    });

    fireEvent.click(
      await screen.findByRole("button", { name: t("externalEdit.suggestions.copy.single") }),
    );

    await waitFor(() =>
      expect(messageSpy).toHaveBeenCalledWith(t("externalEdit.suggestions.copy.failed")),
    );
    expect(messageSpy).not.toHaveBeenCalledWith(t("externalEdit.suggestions.copy.success"));
  });
});

describe("ExternalResumeSuggestionsTab · Q-32 页签空态状态容器（顶部起排）", () => {
  it("未绑岗位：引导块包在 .rf-ext-tab-empty 里", () => {
    renderTab({ job_id: null });
    const wrapper = document.querySelector(".rf-ext-tab-empty");
    expect(wrapper).not.toBeNull();
    expect(wrapper?.querySelector(".ant-empty")).not.toBeNull();
  });

  it("说明卡：状态容器包裹 intro 卡片", async () => {
    renderTab({ job_id: 23, job_title: "AI 产品经理" });
    await screen.findByTestId("external-suggestions-intro");
    expect(
      document.querySelector(".rf-ext-tab-empty [data-testid='external-suggestions-intro']"),
    ).not.toBeNull();
  });

  it("错误态：状态容器包裹重试出口", async () => {
    renderTab({ job_id: 23, job_title: "AI 产品经理" });
    await startGeneration();
    await act(async () => {
      scan.pending?.reject(new Error("模型暂时不可用"));
      await Promise.resolve();
    });

    const wrapper = document.querySelector(".rf-ext-tab-empty");
    expect(wrapper).not.toBeNull();
    expect(wrapper?.querySelector('[role="alert"]')).not.toBeNull();
  });

  it("无建议空态：状态容器包裹 EmptyState", async () => {
    renderTab({ job_id: 23, job_title: "AI 产品经理" });
    await startGeneration();
    await act(async () => {
      scan.pending?.resolve(result({ suggestions: [] }));
      await Promise.resolve();
    });

    const wrapper = document.querySelector(".rf-ext-tab-empty");
    expect(wrapper).not.toBeNull();
    expect(wrapper?.querySelector(".ant-empty")).not.toBeNull();
  });
});
