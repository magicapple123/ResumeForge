import { describe, expect, it } from "vitest";
import type { SqlParam } from "../../core/sqlite";
import type { BrowserPlatform } from "../../platform/contracts";
import { SEARCH_LIMIT_PER_KIND } from "./searchQuery";
import { searchAll } from "./searchRepository";

const BS = String.fromCharCode(92);

type TableKey =
  | "job"
  | "resume_record"
  | "profile_field_preference"
  | "profile_entry"
  | "application_track"
  | "interview_experience"
  | "interview_review_record"
  | "user_file";

interface Call {
  sql: string;
  params: SqlParam[];
}

function makePlatform(rowsByTable: Partial<Record<TableKey, unknown[]>> = {}) {
  const calls: Call[] = [];
  const platform = {
    db: {
      all: async (sql: string, params: SqlParam[] = []) => {
        calls.push({ sql, params });
        for (const [table, rows] of Object.entries(rowsByTable)) {
          if (sql.includes(`FROM ${table}`)) return rows;
        }
        return [];
      },
    },
  } as unknown as BrowserPlatform;
  return { platform, calls };
}

const ROOT_ROWS: Partial<Record<TableKey, unknown[]>> = {
  profile_field_preference: [{ field_id: "projects.description" }],
  job: [
    {
      id: 11,
      title: "前端工程师",
      company: "示例科技",
      description: "负责 React 前端开发。" + "很长的描述。".repeat(40),
      requirements: "熟悉 TypeScript",
      note: "",
      total_count: 23,
    },
  ],
  resume_record: [
    {
      id: 21,
      title: "前端简历",
      job_title: "前端工程师",
      company: "示例科技",
      note: "投递用简历",
      total_count: 1,
    },
  ],
  profile_entry: [
    {
      id: 31,
      entry_id: "entry-31",
      section_key: "educations",
      values: JSON.stringify({ "educations.school": "示例大学", "educations.major": "计算机科学" }),
      total_count: 1,
    },
  ],
  application_track: [
    {
      id: 41,
      company: "示例科技",
      title: "前端工程师",
      stage_note: "一面",
      note: "等待反馈",
      next_action: "跟进",
      total_count: 1,
    },
  ],
  interview_experience: [
    {
      id: 51,
      title: "前端面经",
      company: "示例科技",
      position: "前端工程师",
      content: "问了 React 原理。".repeat(20),
      total_count: 1,
    },
  ],
  interview_review_record: [
    {
      id: 61,
      job_title: "前端工程师",
      company: "示例科技",
      resume_title: "前端简历",
      questions_text: "讲讲 React 状态管理",
      total_count: 2,
    },
  ],
  user_file: [
    {
      id: 71,
      original_name: "示例作品集.pdf",
      mime: "application/pdf",
      size: 2048,
      total_count: 1,
    },
  ],
};

describe("searchAll", () => {
  it("does not query anything for an empty or whitespace-only keyword", async () => {
    const { platform, calls } = makePlatform(ROOT_ROWS);
    expect(await searchAll(platform, "   ")).toEqual({ term: "", groups: [], total: 0 });
    expect(calls).toHaveLength(0);
  });

  it("groups all seven entities, keeps per-group totals and builds deep links", async () => {
    const { platform, calls } = makePlatform(ROOT_ROWS);
    const response = await searchAll(platform, "  示例  ");
    expect(response.term).toBe("示例");
    expect(response.groups.map((group) => group.kind)).toEqual([
      "job",
      "resume",
      "profile",
      "tracker",
      "interview_experience",
      "interview_review",
      "material",
    ]);
    const query = new URLSearchParams({ q: "示例" }).toString();
    const byKind = Object.fromEntries(response.groups.map((group) => [group.kind, group]));
    expect(byKind.job.total).toBe(23);
    expect(byKind.job.items).toHaveLength(1);
    expect(byKind.job.items[0]).toMatchObject({
      id: 11,
      title: "前端工程师",
      summary: "示例科技",
      href: `/jobs?${query}`,
    });
    expect(byKind.resume.items[0]).toMatchObject({
      id: 21,
      title: "前端简历",
      summary: "示例科技",
      href: `/resumes?${query}`,
    });
    expect(byKind.profile.items[0]).toMatchObject({
      id: 31,
      title: "示例大学",
      summary: "示例大学",
      href: "/profile?section=educations&entry=entry-31",
      sectionKey: "educations",
    });
    expect(byKind.tracker.items[0]).toMatchObject({
      id: 41,
      title: "前端工程师",
      summary: "示例科技",
      href: "/tracker",
    });
    expect(byKind.interview_experience.items[0]).toMatchObject({
      id: 51,
      title: "前端面经",
      summary: "示例科技",
      href: "/interview",
    });
    expect(byKind.interview_review.items[0]).toMatchObject({
      id: 61,
      title: "前端工程师",
      summary: "示例科技",
      href: "/interview",
    });
    expect(byKind.interview_review.total).toBe(2);
    expect(byKind.material.items[0]).toMatchObject({
      id: 71,
      title: "示例作品集.pdf",
      summary: "application/pdf · 2 KB",
      href: `/materials?${new URLSearchParams({ q: "示例作品集.pdf" }).toString()}`,
    });
    expect(response.total).toBe(23 + 1 + 1 + 1 + 1 + 2 + 1);
    expect(calls).toHaveLength(8);
  });

  it("passes the escaped literal pattern and per-entity LIMIT to every query with ESCAPE", async () => {
    const { platform, calls } = makePlatform();
    const response = await searchAll(platform, "  50%_x  ");
    const pattern = "%50" + BS + "%" + BS + "_x%";
    expect(response.total).toBe(0);
    expect(response.groups).toHaveLength(7);
    expect(response.groups.every((group) => group.items.length === 0 && group.total === 0)).toBe(
      true,
    );
    for (const call of calls.filter((item) => item.sql.includes("LIKE"))) {
      expect(call.sql).toContain("ESCAPE '" + BS + "'");
      expect(call.params).toContain(pattern);
      expect(call.params[call.params.length - 1]).toBe(SEARCH_LIMIT_PER_KIND);
      expect(call.params.filter((param) => param === pattern).length).toBeGreaterThanOrEqual(1);
    }
  });

  it("excludes hidden plus private/photo profile fields from matching and passes them as parameters", async () => {
    const { platform, calls } = makePlatform(ROOT_ROWS);
    await searchAll(platform, "示例");
    const profileCall = calls.find((call) => call.sql.includes("FROM profile_entry"));
    expect(profileCall).toBeDefined();
    expect(profileCall!.sql).toContain("j.key NOT IN (?, ?, ?)");
    expect(profileCall!.sql).toContain('json_each(e."values")');
    expect(profileCall!.params.slice(0, 3)).toEqual([
      "projects.description",
      "basic_info.photo",
      "credentials.credential_number",
    ]);
    expect(profileCall!.params.slice(-2)).toEqual(["%示例%", SEARCH_LIMIT_PER_KIND]);
    const hiddenCall = calls.find((call) => call.sql.includes("FROM profile_field_preference"));
    expect(hiddenCall?.sql).toContain("hidden = 1");
  });

  it("hides basic-info contact values from profile snippets while still returning the match", async () => {
    const { platform, calls } = makePlatform({
      profile_field_preference: [{ field_id: "projects.description" }],
      profile_entry: [
        {
          id: 32,
          entry_id: "entry-32",
          section_key: "basic_info",
          values: JSON.stringify({
            "basic_info.phone": "13800138000",
            "basic_info.city": "上海",
            "projects.description": "隐藏项目",
          }),
          total_count: 1,
        },
        {
          id: 33,
          entry_id: "entry-33",
          section_key: "basic_info",
          values: JSON.stringify({ "basic_info.phone": "13800138000" }),
          total_count: 1,
        },
      ],
    });
    const response = await searchAll(platform, "13800138000");
    const profile = response.groups.find((group) => group.kind === "profile");
    expect(profile?.items).toHaveLength(2);
    expect(profile?.items[0]).toMatchObject({
      id: 32,
      title: "",
      summary: "",
      href: "/profile?section=basic_info&entry=entry-32",
    });
    expect(profile?.items[1]).toMatchObject({
      id: 33,
      title: "",
      summary: "",
      href: "/profile?section=basic_info&entry=entry-33",
    });
    const serializedItems = JSON.stringify(profile?.items);
    expect(serializedItems).not.toContain("13800138000");
    expect(serializedItems).not.toContain("隐藏项目");
    expect(
      calls.find((call) => call.sql.includes("FROM profile_entry"))?.params.slice(0, 2),
    ).toEqual(["projects.description", "basic_info.photo"]);
  });

  it("matches interview review questions via json_each and keeps the summary bounded", async () => {
    const { platform } = makePlatform({
      interview_review_record: [
        {
          id: 62,
          job_title: "后端工程师",
          company: "某公司",
          resume_title: "后端简历",
          questions_text: "请讲讲 React 状态管理。".repeat(20),
          total_count: 1,
        },
      ],
    });
    const response = await searchAll(platform, "React");
    const review = response.groups.find((group) => group.kind === "interview_review");
    expect(review?.items[0].title).toBe("后端工程师");
    expect(review?.items[0].summary).toContain("React");
    expect(Array.from(review?.items[0].summary ?? "").length).toBeLessThanOrEqual(120);
  });

  it("falls back to the shown count when total_count is missing and includes recent-first ordering SQL", async () => {
    const { platform, calls } = makePlatform({
      user_file: [{ id: 72, original_name: "a.txt", mime: "text/plain", size: 3 }],
    });
    const response = await searchAll(platform, "a");
    const material = response.groups.find((group) => group.kind === "material");
    expect(material?.total).toBe(1);
    const materialCall = calls.find((call) => call.sql.includes("FROM user_file"));
    expect(materialCall?.sql).toContain("ORDER BY created_at DESC, id DESC");
    expect(materialCall?.sql).toContain("LIMIT ?");
  });
});
