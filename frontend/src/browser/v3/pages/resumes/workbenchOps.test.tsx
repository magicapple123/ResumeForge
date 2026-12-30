// SPDX-License-Identifier: Apache-2.0
/** R12 workbench structure, entry, field and phrase operations. */
import { describe, expect, it } from "vitest";
import { isAcceptedPhoto, photoDataUrl } from "./photoUpload";
import {
  addEntry,
  addEntryField,
  addSection,
  ensureEntryField,
  moveEntry,
  moveEntryItem,
  moveSection,
  removeEntry,
  removeEntryItem,
  removeSection,
  renameSection,
  sectionBreak,
  sectionHidden,
  setSectionBreak,
  setSectionHidden,
  updateEntryItem,
  withContact,
  withHeader,
} from "./workbenchDoc";
import { appendPhraseDoc, clock } from "./workbenchOps";
import { emptyWork } from "./workbenchTypes";
import { sample } from "./workbenchTestKit";

describe("R12 structure, entry and phrase operations", () => {
  it("adds, renames, reorders, hides and removes sections immutably", () => {
    const work = sample();
    const doc = work.doc;
    const added = addSection(doc, "自定义栏目"); // i18n-ok: 测试夹具中文数据
    expect(added.doc.sections[added.doc.sections.length - 1].key).toBe(added.key);
    expect(doc.sections.some((s) => s.key === added.key)).toBe(false);

    const renamed = renameSection(doc, "projects", "项目精选"); // i18n-ok: 测试夹具中文数据
    expect(renamed.sections.find((s) => s.key === "projects")?.title).toBe("项目精选"); // i18n-ok: 测试夹具中文数据
    expect(doc.sections.find((s) => s.key === "projects")?.title).toBe(work.doc.sections[3].title);

    const moved = moveSection(doc, "educations", -1);
    expect(moved.sections[0].key).toBe("educations");
    expect(moved.sections[1].key).toBe("summary");
    expect(moveSection(doc, "summary", -1)).toBe(doc);
    expect(moveSection(doc, "skills", 1)).toBe(doc);

    const hidden = setSectionHidden(doc, "projects", true);
    expect(sectionHidden(hidden.sections[3])).toBe(true);
    expect(sectionHidden(setSectionHidden(hidden, "projects", false).sections[3])).toBe(false);
    const brk = setSectionBreak(doc, "projects", true);
    expect(sectionBreak(brk, "projects")).toBe(true);
    expect(sectionBreak(doc, "projects")).toBe(false);
    expect(removeSection(doc, "projects").sections.some((s) => s.key === "projects")).toBe(false);
    expect(removeSection(doc, "missing")).toBe(doc);
  });

  it("manages entries, fields, lists and body offsets without losing siblings", () => {
    const work = sample();
    let doc = work.doc;
    const addedEntry = addEntry(doc, "experiences");
    doc = addedEntry.doc;
    expect(doc.sections[2].entries).toHaveLength(3);
    expect(moveEntry(doc, "experiences", addedEntry.entryId, -1).sections[2].entries[1].id).toBe(
      addedEntry.entryId,
    );
    expect(moveEntry(doc, "experiences", addedEntry.entryId, 1)).toEqual(doc);

    const ensured = ensureEntryField(doc, "experiences", addedEntry.entryId, "title");
    const again = ensureEntryField(ensured.doc, "experiences", addedEntry.entryId, "title");
    expect(again.itemId).toBe(ensured.itemId);
    expect(again.doc).toBe(ensured.doc);
    doc = updateEntryItem(ensured.doc, "experiences", addedEntry.entryId, ensured.itemId, {
      value: "新增公司", // i18n-ok: 测试夹具中文数据
    });
    expect(
      doc.sections[2].entries.find((e) => e.id === addedEntry.entryId)?.items[0],
    ).toMatchObject({ value: "新增公司" }); // i18n-ok: 测试夹具中文数据
    const existingTitle = ensureEntryField(doc, "experiences", "exp1", "title");
    expect(existingTitle.itemId).toBe(
      doc.sections[2].entries[0].items.find((i) => i.kind === "field" && i.placement === "title")
        ?.id,
    );

    const withField = addEntryField(doc, "experiences", addedEntry.entryId, "补充字段"); // i18n-ok: 测试夹具中文数据
    const target = withField.sections[2].entries.find((e) => e.id === addedEntry.entryId);
    const items = target?.items ?? [];
    expect(items[items.length - 1]).toMatchObject({ placement: "trail", label: "补充字段" }); // i18n-ok: 测试夹具中文数据
    const movedItem = moveEntryItem(
      withField,
      "experiences",
      addedEntry.entryId,
      items[items.length - 1].id,
      -1,
    );
    expect(
      movedItem.sections[2].entries.find((e) => e.id === addedEntry.entryId)?.items.length,
    ).toBe(2);
    const removedItem = removeEntryItem(
      withField,
      "experiences",
      addedEntry.entryId,
      items[items.length - 1].id,
    );
    expect(
      removedItem.sections[2].entries.find((e) => e.id === addedEntry.entryId)?.items,
    ).toHaveLength(1);
    expect(removeEntry(doc, "experiences", addedEntry.entryId).sections[2].entries).toHaveLength(2);
  });

  it("updates header name and splits/clears contacts", () => {
    const work = sample();
    const created = withHeader(emptyWork("x").doc, "name", "name", "姓名", "张三"); // i18n-ok: 测试夹具中文数据
    expect(created.header.items.find((i) => i.placement === "name")?.value).toBe("张三"); // i18n-ok: 测试夹具中文数据
    const updated = withHeader(created, "name", "name", "姓名", "李四"); // i18n-ok: 测试夹具中文数据
    expect(updated.header.items.filter((i) => i.placement === "name")).toHaveLength(1);
    expect(updated.header.items.find((i) => i.placement === "name")?.value).toBe("李四"); // i18n-ok: 测试夹具中文数据
    const contacts = withContact(work.doc, "a@b.c | 138-0000-0000 · 北京\ngithub.com/x"); // i18n-ok: 测试夹具中文数据
    expect(
      contacts.header.items.filter((i) => i.placement === "contact").map((i) => i.value),
    ).toEqual([
      "a@b.c",
      "138-0000-0000",
      "北京", // i18n-ok: 测试夹具中文数据
      "github.com/x",
    ]);
    expect(withContact(contacts, "").header.items.some((i) => i.placement === "contact")).toBe(
      false,
    );
  });

  it("appends phrases as bullets to the selected section (creating an entry when empty)", () => {
    const doc = sample().doc;
    const before = JSON.stringify(doc);
    const nextDoc = appendPhraseDoc(doc, "projects", "新的表达要点"); // i18n-ok: 测试夹具中文数据
    expect(JSON.stringify(doc)).toBe(before);
    const items = nextDoc.sections[3].entries[0].items;
    expect(items[items.length - 1]).toMatchObject({
      kind: "text",
      style: "bullet",
      text: "新的表达要点", // i18n-ok: 测试夹具中文数据
      hidden: false,
    });
    expect(items[items.length - 1].id).not.toBe(items[0].id);

    const empty = sample();
    empty.doc.sections[3].entries = [];
    const created = appendPhraseDoc(empty.doc, "projects", "empty target"); // i18n-ok: 测试夹具中文数据
    expect(created.sections[3].entries).toHaveLength(1);
    expect(created.sections[3].entries[0].layout).toMatchObject({ head: "stacked" });
    expect(created.sections[3].entries[0].hidden).toBe(false);
    expect(appendPhraseDoc(doc, "missing", "x")).toBe(doc);
  });

  it("formats undo clock labels and validates photo uploads", async () => {
    expect(clock(new Date(2026, 0, 1, 9, 5, 7).getTime())).toBe("09:05:07");
    expect(isAcceptedPhoto({ type: "image/png", size: 10 })).toBe(true);
    expect(isAcceptedPhoto({ type: "image/jpeg", size: 10 })).toBe(true);
    expect(isAcceptedPhoto({ type: "image/webp", size: 10 })).toBe(true);
    expect(isAcceptedPhoto({ type: "image/gif", size: 10 })).toBe(false);
    expect(isAcceptedPhoto({ type: "image/png", size: 2 * 1024 * 1024 + 1 })).toBe(false);
    const file = new File([new Uint8Array([137, 80, 78, 71])], "a.png", { type: "image/png" });
    const url = await photoDataUrl(file);
    expect(url?.startsWith("data:image/png;base64,")).toBe(true);
    const textFile = new File(["x"], "a.txt", { type: "text/plain" });
    expect(await photoDataUrl(textFile)).toBeNull();
  });
});
