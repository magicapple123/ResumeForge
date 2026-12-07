// SPDX-License-Identifier: Apache-2.0
/** 历史复盘（Q13）：短板/追问默认只读，点「编辑」才出输入框；编辑值只用于本次反向优化。
 *
 * 从 `InterviewReviewPanel.history.test.tsx` 拆出：单文件 500 行预算，两批用例加起来会顶穿。
 * 这里的用例全部围绕"只读 / 编辑 / 取消 / 切记录"四种状态，与富还原那批分开更好读。
 */
import { App as AntApp } from "antd";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import InterviewReviewPanel from "./InterviewReviewPanel";

const apiMocks = vi.hoisted(() => ({
  analyzeInterviewQuestion: vi.fn(),
  optimizeResumeFromInterview: vi.fn(),
  listReviews: vi.fn(),
  saveReview: vi.fn(),
  updateReview: vi.fn(),
  deleteReview: vi.fn(),
}));

vi.mock("../../api/interview", () => apiMocks);

const jobsMocks = vi.hoisted(() => ({ listJobs: vi.fn(), getJob: vi.fn() }));
const resumesMocks = vi.hoisted(() => ({ listResumes: vi.fn(), getResume: vi.fn() }));
vi.mock("../../api/jobs", () => jobsMocks);
vi.mock("../../api/resumes", () => resumesMocks);

const ANALYSIS = {
  question: "这个项目难点怎么解决？",
  framework: "先讲背景，再讲取舍与结果。",
  key_points: ["说明约束"],
  follow_up: ["这个指标怎么算的"],
  pitfalls: ["只讲过程不讲结果"],
};

const RECORD = {
  id: 9,
  job_id: null,
  job_title: "",
  company: "",
  resume_id: null,
  resume_title: "",
  questions: ["这个项目难点怎么解决？"],
  analysis: ANALYSIS,
  suggestions: [],
  model: "",
  created_at: "2026-09-20T10:00:00",
  updated_at: "2026-09-20T10:00:00",
};

function renderPanel(props: Partial<React.ComponentProps<typeof InterviewReviewPanel>> = {}) {
  return render(
    <AntApp>
      <InterviewReviewPanel onGoToResume={() => {}} {...props} />
    </AntApp>,
  );
}

beforeEach(() => {
  apiMocks.analyzeInterviewQuestion.mockReset().mockResolvedValue(ANALYSIS);
  apiMocks.optimizeResumeFromInterview.mockReset().mockResolvedValue({
    resume_id: 1,
    llm_used: true,
    notes: [],
    suggestions: [],
  });
  apiMocks.listReviews.mockReset().mockResolvedValue([]);
  apiMocks.saveReview.mockReset().mockResolvedValue(undefined);
  apiMocks.updateReview.mockReset().mockResolvedValue(undefined);
  apiMocks.deleteReview.mockReset().mockResolvedValue(undefined);
  jobsMocks.listJobs.mockReset().mockResolvedValue({ items: [], total: 0 });
  jobsMocks.getJob.mockReset().mockResolvedValue(null);
  resumesMocks.listResumes.mockReset().mockResolvedValue({ items: [], total: 0 });
  resumesMocks.getResume.mockReset().mockResolvedValue(null);
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("InterviewReviewPanel 历史复盘只读与编辑（Q13）", () => {
  it("历史详情默认不渲染输入框，只给只读列表与「编辑短板与追问」", async () => {
    renderPanel({ record: RECORD });

    expect(await screen.findByText(ANALYSIS.framework)).toBeInTheDocument();
    expect(screen.queryByLabelText(t("interviewReview.field.weaknesses"))).toBeNull();
    expect(screen.queryByLabelText(t("interviewReview.field.followUps"))).toBeNull();
    // 只读列表：模型分析里的短板与追问各占一条。
    expect(screen.getByText(ANALYSIS.pitfalls[0])).toBeInTheDocument();
    expect(screen.getByText(ANALYSIS.follow_up[0])).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: t("interviewReview.action.editInputs") }),
    ).toBeInTheDocument();
  });

  it("只读列表为空时显示「未记录」", async () => {
    renderPanel({
      record: { ...RECORD, analysis: { ...ANALYSIS, pitfalls: [], follow_up: [] } },
    });

    expect(await screen.findByText(ANALYSIS.framework)).toBeInTheDocument();
    expect(screen.getAllByText(t("interviewReview.inputs.empty"))).toHaveLength(2);
  });

  it("点编辑出输入框，改完点完成回到只读列表并显示新值", async () => {
    const edited = "新的短板";
    renderPanel({ record: RECORD });

    fireEvent.click(
      await screen.findByRole("button", { name: t("interviewReview.action.editInputs") }),
    );
    const weaknesses = screen.getByLabelText(
      t("interviewReview.field.weaknesses"),
    ) as HTMLTextAreaElement;
    expect(weaknesses.value).toBe(ANALYSIS.pitfalls[0]);
    // 编辑态必须说明"不写回已保存的复盘"，否则用户切换记录后以为编辑丢了。
    expect(screen.getByText(t("interviewReview.editInputs.note"))).toBeInTheDocument();

    fireEvent.change(weaknesses, { target: { value: edited } });
    // antd 会在两个汉字的按钮文案中间插一个空格（"完 成"），按前缀宽松匹配。
    fireEvent.click(screen.getByRole("button", { name: /完\s*成/ }));

    expect(screen.queryByLabelText(t("interviewReview.field.weaknesses"))).toBeNull();
    expect(screen.getByText(edited)).toBeInTheDocument();
  });

  it("取消恢复到进入编辑前的值", async () => {
    const draft = "临时修改";
    renderPanel({ record: RECORD });

    fireEvent.click(
      await screen.findByRole("button", { name: t("interviewReview.action.editInputs") }),
    );
    fireEvent.change(screen.getByLabelText(t("interviewReview.field.weaknesses")), {
      target: { value: draft },
    });
    fireEvent.click(screen.getByRole("button", { name: /取\s*消/ }));

    expect(screen.queryByLabelText(t("interviewReview.field.weaknesses"))).toBeNull();
    expect(screen.getByText(ANALYSIS.pitfalls[0])).toBeInTheDocument();
    expect(screen.queryByText(draft)).toBeNull();
  });

  it("切换到另一条记录时关闭编辑态", async () => {
    const otherFramework = "另一条复盘";
    const otherWeakness = "另一条短板";
    const { rerender } = renderPanel({ record: RECORD });

    fireEvent.click(
      await screen.findByRole("button", { name: t("interviewReview.action.editInputs") }),
    );
    expect(screen.getByLabelText(t("interviewReview.field.weaknesses"))).toBeInTheDocument();

    rerender(
      <AntApp>
        <InterviewReviewPanel
          onGoToResume={() => {}}
          record={{
            ...RECORD,
            id: 77,
            analysis: { ...ANALYSIS, framework: otherFramework, pitfalls: [otherWeakness] },
          }}
        />
      </AntApp>,
    );

    expect(await screen.findByText(otherFramework)).toBeInTheDocument();
    expect(screen.queryByLabelText(t("interviewReview.field.weaknesses"))).toBeNull();
    expect(screen.getByText(otherWeakness)).toBeInTheDocument();
  });
});
