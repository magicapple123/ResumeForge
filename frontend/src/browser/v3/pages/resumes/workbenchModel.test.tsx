// SPDX-License-Identifier: Apache-2.0
/** R12 workbench model regressions: hidden filtering, exports, paper blocks and fill. */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ResumeTextItem } from "../../../domain/resumeDocument";
import { buildBlocks } from "./paperBlocks";
import {
  buildResumeHtml,
  buildResumeJson,
  buildResumeMarkdown,
  jsonContainsPrivate,
  resumeFileName,
} from "./resumeExport";
import { buildChecks, plainSection } from "./workbenchChecks";
import {
  addSection,
  applyMarkToRuns,
  bodyFromText,
  bodyItemsLayout,
  bodyText,
  runsOf,
  toggleMarkOnEntry,
} from "./workbenchDoc";
import { applyWorkFields, buildFilledWork } from "./workbenchOps";
import { emptyWork, headerField } from "./workbenchTypes";
import { HIDDEN_SENTINELS, ent, fld, lst, paperMarkup, sample, txt } from "./workbenchTestKit";

describe("R12 paper preview and exports never leak hidden content", () => {
  it("buildBlocks renders visible fields, lists and custom content but no hidden items", () => {
    const work = sample();
    const markup = paperMarkup(work);
    for (const visible of [
      "林晓舟", // i18n-ok: 测试夹具中文数据
      "VISIBLE_SUMMARY",
      "天津工业大学", // i18n-ok: 测试夹具中文数据
      "星海科技有限公司", // i18n-ok: 测试夹具中文数据
      "VISIBLE_BULLET",
      "• React / TypeScript",
      "VISIBLE_PROJECT_BODY",
    ]) {
      expect(markup, visible).toContain(visible);
    }
    for (const sentinel of HIDDEN_SENTINELS) expect(markup, sentinel).not.toContain(sentinel);
    expect(markup).not.toContain(work.doc.sections[4].title);
  });

  it("buildBlocks carries forced page breaks on sections, entries and headless entries", () => {
    const work = sample();
    work.doc.sections[1].layout = { start_on_new_page: true };
    work.doc.sections[2].entries.push(
      ent(
        "exp2",
        [fld({ key: "company", value: "SECOND_CO", placement: "title" }), txt("SECOND_ENTRY_BODY")],
        { layout: { start_on_new_page: true } },
      ),
      ent("exp3", [lst(["HEADLESS_TAG"])], { layout: { start_on_new_page: true } }),
    );
    const blocks = buildBlocks(work, null, null);
    expect(blocks.find((b) => b.id === "educations:head")?.breakBefore).toBe(true);
    expect(blocks.find((b) => b.id === "experiences:eh:exp2")?.breakBefore).toBe(true);
    expect(blocks.find((b) => b.id === "experiences:list:exp3:0")?.breakBefore).toBe(true);
    const markup = renderToStaticMarkup(<>{blocks.map((b) => b.node)}</>);
    expect(markup).toContain("HEADLESS_TAG");
  });

  it("Markdown and HTML exports omit hidden text/fields/lists/entries and escape HTML", () => {
    const work = sample();
    work.doc.sections[3].entries[0].items.push(txt("HTML<script>alert(1)</script>"));
    const md = buildResumeMarkdown(work);
    const html = buildResumeHtml(work);
    for (const output of [md, html]) {
      for (const visible of [
        "林晓舟", // i18n-ok: 测试夹具中文数据
        "VISIBLE_SUMMARY",
        "VISIBLE_BULLET",
        "React / TypeScript",
        "VISIBLE_PROJECT_BODY",
      ]) {
        expect(output, visible).toContain(visible);
      }
      for (const sentinel of HIDDEN_SENTINELS) expect(output, sentinel).not.toContain(sentinel);
      expect(output).not.toContain(work.doc.sections[4].title);
    }
    expect(md).toContain("VISIBLE_BULLET 第一条"); // i18n-ok: 测试夹具中文数据
    expect(md).toContain("- React / TypeScript");
    expect(html).toContain("• React / TypeScript");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).not.toContain("<script>alert(1)");
    // The JSON copy is an explicit edit backup: it keeps hidden data and warns.
    expect(buildResumeJson(work)).toContain("HIDDEN_ITEM_SENTINEL");
    expect(jsonContainsPrivate(work).length).toBeGreaterThanOrEqual(1);
    const bad = sample();
    bad.title = 'a/b:c*?"<>|';
    expect(resumeFileName(bad, "md")).not.toMatch(/[\\/:*?"<>|]/);
    expect(resumeFileName(bad, "md")).toMatch(/\.md$/);
  });
});

describe("R12 checks, fill preview and body editor respect hidden items", () => {
  it("counts a section whose only content is hidden as empty and omits it from plainSection", () => {
    const work = sample();
    work.doc.sections[3].entries = [ent("p", [txt("ONLY_HIDDEN_ITEM", { hidden: true })])];
    const checks = buildChecks(work);
    const projectCheck = checks.find((c) => c.target === "projects");
    expect(projectCheck?.ok).toBe(false);
    expect(projectCheck?.label).toContain(work.doc.sections[3].title);
    expect(plainSection(work.doc.sections[3])).toEqual([]);
    const expText = plainSection(work.doc.sections[2]).join(" | ");
    expect(expText).toContain("星海科技有限公司"); // i18n-ok: 测试夹具中文数据
    expect(expText).toContain("React TypeScript");
    for (const sentinel of [
      "HIDDEN_ITEM_SENTINEL",
      "HIDDEN_LIST_SENTINEL",
      "HIDDEN_ENTRY_SENTINEL",
    ]) {
      expect(expText).not.toContain(sentinel);
    }
  });

  it("bodyText/bodyFromText keep hidden items untouched and preserve rich runs", () => {
    const entry = sample().doc.sections[2].entries[0];
    expect(bodyText(entry)).not.toContain("HIDDEN_ITEM_SENTINEL");
    expect(bodyText(entry)).toContain("VISIBLE_BULLET");
    const layout = bodyItemsLayout(entry);
    expect(layout.fullText).not.toContain("HIDDEN_ITEM_SENTINEL");
    expect(layout.parts.every((p) => !p.item.hidden)).toBe(true);

    const nextDoc = bodyFromText(entry, "新正文第一行\n• 新要点");
    const hidden = nextDoc.find(
      (i) => i.kind === "text" && i.id !== undefined && i.text.includes("HIDDEN_ITEM_SENTINEL"),
    );
    expect(hidden && hidden.kind === "text" && hidden.hidden).toBe(true);
    expect(nextDoc.some((i) => i.kind === "list")).toBe(true);
    const visible = nextDoc.filter((i): i is ResumeTextItem => i.kind === "text" && !i.hidden);
    expect(visible.map((i) => `${i.style}:${i.text}`)).toEqual([
      "paragraph:新正文第一行",
      "bullet:新要点",
    ]);

    const withRuns = ent("r", [
      Object.assign(txt("富文本段落"), { runs: [{ t: "富文本", b: true }, { t: "段落" }] }),
    ]);
    const same = bodyFromText(withRuns, "富文本段落");
    expect(runsOf(same.find((i) => i.kind === "text") as ResumeTextItem)).toEqual([
      { t: "富文本", b: true },
      { t: "段落" },
    ]);
    const otherText = bodyFromText(withRuns, "改过的文字");
    expect(runsOf(otherText.find((i) => i.kind === "text") as ResumeTextItem)).toEqual([
      { t: "改过的文字" },
    ]);
  });

  it("toggles bold/italic/underline on the selected range only", () => {
    const runs = [{ t: "abcdef" }];
    expect(applyMarkToRuns(runs, 1, 3, "b")).toEqual([
      { t: "a" },
      { t: "bc", b: true },
      { t: "def" },
    ]);
    expect(applyMarkToRuns([{ t: "a" }, { t: "bc", b: true }, { t: "def" }], 1, 3, "b")).toEqual([
      { t: "abcdef" },
    ]);
    const doc = sample();
    const target = doc.doc.sections[2].entries[0].items.find(
      (i) => i.kind === "text" && !i.hidden,
    ) as ResumeTextItem;
    const start = bodyText(doc.doc.sections[2].entries[0]).indexOf("VISIBLE_BULLET");
    const marked = toggleMarkOnEntry(doc.doc, "experiences", "exp1", start, start + 8, "i");
    const item = marked.sections[2].entries[0].items.find(
      (i) => i.id === target.id,
    ) as ResumeTextItem;
    expect(runsOf(item)).toEqual([{ t: "VISIBLE_", i: true }, { t: "BULLET 第一条" }]);
    const hiddenItem = marked.sections[2].entries[0].items.find(
      (i) => i.kind === "text" && i.hidden,
    ) as ResumeTextItem;
    expect((hiddenItem as ResumeTextItem & { runs?: unknown }).runs).toBeUndefined();
  });

  it("fill from profile keeps source hidden entries/items hidden in every public output", () => {
    const source = emptyWork("资料"); // i18n-ok: 测试夹具中文数据
    source.job = "SourceJob";
    source.doc.header.items = [
      headerField("name", "姓名", "SourceName", "name"),
      headerField("subtitle", "求职意向", "SourceJob", "subtitle"),
      headerField("contact", "联系方式", "src@example.com", "contact"),
    ];
    const [sSummary, , , sProjects] = source.doc.sections;
    sSummary.entries[0].items = [
      txt("SOURCE_SUMMARY_VISIBLE"),
      txt("SOURCE_SUMMARY_HIDDEN", { hidden: true }),
    ];
    sProjects.entries = [
      ent("sp1", [
        fld({ key: "name", value: "SOURCE_PROJ_VISIBLE", placement: "title" }),
        fld({ key: "secret", value: "SOURCE_FIELD_SECRET", placement: "hidden" }),
        txt("SOURCE_PROJ_BODY"),
        txt("SOURCE_ITEM_HIDDEN", { hidden: true }),
        lst(["SOURCE_LIST_VISIBLE"]),
        lst(["SOURCE_LIST_SECRET"], { placement: "hidden" }),
      ]),
      ent("sp-hidden", [txt("SOURCE_ENTRY_HIDDEN")], { hidden: true }),
    ];
    const customSource = addSection(source.doc, "SOURCE_CUSTOM_TITLE");
    customSource.doc.sections[customSource.doc.sections.length - 1].entries[0].items = [
      txt("SOURCE_CUSTOM_BODY"),
    ];
    source.doc = customSource.doc;

    const cur = emptyWork("目标简历"); // i18n-ok: 测试夹具中文数据
    cur.doc.header.items = [headerField("name", "姓名", "MyName", "name")];
    const beforeCur = JSON.stringify(cur);
    const beforeSource = JSON.stringify(source);
    const filled = buildFilledWork(cur, source, ["head", "summary", "projects", customSource.key]);
    expect(JSON.stringify(cur)).toBe(beforeCur);
    expect(JSON.stringify(source)).toBe(beforeSource);
    expect(filled.job).toBe("SourceJob");
    expect(filled.doc.header.items.find((i) => i.placement === "name")?.value).toBe("SourceName");
    expect(filled.doc.header.items.some((i) => i.value === "src@example.com")).toBe(true);
    const subtitle = filled.doc.header.items.find((i) => i.placement === "subtitle");
    expect(subtitle?.value).toBe("SourceJob");
    expect(filled.doc.sections.some((s) => s.title === "SOURCE_CUSTOM_TITLE")).toBe(true);

    const publicText = [
      buildResumeMarkdown(filled),
      buildResumeHtml(filled),
      paperMarkup(filled),
      filled.doc.sections.map(plainSection).flat().join(" "),
    ];
    const joined = publicText.join("\n");
    for (const visible of [
      "SOURCE_SUMMARY_VISIBLE",
      "SOURCE_PROJ_VISIBLE",
      "SOURCE_PROJ_BODY",
      "SOURCE_LIST_VISIBLE",
      "SOURCE_CUSTOM_TITLE",
      "SOURCE_CUSTOM_BODY",
    ]) {
      expect(joined, visible).toContain(visible);
    }
    for (const secret of [
      "SOURCE_SUMMARY_HIDDEN",
      "SOURCE_FIELD_SECRET",
      "SOURCE_ITEM_HIDDEN",
      "SOURCE_LIST_SECRET",
      "SOURCE_ENTRY_HIDDEN",
    ]) {
      expect(JSON.stringify(publicText)).not.toContain(secret);
    }
    const copiedProjects = filled.doc.sections.find((s) => s.key === "projects");
    expect(copiedProjects?.entries.find((e) => e.id === "sp-hidden")?.hidden).toBe(true);
    expect(plainSection(copiedProjects ?? filled.doc.sections[0])).not.toContain(
      "SOURCE_FIELD_SECRET",
    );

    // An existing job intention wins over the source; filling only a section keeps the header.
    const owned = applyWorkFields(sample(), { job: "MyJob" });
    const kept = buildFilledWork(owned, source, ["head"]);
    expect(kept.job).toBe("MyJob");
    expect(kept.doc.header.items.find((i) => i.placement === "subtitle")?.value).toBe("MyJob");
    const sectionOnly = buildFilledWork(cur, source, ["summary"]);
    expect(sectionOnly.doc.header.items.find((i) => i.placement === "name")?.value).toBe("MyName");
    expect(sectionOnly.job).toBe("");
  });

  it("applyWorkFields syncs the job intention into the header subtitle", () => {
    const base = sample();
    const withJob = applyWorkFields(base, { job: "产品经理" }); // i18n-ok: 测试夹具中文数据
    expect(withJob.job).toBe("产品经理"); // i18n-ok: 测试夹具中文数据
    expect(withJob.doc.header.items.find((i) => i.placement === "subtitle")?.value).toBe(
      "产品经理",
    ); // i18n-ok: 测试夹具中文数据
    const cleared = applyWorkFields(withJob, { job: "" });
    expect(cleared.job).toBe("");
    expect(cleared.doc.header.items.find((i) => i.placement === "subtitle")?.value).toBe("");
    const titled = applyWorkFields(withJob, { title: "新标题" });
    expect(titled.doc).toBe(withJob.doc);
    expect(titled.title).toBe("新标题");
    expect(titled.job).toBe("产品经理"); // i18n-ok: 测试夹具中文数据
  });
});
