// SPDX-License-Identifier: Apache-2.0
/**
 * #1 的版号映射：三件事被钉住。
 *
 * 1. 版号来自**组内位置**（最新一版编号最大），与 `ResumeVersionList` 同一规则；
 * 2. 按**简历 id** 对齐——组里两份同标题的简历也必须各拿各的号；
 * 3. 列表里不显示版号的单份简历**不进映射**（对比弹窗据此回落到原标题，不制造「第 1 版」）。
 */
import { describe, expect, it } from "vitest";
import { groupResumes } from "../../features/resume/list/resumeGroups";
import type { ResumeBrief } from "../../types";
import { buildVersionNumbers } from "./resumeVersionNumbers";

function resume(overrides: Partial<ResumeBrief> & { id: number }): ResumeBrief {
  return {
    title: `resume ${overrides.id}`,
    job_id: null,
    job_title: "",
    company: "",
    source: "manual",
    favorite: false,
    note: "",
    model: "",
    enhancement_enabled: false,
    enhancement_level: "balanced",
    template: "classic",
    format_name: "",
    format_config: {},
    page_limit: 1,
    font_scale: "standard",
    created_at: "2026-11-01T08:00:00",
    updated_at: "2026-11-01T08:00:00",
    delivery_count: 0,
    ...overrides,
  };
}

describe("buildVersionNumbers（#1）", () => {
  it("组内按更新时间倒序编号：最新的号最大", () => {
    const groups = groupResumes([
      resume({ id: 11, job_id: 7, job_title: "前端", updated_at: "2026-11-10T08:00:00" }),
      resume({ id: 12, job_id: 7, job_title: "前端", updated_at: "2026-11-09T08:00:00" }),
      resume({ id: 13, job_id: 7, job_title: "前端", updated_at: "2026-11-08T08:00:00" }),
    ]);

    expect(Object.fromEntries(buildVersionNumbers(groups))).toEqual({ 11: 3, 12: 2, 13: 1 });
  });

  it("同名记录按 id 各拿各的号：不按标题合并、也不按列表顺序重算", () => {
    const groups = groupResumes([
      resume({
        id: 21,
        job_id: 9,
        job_title: "后端",
        title: "同名简历",
        updated_at: "2026-11-05T08:00:00",
      }),
      resume({
        id: 22,
        job_id: 9,
        job_title: "后端",
        title: "同名简历",
        updated_at: "2026-11-06T08:00:00",
      }),
    ]);

    expect(buildVersionNumbers(groups).get(22)).toBe(2);
    expect(buildVersionNumbers(groups).get(21)).toBe(1);
  });

  it("跨岗位比较时各用所属组的版号", () => {
    const groups = groupResumes([
      resume({ id: 31, job_id: 7, job_title: "前端", updated_at: "2026-11-02T08:00:00" }),
      resume({ id: 32, job_id: 7, job_title: "前端", updated_at: "2026-11-03T08:00:00" }),
      resume({ id: 41, job_id: 9, job_title: "后端", updated_at: "2026-11-04T08:00:00" }),
      resume({ id: 42, job_id: 9, job_title: "后端", updated_at: "2026-11-05T08:00:00" }),
      resume({ id: 43, job_id: 9, job_title: "后端", updated_at: "2026-11-06T08:00:00" }),
    ]);

    const numbers = buildVersionNumbers(groups);
    expect(numbers.get(32)).toBe(2);
    expect(numbers.get(43)).toBe(3);
    expect(numbers.get(41)).toBe(1);
  });

  it("单份简历不进映射（列表里本来就不显示版号）", () => {
    const groups = groupResumes([resume({ id: 51, job_id: 3, job_title: "算法" })]);
    // 多版本组之外的单份记录：映射为空，调用方回落到原标题。
    expect(buildVersionNumbers(groups).has(51)).toBe(false);
  });
});
