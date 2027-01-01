// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { draftFromExtract, parseJobText } from "./jobTextParse";

describe("parseJobText", () => {
  it("parses labeled job posting text into reviewable fields", () => {
    const raw = [
      "岗位名称：高级产品经理",
      "公司名称：星河科技有限公司",
      "工作地点：北京",
      "薪资范围：25K-40K",
      "招聘类型：校招",
      "岗位职责",
      "1. 负责校园招聘产品的需求分析与方案设计",
      "2. 协调研发与设计团队推进版本迭代",
      "任职要求",
      "1. 本科及以上学历，计算机或相关专业优先",
      "2. 熟悉产品原型工具，具备良好沟通能力",
    ].join("\n"); // i18n-ok: 测试夹具中文数据
    const draft = parseJobText(raw);
    expect(draft.title).toBe("高级产品经理"); // i18n-ok: 测试夹具中文数据
    expect(draft.company).toBe("星河科技有限公司"); // i18n-ok: 测试夹具中文数据
    expect(draft.location).toBe("北京"); // i18n-ok: 测试夹具中文数据
    expect(draft.salary).toBe("25K-40K");
    expect(draft.job_type).toBe("校招"); // i18n-ok: 测试夹具中文数据
    expect(draft.description).toBe(
      "1. 负责校园招聘产品的需求分析与方案设计\n2. 协调研发与设计团队推进版本迭代", // i18n-ok: 测试夹具中文数据
    );
    expect(draft.requirements).toBe(
      "1. 本科及以上学历，计算机或相关专业优先\n2. 熟悉产品原型工具，具备良好沟通能力", // i18n-ok: 测试夹具中文数据
    );
    expect(draft.description).not.toContain("岗位职责"); // i18n-ok: 测试夹具中文数据
    expect(draft.requirements).not.toContain("任职要求"); // i18n-ok: 测试夹具中文数据
  });

  it("falls back to hints and cleans OCR punctuation spacing", () => {
    const raw =
      "高级产品经理\n星河科技有限公司\n北京\n25K-40K\n招聘类型：实习\n负责需求分析 ， 推动迭代\n"; // i18n-ok: 测试夹具中文数据
    const draft = parseJobText(raw);
    expect(draft.title).toBe("高级产品经理"); // i18n-ok: 测试夹具中文数据
    expect(draft.location).toBe("北京"); // i18n-ok: 测试夹具中文数据
    expect(draft.salary).toBe("25K-40K");
    expect(draft.job_type).toBe("实习"); // i18n-ok: 测试夹具中文数据
    expect(draft.description).toContain("需求分析，推动迭代"); // i18n-ok: 测试夹具中文数据
  });

  it("normalizes AI extraction drafts without inventing missing values", () => {
    const draft = draftFromExtract({
      title: "前端开发实习生", // i18n-ok: 测试夹具中文数据
      company: "",
      location: "天津", // i18n-ok: 测试夹具中文数据
      salary: "",
      job_type: "",
      description: "负责组件开发", // i18n-ok: 测试夹具中文数据
      requirements: "",
    });
    expect(draft.company).toBe("");
    expect(draft.title).toBe("前端开发实习生"); // i18n-ok: 测试夹具中文数据
  });
});
