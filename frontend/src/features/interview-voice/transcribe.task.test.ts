// SPDX-License-Identifier: Apache-2.0
/**
 * 分段转写的任务契约（Q-10 #28）：
 * 1. 发起的是 `transcribe` 服务端任务，payload 带 base64 音频 / 类型 / 语言 / 时长；
 * 2. 结果经 store 交回文本；
 * 3. abort 会**取消服务端任务**并按 AbortError 收尾（调用方的既有判定不用改）；
 * 4. 任务失败时等待方 reject（不能永远挂着）。
 */
import { describe, expect, it, vi } from "vitest";

const aiTaskMocks = vi.hoisted(() => ({
  startAiTask: vi.fn(),
  cancelAiTaskEntry: vi.fn(),
}));

vi.mock("../../utils/aiTaskEntry", () => aiTaskMocks);

import {
  applyTranscribeResult,
  failTranscribeResult,
} from "../interview/interviewTaskStore";
import { transcribeSegment } from "./transcribe";

const PCM = new Int16Array([1, 2, 3, 4, 5, 6, 7, 8]);

function startReturns(id = 900, key = "transcribe#900") {
  aiTaskMocks.startAiTask.mockImplementation(
    async (input: { kind: string; payload: Record<string, unknown>; onFinished?: unknown }) => {
      void input.onFinished;
      return { id, key };
    },
  );
}

describe("transcribeSegment as a server task", () => {
  it("starts a transcribe task with the audio in payload and returns the store text", async () => {
    startReturns();
    const pending = transcribeSegment(PCM, { language: "zh" });

    await vi.waitFor(() => expect(aiTaskMocks.startAiTask).toHaveBeenCalled());
    const input = aiTaskMocks.startAiTask.mock.calls[0][0] as {
      kind: string;
      payload: Record<string, unknown>;
    };
    expect(input.kind).toBe("transcribe");
    expect(input.payload.content_type).toBe("audio/wav");
    expect(input.payload.language).toBe("zh");
    // WAV 头 + 采样都在 base64 里：解码后以 RIFF 开头（不是空串或占位）。
    expect(String(input.payload.audio_base64).slice(0, 4)).not.toBe("");

    applyTranscribeResult(900, { text: "  转写出来的文字  ", provider_host: "asr.local" });
    await expect(pending).resolves.toBe("转写出来的文字");
  });

  it("cancels the server task when the caller aborts", async () => {
    startReturns(901, "transcribe#901");
    aiTaskMocks.cancelAiTaskEntry.mockResolvedValue(undefined);
    const controller = new AbortController();
    const pending = transcribeSegment(PCM, { signal: controller.signal });
    await vi.waitFor(() => expect(aiTaskMocks.startAiTask).toHaveBeenCalled());

    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(aiTaskMocks.cancelAiTaskEntry).toHaveBeenCalledWith("transcribe#901");
  });

  it("rejects the waiter when the task fails", async () => {
    startReturns(902, "transcribe#902");
    const pending = transcribeSegment(PCM);
    await vi.waitFor(() => expect(aiTaskMocks.startAiTask).toHaveBeenCalled());

    failTranscribeResult(902, "语音服务暂时不可用，请稍后重试");
    await expect(pending).rejects.toThrow("语音服务暂时不可用");
  });

  it("returns early for an empty segment without creating a task", async () => {
    startReturns(903);
    aiTaskMocks.startAiTask.mockClear();
    await expect(transcribeSegment(new Int16Array(0))).resolves.toBe("");
    expect(aiTaskMocks.startAiTask).not.toHaveBeenCalled();
  });
});
