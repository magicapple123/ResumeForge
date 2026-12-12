// SPDX-License-Identifier: Apache-2.0
/**
 * 面试域任务结果 store 的三条契约：
 * 1. **kind → sink 登记**：#12 轮次 / #13 改答 / #27 题目分析三个 kind 都必须有人认领；
 * 2. **切页回来能接上**：任务在服务端跑完时订阅者可能已卸载（切成别的页），结果留在
 *    store 里；重新订阅的那一刻要立刻补一次，而不是等下一次派发；
 * 3. **取走即清**：同一个结果不能被回填两遍（界面会闪、自动保存会重复）。
 */
import { describe, expect, it, vi } from "vitest";
import type { InterviewAnalysis, InterviewDetail } from "../../types";
import { dispatchAiTaskResult, registeredAiTaskResultKinds } from "../../utils/aiTaskResultSink";
import {
  DRILL_ANSWER_TASK_KIND,
  INTERVIEW_ANALYSIS_TASK_KIND,
  INTERVIEW_REVISE_TASK_KIND,
  INTERVIEW_TURN_TASK_KIND,
  clearDrillAnswerResult,
  clearInterviewAnalysisResult,
  clearInterviewTurnResult,
  getDrillAnswerResult,
  subscribeDrillAnswerResult,
  getInterviewAnalysisResult,
  getInterviewTurnResult,
  subscribeInterviewAnalysisResult,
  subscribeInterviewTurnResult,
} from "./interviewTaskStore";

function session(id = 7): InterviewDetail {
  return { id, status: "active", report: {}, messages: [] } as unknown as InterviewDetail;
}

const ANALYSIS = { question: "q", framework: "f", key_points: [] } as unknown as InterviewAnalysis;

describe("interviewTaskStore", () => {
  it("registers a result sink for every interview task kind", () => {
    const kinds = registeredAiTaskResultKinds();
    for (const kind of [
      INTERVIEW_TURN_TASK_KIND,
      INTERVIEW_REVISE_TASK_KIND,
      INTERVIEW_ANALYSIS_TASK_KIND,
      DRILL_ANSWER_TASK_KIND,
    ]) {
      expect(kinds).toContain(kind);
    }
  });

  it("replays a result that arrived while the page was away (切页回来能接上)", () => {
    // 没有订阅者 = 用户已经切走了。任务在服务端跑完，结果只落在 store 里。
    dispatchAiTaskResult(INTERVIEW_TURN_TASK_KIND, 901, {
      session: session(),
      feedback: "点评",
      finished: false,
      needs_report: false,
    });
    // 结果已经收下，但此刻没有任何组件在看它。
    expect(getInterviewTurnResult()?.taskId).toBe(901);

    const seen: number[] = [];
    const unsubscribe = subscribeInterviewTurnResult(() => {
      const result = getInterviewTurnResult();
      if (result) seen.push(result.taskId);
    });
    unsubscribe();

    // 订阅那一刻就补上了（而不是等下一条）。
    expect(seen).toEqual([901]);
    // 取走即清：同一结果不会被回填两遍。
    clearInterviewTurnResult(901);
    expect(getInterviewTurnResult()).toBeNull();
  });

  it("routes the revise kind into the same turn result (改答与轮次同形)", () => {
    dispatchAiTaskResult(INTERVIEW_REVISE_TASK_KIND, 902, {
      session: session(),
      feedback: "",
      finished: true,
      needs_report: true,
    });
    expect(getInterviewTurnResult()).toEqual(
      expect.objectContaining({ taskId: 902, finished: true, needsReport: true }),
    );
    clearInterviewTurnResult();
  });

  it("keeps the analysis result and clears it once consumed", () => {
    dispatchAiTaskResult(INTERVIEW_ANALYSIS_TASK_KIND, 903, { analysis: ANALYSIS });
    const listener = vi.fn();
    const unsubscribe = subscribeInterviewAnalysisResult(listener);
    unsubscribe();

    expect(listener).toHaveBeenCalledTimes(1);
    expect(getInterviewAnalysisResult()?.analysis).toBe(ANALYSIS);
    clearInterviewAnalysisResult(903);
    expect(getInterviewAnalysisResult()).toBeNull();
  });
  it("routes the drill answer kind and replays it on subscribe", () => {
    dispatchAiTaskResult(DRILL_ANSWER_TASK_KIND, 904, {
      status: "partial",
      evidence_found: ["说明了分工"],
      missing: ["没有说明范围"],
      contradictions: [],
      feedback: "还差边界",
      finished: false,
      session: { id: 3, status: "active" },
    });

    const seen: number[] = [];
    const unsubscribe = subscribeDrillAnswerResult(() => {
      const result = getDrillAnswerResult();
      if (result) seen.push(result.taskId);
    });
    unsubscribe();

    expect(seen).toEqual([904]);
    expect(getDrillAnswerResult()?.status).toBe("partial");
    expect(getDrillAnswerResult()?.missing).toEqual(["没有说明范围"]);
    clearDrillAnswerResult(904);
    expect(getDrillAnswerResult()).toBeNull();
  });

});
