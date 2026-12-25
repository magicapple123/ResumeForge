// SPDX-License-Identifier: Apache-2.0
/** 插入目标纯规则：4 栏白名单、可读 label、点选要点下标（与后端 texts 口径一致）。 */
import { describe, expect, it } from "vitest";
import { emptyDocument, makeEntry, makeSection } from "../../../test/documentHarness";
import type { ResumeDocument, ResumeItem } from "../../../types/resumeDocument";
import {
  INSERT_SECTIONS,
  collectInsertTargets,
  findTargetByKey,
  resolveInsertSelection,
  targetKey,
} from "./insertTarget";

const titleField = (id: string, value: string): ResumeItem => ({
  kind: "field",
  id,
  key: "company",
  label: "",
  value,
  placement: "title",
  show_label: false,
  solo: false,
  format: "text",
  wrap: "none",
  body_style: "paragraph",
});
const textItem = (id: string, text: string, hidden = false): ResumeItem => ({
  kind: "text",
  id,
  style: "bullet",
  text,
  hidden,
});

const DOC: ResumeDocument = {
  ...emptyDocument("zh-CN"),
  sections: [
    makeSection("education", "entries", [
      makeEntry([titleField("edu_title", "Example University")], { id: "edu1" }),
    ]),
    makeSection("experience", "entries", [
      makeEntry(
        [
          titleField("exp_title", "Acme"),
          textItem("t1", "first"),
          textItem("t_hidden", "hidden", true),
          textItem("t2", "second"),
        ],
        { id: "exp1" },
      ),
      makeEntry([textItem("t3", "hidden entry")], { id: "exp_hidden", hidden: true }),
      makeEntry([textItem("t4", "untitled")], { id: "exp_noid" }),
    ]),
    makeSection("projects", "entries", [
      makeEntry([titleField("proj_title", "ResumeForge")], { id: "proj1" }),
    ]),
    makeSection("skills", "inline", [
      makeEntry([titleField("skill_title", "Python")], { id: "skill1" }),
    ]),
  ],
};

describe("collectInsertTargets", () => {
  it("只收 4 个要点板块的可见条目，label 含可读板块名与条目名", () => {
    expect(INSERT_SECTIONS).toEqual(["education", "experience", "campus_experience", "projects"]);
    const targets = collectInsertTargets(DOC);
    expect(targets.map((t) => t.key)).toEqual([
      targetKey("education", "edu1"),
      targetKey("experience", "exp1"),
      targetKey("experience", "exp_noid"),
      targetKey("projects", "proj1"),
    ]);
    const exp = targets.find((t) => t.entryId === "exp1");
    expect(exp?.label).toContain("Acme");
    expect(exp?.label).not.toContain("exp1");
    expect(exp?.label).not.toContain("experience.");
    const untitled = targets.find((t) => t.entryId === "exp_noid");
    expect(untitled?.label).not.toBe(exp?.label);
    expect(targets.some((t) => t.entryId === "exp_hidden")).toBe(false);
    expect(targets.some((t) => t.section === "skills")).toBe(false);
  });
});

describe("resolveInsertSelection", () => {
  it("选中某条要点：返回条目目标 + 下标 + 1（跳过隐藏文本）", () => {
    const selection = resolveInsertSelection(DOC, "experience.exp1.t2");
    expect(selection?.target.entryId).toBe("exp1");
    expect(selection?.pointIndex).toBe(2);
    expect(resolveInsertSelection(DOC, "experience.exp1.t1")?.pointIndex).toBe(1);
  });

  it("只选条目 / 选字段项：返回目标但不传 point_index", () => {
    expect(resolveInsertSelection(DOC, "experience.exp1")?.pointIndex).toBeNull();
    expect(resolveInsertSelection(DOC, "experience.exp1.exp_title")?.pointIndex).toBeNull();
  });

  it("不在白名单栏目、页眉或指向隐藏条目时返回 null（由 UI 解释原因）", () => {
    expect(resolveInsertSelection(DOC, "header.doc_name")).toBeNull();
    expect(resolveInsertSelection(DOC, "skills.skill1.skill_title")).toBeNull();
    expect(resolveInsertSelection(DOC, "experience.exp_hidden.t3")).toBeNull();
    expect(resolveInsertSelection(DOC, "experience")).toBeNull();
    expect(resolveInsertSelection(DOC, null)).toBeNull();
  });
});

describe("findTargetByKey", () => {
  it("按 key 找目标；找不到返回 null", () => {
    const targets = collectInsertTargets(DOC);
    expect(findTargetByKey(targets, targetKey("projects", "proj1"))?.label).toContain(
      "ResumeForge",
    );
    expect(findTargetByKey(targets, "missing")).toBeNull();
    expect(findTargetByKey(targets, null)).toBeNull();
  });
});
