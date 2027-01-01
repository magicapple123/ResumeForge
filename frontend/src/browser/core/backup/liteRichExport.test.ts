// SPDX-License-Identifier: Apache-2.0
/**
 * Lite → desktop migration fixture: build a rich, realistic Lite library (same-name jobs,
 * resumes, profile, question bank, interview session/messages, review, AI task, phrase,
 * attachment) and export it through the real Lite backup builder. When
 * `REWORK_LITE_BACKUP_OUT` is set the archive is written to disk so the desktop backend's
 * real importer can consume it in an isolated directory.
 */
import "fake-indexeddb/auto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error Node builtin: @types/node is not installed, but vitest runs in Node.
import { writeFileSync } from "node:fs";
import { JOB_INSERT_SQL, jobParams } from "../../test/desktopFixture";
import { closeConnection, emptyTemplate, openWorkspace, testEngine } from "../../test/env";
import { sha256Hex } from "../hash";
import { BrowserBackupService } from "../../platform/backupService";
import type { Workspace } from "../../test/env";
import type { SqlEngine } from "../sqlite";

let engine: SqlEngine;
let template: Uint8Array;
let ws: Workspace;

type Col = { name: string; type: string; notnull: number; dflt_value: string | null; pk: number };

async function insertRow(target: Workspace, table: string, overrides: Record<string, unknown>) {
  const cols = await target.db.all<Col>(`PRAGMA table_info(${table})`);
  const names: string[] = [];
  const values: unknown[] = [];
  for (const col of cols) {
    if (col.name in overrides) {
      names.push(col.name);
      values.push(overrides[col.name]);
      continue;
    }
    if (col.pk) continue;
    if (!col.notnull || col.dflt_value !== null) continue;
    const type = col.type.toUpperCase();
    names.push(col.name);
    if (type.includes("INT") || type.includes("BOOL")) values.push(0);
    else if (type.includes("JSON")) values.push("{}");
    else values.push("");
  }
  const placeholders = names.map(() => "?").join(", ");
  return target.db.run(
    `INSERT INTO ${table} (${names.join(", ")}) VALUES (${placeholders})`,
    values as never[],
  );
}

async function addJob(target: Workspace, title: string, company: string, index: number) {
  const params = jobParams(title, index);
  params[1] = company;
  await target.db.run(JOB_INSERT_SQL, params);
  const row = await target.db.get<{ id: number }>(
    "SELECT id FROM job WHERE title = ? AND company = ? ORDER BY id DESC LIMIT 1",
    [title, company],
  );
  return row!.id;
}

async function addResume(target: Workspace, title: string, company: string) {
  await target.db.run(
    "INSERT INTO resume_record (title, job_title, company, content, warnings, source, favorite, model, tone, enhancement_enabled, enhancement_level, parse_error, created_at) VALUES (?, ?, ?, ?, '[]', 'manual', 0, 'manual', 'professional', 0, 'standard', '', '2026-12-30 10:00:00')",
    [
      title,
      "高级产品经理",
      company,
      JSON.stringify({ blocks: [{ type: "header", name: "林晓舟" }] }),
    ],
  );
  const row = await target.db.get<{ id: number }>(
    "SELECT id FROM resume_record WHERE title = ? ORDER BY id DESC LIMIT 1",
    [title],
  );
  return row!.id;
}

const ASSET_TEXT = "synthetic-attachment-bytes-v1";

beforeAll(async () => {
  engine = await testEngine();
  template = await emptyTemplate();
  ws = await openWorkspace({ engine, template });
  const qingshan = await addJob(ws, "高级产品经理", "青山科技有限公司", 0);
  const dahai = await addJob(ws, "高级产品经理", "大海科技有限公司", 1);
  await addJob(ws, "数据分析师", "星河数据", 2);
  const resumeA = await addResume(ws, "林晓舟-产品经理", "青山科技有限公司");
  const resumeB = await addResume(ws, "林晓舟-产品经理", "大海科技有限公司");

  await insertRow(ws, "user_profile", {
    id: 1,
    name: "林晓舟",
    phone: "13800000000",
    email: "lin@example.com",
    city: "上海",
    target_city: "上海",
    job_intent: "高级产品经理",
  });
  await ws.db.run(
    "INSERT INTO resume_phrase (text, created_at, updated_at) VALUES (?, '2026-12-30 10:00:00', '2026-12-30 10:00:00')",
    ["负责从需求分析到上线的端到端产品设计"],
  );

  const groups = [
    {
      type: "基础题",
      questions: [
        {
          id: "q-1",
          question: "请介绍一个你主导的产品项目，并说明你的贡献。",
          purpose: "考察项目经验",
          answer_hint: "STAR 结构",
          answer: "参考回答 A",
          key_points: ["背景", "行动", "结果"],
          sample_phrasing: "我主导了……",
          my_answer: "我在上一家公司主导了会员体系改版。",
          review: { score: 82, summary: "结构清晰" },
          unknown_ext: { keep: true },
        },
        {
          id: "q-2",
          question: "你如何评估一个需求是否值得做？",
          purpose: "考察判断力",
          answer_hint: "收益-成本-风险",
          answer: "参考回答 B",
          key_points: ["价值", "成本"],
          sample_phrasing: "我会先看……",
          my_answer: "",
          review: null,
        },
      ],
    },
  ];
  await ws.db.run(
    "INSERT INTO question_bank_record (job_id, job_title, company, resume_id, resume_title, groups, model, created_at, updated_at, deleted_at) VALUES (?, '高级产品经理', '大海科技有限公司', ?, '林晓舟-产品经理', ?, 'manual', '2026-12-30 10:05:00', '2026-12-30 10:05:00', NULL)",
    [dahai, resumeB, JSON.stringify(groups)],
  );

  await insertRow(ws, "interview_session", {
    id: 1,
    title: "高级产品经理 · 大海科技有限公司 综合面",
    job_id: dahai,
    job_title: "高级产品经理",
    company: "大海科技有限公司",
    resume_id: resumeB,
    resume_title: "林晓舟-产品经理",
    rounds: 6,
    status: "finished",
    duration_seconds: 420,
    interview_type: "综合面",
    difficulty: "适中",
    interviewer_style: "严谨专业",
    report: JSON.stringify({ score: 84, summary: "整体稳健", answers: 4 }),
    created_at: "2026-12-30 10:10:00",
    updated_at: "2026-12-30 10:17:00",
  });
  await ws.db.run(
    "INSERT INTO interview_message (session_id, role, phase, content, context, status, error, created_at) VALUES (1, 'assistant', 'question', '请做一下自我介绍。', ?, 'ok', '', '2026-12-30 10:10:00')",
    [JSON.stringify({ kind: "question", index: 0 })],
  );
  await ws.db.run(
    "INSERT INTO interview_message (session_id, role, phase, content, context, status, error, created_at) VALUES (1, 'user', 'answer', '我是有五年经验的产品经理。', '{}', 'ok', '', '2026-12-30 10:11:00')",
  );
  await insertRow(ws, "interview_review_record", {
    id: 1,
    job_id: dahai,
    job_title: "高级产品经理",
    company: "大海科技有限公司",
    resume_id: resumeB,
    resume_title: "林晓舟-产品经理",
    questions: JSON.stringify(["请做一下自我介绍。"]),
    analysis: JSON.stringify({ summary: "回答完整", strengths: ["表达清晰"] }),
    suggestions: JSON.stringify(["补充量化数据"]),
    model: "manual",
    created_at: "2026-12-30 11:00:00",
    updated_at: "2026-12-30 11:00:00",
  });
  await insertRow(ws, "job_match_analysis", {
    id: 1,
    job_id: dahai,
    job_title: "高级产品经理",
    company: "大海科技有限公司",
    result: JSON.stringify({ score: 78, advantages: ["B 端经验"] }),
    hard_gate: "{}",
    created_at: "2026-12-30 11:10:00",
    updated_at: "2026-12-30 11:10:00",
  });
  await insertRow(ws, "ai_task", {
    id: 1,
    status: "done",
    kind: "interview_review",
    label: "面试复盘",
    payload: JSON.stringify({ summary: "复盘结论" }),
    created_at: "2026-12-30 11:20:00",
  });

  const bytes = new TextEncoder().encode(ASSET_TEXT);
  const digest = await sha256Hex(bytes);
  const datasetId = ws.store.activeIdSync();
  await ws.store.putAsset({
    key: `${datasetId}\u0000user_files\u0000cv-export.png`,
    datasetId,
    category: "user_files",
    name: "cv-export.png",
    bytes: bytes.slice().buffer,
    size: bytes.byteLength,
    sha256: digest,
  });
  await insertRow(ws, "user_file", {
    id: 1,
    sha256: digest,
    disk_name: "cv-export.png",
    original_name: "cv-export.png",
    mime: "image/png",
    size: bytes.byteLength,
    source_type: "upload",
    source_ref: "",
    sources_json: "[]",
    created_at: "2026-12-30 11:30:00",
  });
  expect(qingshan).toBeTruthy();
  expect(resumeA).toBeTruthy();
}, 120_000);

afterAll(() => {
  closeConnection(ws);
});

describe("Lite rich backup export for desktop migration", () => {
  it("exports every module's data with the Lite marker and writes the archive on request", async () => {
    const service = new BrowserBackupService(ws.store, ws.db, ws.engine);
    const exported = await service.exportAll({ fileName: "lite-rich-backup.zip" });
    const summary = await service.librarySummary();
    expect(summary.jobs).toBe(3);
    expect(summary.resumes).toBe(2);
    expect(summary.profiles).toBe(1);
    expect(summary.questionBanks).toBe(1);
    expect(summary.interviewSessions).toBe(1);
    expect(exported.credentialStripping.apiKeyIncludedInSource).toBe(false);
    expect(exported.datasets[0].tableCounts.job).toBe(3);
    expect(exported.datasets[0].tableCounts.user_profile).toBe(1);
    expect(exported.datasets[0].assetCount).toBe(1);

    const preview = await service.inspect(exported.bytes);
    expect(preview.sourceEdition).toBe("lite");
    expect(preview.totalAssets).toBe(1);
    expect(preview.datasets[0].tableCounts.interview_session).toBe(1);

    const env = (process as unknown as { env: Record<string, string | undefined> }).env;
    const out = env.REWORK_LITE_BACKUP_OUT;
    if (out) writeFileSync(out, exported.bytes);
  });
});
