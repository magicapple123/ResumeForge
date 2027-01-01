// SPDX-License-Identifier: Apache-2.0
/** R09: five-dimension answer grading and four-dimension interview review parsing. */
import { describe, expect, it } from "vitest";
import { parseWorkflowResult } from "../parsing";
import { buildPrompt } from "../prompts";
import type { AnswerGradeResult, InterviewReviewResult } from "../types";

function grade(raw: unknown): AnswerGradeResult {
  const outcome = parseWorkflowResult("answer_grade", JSON.stringify(raw));
  expect(outcome.ok).toBe(true);
  if (!outcome.ok) throw new Error(outcome.detail);
  return outcome.value as AnswerGradeResult;
}

function review(raw: unknown): InterviewReviewResult {
  const outcome = parseWorkflowResult("interview_review", JSON.stringify(raw));
  expect(outcome.ok).toBe(true);
  if (!outcome.ok) throw new Error(outcome.detail);
  return outcome.value as InterviewReviewResult;
}

function parseFailure(workflow: "answer_grade" | "interview_review", raw: unknown): void {
  const outcome = parseWorkflowResult(workflow, JSON.stringify(raw));
  expect(outcome.ok).toBe(false);
}

describe("R09 answer_grade 单题五维批改解析", () => {
  it("解析完整新格式：参考评分 + 五维 + 结构化文本", () => {
    const value = grade({
      score: 86,
      dimensions: { relevance: 90, structure: 82, evidence: 78, job: 88, delivery: 84 },
      summary: "结论清晰，证据略薄。",
      strengths: ["开头直接给结论", "项目背景交代完整"],
      weaknesses: ["缺少量化结果"],
      suggestions: ["补充转化率数据", "压缩背景描述"],
      improved_answer: "我主导了增长项目，转化率从 10% 提升到 15%……",
    });
    expect(value.score).toBe(86);
    expect(value.dimensions).toEqual({
      relevance: 90,
      structure: 82,
      evidence: 78,
      job: 88,
      delivery: 84,
    });
    expect(value.summary).toBe("结论清晰，证据略薄。");
    expect(value.strengths).toEqual(["开头直接给结论", "项目背景交代完整"]);
    expect(value.weaknesses).toEqual(["缺少量化结果"]);
    expect(value.suggestions).toEqual(["补充转化率数据", "压缩背景描述"]);
    expect(value.suggestion).toContain("补充转化率数据");
    expect(value.improved_answer).toContain("转化率");
  });

  it("旧格式（score/strengths/weaknesses/suggestion/improved_answer）仍可解析", () => {
    const value = grade({
      score: 72,
      strengths: ["态度诚恳"],
      weaknesses: ["结构松散"],
      suggestion: "用 STAR 重新组织回答。",
      improved_answer: "示范回答……",
    });
    expect(value.score).toBe(72);
    expect(value.summary).toBe("");
    expect(value.strengths).toEqual(["态度诚恳"]);
    expect(value.weaknesses).toEqual(["结构松散"]);
    expect(value.suggestion).toBe("用 STAR 重新组织回答。");
    expect(value.suggestions).toEqual(["用 STAR 重新组织回答。"]);
    expect(value.improved_answer).toBe("示范回答……");
    // 旧格式没有五维：缺失就是 undefined，绝不用 0 冒充。
    expect(value.dimensions?.relevance).toBeUndefined();
    expect(value.dimensions?.structure).toBeUndefined();
    expect(value.dimensions?.evidence).toBeUndefined();
    expect(value.dimensions?.job).toBeUndefined();
    expect(value.dimensions?.delivery).toBeUndefined();
  });

  it("部分字段可缺失：没有 score 时不产生 0 分，缺失维度为 undefined", () => {
    const value = grade({
      dimensions: { relevance: 80, structure: null, evidence: "77", job: undefined },
      summary: "只给了部分维度。",
    });
    expect(value.score).toBeUndefined();
    expect(value.dimensions?.relevance).toBe(80);
    expect(value.dimensions?.evidence).toBe(77);
    expect(value.dimensions?.structure).toBeUndefined();
    expect(value.dimensions?.job).toBeUndefined();
    expect(value.dimensions?.delivery).toBeUndefined();
    expect(value.summary).toBe("只给了部分维度。");
  });

  it("越界或非数值的维度不可信，按缺失处理；score 越界仍夹取到 0-100", () => {
    const value = grade({
      score: 150,
      dimensions: { relevance: 120, structure: -5, evidence: 88.6, job: "很高", delivery: 0 },
      summary: "边界测试",
    });
    expect(value.score).toBe(100);
    expect(value.dimensions?.relevance).toBeUndefined();
    expect(value.dimensions?.structure).toBeUndefined();
    expect(value.dimensions?.job).toBeUndefined();
    expect(value.dimensions?.evidence).toBe(89);
    expect(value.dimensions?.delivery).toBe(0);
  });

  it("真实的 0 分与缺失不同：score 0 保留为 0", () => {
    const value = grade({
      score: 0,
      dimensions: { relevance: 0 },
      summary: "完全跑题",
    });
    expect(value.score).toBe(0);
    expect(value.dimensions?.relevance).toBe(0);
    expect(value.dimensions?.structure).toBeUndefined();
  });

  it("只有评分和维度、没有任何文字时仍可解析；完全空对象则失败", () => {
    const value = grade({ score: 60, dimensions: { relevance: 60 } });
    expect(value.score).toBe(60);
    expect(value.summary).toBe("");
    parseFailure("answer_grade", {});
    parseFailure("answer_grade", { unrelated: "x" });
  });
});

describe("R09 interview_review 整场四维报告解析", () => {
  it("解析完整新格式：综合分 + 四维 + 依据 + 方向 + 逐轮", () => {
    const value = review({
      score: 84,
      dimensions: { professional: 86, delivery: 80, match: 82, depth: 88 },
      summary: "整体稳健，深度追问表现好。",
      basis: ["第1轮项目介绍结构清晰", "第2轮追问给出了数据证据"],
      strengths: ["项目经验扎实"],
      weaknesses: ["岗位关键词覆盖不足"],
      suggestions: ["补一版岗位定制自我介绍"],
      focus: ["量化成果表达", "岗位业务理解"],
      questions: ["如果指标下滑你会怎么排查？"],
      rounds: [
        {
          index: 1,
          question: "请介绍一个项目",
          answer: "我负责了增长项目",
          feedback: "背景清晰",
        },
        { index: 2, question: "为什么选这个方案", answer: "因为成本更低" },
      ],
    });
    expect(value.score).toBe(84);
    expect(value.dimensions).toEqual({
      professional: 86,
      delivery: 80,
      match: 82,
      depth: 88,
    });
    expect(value.summary).toBe("整体稳健，深度追问表现好。");
    expect(value.basis).toEqual(["第1轮项目介绍结构清晰", "第2轮追问给出了数据证据"]);
    expect(value.strengths).toEqual(["项目经验扎实"]);
    expect(value.weaknesses).toEqual(["岗位关键词覆盖不足"]);
    expect(value.suggestions).toEqual(["补一版岗位定制自我介绍"]);
    expect(value.focus).toEqual(["量化成果表达", "岗位业务理解"]);
    expect(value.questions).toEqual(["如果指标下滑你会怎么排查？"]);
    expect(value.rounds).toEqual([
      { index: 1, question: "请介绍一个项目", answer: "我负责了增长项目", feedback: "背景清晰" },
      { index: 2, question: "为什么选这个方案", answer: "因为成本更低", feedback: undefined },
    ]);
  });

  it("旧格式兼容：没有四维/依据/方向时不编造，score 缺失不再默认 0", () => {
    const legacy = review({
      score: 86,
      summary: "整体表达清晰。",
      strengths: ["结构清晰"],
      weaknesses: ["缺少数据"],
      suggestions: ["用 STAR 重写"],
      questions: ["当时为什么选这个方案？"],
    });
    expect(legacy.score).toBe(86);
    expect(legacy.dimensions).toEqual({
      professional: undefined,
      delivery: undefined,
      match: undefined,
      depth: undefined,
    });
    expect(legacy.basis).toEqual([]);
    expect(legacy.focus).toEqual([]);
    expect(legacy.rounds).toBeUndefined();

    const unscored = review({
      summary: "本次没有有效回答。",
      strengths: [],
      weaknesses: [],
      suggestions: [],
      questions: [],
    });
    expect(unscored.score).toBeUndefined();
    expect(unscored.summary).toBe("本次没有有效回答。");
  });

  it("四维越界/非数值按缺失处理，basis 支持字符串或字符串数组", () => {
    const value = review({
      score: 70,
      dimensions: { professional: 101, delivery: -1, match: "80", depth: 66.4 },
      summary: "边界",
      basis: "第一条依据\n第二条依据",
    });
    expect(value.dimensions?.professional).toBeUndefined();
    expect(value.dimensions?.delivery).toBeUndefined();
    // Numeric strings are tolerated like numbers; "77" in the grade case is evidence 77.
    expect(value.dimensions?.match).toBe(80);
    expect(value.dimensions?.depth).toBe(66);
    expect(value.basis).toEqual(["第一条依据", "第二条依据"]);
  });

  it("缺少 score 与 summary 等全部内容时解析失败；缺少 summary 但有评分时仍可解析", () => {
    parseFailure("interview_review", {});
    parseFailure("interview_review", { strengths: ["x"] });
    const value = review({ score: 50, dimensions: { depth: 50 } });
    expect(value.score).toBe(50);
    expect(value.summary).toBe("");
  });
});

describe("R09 批改与整场报告 prompt 要求新字段", () => {
  it("answer_grade prompt 要求五维、总体点评、建议与示范", () => {
    const prompt = buildPrompt("answer_grade", { materialText: "Q: 题\n\nA: 答" }).promptText;
    for (const token of [
      "dimensions",
      "relevance",
      "structure",
      "evidence",
      "job",
      "delivery",
      "summary",
      "strengths",
      "weaknesses",
      "suggestions",
      "improved_answer",
    ]) {
      expect(prompt).toContain(token);
    }
    for (const label of [
      "切题与结论",
      "结构与逻辑",
      "证据与具体程度",
      "岗位相关性",
      "表达与时长感",
    ]) {
      expect(prompt).toContain(label);
    }
  });

  it("interview_review prompt 要求四维、依据、练习方向与逐轮", () => {
    const prompt = buildPrompt("interview_review", {
      materialText: "I1: 问题\n\nC1: 回答",
    }).promptText;
    for (const token of [
      "dimensions",
      "professional",
      "delivery",
      "match",
      "depth",
      "basis",
      "focus",
      "rounds",
      "summary",
    ]) {
      expect(prompt).toContain(token);
    }
    expect(prompt).toContain("专业能力");
    expect(prompt).toContain("岗位匹配");
    expect(prompt).toContain("应变与深度");
  });
});
