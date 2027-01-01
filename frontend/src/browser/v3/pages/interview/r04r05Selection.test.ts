// SPDX-License-Identifier: Apache-2.0
/** R04/R07: same-named jobs/resumes/sessions must stay distinguishable and carry database ids. */
import { describe, expect, it } from "vitest";
import {
  GENERIC_JOB_VALUE,
  NO_RESUME_VALUE,
  NO_SELECTION_VALUE,
  ROUND_VALUES,
  effectiveRounds,
  idFromOptionValue,
  jobOptionLabel,
  jobSelectOptions,
  resumeOptionLabel,
  resumeSelectOptions,
  sessionOptionLabel,
  sessionSelectOptions,
} from "./liteBankRepo";
import type { InterviewSession, LiteJob, LiteResume } from "./liteRepoShared";

function job(id: number, title: string, company: string): LiteJob {
  return {
    id,
    title,
    company,
    location: "",
    salary: "",
    job_type: "",
    description: "",
    requirements: "",
    additional_info: "",
    tags: "",
  };
}

function resume(id: number, title: string): LiteResume {
  return { id, title, content: "" };
}

function session(patch: Partial<InterviewSession>): InterviewSession {
  return {
    id: 1,
    title: "",
    job_id: null,
    job_title: "",
    company: "",
    resume_id: null,
    resume_title: "",
    job_material_name: "",
    job_material_text: "",
    resume_material_name: "",
    resume_material_text: "",
    duration_seconds: 0,
    interview_type: "",
    difficulty: "",
    interviewer_style: "",
    rounds: 6,
    rounds_min: null,
    persona: "",
    focus: "",
    status: "active",
    follow_up_closed_at: null,
    report: {},
    model: "manual",
    created_at: "",
    updated_at: "",
    ...patch,
  };
}

describe("R04 同名的岗位 / 简历选择器", () => {
  const jobs = [
    job(21, "高级产品经理", "青山科技有限公司"),
    job(22, "高级产品经理", "大海科技有限公司"),
  ];

  it("以数据库 id 作为选项 value，同名岗位各自可选", () => {
    const options = jobSelectOptions(jobs, "通用练习");
    expect(options.map((item) => item.value)).toEqual(["21", "22", GENERIC_JOB_VALUE]);
    expect(options[0].label).toBe("高级产品经理 · 青山科技有限公司");
    expect(options[1].label).toBe("高级产品经理 · 大海科技有限公司");
    expect(new Set(options.map((item) => item.value)).size).toBe(3);
    expect(new Set(options.map((item) => item.label)).size).toBe(3);
  });

  it("`value` 与展示文案解耦：选第二个岗位不会回落到第一个", () => {
    const options = jobSelectOptions(jobs, "通用练习");
    const picked = options.find((item) => item.value === "22");
    expect(picked?.label).toBe("高级产品经理 · 大海科技有限公司");
    // 反过来按 id 查回来仍是第二个岗位，按展示文案找也唯一
    expect(jobs.find((item) => String(item.id) === picked?.value)?.company).toBe(
      "大海科技有限公司",
    );
    expect(options.filter((item) => item.label === picked?.label)).toHaveLength(1);
  });

  it("岗位标题与公司都相同时再加 `#id` 兜底区分", () => {
    const twins = [job(31, "产品经理", "同一公司"), job(32, "产品经理", "同一公司")];
    const options = jobSelectOptions(twins, "通用练习");
    expect(options[0].label).toBe("产品经理 · 同一公司 · #31");
    expect(options[1].label).toBe("产品经理 · 同一公司 · #32");
  });

  it("岗位缺标题 / 缺公司时仍有可读且稳定的文案", () => {
    expect(jobOptionLabel(job(41, "", "只有公司"))).toBe("只有公司");
    expect(jobOptionLabel(job(42, "只有标题", ""))).toBe("只有标题");
    expect(jobOptionLabel(job(43, "", ""))).toBe("#43");
  });

  it("同名简历以 `#id` 区分，value 是简历 id", () => {
    const resumes = [resume(7, "张三-产品经理"), resume(8, "张三-产品经理")];
    expect(resumeSelectOptions(resumes, "不关联简历")).toEqual([
      { value: NO_RESUME_VALUE, label: "不关联简历" },
      { value: "7", label: "张三-产品经理 · #7" },
      { value: "8", label: "张三-产品经理 · #8" },
    ]);
    expect(resumeOptionLabel(resume(9, ""))).toBe("#9");
  });

  it("没有岗位或简历时仍返回稳定哨兵项", () => {
    expect(jobSelectOptions([], "通用练习")).toEqual([
      { value: GENERIC_JOB_VALUE, label: "通用练习" },
    ]);
    expect(resumeSelectOptions([], "不关联简历")).toEqual([
      { value: NO_RESUME_VALUE, label: "不关联简历" },
    ]);
    expect(GENERIC_JOB_VALUE).not.toBe(NO_RESUME_VALUE);
  });

  it("idFromOptionValue 只接受数据库 id，哨兵值回落到 null", () => {
    expect(idFromOptionValue("22")).toBe(22);
    expect(idFromOptionValue(GENERIC_JOB_VALUE)).toBeNull();
    expect(idFromOptionValue(NO_SELECTION_VALUE)).toBeNull();
    expect(idFromOptionValue("")).toBeNull();
    expect(idFromOptionValue("12abc")).toBeNull();
  });

  it("面试场次选择器以场次 id 为值，并用公司快照区分同名场次", () => {
    const sessions = [
      session({
        id: 5,
        title: "高级产品经理 综合面",
        job_title: "高级产品经理",
        company: "青山科技有限公司",
      }),
      session({
        id: 6,
        title: "高级产品经理 综合面",
        job_title: "高级产品经理",
        company: "大海科技有限公司",
      }),
    ];
    const options = sessionSelectOptions(sessions, "未关联", "通用练习");
    expect(options.map((item) => item.value)).toEqual([NO_SELECTION_VALUE, "5", "6"]);
    expect(options[1].label).toBe("高级产品经理 综合面 · 青山科技有限公司");
    expect(options[2].label).toBe("高级产品经理 综合面 · 大海科技有限公司");
  });

  it("场次标题已含公司时不再重复追加", () => {
    const titled = session({
      id: 7,
      title: "高级产品经理 · 青山科技有限公司 综合面",
      job_title: "高级产品经理",
      company: "青山科技有限公司",
    });
    expect(sessionOptionLabel(titled, "通用练习")).toBe("高级产品经理 · 青山科技有限公司 综合面");
    expect(
      sessionOptionLabel(session({ id: 8, title: "", job_title: "", company: "" }), "通用练习"),
    ).toBe("通用练习");
  });
});

describe("R07 轮次设置", () => {
  it("轮次可选 3～12 共 10 项，默认 6 在其中", () => {
    expect(ROUND_VALUES).toHaveLength(10);
    expect(ROUND_VALUES[0]).toBe("3");
    expect(ROUND_VALUES[ROUND_VALUES.length - 1]).toBe("12");
    expect(ROUND_VALUES).toContain("6");
  });

  it("实际轮次不超过题库可用题数", () => {
    expect(effectiveRounds(12, 12)).toBe(12);
    expect(effectiveRounds(12, 5)).toBe(5);
    expect(effectiveRounds(6, 4)).toBe(4);
    expect(effectiveRounds(3, 5)).toBe(3);
    expect(effectiveRounds(Number.NaN, 4)).toBe(4);
    expect(effectiveRounds(0, 4)).toBe(4);
    expect(effectiveRounds(6, 0)).toBe(0);
  });
});
