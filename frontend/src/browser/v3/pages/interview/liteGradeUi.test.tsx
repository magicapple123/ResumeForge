// SPDX-License-Identifier: Apache-2.0
/** R09: five-dimension grade card and four-dimension report rendering. */
import { App as AntdApp } from "antd";
import { createElement } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import type { AnswerGradeResult } from "../../../core/ai/types";
import type { BrowserPlatform } from "../../../platform/contracts";
import { BrowserPlatformProvider } from "../../../platform/context";
import { V3Context, type V3ContextValue } from "../../ui/context";
import LiteBankPractice from "./LiteBankPractice";
import LiteGradeCard from "./LiteGradeCard";
import LiteRoomReport from "./LiteRoomReport";
import { buildGradeRecord, snapshotOf } from "./liteGrade";
import type { BankRecord, InterviewMessage, Json } from "./liteRepoShared";

const RESULT: AnswerGradeResult = {
  score: 86,
  dimensions: { relevance: 90, structure: 82, evidence: 78, job: 88, delivery: 84 },
  summary: "结论清晰，证据略薄。", // i18n-ok: 测试夹具中文数据/断言
  strengths: ["开头直接给结论"], // i18n-ok: 测试夹具中文数据/断言
  weaknesses: ["缺少量化结果"], // i18n-ok: 测试夹具中文数据/断言
  suggestion: "补充转化率数据", // i18n-ok: 测试夹具中文数据/断言
  suggestions: ["补充转化率数据", "压缩背景描述"], // i18n-ok: 测试夹具中文数据/断言
  improved_answer: "我主导了增长项目，转化率从 10% 提升到 15%。", // i18n-ok: 测试夹具中文数据/断言
};

const SNAPSHOT = snapshotOf({
  question: "请介绍一个项目", // i18n-ok: 测试夹具中文数据/断言
  reference_answer: "STAR 结构", // i18n-ok: 测试夹具中文数据/断言
  user_answer: "我负责了增长项目", // i18n-ok: 测试夹具中文数据/断言
});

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

const MESSAGES: InterviewMessage[] = [
  message({
    id: 1,
    role: "assistant",
    content: "请介绍一个项目", // i18n-ok: 测试夹具中文数据/断言
    context: { kind: "question", index: 0 },
  }),
  message({ id: 2, role: "user", content: "我负责了增长项目，转化率提升到 15%" }), // i18n-ok: 测试夹具中文数据/断言
  message({
    id: 3,
    role: "assistant",
    content: "为什么选择这个方案？", // i18n-ok: 测试夹具中文数据/断言
    context: { kind: "question", index: 1 },
  }),
  message({ id: 4, role: "user", content: "因为成本更低且可复用" }), // i18n-ok: 测试夹具中文数据/断言
];

const FULL_REPORT: Json = {
  graded: true,
  score: 84,
  dimensions: { professional: 86, delivery: 80, match: 82, depth: 88 },
  summary: "整体稳健，深度追问表现好。", // i18n-ok: 测试夹具中文数据/断言
  basis: ["第1轮项目介绍结构清晰", "第2轮追问给出了数据证据"], // i18n-ok: 测试夹具中文数据/断言
  strengths: ["项目经验扎实"], // i18n-ok: 测试夹具中文数据/断言
  weaknesses: ["岗位关键词覆盖不足"], // i18n-ok: 测试夹具中文数据/断言
  suggestions: ["补一版岗位定制自我介绍"], // i18n-ok: 测试夹具中文数据/断言
  focus: ["量化成果表达", "岗位业务理解"], // i18n-ok: 测试夹具中文数据/断言
  questions: ["如果指标下滑你会怎么排查？"], // i18n-ok: 测试夹具中文数据/断言
  rounds: [
    { index: 1, question: "请介绍一个项目", answer: "我负责了增长项目", feedback: "背景清晰" }, // i18n-ok: 测试夹具中文数据/断言
  ],
  answered: 2,
  total: 2,
};

afterEach(() => {
  cleanup();
});

describe("R09 单题五维批改卡片", () => {
  // i18n-ok: 测试夹具中文数据/断言
  it("展示参考评分、五维、总体点评、优点/不足/修改建议/合理示范", () => {
    // i18n-ok: 测试夹具中文数据/断言
    const record = buildGradeRecord(RESULT, { model: "m", mode: "direct" }, SNAPSHOT, "T1");
    render(createElement(LiteGradeCard, { grade: record, stale: false }));
    expect(screen.getByTestId("grade-score").textContent).toContain(
      V3.lite_score_out_of.replace(V3.lite_ph_n, "86"),
    );
    expect(screen.getByText(V3.lite_grade_dims_title)).toBeInTheDocument();
    expect(screen.getByTestId("grade-dim-relevance").textContent).toContain(
      V3.lite_grade_dim_relevance,
    );
    expect(screen.getByTestId("grade-dim-relevance").textContent).toContain("90");
    expect(screen.getByTestId("grade-dim-structure").textContent).toContain("82");
    expect(screen.getByTestId("grade-dim-evidence").textContent).toContain("78");
    expect(screen.getByTestId("grade-dim-job").textContent).toContain("88");
    expect(screen.getByTestId("grade-dim-delivery").textContent).toContain("84");
    const card = screen.getByTestId("grade-card");
    expect(card.textContent).toContain(V3.lite_grade_summary);
    expect(card.textContent).toContain("结论清晰，证据略薄。"); // i18n-ok: 测试夹具中文数据/断言
    expect(card.textContent).toContain(V3.lite_grade_strengths);
    expect(card.textContent).toContain("开头直接给结论"); // i18n-ok: 测试夹具中文数据/断言
    expect(card.textContent).toContain(V3.lite_grade_weaknesses);
    expect(card.textContent).toContain("缺少量化结果"); // i18n-ok: 测试夹具中文数据/断言
    expect(card.textContent).toContain(V3.lite_grade_suggestions);
    expect(card.textContent).toContain("压缩背景描述"); // i18n-ok: 测试夹具中文数据/断言
    expect(card.textContent).toContain(V3.lite_grade_sample);
    expect(card.textContent).toContain("我主导了增长项目"); // i18n-ok: 测试夹具中文数据/断言
    expect(card.textContent).not.toContain(V3.lite_grade_stale);
  });

  it("缺失评分/维度显示未评分与「—」，而不是 0", () => {
    // i18n-ok: 测试夹具中文数据/断言
    const record = buildGradeRecord(
      { dimensions: { relevance: 70 }, summary: "只给了部分维度" }, // i18n-ok: 测试夹具中文数据/断言
      { model: "m", mode: "direct" },
      SNAPSHOT,
      "T1",
    );
    render(createElement(LiteGradeCard, { grade: record, stale: false }));
    expect(screen.getByTestId("grade-score").textContent).toContain(V3.lite_grade_unscored);
    expect(screen.getByTestId("grade-score").textContent).not.toContain("0 / 100");
    expect(screen.getByTestId("grade-dim-relevance").textContent).toContain("70");
    expect(screen.getByTestId("grade-dim-structure").textContent).toContain(V3.lite_dash);
    expect(screen.getByTestId("grade-dim-structure").textContent).not.toContain("0");
    expect(screen.getByTestId("grade-card").textContent).toContain(V3.lite_grade_sample);
  });

  it("旧格式缺字段显示「—」；过期记录标注已过期且不把旧分数显示为当前评分", () => {
    // i18n-ok: 测试夹具中文数据/断言
    const legacy = { score: 88, suggestion: "旧建议", improved_answer: "旧示范" }; // i18n-ok: 测试夹具中文数据/断言
    render(createElement(LiteGradeCard, { grade: legacy, stale: true }));
    const card = screen.getByTestId("grade-card");
    expect(card.textContent).toContain(V3.lite_grade_stale);
    expect(screen.getByTestId("grade-score").textContent).toContain(V3.lite_grade_unscored);
    expect(screen.getByTestId("grade-score").textContent).not.toContain("88");
    for (const key of ["relevance", "structure", "evidence", "job", "delivery"]) {
      expect(screen.getByTestId(`grade-dim-${key}`).textContent).toContain(V3.lite_dash);
    }
    // Old text feedback stays visible below the stale warning.
    expect(card.textContent).toContain("旧建议"); // i18n-ok: 测试夹具中文数据/断言
    expect(card.textContent).toContain("旧示范"); // i18n-ok: 测试夹具中文数据/断言
  });
});

describe("R09 整场四维面试报告", () => {
  // i18n-ok: 测试夹具中文数据/断言
  it("展示综合评分、四维、依据、方向、时长、各轮问答与证据定位", () => {
    // i18n-ok: 测试夹具中文数据/断言
    const onReportRunner = vi.fn<() => void>();
    const onReview = vi.fn<() => void>();
    render(
      createElement(LiteRoomReport, {
        report: FULL_REPORT,
        answered: 2,
        total: 2,
        messages: MESSAGES,
        durationSeconds: 300,
        onReportRunner,
        onReview,
      }),
    );
    expect(screen.getByTestId("report-score").textContent).toContain(
      V3.lite_score_out_of.replace(V3.lite_ph_n, "84"),
    );
    expect(screen.getByText(V3.lite_report_dims_title)).toBeInTheDocument();
    expect(screen.getByTestId("report-dim-professional").textContent).toContain(
      V3.lite_report_dim_professional,
    );
    expect(screen.getByTestId("report-dim-professional").textContent).toContain("86");
    expect(screen.getByTestId("report-dim-delivery").textContent).toContain("80");
    expect(screen.getByTestId("report-dim-match").textContent).toContain("82");
    expect(screen.getByTestId("report-dim-depth").textContent).toContain("88");
    const report = screen.getByTestId("room-report");
    expect(report.textContent).toContain("整体稳健，深度追问表现好。"); // i18n-ok: 测试夹具中文数据/断言
    expect(report.textContent).toContain(V3.lite_report_basis);
    expect(report.textContent).toContain("第1轮项目介绍结构清晰"); // i18n-ok: 测试夹具中文数据/断言
    expect(report.textContent).toContain(V3.lite_report_focus);
    expect(report.textContent).toContain("量化成果表达"); // i18n-ok: 测试夹具中文数据/断言
    expect(report.textContent).toContain("岗位关键词覆盖不足"); // i18n-ok: 测试夹具中文数据/断言
    expect(screen.getByTestId("report-duration").textContent).toContain(V3.lite_report_duration);
    expect(screen.getByTestId("report-duration").textContent).toContain("05:00");

    // Q&A section pairs questions with actual answers; evidence is located on round 1 only.
    const qa = screen.getByTestId("report-qa");
    expect(qa.textContent).toContain(V3.lite_report_qa);
    const first = screen.getByTestId("report-qa-1").textContent ?? "";
    expect(first).toContain("请介绍一个项目"); // i18n-ok: 测试夹具中文数据/断言
    expect(first).toContain("我负责了增长项目，转化率提升到 15%"); // i18n-ok: 测试夹具中文数据/断言
    expect(first).toContain(V3.lite_report_evidence);
    expect(first).toContain("背景清晰"); // i18n-ok: 测试夹具中文数据/断言
    const second = screen.getByTestId("report-qa-2").textContent ?? "";
    expect(second).toContain("为什么选择这个方案？"); // i18n-ok: 测试夹具中文数据/断言
    expect(second).toContain("因为成本更低且可复用"); // i18n-ok: 测试夹具中文数据/断言
    // "第2轮" in basis locates evidence on the second answer too.
    expect(second).toContain(V3.lite_report_evidence);
    expect(screen.queryByText(V3.lite_room_no_score)).toBeNull();
    expect(screen.queryByText(V3.lite_report_no_answers)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: V3.lite_room_ai_report }));
    expect(onReportRunner).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: V3.lite_room_start_review }));
    expect(onReview).toHaveBeenCalledTimes(1);
  });

  it("未评分报告显示未评分与「—」，不是 0 分", () => {
    // i18n-ok: 测试夹具中文数据/断言
    render(
      createElement(LiteRoomReport, {
        report: { answered: 2, total: 2, _state: { elapsed: 75 } },
        answered: 2,
        total: 2,
        messages: MESSAGES,
        onReportRunner: vi.fn<() => void>(),
        onReview: vi.fn<() => void>(),
      }),
    );
    expect(screen.getByTestId("report-score").textContent).toContain(V3.lite_grade_unscored);
    expect(screen.getByTestId("report-score").textContent).not.toContain("0 / 100");
    expect(screen.getByText(V3.lite_room_no_score)).toBeInTheDocument();
    for (const key of ["professional", "delivery", "match", "depth"]) {
      expect(screen.getByTestId(`report-dim-${key}`).textContent).toContain(V3.lite_dash);
    }
    expect(screen.getByTestId("report-duration").textContent).toContain("01:15");
    expect(screen.getByTestId("report-basis").textContent).toContain(V3.lite_dash);
    expect(screen.getByTestId("report-focus").textContent).toContain(V3.lite_dash);
  });

  it("没有任何有效回答时不产生分数并提示无有效回答", () => {
    // i18n-ok: 测试夹具中文数据/断言
    render(
      createElement(LiteRoomReport, {
        report: {
          graded: true,
          score: 90,
          dimensions: { professional: 90, delivery: 90, match: 90, depth: 90 },
          summary: "不应显示为有效评分", // i18n-ok: 测试夹具中文数据/断言
        },
        answered: 0,
        total: 3,
        messages: [
          message({
            id: 1,
            role: "assistant",
            content: "第一题：请介绍你自己。", // i18n-ok: 测试夹具中文数据/断言
            context: { kind: "question", index: 0 },
          }),
        ],
        durationSeconds: 0,
        onReportRunner: vi.fn<() => void>(),
        onReview: vi.fn<() => void>(),
      }),
    );
    expect(screen.getByText(V3.lite_report_no_answers)).toBeInTheDocument();
    expect(screen.getByTestId("report-score").textContent).toContain(V3.lite_grade_unscored);
    expect(screen.getByTestId("report-score").textContent).not.toContain("90 / 100");
    expect(screen.getByTestId("report-dim-professional").textContent).toContain(V3.lite_dash);
    expect(screen.getByTestId("report-qa").textContent).toContain(V3.lite_dash);
  });

  it("旧报告（无四维/无依据）仍可展示原字段，维度显示「—」", () => {
    // i18n-ok: 测试夹具中文数据/断言
    render(
      createElement(LiteRoomReport, {
        report: {
          graded: true,
          score: 86,
          summary: "旧报告总评", // i18n-ok: 测试夹具中文数据/断言
          strengths: ["结构清晰"], // i18n-ok: 测试夹具中文数据/断言
          weaknesses: ["缺少数据"], // i18n-ok: 测试夹具中文数据/断言
          suggestions: ["多练习"], // i18n-ok: 测试夹具中文数据/断言
          questions: ["当时为什么选这个方案？"], // i18n-ok: 测试夹具中文数据/断言
          _state: { elapsed: 600 },
        },
        answered: 1,
        total: 2,
        messages: MESSAGES.slice(0, 2),
        onReportRunner: vi.fn<() => void>(),
        onReview: vi.fn<() => void>(),
      }),
    );
    expect(screen.getByTestId("report-score").textContent).toContain("86 / 100");
    expect(screen.getByTestId("report-dim-professional").textContent).toContain(V3.lite_dash);
    expect(screen.getByTestId("report-duration").textContent).toContain("10:00");
    const report = screen.getByTestId("room-report");
    expect(report.textContent).toContain("旧报告总评"); // i18n-ok: 测试夹具中文数据/断言
    expect(report.textContent).toContain("结构清晰"); // i18n-ok: 测试夹具中文数据/断言
    expect(report.textContent).toContain("多练习"); // i18n-ok: 测试夹具中文数据/断言
  });
});

describe("R09 题库练习页批改过期标记（组件集成）", () => {
  // i18n-ok: 测试夹具中文数据/断言
  function bankOf(grade: Json): BankRecord {
    return {
      id: 1,
      job_id: null,
      job_title: "",
      company: "",
      resume_id: null,
      resume_title: "",
      groups: [
        {
          type: "base",
          questions: [
            {
              question: "请介绍一个项目", // i18n-ok: 测试夹具中文数据/断言
              type: "base",
              reference_answer: "STAR 结构", // i18n-ok: 测试夹具中文数据/断言
              user_answer: "我负责了增长项目", // i18n-ok: 测试夹具中文数据/断言
              grade,
              answer_history: [
                { score: 86, answer: "我负责了增长项目", feedback: "旧反馈", at: "T1" }, // i18n-ok: 测试夹具中文数据/断言
              ],
            },
            {
              question: "你最大的缺点是什么？", // i18n-ok: 测试夹具中文数据/断言
              type: "base",
              reference_answer: "",
              user_answer: "有时过于追求细节", // i18n-ok: 测试夹具中文数据/断言
            },
          ],
        },
      ],
      model: "m",
      created_at: "",
      updated_at: "",
    };
  }

  function mountPractice(bank: BankRecord) {
    const platform = { db: {} } as unknown as BrowserPlatform;
    const v3 = {
      message: { warning: () => undefined, error: () => undefined, success: () => undefined },
    } as unknown as V3ContextValue;
    return render(
      createElement(
        AntdApp,
        null,
        createElement(BrowserPlatformProvider, {
          platform,
          children: createElement(
            V3Context.Provider,
            { value: v3 },
            createElement(LiteBankPractice, {
              bank,
              onBack: () => undefined,
              onSaved: () => undefined,
            }),
          ),
        }),
      ),
    );
  }

  it("重开已保存批改显示五维与分数；修改作答后立即标注已过期且不再把旧分当有效分", () => {
    // i18n-ok: 测试夹具中文数据/断言
    const grade = buildGradeRecord(RESULT, { model: "m", mode: "direct" }, SNAPSHOT, "T1");
    mountPractice(bankOf(grade));

    const cards = screen.getAllByTestId("grade-card");
    expect(cards).toHaveLength(1);
    expect(screen.getByTestId("grade-score").textContent).toContain("86 / 100");
    expect(screen.getByTestId("grade-dim-evidence").textContent).toContain("78");
    expect(screen.queryByText(V3.lite_grade_stale)).toBeNull();
    // The second question has no grade card, history of the first one stays visible.
    expect(screen.getByText(/旧反馈/)).toBeInTheDocument(); // i18n-ok: 测试夹具中文数据/断言

    const answers = screen.getAllByLabelText(V3.lite_iv_bank_answer_ph) as HTMLTextAreaElement[];
    expect(answers).toHaveLength(2);
    fireEvent.change(answers[0], { target: { value: "我换了另一个项目案例" } }); // i18n-ok: 测试夹具中文数据/断言

    expect(screen.getByText(V3.lite_grade_stale)).toBeInTheDocument();
    expect(screen.getByTestId("grade-score").textContent).toContain(V3.lite_grade_unscored);
    expect(screen.getByTestId("grade-score").textContent).not.toContain("86 / 100");
    expect(screen.getByTestId("grade-dim-relevance").textContent).toContain(V3.lite_dash);
  });

  it("旧数据没有快照的批改记录显示为已过期，但保留历史与文本反馈", () => {
    // i18n-ok: 测试夹具中文数据/断言
    mountPractice(bankOf({ score: 88, suggestion: "旧建议", improved_answer: "旧示范" })); // i18n-ok: 测试夹具中文数据/断言
    expect(screen.getByText(V3.lite_grade_stale)).toBeInTheDocument();
    const card = screen.getByTestId("grade-card");
    expect(card.textContent).toContain("旧建议"); // i18n-ok: 测试夹具中文数据/断言
    expect(screen.getByTestId("grade-score").textContent).not.toContain("88");
  });
});
