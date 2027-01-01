// SPDX-License-Identifier: Apache-2.0
/** R05: question banks link to jobs by id only, and question fields must survive every write. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Workspace } from "../../../test/env";
import { closeConnection, openWorkspace } from "../../../test/env";
import type { BrowserDatabasePort } from "../../../platform/contracts";
import {
  appendBankGroups,
  bankDisplayTitle,
  bankForJob,
  cloneGroups,
  createBank,
  listBanks,
  listLiteJobs,
  normalizeGroups,
  saveBankGroups,
} from "./liteBankRepo";
import type { BankGroup, BankRecord } from "./liteRepoShared";

function bank(patch: Partial<BankRecord>): BankRecord {
  return {
    id: 1,
    job_id: null,
    job_title: "",
    company: "",
    resume_id: null,
    resume_title: "",
    groups: [],
    model: "manual",
    created_at: "2026-12-20 10:00:00",
    updated_at: "2026-12-20 10:00:00",
    ...patch,
  };
}

/** Question bank snapshot carrying every documented field plus an unknown extension. */
function richGroups(): BankGroup[] {
  return [
    {
      type: "基础题",
      extra_group_flag: "keep-me",
      questions: [
        {
          id: "q-1",
          question: "请做自我介绍",
          purpose: "开场",
          answer_hint: "控制在两分钟",
          answer: "参考回答",
          key_points: ["经历", "动机"],
          sample_phrasing: "我曾负责…",
          my_answer: "我的作答",
          review: { score: 80, note: "结构清晰" },
          unknown_ext: { deep: [1, 2] },
        },
        {
          id: "q-2",
          question: "为什么选择我们公司",
          my_answer: "因为…",
          review: { note: "待补充" },
        },
      ],
    },
  ];
}

describe("R05 题库只按 job_id 关联", () => {
  const banks = [
    bank({
      id: 3,
      job_id: 21,
      job_title: "高级产品经理",
      company: "青山科技有限公司",
      updated_at: "2026-12-18 10:00:00",
    }),
    bank({
      id: 4,
      job_id: 22,
      job_title: "高级产品经理",
      company: "大海科技有限公司",
      updated_at: "2026-12-19 10:00:00",
    }),
  ];

  it("同名岗位各自取到自己的题库", () => {
    expect(bankForJob(banks, 21)?.id).toBe(3);
    expect(bankForJob(banks, 22)?.id).toBe(4);
  });

  it("只有同名题库而没有同 job_id 时视为无关联", () => {
    const onlyOther = [banks[1]];
    expect(bankForJob(onlyOther, 21)).toBeNull();
  });

  it("同岗位多个题库取最近更新的一个", () => {
    const duplicated = [
      bank({ id: 5, job_id: 21, updated_at: "2026-12-18 10:00:00" }),
      bank({ id: 6, job_id: 21, updated_at: "2026-12-21 10:00:00" }),
    ];
    expect(bankForJob(duplicated, 21)?.id).toBe(6);
  });

  it("无岗位的临时材料题库（job_id NULL）不会被任何岗位关联", () => {
    const temp = [bank({ id: 9, job_id: null, job_title: "通用练习", company: "" })];
    expect(bankForJob(temp, 21)).toBeNull();
    expect(bankForJob(temp, 22)).toBeNull();
    expect(bankForJob(temp, null)).toBeNull();
  });

  it("通用练习（无岗位）选择不关联任何题库", () => {
    expect(bankForJob(banks, null)).toBeNull();
  });

  it("关联岗位被删除后仍用快照标题展示，不会改绑", () => {
    const orphan = bank({
      id: 10,
      job_id: null,
      job_title: "高级产品经理",
      company: "大海科技有限公司",
    });
    expect(bankDisplayTitle(orphan, "通用练习")).toBe("高级产品经理 · 大海科技有限公司");
    expect(bankForJob([orphan], 21)).toBeNull();
  });

  it("快照字段为空时回退到通用文案", () => {
    expect(bankDisplayTitle(bank({ job_title: "", company: "" }), "通用练习")).toBe("通用练习");
    expect(bankDisplayTitle(bank({ job_title: "   ", company: "某公司" }), "通用练习")).toBe(
      "某公司",
    );
  });
});

describe("R05 题库题目字段完整性", () => {
  it("normalizeGroups 保留已知与未知的全部题目字段", () => {
    const [group] = normalizeGroups(richGroups());
    const original = richGroups()[0];
    expect(group.type).toBe("基础题");
    expect(group.extra_group_flag).toBe("keep-me");
    const first = group.questions[0];
    for (const key of Object.keys(original.questions[0])) {
      expect(first[key]).toEqual(original.questions[0][key]);
    }
    expect(first.type).toBe("基础题");
    expect(group.questions[1].my_answer).toBe("因为…");
    expect(group.questions[1].review).toEqual({ note: "待补充" });
  });

  it("序列化写入再读回后字段不丢", () => {
    const normalized = normalizeGroups(richGroups());
    const reloaded = normalizeGroups(JSON.parse(JSON.stringify(normalized)));
    expect(reloaded).toEqual(normalized);
  });

  it("追加只新增题目：既有题目的 id、作答、批改与未知字段原样保留", () => {
    const existing = normalizeGroups(richGroups());
    const before = cloneGroups(existing);
    const incoming = normalizeGroups([
      { type: "基础题", questions: ["请做自我介绍", "你如何做需求取舍", "你最大的短板"] },
    ]);
    const { added, groups } = appendBankGroups(existing, incoming);
    expect(added.flatMap((item) => item.questions).map((item) => item.question)).toEqual([
      "你如何做需求取舍",
      "你最大的短板",
    ]);
    expect(groups[0]).toEqual(existing[0]);
    expect(groups[0].questions[0].id).toBe("q-1");
    expect(groups[0].questions[0].my_answer).toBe("我的作答");
    expect(groups[0].questions[0].review).toEqual({ score: 80, note: "结构清晰" });
    expect(groups[0].questions[0].unknown_ext).toEqual({ deep: [1, 2] });
    expect(groups).toHaveLength(2);
    // 入参不被就地改写，便于失败时安全重试
    expect(existing).toEqual(before);
  });

  it("没有新题时只返回既有内容的副本", () => {
    const existing = normalizeGroups(richGroups());
    const { added, groups } = appendBankGroups(
      existing,
      normalizeGroups([{ type: "基础题", questions: ["请做自我介绍"] }]),
    );
    expect(added).toEqual([]);
    expect(groups).toEqual(existing);
    expect(groups[0]).not.toBe(existing[0]);
  });

  it("不同题库的同名题目互不影响：去重只在目标题库内生效", () => {
    const bankA = normalizeGroups(richGroups());
    const bankB = normalizeGroups(richGroups());
    const incoming = normalizeGroups([{ type: "基础题", questions: ["请做自我介绍", "新题"] }]);
    const { added } = appendBankGroups(bankA, incoming);
    expect(added.flatMap((item) => item.questions)).toHaveLength(1);
    expect(cloneGroups(bankB)).toEqual(bankB);
    expect(bankB[0].questions).toHaveLength(2);
  });
});

async function seedJob(db: BrowserDatabasePort, title: string, company: string): Promise<number> {
  const now = "2026-12-30 09:00:00";
  return db.mutate(async (tx) => {
    const result = await tx.run(
      "INSERT INTO job (title, company, location, salary, job_type, description, requirements, additional_info, keywords, source, source_url, posted_at, status, note, favorite, created_at, updated_at) VALUES (?, ?, '', '', '', '', '', '', '[]', '', '', '', '', '', 0, ?, ?)",
      [title, company, now, now],
    );
    return Number(result.lastInsertRowid);
  });
}

describe("R05 liteBankRepo 落库往返（真实 SQLite 工作区）", () => {
  let workspace: Workspace;
  let db: BrowserDatabasePort;

  beforeAll(async () => {
    workspace = await openWorkspace();
    db = workspace.db;
  });

  afterAll(() => {
    closeConnection(workspace);
  });

  it("同名岗位各建题库：按 job_id 读取，写入只影响目标题库", async () => {
    const qingshan = await seedJob(db, "高级产品经理", "青山科技有限公司");
    const dahai = await seedJob(db, "高级产品经理", "大海科技有限公司");
    const jobs = await listLiteJobs(db);
    expect(jobs.map((item) => item.company)).toEqual(
      expect.arrayContaining(["青山科技有限公司", "大海科技有限公司"]),
    );

    const qingshanBank = await createBank(db, {
      job_id: qingshan,
      job_title: "高级产品经理",
      company: "青山科技有限公司",
      resume_id: null,
      resume_title: "",
      groups: normalizeGroups(richGroups()),
      model: "manual",
    });
    const dahaiBank = await createBank(db, {
      job_id: dahai,
      job_title: "高级产品经理",
      company: "大海科技有限公司",
      resume_id: null,
      resume_title: "",
      groups: normalizeGroups(richGroups()),
      model: "manual",
    });

    const created = await listBanks(db);
    expect(bankForJob(created, qingshan)?.id).toBe(qingshanBank);
    expect(bankForJob(created, dahai)?.id).toBe(dahaiBank);
    expect(bankForJob(created, qingshan)?.company).toBe("青山科技有限公司");

    const target = created.find((item) => item.id === qingshanBank)!;
    const { added, groups } = appendBankGroups(
      target.groups,
      normalizeGroups([
        { type: "基础题", questions: [{ question: "请做自我介绍" }, "你如何做需求取舍"] },
      ]),
    );
    expect(added.flatMap((item) => item.questions)).toHaveLength(1);
    await saveBankGroups(db, target.id, groups, { model: "direct" });

    const after = await listBanks(db);
    const savedBank = after.find((item) => item.id === qingshanBank)!;
    const untouchedBank = after.find((item) => item.id === dahaiBank)!;

    // 既有题目的 id / 作答 / 批改 / 未知字段全部保留
    const [first] = savedBank.groups[0].questions;
    expect(first.id).toBe("q-1");
    expect(first.my_answer).toBe("我的作答");
    expect(first.review).toEqual({ score: 80, note: "结构清晰" });
    expect(first.unknown_ext).toEqual({ deep: [1, 2] });
    expect(savedBank.groups[0].extra_group_flag).toBe("keep-me");
    expect(savedBank.groups[0].questions).toHaveLength(2);
    expect(savedBank.groups.flatMap((item) => item.questions).map((item) => item.question)).toEqual(
      ["请做自我介绍", "为什么选择我们公司", "你如何做需求取舍"],
    );
    expect(savedBank.model).toBe("direct");
    // 关联关系不被追加动作改写
    expect(savedBank.job_id).toBe(qingshan);
    expect(savedBank.job_title).toBe("高级产品经理");
    expect(savedBank.company).toBe("青山科技有限公司");
    // 另一个同名岗位的题库完全不受影响
    expect(untouchedBank.job_id).toBe(dahai);
    expect(untouchedBank.groups[0].questions).toHaveLength(2);
    expect(untouchedBank.groups[0].questions[0].unknown_ext).toEqual({ deep: [1, 2] });
  });

  it("无岗位的临时材料题库保持 job_id NULL，删除岗位后题库仍可读", async () => {
    const tempId = await createBank(db, {
      job_id: null,
      job_title: "通用练习",
      company: "",
      resume_id: null,
      resume_title: "",
      groups: normalizeGroups([{ type: "基础题", questions: [{ question: "临时材料题" }] }]),
      model: "manual",
    });
    const afterTemp = await listBanks(db);
    const temp = afterTemp.find((item) => item.id === tempId)!;
    expect(temp.job_id).toBeNull();
    expect(bankForJob(afterTemp, 21)).toBeNull();
    expect(bankDisplayTitle(temp, "通用练习")).toBe("通用练习");

    const doomed = await seedJob(db, "数据分析师", "落日科技");
    const linkedId = await createBank(db, {
      job_id: doomed,
      job_title: "数据分析师",
      company: "落日科技",
      resume_id: null,
      resume_title: "",
      groups: normalizeGroups([{ type: "基础题", questions: [{ question: "指标异常如何排查" }] }]),
      model: "manual",
    });
    await db.mutate(async (tx) => {
      await tx.run("DELETE FROM job WHERE id = ?", [doomed]);
    });

    const orphaned = (await listBanks(db)).find((item) => item.id === linkedId)!;
    expect(orphaned).toBeTruthy();
    // 外键 ON DELETE SET NULL：题库不被删除，仍按存下的快照展示
    expect(orphaned.job_id === null || orphaned.job_id === doomed).toBe(true);
    expect(bankDisplayTitle(orphaned, "通用练习")).toBe("数据分析师 · 落日科技");

    // 追加题目不会把孤立的题库改绑到其它岗位
    const { groups } = appendBankGroups(
      orphaned.groups,
      normalizeGroups([{ type: "基础题", questions: ["新的补充题"] }]),
    );
    await saveBankGroups(db, orphaned.id, groups, { model: "manual" });
    const reread = (await listBanks(db)).find((item) => item.id === linkedId)!;
    expect(reread.job_id).toBe(orphaned.job_id);
    expect(reread.job_title).toBe("数据分析师");
    expect(reread.groups.flatMap((item) => item.questions).map((item) => item.question)).toEqual([
      "指标异常如何排查",
      "新的补充题",
    ]);
  });
});
