// SPDX-License-Identifier: Apache-2.0
/**
 * Q-10 · #20：识别改成服务端任务之后的四条硬要求。
 *
 * 这四条此前无法表达（请求-响应一体）：任务类型与输入必须对得上、切页回来草稿还在、
 * 覆盖已填内容要先问、停止要真的调任务取消。界面契约的其余部分（逐字段落位、提示条、
 * 多份面板）仍由 `JobFormModal.test.tsx` 覆盖。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import type { JobMultiParseResult, ParsedJobDraft } from "../../types";
import JobFormModal from "./JobFormModal";
import { applyJdParseResult, clearJdParseInput, readJdParseInput } from "./jdParseStore";

const apiMocks = vi.hoisted(() => ({
  createJob: vi.fn(),
  updateJob: vi.fn(),
}));

vi.mock("../../api/jobs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../api/jobs")>()),
  ...apiMocks,
}));

const taskMocks = vi.hoisted(() => ({
  startAiTask: vi.fn(),
  attachAiTaskUi: vi.fn(() => () => {}),
  cancelAiTaskEntry: vi.fn(),
}));

vi.mock("../../utils/aiTaskEntry", () => taskMocks);

const DRAFT: ParsedJobDraft = {
  title: "门店店长",
  company: "示例超市",
  location: "成都市武侯区",
  salary: "",
  job_type: "社招",
  description: "负责门店经营",
  requirements: "三年零售经验",
  additional_info: "",
  source_url: "",
  posted_at: "",
  status: "开放中",
  warnings: [],
  parse_engine: "ai",
  recognized_text: "",
  origin_source: "",
};

/** antd 会给两个汉字的按钮文案中间插一个空格（「保 存」）；断言按空白容忍。 */
function labelPattern(label: string): RegExp {
  return new RegExp(Array.from(label).join("\\s*"));
}

/** 任务几乎立刻完成：结果经 sink 派发（等价于轮询层拿到 succeeded 的那一次）。 */
function mockParse(
  result: { items: unknown[] } & Omit<Partial<JobMultiParseResult>, "items">,
) {
  const items = result.items as ParsedJobDraft[];
  const data: JobMultiParseResult = {
    items,
    parse_engine: result.parse_engine ?? items[0]?.parse_engine ?? "local",
    warnings: result.warnings ?? [],
  };
  taskMocks.startAiTask.mockImplementation(async () => {
    queueMicrotask(() => applyJdParseResult(1, data as unknown as Record<string, unknown>));
    return { id: 1, key: "jd_parse#1" };
  });
}

function renderModal() {
  render(
    <AntdApp>
      <JobFormModal open initial={null} onClose={vi.fn()} onSaved={vi.fn()} />
    </AntdApp>,
  );
}

beforeEach(() => {
  apiMocks.createJob.mockReset();
  taskMocks.startAiTask.mockReset();
  taskMocks.cancelAiTaskEntry.mockReset();
  clearJdParseInput();
});

afterEach(cleanup);

describe("JobFormModal 识别任务化（#20）", () => {
  it("发起的是服务端任务：kind=jd_parse，输入原样进 payload", async () => {
    mockParse({ items: [DRAFT] });
    renderModal();
    fireEvent.change(screen.getByLabelText("完整招聘信息"), { target: { value: "门店店长" } });
    fireEvent.click(screen.getByRole("button", { name: /识别并填充/ }));

    await waitFor(() => expect(taskMocks.startAiTask).toHaveBeenCalledOnce());
    const input = taskMocks.startAiTask.mock.calls[0][0] as {
      kind: string;
      payload: Record<string, unknown>;
      label: string;
    };
    expect(input.kind).toBe("jd_parse");
    expect(input.payload.mode).toBe("multi");
    expect(input.payload.text).toBe("门店店长");
    expect(input.payload.images).toEqual([]);
    expect(input.payload.documents).toEqual([]);
    // 人话标签走任务条，不能是空串
    expect(input.label).toBe(t("jobForm.parse.taskLabel"));
  });

  it("已有手填内容时先在内联确认条里问再覆盖", async () => {
    mockParse({ items: [DRAFT] });
    renderModal();
    fireEvent.change(screen.getByLabelText("岗位名称"), { target: { value: "我手填的岗位" } });
    fireEvent.change(screen.getByLabelText("完整招聘信息"), { target: { value: "门店店长" } });
    fireEvent.click(screen.getByRole("button", { name: /识别并填充/ }));

    // 确认条在表单上方（弹层内联，不再是叠在弹窗上的第二层弹窗）；表单此刻一个字都不该被改
    const notice = await (async () => {
      const body = await screen.findByText(t("jobForm.parse.replace.body"));
      const node = body.closest(".job-form-incoming");
      if (!(node instanceof HTMLElement)) throw new Error("inline confirm bar not found");
      return node;
    })();
    expect(notice).toHaveTextContent(t("jobForm.parse.replace.title"));
    expect(screen.getByLabelText("岗位名称")).toHaveValue("我手填的岗位");

    // antd 会给两个汉字的按钮文案插一个空格（「覆 盖」）：按空白容忍。
    fireEvent.click(within(notice).getByRole("button", { name: /覆\s*盖/ }));
    await waitFor(() => expect(screen.getByLabelText("岗位名称")).toHaveValue("门店店长"));
    // 选完就收：确认条不该留在表单上方继续问同一个问题。
    await waitFor(() => expect(document.querySelector(".job-form-incoming")).toBeNull());
  });

  it("内联确认条选「保留当前」：表单原样不动，提示收起", async () => {
    mockParse({ items: [DRAFT] });
    renderModal();
    fireEvent.change(screen.getByLabelText("岗位名称"), { target: { value: "我手填的岗位" } });
    fireEvent.change(screen.getByLabelText("完整招聘信息"), { target: { value: "门店店长" } });
    fireEvent.click(screen.getByRole("button", { name: /识别并填充/ }));

    const body = await screen.findByText(t("jobForm.parse.replace.body"));
    const notice = body.closest(".job-form-incoming");
    if (!(notice instanceof HTMLElement)) throw new Error("inline confirm bar not found");
    fireEvent.click(
      within(notice).getByRole("button", {
        name: labelPattern(t("common.action.keepCurrent")),
      }),
    );

    await waitFor(() => expect(document.querySelector(".job-form-incoming")).toBeNull());
    expect(screen.getByLabelText("岗位名称")).toHaveValue("我手填的岗位");
  });

  it("粘贴的原文存草稿：重开弹窗能接上，保存成功后才清掉", async () => {
    renderModal();
    fireEvent.change(screen.getByLabelText("完整招聘信息"), { target: { value: "门店店长 JD" } });
    await waitFor(() => expect(readJdParseInput()).toBe("门店店长 JD"));

    cleanup();
    renderModal();
    // 草稿恢复发生在渲染期（一次性），所以打开就看得见。
    expect(screen.getByLabelText("完整招聘信息")).toHaveValue("门店店长 JD");

    apiMocks.createJob.mockResolvedValue({ id: 1 });
    fireEvent.change(screen.getByLabelText("岗位名称"), { target: { value: "门店店长" } });
    fireEvent.change(screen.getByLabelText("岗位描述（JD）"), {
      target: { value: "负责门店经营" },
    });
    fireEvent.click(screen.getByRole("button", { name: /保\s*存/ }));

    await waitFor(() => expect(readJdParseInput()).toBe(""));
  });

  it("点「停止」调用任务取消（不是只把界面改回可点）", async () => {
    // 任务建好了、但服务端一直没跑完：这正是"等待期"的真实形态。
    taskMocks.startAiTask.mockResolvedValue({ id: 1, key: "jd_parse#1" });
    taskMocks.cancelAiTaskEntry.mockResolvedValue(undefined);
    renderModal();
    fireEvent.change(screen.getByLabelText("完整招聘信息"), { target: { value: "门店店长" } });
    fireEvent.click(screen.getByRole("button", { name: /识别并填充/ }));

    // antd 会在两个汉字的按钮文案中间插空格（「停 止」）：按空白容忍。
    const stop = await screen.findByRole("button", {
      name: /停\s*止/,
    });
    fireEvent.click(stop);

    await waitFor(() => expect(taskMocks.cancelAiTaskEntry).toHaveBeenCalledWith("jd_parse#1"));
    // 停下之后"识别中"必须结束：停止按钮不该还挂在那。
    await waitFor(() =>
      expect(
        screen.queryByRole("button", {
          name: /停\s*止/,
        }),
      ).not.toBeInTheDocument(),
    );
  });
});
