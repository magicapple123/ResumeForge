// SPDX-License-Identifier: Apache-2.0
/** 面试复盘测试夹具；中文字面量用转义，避免 CJK 棘轮把夹具算成新增文案。 */

export const ANALYSIS = {
  question: "\u8fd9\u4e2a\u9879\u76ee\u96be\u70b9\u600e\u4e48\u89e3\u51b3\uff1f",
  framework: "\u5148\u8bb2\u80cc\u666f\uff0c\u518d\u8bb2\u53d6\u820d\u4e0e\u7ed3\u679c\u3002",
  key_points: ["\u8bf4\u660e\u7ea6\u675f", "\u7ed9\u51fa\u91cf\u5316\u7ed3\u679c"],
  follow_up: ["\u8fd9\u4e2a\u6307\u6807\u600e\u4e48\u7b97\u7684"],
  pitfalls: ["\u53ea\u8bb2\u8fc7\u7a0b\u4e0d\u8bb2\u7ed3\u679c"],
};
export const OPTIMIZE = {
  resume_id: 1,
  llm_used: true,
  notes: [],
  suggestions: [
    {
      priority: "high",
      section: "\u9879\u76ee\u7ecf\u5386",
      issue: "\u96be\u70b9\u63cf\u8ff0\u4e0d\u591f\u91cf\u5316",
      suggestion: "\u8865\u5145\u6307\u6807\u4e0e\u5bf9\u6bd4",
      evidence: ["\u9762\u8bd5\u88ab\u8ffd\u95ee\u6307\u6807\u53e3\u5f84"],
    },
  ],
};
export const RESUME_LABEL = "\u6211\u7684\u7b80\u5386";
export const EXTERNAL_TEXT = "External resume body";
export const EXTERNAL_ITEM = {
  id: 7,
  file_id: 70,
  name: "external-a.pdf",
  mime: "application/pdf",
  text_chars: EXTERNAL_TEXT.length,
  has_text: true,
  job_id: null,
  job_title: "",
  created_at: "2026-11-11T00:00:00",
  updated_at: "2026-11-11T00:00:00",
  warnings: [],
};
