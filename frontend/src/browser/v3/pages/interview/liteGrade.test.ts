// SPDX-License-Identifier: Apache-2.0
/** R09: grading records, stale snapshots, and four-dimension report helpers. */
import { describe, expect, it } from "vitest";
import type { AnswerGradeResult, InterviewReviewResult } from "../../../core/ai/types";
import {
  applyGradeToGroups,
  buildGradeRecord,
  gradeIsStale,
  readGradeView,
  snapshotHash,
  snapshotOf,
} from "./liteGrade";
import {
  REPORT_DIM_KEYS,
  evidenceForPair,
  formatDuration,
  qaPairsOf,
  readReportView,
  reportPatchFromReview,
} from "./liteReport";
import type { BankGroup, InterviewMessage, Json } from "./liteRepoShared";

const RESULT: AnswerGradeResult = {
  score: 86,
  dimensions: { relevance: 90, structure: 82, evidence: 78, job: 88, delivery: 84 },
  summary: "结论清晰，证据略薄。",
  strengths: ["开头直接给结论"],
  weaknesses: ["缺少量化结果"],
  suggestion: "补充转化率数据",
  suggestions: ["补充转化率数据", "压缩背景描述"],
  improved_answer: "我主导了增长项目，转化率从 10% 提升到 15%。",
};

function groupsOf(): BankGroup[] {
  return [
    {
      type: "base",
      questions: [
        {
          question: "请介绍一个项目",
          type: "base",
          reference_answer: "STAR 结构",
          user_answer: "我负责了增长项目",
        },
        {
          question: "你最大的缺点是什么？",
          type: "base",
          reference_answer: "",
          user_answer: "有时过于追求细节",
        },
      ],
    },
  ];
}

function message(partial: Partial<InterviewMessage>): InterviewMessage {
  return {
    id: 1,
    session_id: 1,
    role: "assistant",
    phase: "",
    content: "",
    context: {},
    status: "",
    error: "",
    created_at: "",
    ...partial,
  };
}

describe("R09 单题批改记录与过期标记", () => {
  it("新记录保存五维、结构化文本与批改快照", () => {
    const snapshot = snapshotOf(groupsOf()[0].questions[0]);
    const record = buildGradeRecord(RESULT, { model: "m1", mode: "direct" }, snapshot, "T1");
    expect(record).toMatchObject({
      score: 86,
      dimensions: { relevance: 90, structure: 82, evidence: 78, job: 88, delivery: 84 },
      summary: "结论清晰，证据略薄。",
      strengths: ["开头直接给结论"],
      weaknesses: ["缺少量化结果"],
      suggestions: ["补充转化率数据", "压缩背景描述"],
      suggestion: "补充转化率数据",
      improved_answer: RESULT.improved_answer,
      model: "m1",
      mode: "direct",
      graded_at: "T1",
      answer_snapshot: "我负责了增长项目",
      question_snapshot: "请介绍一个项目\nSTAR 结构",
    });
    expect(record.answer_hash).toBe(snapshotHash("我负责了增长项目"));
    expect(record.question_hash).toBe(snapshotHash("请介绍一个项目\nSTAR 结构"));
  });

  it("旧数据兼容：缺五维/总体点评时读取为 null/空，不用 0 冒充", () => {
    const legacy = readGradeView({
      score: 88,
      strengths: ["态度好"],
      weaknesses: ["结构松散"],
      suggestion: "用 STAR 重写",
      improved_answer: "旧示范",
    });
    expect(legacy).not.toBeNull();
    expect(legacy?.score).toBe(88);
    expect(legacy?.summary).toBe("");
    expect(legacy?.dimensions).toEqual({
      relevance: null,
      structure: null,
      evidence: null,
      job: null,
      delivery: null,
    });
    expect(legacy?.suggestions).toEqual(["用 STAR 重写"]);
    expect(legacy?.improved).toBe("旧示范");

    const partial = readGradeView({
      dimensions: { relevance: 150, structure: 0, evidence: "很高" },
      summary: "仅部分维度",
    });
    expect(partial?.score).toBeNull();
    expect(partial?.dimensions.relevance).toBeNull();
    expect(partial?.dimensions.structure).toBe(0);
    expect(partial?.dimensions.evidence).toBeNull();
    expect(partial?.dimensions.job).toBeNull();
    expect(partial?.dimensions.delivery).toBeNull();
  });

  it("修改作答/题干/参考材料后旧批改标记为过期；重新批改后刷新快照并保留历史", () => {
    const [first] = groupsOf();
    const snapshot = snapshotOf(first.questions[0]);
    const graded = applyGradeToGroups(
      groupsOf(),
      0,
      RESULT,
      { model: "m", mode: "direct" },
      snapshot,
      "T1",
    );
    const target = graded[0].questions[0];
    const record = target.grade as Json;
    expect(gradeIsStale(record, target)).toBe(false);
    expect(target.answer_history).toHaveLength(1);
    // Second question is untouched and has no grade.
    expect(graded[0].questions[1].grade).toBeUndefined();

    // Editing the answer, the stem, or the reference answer all invalidate the snapshot.
    expect(
      gradeIsStale(record, { ...target, user_answer: "我负责了增长项目，转化率提升 5%" }),
    ).toBe(true);
    expect(gradeIsStale(record, { ...target, question: "请介绍一个最有成就感的项目" })).toBe(true);
    expect(gradeIsStale(record, { ...target, reference_answer: "STAR + 数据" })).toBe(true);
    // Whitespace-only trailing changes are tolerated, CRLF is normalized.
    expect(gradeIsStale(record, { ...target, user_answer: "我负责了增长项目\n" })).toBe(false);

    // Legacy grade without a snapshot cannot be proven current → stale.
    expect(gradeIsStale({ score: 88, suggestion: "旧建议" }, target)).toBe(true);

    // Re-grading after an edit replaces the grade and refreshes the snapshot; history is kept.
    const edited = { ...target, user_answer: "我负责了增长项目，转化率提升 5%" };
    const editedGroups = graded.map((group) => ({
      ...group,
      questions: group.questions.map((item) => (item === target ? { ...edited } : item)),
    }));
    const nextSnapshot = snapshotOf(edited);
    const regraded = applyGradeToGroups(
      editedGroups,
      0,
      { ...RESULT, score: 92 },
      { model: "m", mode: "manual" },
      nextSnapshot,
      "T2",
    );
    const fresh = regraded[0].questions[0];
    const freshRecord = fresh.grade as Json;
    expect(freshRecord.score).toBe(92);
    expect(freshRecord.answer_snapshot).toBe("我负责了增长项目，转化率提升 5%");
    expect(gradeIsStale(freshRecord, fresh)).toBe(false);
    expect(gradeIsStale(freshRecord, edited)).toBe(false);
    const history = fresh.answer_history as Json[];
    expect(history).toHaveLength(2);
    expect(history[0]).toMatchObject({ score: 86, answer: "我负责了增长项目", at: "T1" });
    expect(history[1]).toMatchObject({
      score: 92,
      answer: "我负责了增长项目，转化率提升 5%",
      at: "T2",
      summary: "结论清晰，证据略薄。",
    });
    // Old grade object was not mutated in place.
    expect(target.grade).toBe(record);
    expect(record.score).toBe(86);
  });

  it("快照哈希稳定且对内容敏感", () => {
    expect(snapshotHash("abc")).toBe(snapshotHash("abc"));
    expect(snapshotHash("abc")).toBe(snapshotHash("abc\r\n"));
    expect(snapshotHash("abc")).not.toBe(snapshotHash("abd"));
  });
});

describe("R09 整场报告数据与展示派生", () => {
  const review: InterviewReviewResult = {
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
      { index: 1, question: "请介绍一个项目", answer: "我负责了增长项目", feedback: "背景清晰" },
    ],
  };

  it("reportPatchFromReview 写入四维与证据，并保留旧字段合并交给 persist", () => {
    const patch = reportPatchFromReview(review, {
      hasAnswers: true,
      model: "m1",
      at: "T1",
    });
    expect(patch).toMatchObject({
      score: 84,
      dimensions: { professional: 86, delivery: 80, match: 82, depth: 88 },
      summary: review.summary,
      basis: review.basis,
      strengths: review.strengths,
      weaknesses: review.weaknesses,
      suggestions: review.suggestions,
      focus: review.focus,
      questions: review.questions,
      graded: true,
      no_answers: false,
      model: "m1",
      graded_at: "T1",
    });
    expect(patch.rounds).toEqual([
      { index: 1, question: "请介绍一个项目", answer: "我负责了增长项目", feedback: "背景清晰" },
    ]);
  });

  it("没有有效回答时不产生任何分数：graded=false、score/dimensions 为 null", () => {
    const patch = reportPatchFromReview(review, { hasAnswers: false, model: "m1", at: "T1" });
    expect(patch.graded).toBe(false);
    expect(patch.score).toBeNull();
    expect(patch.dimensions).toEqual({
      professional: null,
      delivery: null,
      match: null,
      depth: null,
    });
    expect(patch.no_answers).toBe(true);

    // Model returned no score at all: scored stays false even with answers.
    const unscored = reportPatchFromReview(
      { ...review, score: undefined },
      { hasAnswers: true, model: "m1", at: "T1" },
    );
    expect(unscored.graded).toBe(false);
    expect(unscored.score).toBeNull();
  });

  it("旧格式/空 report 读取为未评分与 null 维度", () => {
    const legacy = readReportView({
      graded: true,
      score: 86,
      summary: "旧报告",
      strengths: ["结构清晰"],
      weaknesses: ["缺少数据"],
      suggestions: ["多练习"],
      questions: ["为什么？"],
    });
    expect(legacy.graded).toBe(true);
    expect(legacy.score).toBe(86);
    expect(REPORT_DIM_KEYS.every((key) => legacy.dimensions[key] === null)).toBe(true);
    expect(legacy.basis).toEqual([]);
    expect(legacy.focus).toEqual([]);
    expect(legacy.rounds).toEqual([]);

    const empty = readReportView({});
    expect(empty.graded).toBe(false);
    expect(empty.score).toBeNull();
    expect(empty.summary).toBe("");
  });

  it("有效练习时长转为 mm:ss", () => {
    expect(formatDuration(0)).toBe("00:00");
    expect(formatDuration(65)).toBe("01:05");
    expect(formatDuration(600)).toBe("10:00");
    expect(formatDuration("125")).toBe("02:05");
    expect(formatDuration(undefined)).toBe("00:00");
    expect(formatDuration(-5)).toBe("00:00");
  });

  it("按会话消息配对问答，并把报告证据（index/题面/第N轮）定位到对应回答", () => {
    const messages: InterviewMessage[] = [
      message({
        id: 1,
        role: "assistant",
        content: "请介绍一个项目",
        context: { kind: "question", index: 0 },
      }),
      message({ id: 2, role: "user", content: "我负责了增长项目，转化率提升到 15%" }),
      message({
        id: 3,
        role: "assistant",
        content: "为什么选择这个方案？",
        context: { kind: "question", index: 1 },
      }),
      message({ id: 4, role: "user", content: "因为成本更低且可复用" }),
      message({
        id: 5,
        role: "assistant",
        content: "面试结束",
        context: { kind: "feedback", done: true },
      }),
    ];
    const pairs = qaPairsOf(messages);
    expect(pairs).toEqual([
      {
        order: 1,
        question: "请介绍一个项目",
        answer: "我负责了增长项目，转化率提升到 15%",
        index: 0,
      },
      { order: 2, question: "为什么选择这个方案？", answer: "因为成本更低且可复用", index: 1 },
    ]);

    const view = readReportView({ graded: true, score: 84, ...review });
    expect(evidenceForPair(pairs[0], view)).toEqual({ evidence: true, feedback: "背景清晰" });
    expect(evidenceForPair(pairs[1], view)).toEqual({ evidence: true, feedback: "" });

    const byText = readReportView({
      graded: true,
      score: 80,
      rounds: [
        {
          index: null,
          question: "为什么选择这个方案",
          answer: "因为成本更低",
          feedback: "理由清楚",
        },
      ],
    });
    expect(evidenceForPair(pairs[0], byText).evidence).toBe(false);
    expect(evidenceForPair(pairs[1], byText)).toEqual({ evidence: true, feedback: "理由清楚" });

    const byOrdinal = readReportView({
      graded: true,
      score: 80,
      basis: ["第2轮：回答给出了成本与复用两点理由"],
    });
    expect(evidenceForPair(pairs[0], byOrdinal).evidence).toBe(false);
    expect(evidenceForPair(pairs[1], byOrdinal).evidence).toBe(true);
  });
});
