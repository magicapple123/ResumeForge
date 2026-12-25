// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import {
  MAX_SELECTION_CHARS,
  buildPolishRequest,
  canContinueRewrite,
  canRestartRewrite,
  matchesPolishTask,
} from "./aiPolishRewrite";
import type { ActiveAiPolishTask } from "./aiPolishRewrite";

const base = { targetText: "负责后端开发", currentResult: "主导后端开发", requirement: "" };

describe("aiPolishRewrite", () => {
  it("compose 从原文重来：要求可留空，且只读当前可见要求", () => {
    expect(buildPolishRequest("compose", base)).toEqual({
      text: "负责后端开发",
      instruction: "",
      mode: "compose",
      sourceText: "负责后端开发",
    });
    expect(buildPolishRequest("compose", { ...base, requirement: "  更简洁  " })).toEqual({
      text: "负责后端开发",
      instruction: "更简洁",
      mode: "compose",
      sourceText: "负责后端开发",
    });
  });

  it("followUp 在当前结果上改：底稿是当前结果文本，要求必填且来源文本仍是选区原文", () => {
    expect(buildPolishRequest("followUp", base)).toBeNull();
    expect(buildPolishRequest("followUp", { ...base, requirement: "再精简一点" })).toEqual({
      text: "主导后端开发",
      instruction: "再精简一点",
      mode: "followUp",
      sourceText: "负责后端开发",
    });
    // 结果框只是空白也不能继续改。
    expect(
      buildPolishRequest("followUp", {
        ...base,
        currentResult: "   ",
        requirement: "再精简一点",
      }),
    ).toBeNull();
  });

  it("超限时不可发起：原选区超限禁 compose，结果超限禁 followUp", () => {
    const long = "字".repeat(MAX_SELECTION_CHARS + 1);
    expect(canRestartRewrite({ ...base, targetText: long })).toBe(false);
    expect(canRestartRewrite(base)).toBe(true);
    expect(canContinueRewrite({ ...base, currentResult: long, requirement: "改" })).toBe(false);
    expect(canContinueRewrite({ ...base, requirement: "改" })).toBe(true);
    expect(canContinueRewrite(base)).toBe(false);
  });

  it("结果配对必须 taskId、mode、输入文本与要求全部一致", () => {
    const active: ActiveAiPolishTask = {
      taskId: 12,
      key: "ai_polish#12",
      mode: "followUp",
      inputText: "第一版",
      sourceText: "原文",
      instruction: "再精简",
    };
    const result = {
      taskId: 12,
      mode: "followUp" as const,
      text: "第一版",
      instruction: "再精简",
      result: "第二版",
    };
    expect(matchesPolishTask(active, result)).toBe(true);
    expect(matchesPolishTask(active, { ...result, taskId: 11 })).toBe(false);
    expect(matchesPolishTask(active, { ...result, mode: "compose" })).toBe(false);
    expect(matchesPolishTask(active, { ...result, text: "别的文字" })).toBe(false);
    expect(matchesPolishTask(active, { ...result, instruction: "别的" })).toBe(false);
    expect(matchesPolishTask(null, result)).toBe(false);
  });
});
