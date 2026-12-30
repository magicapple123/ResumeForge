// SPDX-License-Identifier: Apache-2.0
/** RE-03: built-in question banks per interview type and honest round options (incl. auto). */
import { describe, expect, it } from "vitest";
import {
  AUTO_MAX_ROUNDS,
  AUTO_MIN_ROUNDS,
  ROUND_AUTO_VALUE,
  ROUND_VALUES,
  builtinQuestions,
  dedupeKey,
  effectiveRounds,
  resolveRounds,
  roundOptions,
  roundValueFor,
} from "./liteBankRepo";

const TYPES = ["comprehensive", "technical", "project", "star", "hr", "case", "english", "stress"];
const AUTO_LABEL = "自动（8–12 轮）";

describe("RE-03 内置题库按面试类型充足且不重复", () => {
  it.each(TYPES)("%s 至少 12 道不重复的有效题", (type) => {
    const list = builtinQuestions(type);
    expect(list.length).toBeGreaterThanOrEqual(12);
    for (const question of list) {
      expect(question.trim().length).toBeGreaterThan(8);
    }
    expect(new Set(list.map(dedupeKey)).size).toBe(list.length);
  });

  it("八种面试类型各自使用自己的题库，互不重复同一套题", () => {
    const sets = TYPES.map((type) => new Set(builtinQuestions(type).map(dedupeKey)));
    for (let i = 0; i < sets.length; i += 1) {
      for (let j = i + 1; j < sets.length; j += 1) {
        const overlap = [...sets[i]].filter((key) => sets[j].has(key));
        expect(overlap).toEqual([]);
      }
    }
  });

  it("未知类型和缺省参数回退到综合面", () => {
    expect(builtinQuestions("not-a-type")).toEqual(builtinQuestions("comprehensive"));
    expect(builtinQuestions().length).toBeGreaterThanOrEqual(12);
  });
});

describe("RE-03 轮次下拉选项", () => {
  it("可用题数为 12 时提供 3～12 与自动选项", () => {
    const options = roundOptions(12, AUTO_LABEL);
    expect(options.map((item) => item.value)).toEqual([...ROUND_VALUES, ROUND_AUTO_VALUE]);
    expect(options[options.length - 1]).toEqual({ value: ROUND_AUTO_VALUE, label: AUTO_LABEL });
  });

  it("题库题数不足时不可完成的轮次直接不提供", () => {
    expect(roundOptions(4, AUTO_LABEL).map((item) => item.value)).toEqual([
      "3",
      "4",
      ROUND_AUTO_VALUE,
    ]);
    expect(roundOptions(8, AUTO_LABEL).map((item) => item.value)).toEqual([
      "3",
      "4",
      "5",
      "6",
      "7",
      "8",
      ROUND_AUTO_VALUE,
    ]);
  });

  it("题库只有 1–2 题时给出真实轮次选项，不会回落成 6 轮", () => {
    expect(roundOptions(1, AUTO_LABEL).map((item) => item.value)).toEqual(["1", ROUND_AUTO_VALUE]);
    expect(roundOptions(2, AUTO_LABEL).map((item) => item.value)).toEqual(["2", ROUND_AUTO_VALUE]);
    expect(roundValueFor("6", 2)).toBe("2");
    expect(roundValueFor("12", 4)).toBe("4");
    expect(roundValueFor("6", 1)).toBe("1");
    expect(roundValueFor("12", 12)).toBe("12");
    expect(roundValueFor(ROUND_AUTO_VALUE, 4)).toBe(ROUND_AUTO_VALUE);
  });

  it("AI 模式没有题库上限：提供 3～12 与自动选项", () => {
    expect(roundOptions(null, AUTO_LABEL).map((item) => item.value)).toEqual([
      ...ROUND_VALUES,
      ROUND_AUTO_VALUE,
    ]);
    expect(roundValueFor("12", null)).toBe("12");
    expect(roundValueFor("bogus", null)).toBe("6");
  });
});

describe("RE-03 自动轮次解析", () => {
  it("AI 自动：rounds=12（硬上限）且 rounds_min=8（最早可收尾轮数）", () => {
    expect(AUTO_MAX_ROUNDS).toBe(12);
    expect(AUTO_MIN_ROUNDS).toBe(8);
    expect(resolveRounds(ROUND_AUTO_VALUE, null)).toEqual({
      rounds: 12,
      roundsMin: 8,
      auto: true,
    });
  });

  it("离线内置 / 题库选自动：按 min(12, 可用题数) 固定轮次", () => {
    expect(resolveRounds(ROUND_AUTO_VALUE, 12)).toEqual({
      rounds: 12,
      roundsMin: null,
      auto: true,
    });
    expect(resolveRounds(ROUND_AUTO_VALUE, 5)).toEqual({ rounds: 5, roundsMin: null, auto: true });
    expect(resolveRounds(ROUND_AUTO_VALUE, 1)).toEqual({ rounds: 1, roundsMin: null, auto: true });
    expect(resolveRounds(ROUND_AUTO_VALUE, 0)).toEqual({ rounds: 0, roundsMin: null, auto: true });
  });

  it("固定轮次上限 = min(用户选择, 可用题数)，不静默多给或少给", () => {
    expect(resolveRounds("12", 12)).toEqual({ rounds: 12, roundsMin: null, auto: false });
    expect(resolveRounds("12", 4)).toEqual({ rounds: 4, roundsMin: null, auto: false });
    expect(resolveRounds("6", 2)).toEqual({ rounds: 2, roundsMin: null, auto: false });
    expect(resolveRounds("3", 12)).toEqual({ rounds: 3, roundsMin: null, auto: false });
    expect(resolveRounds("6", null)).toEqual({ rounds: 6, roundsMin: null, auto: false });
    expect(resolveRounds("12", null)).toEqual({ rounds: 12, roundsMin: null, auto: false });
    expect(effectiveRounds(12, 4)).toBe(4);
  });
});
