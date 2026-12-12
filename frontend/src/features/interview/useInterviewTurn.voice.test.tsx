// SPDX-License-Identifier: Apache-2.0
/**
 * 实时语音的一轮：转写结果直接提交，只发布**服务端返回的**面试官回复；不能把转写文本
 * 再当成一条用户消息插进对话。
 *
 * 守的是「不重复说话」：重复插入会让对话里出现两条一样的提问，模型下一轮也会跟着跑偏。
 *
 * Q-10 #12 之后这一轮是**服务端任务**：这里同时钉住"发起的是 ai_task（kind/payload 对得上）"、
 * "结果由 sink 交回才更新界面"与"停止入口调用的是任务取消"三条契约。
 */
import { App as AntdApp } from "antd";
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { InterviewDetail, InterviewMessage } from "../../types";

const api = vi.hoisted(() => ({
  start: vi.fn(),
  cancel: vi.fn(),
}));

vi.mock("../../utils/aiTaskEntry", () => ({
  startAiTask: api.start,
  cancelAiTaskEntry: api.cancel,
}));

import { useInterviewTurn } from "./useInterviewTurn";
import { applyInterviewTurnResult } from "./interviewTaskStore";

function session(messages: InterviewMessage[] = []): InterviewDetail {
  return { id: 7, status: "in_progress", messages } as unknown as InterviewDetail;
}

function renderTurn() {
  return renderHook(
    () =>
      useInterviewTurn({
        session: session(),
        onSession: vi.fn(),
        onFinished: vi.fn(),
        onTurnComplete: vi.fn(),
      }),
    { wrapper: ({ children }) => <AntdApp>{children}</AntdApp> },
  );
}

describe("useInterviewTurn realtime voice", () => {
  it("submits transcribed speech as a server task and publishes only the returned reply", async () => {
    api.start.mockResolvedValue({ id: 31, key: "interview_turn#31" });
    const { result } = renderTurn();

    await act(async () => {
      result.current.submitText("spoken answer");
    });

    // 发起的是服务端任务：kind 与 payload 与后端 handler 的契约逐字一致。
    expect(api.start).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "interview_turn",
        payload: { session_id: 7, content: "spoken answer" },
      }),
    );

    // 结果由 sink 交回（模拟轮询层在任务成功时派发）。
    act(() => {
      applyInterviewTurnResult(31, {
        session: session([
          { id: 1, role: "user", content: "spoken answer" },
          { id: 2, role: "interviewer", content: "What did you measure?" },
        ] as InterviewMessage[]),
        feedback: "",
        finished: false,
        needs_report: false,
      });
    });

    await waitFor(() =>
      expect(result.current.interviewerReply).toEqual({
        sequence: 1,
        text: "What did you measure?",
      }),
    );
    expect(result.current.submitting).toBe(false);
    expect(result.current.pendingAnswer).toBeNull();
  });

  it("stops the round by cancelling the server task, not by dropping a connection", async () => {
    api.start.mockResolvedValue({ id: 32, key: "interview_turn#32" });
    api.cancel.mockResolvedValue(undefined);
    const { result } = renderTurn();

    await act(async () => {
      result.current.submitText("spoken answer");
    });
    await act(async () => {
      result.current.stop();
    });

    expect(api.cancel).toHaveBeenCalledWith("interview_turn#32");
  });
});
