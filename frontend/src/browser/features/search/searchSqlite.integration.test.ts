import { describe, expect, it } from "vitest";
// Real SQLite WASM integration: validates the LIKE/JSON1/window SQL and user_file writes against
// the desktop-shaped schema (no runtime files, no mocks for the SQL layer).
import { initSqlEngine, SqliteConnection } from "../../core/sqlite";
import type { SqlParam } from "../../core/sqlite";
import type { BrowserPlatform, DbSession } from "../../platform/contracts";
import {
  deleteMaterialRecord,
  loadMaterials,
  removeMaterialAsset,
  uploadMaterialFile,
} from "../materials/repository";
import { searchAll } from "./searchRepository";

const SHA = "b".repeat(64);

function asciiJson(value: unknown): string {
  return JSON.stringify(value).replace(
    /[^\u0020-\u007e]/g,
    (char) => "\\u" + char.charCodeAt(0).toString(16).padStart(4, "0"),
  );
}

async function setup() {
  const engine = await initSqlEngine();
  const conn = new SqliteConnection(engine);
  conn.exec(`
    CREATE TABLE job (id INTEGER PRIMARY KEY, title TEXT DEFAULT '', company TEXT DEFAULT '', description TEXT DEFAULT '', requirements TEXT DEFAULT '', note TEXT DEFAULT '', created_at TEXT, deleted_at TEXT);
    CREATE TABLE resume_record (id INTEGER PRIMARY KEY, title TEXT DEFAULT '', job_title TEXT DEFAULT '', company TEXT DEFAULT '', note TEXT DEFAULT '', draft INTEGER DEFAULT 0, created_at TEXT, deleted_at TEXT);
    CREATE TABLE profile_entry (id INTEGER PRIMARY KEY, entry_id TEXT, section_key TEXT, "values" TEXT, created_at TEXT, deleted_at TEXT);
    CREATE TABLE profile_field_preference (id INTEGER PRIMARY KEY, section_key TEXT, field_id TEXT, hidden INTEGER DEFAULT 0);
    CREATE TABLE application_track (id INTEGER PRIMARY KEY, company TEXT DEFAULT '', title TEXT DEFAULT '', stage_note TEXT DEFAULT '', note TEXT DEFAULT '', next_action TEXT DEFAULT '', created_at TEXT, deleted_at TEXT);
    CREATE TABLE interview_experience (id INTEGER PRIMARY KEY, title TEXT DEFAULT '', company TEXT DEFAULT '', position TEXT DEFAULT '', content TEXT DEFAULT '', created_at TEXT, deleted_at TEXT);
    CREATE TABLE interview_review_record (id INTEGER PRIMARY KEY, job_title TEXT DEFAULT '', company TEXT DEFAULT '', resume_title TEXT DEFAULT '', questions TEXT DEFAULT '[]', created_at TEXT, deleted_at TEXT);
    CREATE TABLE user_file (id INTEGER PRIMARY KEY, sha256 TEXT, disk_name TEXT, original_name TEXT, mime TEXT, size INTEGER, source_type TEXT, source_ref TEXT, sources_json TEXT, created_at TEXT);
  `);
  const insert = (sql: string, params: SqlParam[]) => conn.run(sql, params);
  insert("INSERT INTO job VALUES (?, ?, ?, ?, ?, ?, ?, ?)", [
    1,
    "前端工程师",
    "示例科技",
    '负责 React "50%_x" 开发',
    "TypeScript",
    "",
    "2026-12-28 10:00:00",
    null,
  ]);
  insert("INSERT INTO job VALUES (?, ?, ?, ?, ?, ?, ?, ?)", [
    2,
    "隐藏岗位",
    "示例科技",
    "React deleted",
    "",
    "",
    "2026-12-28 10:00:00",
    "2026-12-28 11:00:00",
  ]);
  insert("INSERT INTO resume_record VALUES (?, ?, ?, ?, ?, ?, ?, ?)", [
    11,
    "前端简历",
    "前端工程师",
    "示例科技",
    "React 投递备注",
    0,
    "2026-12-28 10:00:00",
    null,
  ]);
  insert("INSERT INTO resume_record VALUES (?, ?, ?, ?, ?, ?, ?, ?)", [
    12,
    "草稿 React",
    "前端工程师",
    "示例科技",
    "",
    1,
    "2026-12-28 10:00:00",
    null,
  ]);
  insert("INSERT INTO resume_record VALUES (?, ?, ?, ?, ?, ?, ?, ?)", [
    13,
    "已删 React",
    "前端工程师",
    "示例科技",
    "",
    0,
    "2026-12-28 10:00:00",
    "2026-12-28 11:00:00",
  ]);
  insert("INSERT INTO profile_field_preference VALUES (?, ?, ?, ?)", [
    1,
    "projects",
    "projects.description",
    1,
  ]);
  insert(
    'INSERT INTO profile_entry (id, entry_id, section_key, "values", created_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?)',
    [
      21,
      "entry-21",
      "educations",
      asciiJson({ "educations.school": "示例大学", "educations.major": "计算机科学" }),
      "2026-12-28 10:00:00",
      null,
    ],
  );
  insert(
    'INSERT INTO profile_entry (id, entry_id, section_key, "values", created_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?)',
    [
      22,
      "entry-22",
      "projects",
      asciiJson({ "projects.description": "React 隐藏项目", "projects.name": "可见项目" }),
      "2026-12-28 10:00:00",
      null,
    ],
  );
  insert(
    'INSERT INTO profile_entry (id, entry_id, section_key, "values", created_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?)',
    [
      23,
      "entry-23",
      "basic_info",
      asciiJson({ "basic_info.phone": "13800138000" }),
      "2026-12-28 10:00:00",
      null,
    ],
  );
  insert("INSERT INTO application_track VALUES (?, ?, ?, ?, ?, ?, ?, ?)", [
    31,
    "示例科技",
    "前端工程师",
    "一面",
    "等待 React 反馈",
    "跟进",
    "2026-12-28 10:00:00",
    null,
  ]);
  insert("INSERT INTO interview_experience VALUES (?, ?, ?, ?, ?, ?, ?)", [
    41,
    "前端面经",
    "示例科技",
    "前端工程师",
    "React 原理",
    "2026-12-28 10:00:00",
    null,
  ]);
  insert("INSERT INTO interview_review_record VALUES (?, ?, ?, ?, ?, ?, ?)", [
    51,
    "前端工程师",
    "示例科技",
    "React 简历",
    '["讲讲 React 状态管理"]',
    "2026-12-28 10:00:00",
    null,
  ]);
  insert("INSERT INTO user_file VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", [
    61,
    "c".repeat(64),
    "disk-61.pdf",
    "示例作品集.pdf",
    "application/pdf",
    2048,
    "material",
    "material:attachment",
    "[]",
    "2026-12-28 10:00:00",
  ]);
  const filesMap = new Map<string, Uint8Array>();
  const platform = {
    datasets: { activeId: () => "ds-1" },
    db: {
      all: async (sql: string, params: SqlParam[] = []) => conn.all(sql, params),
      get: async (sql: string, params: SqlParam[] = []) => conn.get(sql, params),
      mutate: async <T>(work: (tx: DbSession) => Promise<T> | T): Promise<T> => {
        conn.exec("BEGIN IMMEDIATE;");
        const tx: DbSession = {
          all: async (sql, params = []) => conn.all(sql, params),
          get: async (sql, params = []) => conn.get(sql, params),
          run: async (sql, params = []) => conn.run(sql, params),
          exec: async (sql) => conn.exec(sql),
        };
        try {
          const result = await work(tx);
          conn.exec("COMMIT;");
          return result;
        } catch (error) {
          conn.exec("ROLLBACK;");
          throw error;
        }
      },
    },
    files: {
      sha256: async () => SHA,
      put: async (_datasetId: string, _category: string, name: string, bytes: Uint8Array) => {
        filesMap.set(name, bytes);
        return { name, size: bytes.byteLength, sha256: SHA };
      },
      read: async (_datasetId: string, _category: string, name: string) =>
        filesMap.get(name) ?? null,
      list: async () =>
        [...filesMap.entries()].map(([name, bytes]) => ({
          category: "user_files",
          name,
          size: bytes.byteLength,
          sha256: SHA,
        })),
      delete: async (_datasetId: string, _category: string, name: string) => {
        filesMap.delete(name);
      },
    },
  } as unknown as BrowserPlatform;
  return { conn, platform, filesMap };
}

describe("T10 real SQLite integration", () => {
  it("executes the real search SQL against the desktop-shaped schema", async () => {
    const { conn, platform } = await setup();
    try {
      const react = await searchAll(platform, "React");
      const totals = Object.fromEntries(react.groups.map((group) => [group.kind, group.total]));
      expect(totals).toEqual({
        job: 1,
        resume: 1,
        profile: 0,
        tracker: 1,
        interview_experience: 1,
        interview_review: 1,
        material: 0,
      });
      const review = react.groups.find((group) => group.kind === "interview_review");
      expect(review?.items[0].summary).toContain("React");
      const questionOnly = await searchAll(platform, "状态管理");
      const questionReview = questionOnly.groups.find((group) => group.kind === "interview_review");
      expect(questionReview?.total).toBe(1);
      expect(questionReview?.items[0].summary).toContain("状态管理");

      const all = await searchAll(platform, "示例");
      expect(all.groups.map((group) => group.total)).toEqual([1, 1, 1, 1, 1, 1, 1]);
      const profile = all.groups.find((group) => group.kind === "profile");
      expect(profile?.items[0]).toMatchObject({
        id: 21,
        title: "示例大学",
        summary: "示例大学",
        href: "/profile?section=educations&entry=entry-21",
      });

      const hidden = await searchAll(platform, "隐藏");
      expect(hidden.groups.find((group) => group.kind === "profile")?.total).toBe(0);

      const visible = await searchAll(platform, "可见项目");
      expect(visible.groups.find((group) => group.kind === "profile")?.items[0].title).toBe(
        "可见项目",
      );

      const percent = await searchAll(platform, "50%_x");
      expect(percent.groups.find((group) => group.kind === "job")?.total).toBe(1);
      const notWildcard = await searchAll(platform, "50%x");
      expect(notWildcard.groups.find((group) => group.kind === "job")?.total).toBe(0);

      const material = await searchAll(platform, "作品");
      expect(material.groups.find((group) => group.kind === "material")?.items[0]).toMatchObject({
        title: "示例作品集.pdf",
        summary: "application/pdf · 2 KB",
      });
    } finally {
      conn.close();
    }
  });

  it("uploads, dedupes, loads, deletes and counts shared disk_name rows in real SQLite", async () => {
    const { conn, platform, filesMap } = await setup();
    try {
      const bytes = new TextEncoder().encode("hello");
      const fixedNow = () => new Date("2026-12-28T13:42:30Z");
      const uploaded = await uploadMaterialFile(
        platform,
        { name: "C:\\docs\\测试 报告.pdf", mime: "application/pdf", bytes },
        fixedNow,
      );
      expect(uploaded.status).toBe("uploaded");
      const record = uploaded.status === "uploaded" ? uploaded.record : null;
      expect(record).toMatchObject({
        id: 62,
        sha256: SHA,
        diskName: "bbbbbbbbbbbbbbbb-测试_报告.pdf",
        originalName: "测试_报告.pdf",
        mime: "application/pdf",
        size: 5,
        createdAt: "2026-12-28 13:42:30",
      });
      const now = () => new Date("2026-12-28T13:43:00Z");
      const duplicate = await uploadMaterialFile(
        platform,
        {
          name: "另外的名字.pdf",
          mime: "application/pdf",
          bytes: new TextEncoder().encode("different bytes"),
        },
        now,
      );
      expect(duplicate.status).toBe("duplicate");
      const rowCount = conn.get<{ count: number }>("SELECT COUNT(*) AS count FROM user_file");
      expect(Number(rowCount?.count)).toBe(2);

      filesMap.set("orphan.bin", new Uint8Array([9]));
      const loaded = await loadMaterials(platform, "ds-1");
      expect(loaded.records.map((item) => item.id).sort((a, b) => a - b)).toEqual([61, 62]);
      expect(loaded.orphans).toEqual([{ name: "orphan.bin", size: 1, sha256: SHA }]);

      const shared = await deleteMaterialRecord(platform, 62);
      expect(shared).toEqual({
        removed: true,
        diskName: "bbbbbbbbbbbbbbbb-测试_报告.pdf",
        referencesRemaining: 0,
      });
      await removeMaterialAsset(platform, "ds-1", shared.diskName);
      expect(filesMap.has(shared.diskName)).toBe(false);
      const after = await loadMaterials(platform, "ds-1");
      expect(after.records.map((item) => item.id)).toEqual([61]);
      expect(after.orphans).toEqual([{ name: "orphan.bin", size: 1, sha256: SHA }]);
    } finally {
      conn.close();
    }
  });
});
