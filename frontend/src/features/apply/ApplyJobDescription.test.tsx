// SPDX-License-Identifier: Apache-2.0
/**
 * 投递台详情抽屉的岗位正文（问题 005）。
 *
 * 队列抽屉与记录抽屉渲染的是同一个 `ApplyJobDescription`，所以四种边界只在这里验一遍：
 * 加载中 → 骨架、成功 → 三段且空段不渲染、失败 → 提示 + 重试、`job_id` 为空 → 岗位已删除
 * 且**不发请求**、三段全空 → 「去岗位广场补齐详情」的提示。
 *
 * 另有一条口径用例：正文节点必须带 `job-detail-text`（`white-space: pre-wrap`），
 * 且文本里的 `\n` 原样留在 DOM 里——JD 的分行塌掉时界面上只是"变难读了"，很难靠肉眼
 * 回归发现，所以把它钉成断言。
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/client";
import { t } from "../../i18n";
import type { Job } from "../../types";
import ApplyJobDescription from "./ApplyJobDescription";

const jobMocks = vi.hoisted(() => ({ getJob: vi.fn() }));
vi.mock("../../api/jobs", () => ({ getJob: jobMocks.getJob }));

const EMPTY_HINT = t("applyQueue.jobDetail.empty");
const FETCH_ERROR = "岗位不存在";
const JD_LINE = /参与 Agent 产品应用层开发/;
const DELETED_HINT = t("applyQueue.jobDetail.deletedJob");

function makeJob(overrides: Partial<Job> = {}): Job {
  return {
    id: 13,
    title: "大模型应用开发工程师（校招）",
    company: "上海曦和智能科技有限公司",
    description: "1. 参与 Agent 产品应用层开发；\n2. 参与评测集建设。",
    requirements: "1. 熟练 Python；\n2. 有 LLM 应用经验。",
    additional_info: "15 薪、免费三餐。",
    ...overrides,
  } as Job;
}

function renderBlock(jobId: number | null) {
  return render(<ApplyJobDescription jobId={jobId} />);
}

beforeEach(() => {
  jobMocks.getJob.mockReset();
});

afterEach(() => {
  cleanup();
});

describe("ApplyJobDescription 三段正文", () => {
  it("按「岗位描述 → 任职要求 → 其他招聘信息」顺序渲染，正文保留原文换行", async () => {
    jobMocks.getJob.mockResolvedValue(makeJob());
    renderBlock(13);

    const block = await screen.findByTestId("apply-jd-block");
    // 正文节点带 `job-detail-text`：`white-space: pre-wrap` 挂在这个类上。
    const bodies = Array.from(block.querySelectorAll(".job-detail-text"));
    expect(bodies.length).toBe(3);
    // 换行必须原样留在文本节点里（配合 pre-wrap 才看得见分行）。
    // 这里读 `textContent` 而不是 `toHaveTextContent`：后者会归一化空白，把 `\n` 抹掉。
    expect(bodies[0].textContent).toBe("1. 参与 Agent 产品应用层开发；\n2. 参与评测集建设。");
    expect(bodies[2].textContent).toBe("15 薪、免费三餐。");

    const headings = Array.from(block.querySelectorAll(".job-detail-section-heading")).map(
      (node) => node.textContent ?? "",
    );
    expect(headings).toEqual(["岗位描述", "任职要求", "其他招聘信息"]);
  });

  it("空段整块不渲染（连标题都不出现）", async () => {
    jobMocks.getJob.mockResolvedValue(makeJob({ requirements: "", additional_info: "   " }));
    renderBlock(13);

    const block = await screen.findByTestId("apply-jd-block");
    expect(block.querySelectorAll(".job-detail-text-section").length).toBe(1);
    expect(screen.queryByText(t("jobDetail.section.requirements"))).toBeNull();
    expect(screen.queryByText(t("jobDetail.section.extra"))).toBeNull();
  });

  it("加载中先给骨架，不假装「未采集到」", () => {
    jobMocks.getJob.mockReturnValue(new Promise<Job>(() => undefined));
    renderBlock(13);

    expect(screen.getByTestId("apply-jd-loading")).toBeTruthy();
    expect(screen.queryByText(EMPTY_HINT)).toBeNull();
  });
});

describe("ApplyJobDescription 边界", () => {
  it("三段全空时给出「去岗位广场补齐详情」的提示，不是空白", async () => {
    jobMocks.getJob.mockResolvedValue(
      makeJob({ description: "", requirements: "", additional_info: "" }),
    );
    renderBlock(13);

    expect(await screen.findByText(EMPTY_HINT)).toBeTruthy();
    expect(screen.queryByTestId("apply-jd-block")).toBeNull();
  });

  it("job_id 为空（岗位已删除）时明说看不到，且不发请求", () => {
    renderBlock(null);

    expect(screen.getByText(DELETED_HINT)).toBeTruthy();
    expect(jobMocks.getJob).not.toHaveBeenCalled();
  });

  it("岗位被真删（后端 404）时按「已删除」提示，不给永远失败的重试", async () => {
    jobMocks.getJob.mockRejectedValueOnce(new ApiError("岗位不存在", 404));
    renderBlock(13);

    expect(await screen.findByText(DELETED_HINT)).toBeTruthy();
    expect(screen.queryByTestId("apply-jd-retry")).toBeNull();
  });

  it("旧响应里整个 job_id 键都没有时，也不拿 undefined 去请求", () => {
    render(<ApplyJobDescription jobId={undefined} />);

    expect(screen.getByText(DELETED_HINT)).toBeTruthy();
    expect(jobMocks.getJob).not.toHaveBeenCalled();
  });

  it("失败时显示原因与重试；点重试再取一次成功后显示正文", async () => {
    jobMocks.getJob.mockRejectedValueOnce(new Error("岗位不存在"));
    renderBlock(13);

    expect(await screen.findByText(FETCH_ERROR)).toBeTruthy();
    const retry = screen.getByTestId("apply-jd-retry");

    jobMocks.getJob.mockResolvedValueOnce(makeJob());
    fireEvent.click(retry);

    await waitFor(() => expect(jobMocks.getJob).toHaveBeenCalledTimes(2));
    expect(await screen.findByTestId("apply-jd-block")).toBeTruthy();
  });

  it("换岗位（jobId 变化）时不留上一个岗位的正文", async () => {
    jobMocks.getJob.mockResolvedValueOnce(makeJob());
    const view = render(<ApplyJobDescription jobId={13} />);
    expect(await screen.findByText(JD_LINE)).toBeTruthy();

    // 换成另一个岗位：请求挂住，正文必须先清掉（否则会显示上一个岗位的 JD）。
    jobMocks.getJob.mockReturnValueOnce(new Promise<Job>(() => undefined));
    view.rerender(<ApplyJobDescription jobId={99} />);

    expect(screen.queryByText(JD_LINE)).toBeNull();
    expect(screen.getByTestId("apply-jd-loading")).toBeTruthy();
    expect(jobMocks.getJob).toHaveBeenLastCalledWith(99);
  });
});
