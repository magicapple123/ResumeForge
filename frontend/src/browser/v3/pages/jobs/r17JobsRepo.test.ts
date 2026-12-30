// SPDX-License-Identifier: Apache-2.0
/** R17 jobs core: tag search, hard delete with FK SET NULL, visible-only selection, edit retention. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { JOB_STATUS_CLOSED, JOB_STATUS_OPEN } from "../../../../types/job";
import { emptyJobInput, type JobInput } from "../../../features/jobs/jobFields";
import {
  createJob,
  getJob,
  hardDeleteJob,
  listJobs,
  updateJob,
} from "../../../features/jobs/repository";
import { closeConnection, openWorkspace, type Workspace } from "../../../test/env";
import { formatTagNames, jobInputFromForm, parseTagNames, toJobFormValues } from "./jobFormValues";
import {
  allVisibleSelected,
  pruneSelected,
  toggleSelected,
  visibleSelectedIds,
} from "./jobSelection";

let ws: Workspace;
let db: Workspace["db"];

beforeAll(async () => {
  ws = await openWorkspace();
  db = ws.db;
}, 60000);

afterAll(() => {
  if (ws) closeConnection(ws);
});

beforeEach(async () => {
  await db.run("DELETE FROM question_bank_record");
  await db.run("DELETE FROM job");
});

async function addJob(overrides: Partial<JobInput> = {}) {
  const created = await createJob(db, {
    ...emptyJobInput(),
    title: "产品经理", // i18n-ok: 测试夹具数据
    company: "星河科技", // i18n-ok: 测试夹具数据
    ...overrides,
  });
  if (!created) throw new Error("job insert failed");
  return created;
}

async function setTags(id: number, tags: { name: string }[]) {
  await db.run("UPDATE job SET keywords = ? WHERE id = ?", [JSON.stringify(tags), id]);
  const row = await getJob(db, id);
  if (!row) throw new Error("job missing after tag update");
  return row;
}

describe("R17 job repository search and hard delete", () => {
  it("finds jobs by tag name (keywords JSON) and still treats % literally", async () => {
    const tagged = await setTags((await addJob()).id, [{ name: "SaaS增长" }]);
    const plain = await addJob({ title: "后端开发", company: "蓝海网络" }); // i18n-ok: 测试夹具数据
    const percent = await addJob({ title: "100%远程支持", company: "百分比公司" }); // i18n-ok: 测试夹具数据

    const byTag = await listJobs(db, { q: "SaaS增长" });
    expect(byTag.items.map((job) => job.id)).toEqual([tagged.id]);
    expect(byTag.total).toBe(1);

    const byLiteral = await listJobs(db, { q: "100%" });
    expect(byLiteral.items.map((job) => job.id)).toEqual([percent.id]);
    expect(byLiteral.items.some((job) => job.id === plain.id)).toBe(false);
  });

  it("hard deletes a job permanently and lets foreign keys null dependent job_ids", async () => {
    const doomed = await addJob({ title: "同名岗位", company: "甲公司" }); // i18n-ok: 测试夹具数据
    const survivor = await addJob({ title: "同名岗位", company: "乙公司" }); // i18n-ok: 测试夹具数据
    await db.run(
      "INSERT INTO question_bank_record (job_id, job_title, company, resume_id, resume_title, groups, model, created_at, updated_at, deleted_at) VALUES (?, ?, ?, NULL, '', '[]', 'manual', '2026-12-30 10:00:00', '2026-12-30 10:00:00', NULL)",
      [doomed.id, doomed.title, doomed.company],
    );

    await expect(hardDeleteJob(db, doomed.id)).resolves.toBe(true);
    await expect(getJob(db, doomed.id)).resolves.toBeNull();
    await expect(hardDeleteJob(db, doomed.id)).resolves.toBe(false);

    const active = await listJobs(db, { q: "同名岗位" });
    expect(active.items.map((job) => job.id)).toEqual([survivor.id]);
    const bank = await db.get<{ job_id: number | null; job_title: string }>(
      "SELECT job_id, job_title FROM question_bank_record WHERE job_title = ?",
      [doomed.title],
    );
    expect(bank?.job_id).toBeNull();
    expect(bank?.job_title).toBe(doomed.title);
  });
});

describe("R17 job editor keeps untouched columns", () => {
  it("shows stored tags and keeps requirements/note/links/favorite when only the title changes", async () => {
    const created = await addJob({
      title: "前端开发",
      company: "星河科技",
      location: "杭州",
      salary: "20K-30K",
      job_type: "校招",
      description: "负责组件库建设",
      requirements: "熟悉 React 与 TypeScript",
      additional_info: "可远程",
      source_url: "https://example.com/job/1",
      note: "内推联系王老师",
      recognition_source: "图片识别",
      origin_source: "招聘截图",
      favorite: true,
    });
    const stored = await setTags(created.id, [{ name: "前端" }, { name: "React" }]);
    const values = toJobFormValues(stored);
    expect(values.tags).toBe("前端,React");
    expect(values.requirements).toBe(stored.requirements);
    expect(values.source_url).toBe(stored.source_url);
    expect(values.status).toBe(JOB_STATUS_OPEN);

    const input = jobInputFromForm(stored, { ...values, title: "  高级前端开发  " });
    expect(input.title).toBe("高级前端开发");
    const updated = await updateJob(db, stored.id, input);
    expect(updated).not.toBeNull();
    expect(updated?.requirements).toBe("熟悉 React 与 TypeScript");
    expect(updated?.additional_info).toBe("可远程");
    expect(updated?.note).toBe("内推联系王老师");
    expect(updated?.source_url).toBe("https://example.com/job/1");
    expect(updated?.origin_source).toBe("招聘截图");
    expect(updated?.favorite).toBe(true);
    expect(updated?.favorited_at).toBe(stored.favorited_at);
    // updateJob never touches keywords; the modal writes tags separately.
    expect(updated?.keywords.map((tag) => tag.name)).toEqual(["前端", "React"]);
  });

  it("normalises tag lists and fills protocol defaults for a new job", () => {
    expect(parseTagNames(" 前端 , React，前端,, ")).toEqual([{ name: "前端" }, { name: "React" }]);
    expect(formatTagNames(parseTagNames("a,b"))).toBe("a,b");
    const input = jobInputFromForm(null, {
      title: "  数据分析师 ",
      company: " 蓝海网络 ",
      status: JOB_STATUS_CLOSED,
    });
    expect(input.title).toBe("数据分析师");
    expect(input.company).toBe("蓝海网络");
    expect(input.status).toBe(JOB_STATUS_CLOSED);
    const blank = jobInputFromForm(null, { title: "测试岗", company: "甲公司" });
    expect(blank.status).toBe(JOB_STATUS_OPEN);
    expect(blank.job_type).not.toBe("");
  });
});

describe("R17 batch selection only counts visible rows", () => {
  const list = [{ id: 1 }, { id: 2 }, { id: 3 }];

  it("drops selected ids hidden by the current filter and orders by grid", () => {
    expect(visibleSelectedIds(list, [3, 9, 1])).toEqual([1, 3]);
    expect(pruneSelected(list, [2, 8])).toEqual([2]);
    expect(pruneSelected(list, [1, 2, 3])).toEqual([1, 2, 3]);
  });

  it("never reports all-selected for an empty grid or a partially hidden selection", () => {
    expect(allVisibleSelected([], [])).toBe(false);
    expect(allVisibleSelected(list, [1, 2])).toBe(false);
    expect(allVisibleSelected(list, [1, 2, 3])).toBe(true);
  });

  it("toggles ids without duplicates", () => {
    expect(toggleSelected([1], 2, true)).toEqual([1, 2]);
    expect(toggleSelected([1, 2], 1, false)).toEqual([2]);
  });
});
