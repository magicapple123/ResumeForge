// SPDX-License-Identifier: Apache-2.0
/**
 * ResumeSuggestionsModal：打开 ≠ 开始生成（先看说明卡）、关窗不 abort、重新生成需确认、
 * resetKey 变化清空旧建议，以及采纳建议的修订链路。
 *
 * 生成状态住在模块级 `suggestionScanStore` 里：同一个文件里的用例会共用那份单例，
 * 所以每个用例前后都要 `resetSuggestionScan()`，否则上一条的 done 结果会让弹窗直接进入结果态。
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { App as AntdApp } from "antd";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ResumeSuggestionsModal from "./ResumeSuggestionsModal";
import { generateResumeSuggestions, reviseResume } from "../../../api/resumes";
import { getSuggestionScanState, resetSuggestionScan } from "../suggestionScanStore";
import type { ResumeDetail, ResumeSuggestions } from "../../../types";

vi.mock("../../../api/resumes", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  generateResumeSuggestions: vi.fn(),
  reviseResume: vi.fn(),
}));

/**
 * 任务地基的替身（见 `src/test/aiTaskEntryBridge.ts`）：弹窗验的是界面语义，
 * 轮询与通知出口由 `utils/backgroundTasks*.test.ts` 负责。
 *
 * 建议**不入库**，所以结果随 `result_ref` 回到 store —— 桥这里把老 API 的返回值
 * 摊成那份负载。
 */
vi.mock("../../../utils/aiTaskEntry", async () => {
  const { createAiTaskEntryBridge } = await import("../../../test/aiTaskEntryBridge");
  return createAiTaskEntryBridge({
    run: async (payload, signal) => {
      const resumeId = Number(payload.resume_id);
      const data = await generateResumeSuggestions(resumeId, signal);
      return { resume_id: resumeId, ...data };
    },
  });
});

const mockedGenerate = vi.mocked(generateResumeSuggestions);
const mockedRevise = vi.mocked(reviseResume);

function suggestionsPayload(): ResumeSuggestions {
  return {
    job_id: 3,
    job_title: "前端工程师",
    company: "示例公司",
    suggestions: [
      {
        priority: "high",
        section: "项目经历",
        issue: "缺少量化结果",
        suggestion: "在项目经历里补充可核对的数字",
        evidence: ["JD 要求具备数据驱动经验"],
      },
    ],
  };
}

/** 第二次生成的结果：用来证明「重新生成」真的换了内容，而不是复用旧数据。 */
function regeneratedPayload(): ResumeSuggestions {
  return {
    job_id: 3,
    job_title: "前端工程师",
    company: "示例公司",
    suggestions: [
      {
        priority: "medium",
        section: "技能",
        issue: "技术栈覆盖不足",
        suggestion: "把 JD 里要求但确实掌握的框架补进技能区",
        evidence: [],
      },
    ],
  };
}

function detail(): ResumeDetail {
  return {
    id: 9,
    title: "示例简历",
    job_id: 3,
    job_title: "前端工程师",
    company: "示例公司",
    source: "ai",
    favorite: false,
    model: "",
    enhancement_enabled: false,
    enhancement_level: "balanced",
    note: "",
    template: "classic",
    format_name: "",
    format_config: {},
    page_limit: 1,
    font_scale: "standard",
    created_at: "2026-10-01T10:00:00",
    content: {} as never,
    warnings: [],
    parse_error: "",
    rationale: "",
    parent_revision_id: null,
    coverage_notes: [],
  };
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

interface Overrides {
  open?: boolean;
  recordId?: number | null;
  resetKey?: number;
  onClose?: () => void;
  onApplied?: (next: ResumeDetail) => Promise<void> | void;
}

/** 渲染弹窗，并给出一个「换 props 重渲染」的入口（关窗/改 resetKey 都靠它）。 */
function renderModal(overrides: Overrides = {}) {
  const props = { open: true, recordId: 9, onClose: vi.fn(), ...overrides };
  const view = render(
    <AntdApp>
      <ResumeSuggestionsModal {...props} />
    </AntdApp>,
  );
  const rerenderWith = (next: Overrides = {}) =>
    view.rerender(
      <AntdApp>
        <ResumeSuggestionsModal {...props} {...next} />
      </AntdApp>,
    );
  return { ...view, rerenderWith, props };
}

/** 点「开始生成」：说明卡 → scanning。 */
async function startGeneration(): Promise<void> {
  fireEvent.click(await screen.findByRole("button", { name: /开始生成/ }));
  await waitFor(() => expect(mockedGenerate).toHaveBeenCalled());
}

beforeEach(() => {
  resetSuggestionScan();
  mockedGenerate.mockReset();
  mockedRevise.mockReset();
});

afterEach(() => {
  cleanup();
  resetSuggestionScan();
  document.body.innerHTML = "";
});

describe("ResumeSuggestionsModal", () => {
  it("打开只显示说明卡，点「开始生成」才调用模型", async () => {
    const pending = deferred<ResumeSuggestions>();
    mockedGenerate.mockReturnValue(pending.promise);
    renderModal();

    expect(await screen.findByText(/会读取这份简历/)).toBeInTheDocument();
    // 标题去重：弹窗头部的「岗位优化建议」只出现一次，说明区不再重复第二个标题。
    // textContent 核对，不走 ByText 中文断言（棘轮口径见 i18n/cjkScan）。
    expect(screen.getByRole("dialog").textContent?.match(/岗位优化建议/g)).toHaveLength(1);
    // 打开即调模型是上一版的行为，正是这一版要修掉的：说明卡阶段一次请求都不能发。
    expect(mockedGenerate).not.toHaveBeenCalled();

    await startGeneration();
    expect(mockedGenerate).toHaveBeenCalledTimes(1);
    expect(mockedGenerate.mock.calls[0][0]).toBe(9);

    await act(async () => {
      pending.resolve(suggestionsPayload());
      await pending.promise;
    });

    expect(await screen.findByText("缺少量化结果")).toBeInTheDocument();
    expect(getSuggestionScanState(9).status).toBe("done");
  });

  it("说明卡上的「取消」直接关窗（不发起生成）", async () => {
    const onClose = vi.fn();
    renderModal({ onClose });

    fireEvent.click(await screen.findByRole("button", { name: /取\s*消/ }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockedGenerate).not.toHaveBeenCalled();
  });

  it("生成中显示已用时与「可以关闭」，点「取消生成」回到说明卡", async () => {
    const pending = deferred<ResumeSuggestions>();
    mockedGenerate.mockReturnValue(pending.promise);
    renderModal();

    await startGeneration();

    expect(await screen.findByText(/正在生成建议/)).toBeInTheDocument();
    expect(screen.getByText("可以关闭此窗口，生成会继续")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /取消生成/ }));

    // 取消 = 真 abort，状态退回 idle（不是 error），界面回到说明卡。
    expect(await screen.findByText(/会读取这份简历/)).toBeInTheDocument();
    expect(getSuggestionScanState(9).status).toBe("idle");
    expect(screen.queryByText(/正在生成建议/)).toBeNull();
  });

  it("生成期间关窗不 abort 请求，重新打开直接看到结果且不重复请求", async () => {
    const pending = deferred<ResumeSuggestions>();
    mockedGenerate.mockReturnValue(pending.promise);
    const { rerenderWith } = renderModal();

    await startGeneration();
    await screen.findByText("可以关闭此窗口，生成会继续");
    const signal = mockedGenerate.mock.calls[0][1];
    expect(signal).toBeDefined();

    rerenderWith({ open: false });
    // 关窗只是卸载界面，RequestSignal 必须还活着：否则"后台继续"是假的。
    expect(signal?.aborted).toBe(false);

    await act(async () => {
      pending.resolve(suggestionsPayload());
      await pending.promise;
    });
    await waitFor(() => expect(getSuggestionScanState(9).status).toBe("done"));

    rerenderWith({ open: true });

    expect(await screen.findByText("缺少量化结果")).toBeInTheDocument();
    expect(mockedGenerate).toHaveBeenCalledTimes(1);
  });

  it("「重新生成建议」先弹确认，确认后才发起第二次调用", async () => {
    mockedGenerate
      .mockResolvedValueOnce(suggestionsPayload())
      .mockResolvedValueOnce(regeneratedPayload());
    renderModal();

    await startGeneration();
    expect(await screen.findByText("缺少量化结果")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /重新生成建议/ }));

    // 覆盖类动作走就地 Popconfirm（不是第二层弹窗）：先出现后果说明，再点确认。
    expect(await screen.findByText("重新生成会覆盖当前建议")).toBeInTheDocument();
    expect(mockedGenerate).toHaveBeenCalledTimes(1);

    const popover = document.querySelector(".ant-popover") as HTMLElement;
    fireEvent.click(within(popover).getByRole("button", { name: /重\s*新\s*生\s*成/ }));

    await waitFor(() => expect(mockedGenerate).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("技术栈覆盖不足")).toBeInTheDocument();
    expect(screen.queryByText("缺少量化结果")).toBeNull();
  });

  it("resetKey 变化后清空 store，重新打开回到说明卡且不显示旧建议", async () => {
    mockedGenerate.mockResolvedValue(suggestionsPayload());
    const { rerenderWith } = renderModal({ resetKey: 0 });

    await startGeneration();
    expect(await screen.findByText("缺少量化结果")).toBeInTheDocument();
    expect(getSuggestionScanState(9).status).toBe("done");

    rerenderWith({ resetKey: 1 });

    await waitFor(() => expect(getSuggestionScanState(9).status).toBe("idle"));
    expect(await screen.findByText(/会读取这份简历/)).toBeInTheDocument();
    // 旧建议对应的是旧正文，不能留着让人对着它点「采纳」。
    expect(screen.queryByText("缺少量化结果")).toBeNull();
  });

  it("采纳建议：按建议拼出修订指令并刷新简历", async () => {
    mockedGenerate.mockResolvedValue(suggestionsPayload());
    mockedRevise.mockResolvedValue(detail());
    const onApplied = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();
    renderModal({ onApplied, onClose });

    await startGeneration();
    await screen.findByText("缺少量化结果");
    fireEvent.click(screen.getByRole("button", { name: /采纳并修改/ }));

    await waitFor(() => {
      expect(mockedRevise).toHaveBeenCalledTimes(1);
    });
    const [recordId, instructions] = mockedRevise.mock.calls[0];
    expect(recordId).toBe(9);
    expect(instructions).toContain("项目经历");
    expect(instructions).toContain("缺少量化结果");
    expect(instructions).toContain("在项目经历里补充可核对的数字");

    await waitFor(() => {
      expect(onApplied).toHaveBeenCalledTimes(1);
    });
    expect(onClose).toHaveBeenCalled();
  });

  it("超出当前模型上限：采纳按钮禁用，红条标出字数与占用最多的栏目", async () => {
    mockedGenerate.mockResolvedValue({
      ...suggestionsPayload(),
      chars: 15_200,
      limit: 12_000,
      can_adopt: false,
      top_section: "skills",
    });
    renderModal();

    await startGeneration();
    // 等结果列表出现：用采纳按钮定位，不重复断言中文 fixture 文案。
    await screen.findByRole("button", { name: /采纳并修改/ });

    const adopt = screen.getByRole("button", { name: /采纳并修改/ });
    expect(adopt).toBeDisabled();

    // i18n-ok: 断言 #20 超限红条的标题文案（语言包 resumeSuggestions.budget.overLimitTitle）
    expect(await screen.findByText("简历超出当前模型的建议采纳上限")).toBeInTheDocument();
    const overLimitAlert = screen.getByRole("alert");
    expect(overLimitAlert).toHaveTextContent("15200");
    expect(overLimitAlert).toHaveTextContent("12000");
    // i18n-ok: 断言 #20 红条里映射出的栏目名（skills → editor.section.skills 的界面文案）
    expect(overLimitAlert).toHaveTextContent("专业技能");

    fireEvent.click(adopt);
    expect(mockedRevise).not.toHaveBeenCalled();
  });

  it("采纳失败保持弹窗打开并就地报错", async () => {
    mockedGenerate.mockResolvedValue(suggestionsPayload());
    mockedRevise.mockRejectedValue(new Error("修订简历失败"));
    const onClose = vi.fn();
    renderModal({ onClose, onApplied: vi.fn() });

    await startGeneration();
    await screen.findByText("缺少量化结果");
    fireEvent.click(screen.getByRole("button", { name: /采纳并修改/ }));

    expect(await screen.findByText(/修订简历失败/)).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    // 采纳失败不该把整份建议列表换掉：清单还在，用户可以换一条或稍后重试。
    expect(screen.getByText("缺少量化结果")).toBeInTheDocument();
  });

  /**
   * 叠层回归：重新生成的覆盖确认走**就地 Popconfirm**（Popover 形态），不许退回到
   * `modal.confirm`（那会是第二层弹窗容器）。断言只看容器层数，不依赖任何界面文案；
   * 触发器按图标（`ReloadOutlined`）定位。
   */
  it("重新生成的覆盖确认不叠第二层弹窗容器", async () => {
    mockedGenerate
      .mockResolvedValueOnce(suggestionsPayload())
      .mockResolvedValueOnce(regeneratedPayload());
    renderModal();

    await startGeneration();
    // 不按文案等结果：重新生成那颗按钮（ReloadOutlined）出现即说明已进入结果态。
    await waitFor(() => expect(document.querySelector(".anticon-reload")).not.toBeNull());

    const trigger = document.querySelector(".anticon-reload")?.closest("button");
    expect(trigger).not.toBeNull();
    fireEvent.click(trigger!);

    // 确认浮层出现，但容器层级不变：popover 不是 dialog。
    await waitFor(() => expect(document.querySelector(".ant-popover")).not.toBeNull());
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);

    fireEvent.click(document.querySelector<HTMLButtonElement>(".ant-popover .ant-btn-primary")!);

    await waitFor(() => expect(mockedGenerate).toHaveBeenCalledTimes(2));
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);
  });
});
