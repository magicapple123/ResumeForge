// SPDX-License-Identifier: Apache-2.0
/** R11 matrix: embedded fonts, pagination, hidden content, photo, templates, custom sections. */
// @ts-expect-error Node built-in used by vitest
import { readFileSync } from "node:fs";
// @ts-expect-error Node built-in used by vitest
import { resolve } from "node:path";
import * as fontkit from "fontkit";
import { beforeAll, describe, expect, it } from "vitest";
import { V3 } from "../../../i18n/messages/browser/v3/browserV3";
import { FONT_OPTIONS, TEMPLATE_ORDER, type Work } from "../../v3/pages/resumes/workbenchTypes";
import { addSection } from "../../v3/pages/resumes/workbenchDoc";
import { fontChoiceOf, pdfFontPlan } from "./pdfFonts";
import { generateResumePdf } from "./resumePdf";
import {
  JPEG_1PX,
  PNG_1PX,
  baseFontNames,
  baseWork,
  entry,
  extract,
  field,
  imageCount,
  installFontFetch,
  list,
  occurrences,
  sameBytes,
  text,
} from "./pdfTestKit";

beforeAll(() => {
  installFontFetch();
});

function longWork(lines: number): Work {
  const work = baseWork();
  const body = Array.from(
    { length: lines },
    (_, i) =>
      `M${String(i + 1).padStart(3, "0")} 这是一段用于验证分页的中文正文内容，包含 English words 与数字 2026。`, // i18n-ok: 测试夹具中文数据
  ).join("\n");
  work.doc.sections[2].entries[0].items.push(text(body));
  return work;
}

describe("R11 fonts", () => {
  it("exports every workbench font with its own embedded BaseFont and extractable Chinese", async () => {
    const expectedFamilies: Record<string, RegExp> = {
      [V3.s_1add95d5]: /NotoSansSC/,
      [V3.s_927122dc]: /NotoSerifSC/,
      [V3.s_348fef8d]: /LXGWWenKai/,
      [V3.s_83feb082]: /Tinos/,
    };
    const runs: { label: string; work: Work; bytes: Uint8Array; fonts: string[]; flat: string }[] =
      [];
    for (const label of FONT_OPTIONS) {
      const work = baseWork();
      work.style.font = label;
      const result = await generateResumePdf(work);
      const { flat } = await extract(result.bytes);
      runs.push({
        label,
        work,
        bytes: result.bytes,
        fonts: await baseFontNames(result.bytes),
        flat,
      });
    }
    for (const run of runs) {
      expect(run.bytes.byteLength).toBeGreaterThan(5000);
      expect(run.fonts.some((name) => expectedFamilies[run.label].test(name))).toBe(true);
      expect(run.flat).toContain("林晓舟"); // i18n-ok: 测试夹具中文数据
      expect(run.flat).toContain("前端开发工程师"); // i18n-ok: 测试夹具中文数据
      expect(run.flat).toContain("TypeScript");
      expect(run.flat).toContain("React");
    }
    for (let i = 0; i < runs.length; i += 1) {
      for (let j = i + 1; j < runs.length; j += 1) {
        expect(sameBytes(runs[i].bytes, runs[j].bytes)).toBe(false);
        expect(runs[i].fonts.join(",")).not.toBe(runs[j].fonts.join(","));
      }
    }
  });

  it("pins the NotoSansSC name-table quirk: Regular weight, only the names say Thin", async () => {
    // The shipped NotoSansSC-Regular.ttf carries OS/2 usWeightClass=400 and
    // Regular outlines; its internal name table still uses the variable font's
    // default-instance names. Nothing is patched in the binary: the PDF
    // BaseFont reads NotoSansSC-Thin while the export note/UI says Noto Sans SC.
    const bytes = readFileSync(resolve(process.cwd(), "public/fonts", "NotoSansSC-Regular.ttf"));
    const font = fontkit.create(bytes) as unknown as {
      postscriptName: string;
      subfamilyName: string;
      familyName: string;
      "OS/2": { usWeightClass: number; fsSelection: { regular?: boolean } };
      variationAxes: Record<string, unknown>;
    };
    expect(font["OS/2"].usWeightClass).toBe(400);
    expect(font["OS/2"].fsSelection.regular).toBe(true);
    expect(font.subfamilyName).toBe("Regular");
    expect(Object.keys(font.variationAxes)).toHaveLength(0);
    expect(font.postscriptName).toBe("NotoSansSC-Thin");
    expect(font.familyName).toContain("Noto Sans SC");

    const work = baseWork();
    work.style.font = V3.s_1add95d5;
    const result = await generateResumePdf(work);
    expect(result.fontFamily).toBe("Noto Sans SC");
    expect(result.fontFile).toBe("fonts/NotoSansSC-Regular.ttf");
    const names = await baseFontNames(result.bytes);
    // fontkit's subsetter appends a numeric tag: `NotoSansSC-Thin-<tag>`.
    expect(names.some((name) => /NotoSansSC-Thin/.test(name))).toBe(true);
    const loaded = await import("pdf-lib").then((m) =>
      m.PDFDocument.load(result.bytes, { updateMetadata: false }),
    );
    expect(loaded.getSubject()).toContain("Noto Sans SC (SIL OFL 1.1)");
    expect(loaded.getProducer()).toContain("Noto Sans SC");
  });

  it("maps stored font labels/aliases and falls back like the paper preview", () => {
    expect(fontChoiceOf(V3.s_1add95d5)).toBe("sans");
    expect(fontChoiceOf("SimSun")).toBe("serif");
    expect(fontChoiceOf("kaiti")).toBe("kai");
    expect(fontChoiceOf("latin-serif")).toBe("latinSerif");
    expect(fontChoiceOf("unknown-face")).toBeNull();
    expect(pdfFontPlan("", "scholar").choice).toBe("serif");
    expect(pdfFontPlan("", "classic").choice).toBe("sans");
    expect(pdfFontPlan(V3.s_83feb082, "classic").fallback?.family).toBe("Noto Serif SC");
  });
});

describe("R11 pagination and content", () => {
  it("renders the one-page Chinese sample on exactly one page with no hidden text", async () => {
    const work = baseWork();
    work.doc.sections[0].entries[0].items.push(
      text("HIDDEN_TEXT_SENTINEL 隐藏文本不应导出。", { hidden: true }), // i18n-ok: 测试夹具中文数据
    );
    work.doc.sections[2].entries[0].items.push(
      field({ key: "secret", value: "HIDDEN_FIELD_SENTINEL", placement: "hidden" }),
      list(["HIDDEN_LIST_SENTINEL"], { placement: "hidden" }),
    );
    work.doc.sections[2].entries.push(
      entry("hidden-entry", [text("HIDDEN_ENTRY_SENTINEL")], { hidden: true }),
    );
    const result = await generateResumePdf(work);
    expect(result.pageCount).toBe(1);
    const { pages, flat, pageFlat } = await extract(result.bytes);
    expect(pages).toBe(1);
    expect(pageFlat[0].length).toBeGreaterThan(50);
    for (const sentinel of [
      "HIDDEN_TEXT_SENTINEL",
      "HIDDEN_FIELD_SENTINEL",
      "HIDDEN_LIST_SENTINEL",
      "HIDDEN_ENTRY_SENTINEL",
    ]) {
      expect(flat, sentinel).not.toContain(sentinel);
    }
    for (const visible of [
      "VISIBLE_SUMMARY",
      "林晓舟", // i18n-ok: 测试夹具中文数据
      "天津工业大学", // i18n-ok: 测试夹具中文数据
      "星海科技有限公司", // i18n-ok: 测试夹具中文数据
      "ResumeForge轻量版", // i18n-ok: 测试夹具中文数据
      "React/TypeScript/Vite",
      "FastAPI",
    ]) {
      expect(flat).toContain(visible);
      expect(occurrences(flat, visible)).toBe(1);
    }
  });

  it("keeps mixed Chinese/English text and long URLs whole and searchable", async () => {
    const work = baseWork();
    const url =
      "https://example.com/a/very/long/path/that/keeps/going/and/going/without/any/spaces/at/all/until/it/wraps?ref=resumeforge2026";
    work.doc.sections[3].entries[0].items.push(
      text(`Mix中文English混排2026，React19 + TypeScript5.9。 Long URL: ${url}`),
      text("连续长文本无空格标记".repeat(20) + "ENDMARK"), // i18n-ok: 测试夹具中文数据
    );
    const result = await generateResumePdf(work);
    const { flat } = await extract(result.bytes);
    expect(flat).toContain("Mix中文English混排2026");
    expect(flat).toContain(url);
    expect(flat).toContain("连续长文本无空格标记".repeat(20) + "ENDMARK"); // i18n-ok: 测试夹具中文数据
  });

  it("renders a two-page detailed resume with forced section break and no blank pages", async () => {
    const work = baseWork();
    work.doc.sections[3].layout = { ...work.doc.sections[3].layout, start_on_new_page: true };
    work.doc.sections[3].entries[0].items.push(text("PAGE2_PROJECT_MARKER"));
    const result = await generateResumePdf(work);
    expect(result.pageCount).toBe(2);
    const { pages, pageFlat, flat } = await extract(result.bytes);
    expect(pages).toBe(2);
    expect(pageFlat[0]).toContain("VISIBLE_SUMMARY");
    expect(pageFlat[0]).not.toContain("PAGE2_PROJECT_MARKER");
    expect(pageFlat[1]).toContain("PAGE2_PROJECT_MARKER");
    expect(pageFlat[1]).toContain(work.doc.sections[3].title);
    for (const page of pageFlat) expect(page.length).toBeGreaterThan(20);
    expect(occurrences(flat, "PAGE2_PROJECT_MARKER")).toBe(1);
    expect(occurrences(flat, "VISIBLE_SUMMARY")).toBe(1);
  });

  it("honours forced page breaks without a blank leading page", async () => {
    // No header text at all: a forced break on the first section stays on page 1.
    const bare = baseWork();
    bare.doc.header.items = [];
    bare.doc.sections[0].layout = { ...bare.doc.sections[0].layout, start_on_new_page: true };
    const barePdf = await generateResumePdf(bare);
    expect(barePdf.pageCount).toBe(1);
    expect((await extract(barePdf.bytes)).flat).toContain("VISIBLE_SUMMARY");

    // With a real header, the forced break puts the section on page 2 and keeps
    // the header alone on page 1 (never an extra empty page before it).
    const first = baseWork();
    first.doc.sections[0].layout = { ...first.doc.sections[0].layout, start_on_new_page: true };
    const leading = await generateResumePdf(first);
    expect(leading.pageCount).toBe(2);
    const leadText = await extract(leading.bytes);
    expect(leadText.pageFlat[0]).toContain("林晓舟"); // i18n-ok: 测试夹具中文数据
    expect(leadText.pageFlat[0]).not.toContain("VISIBLE_SUMMARY");
    expect(leadText.pageFlat[1]).toContain("VISIBLE_SUMMARY");

    const work = baseWork();
    const exp = work.doc.sections[2];
    exp.entries.push(
      entry(
        "exp2",
        [
          field({ key: "company", value: "SECOND_COMPANY", placement: "title" }),
          text("SECOND_ENTRY_MARKER"),
        ],
        { layout: { start_on_new_page: true } },
      ),
    );
    const result = await generateResumePdf(work);
    expect(result.pageCount).toBe(2);
    const { pageFlat } = await extract(result.bytes);
    expect(pageFlat[0]).not.toContain("SECOND_COMPANY");
    expect(pageFlat[1]).toContain("SECOND_COMPANY");
    expect(pageFlat[1]).toContain("SECOND_ENTRY_MARKER");
  });

  it("paginates a long resume to 3+ pages keeping every marker once and no empty tail", async () => {
    const work = longWork(90);
    const result = await generateResumePdf(work);
    expect(result.pageCount).toBeGreaterThanOrEqual(3);
    const { pages, flat, pageFlat } = await extract(result.bytes);
    expect(pages).toBe(result.pageCount);
    for (let i = 1; i <= 90; i += 1) {
      const token = `M${String(i).padStart(3, "0")}`;
      expect(occurrences(flat, token), token).toBe(1);
    }
    for (const page of pageFlat) expect(page.trim().length).toBeGreaterThan(0);
    expect(pageFlat[pageFlat.length - 1]).toContain("M090");
    expect(pageFlat[0]).toContain("林晓舟"); // i18n-ok: 测试夹具中文数据
    expect(flat).not.toContain("M091");
  });

  it("renders multiple education and work entries once each, in order", async () => {
    const work = baseWork();
    const [, edu, exp] = work.doc.sections;
    edu.entries.push(
      entry("edu2", [
        field({ key: "school", value: "EDU_SECOND_UNI", placement: "title" }),
        field({ key: "time", value: "2020.09 - 2023.06", placement: "meta" }),
      ]),
    );
    exp.entries.push(
      entry("exp2", [
        field({ key: "company", value: "EXP_SECOND_CO", placement: "title" }),
        text("EXP_SECOND_BODY"),
      ]),
    );
    const result = await generateResumePdf(work);
    const { flat } = await extract(result.bytes);
    for (const token of [
      "天津工业大学", // i18n-ok: 测试夹具中文数据
      "EDU_SECOND_UNI",
      "星海科技有限公司", // i18n-ok: 测试夹具中文数据
      "EXP_SECOND_CO",
      "EXP_SECOND_BODY",
    ]) {
      expect(occurrences(flat, token), token).toBe(1);
    }
    expect(flat.indexOf("天津工业大学")).toBeLessThan(flat.indexOf("EDU_SECOND_UNI")); // i18n-ok: 测试夹具中文数据
    expect(flat.indexOf("星海科技有限公司")).toBeLessThan(flat.indexOf("EXP_SECOND_CO")); // i18n-ok: 测试夹具中文数据
  });

  it("exports custom sections with their title and body text", async () => {
    const work = baseWork();
    const added = addSection(work.doc, "CUSTOM_SECTION_TITLE");
    added.doc.sections[added.doc.sections.length - 1].entries[0].items = [
      field({ key: "award", value: "CUSTOM_AWARD_TEXT", placement: "title" }),
      text("CUSTOM_BODY_TEXT"),
    ];
    work.doc = added.doc;
    const result = await generateResumePdf(work);
    const { flat } = await extract(result.bytes);
    expect(flat).toContain("CUSTOM_SECTION_TITLE");
    expect(flat).toContain("CUSTOM_AWARD_TEXT");
    expect(flat).toContain("CUSTOM_BODY_TEXT");
  });

  it("skips a fully hidden section completely while keeping visible sections", async () => {
    const work = baseWork();
    work.doc.sections[4].entries = [
      entry("hidden-skills", [text("HIDDEN_SECTION_SECRET")], { hidden: true }),
    ];
    const result = await generateResumePdf(work);
    const { flat } = await extract(result.bytes);
    expect(flat).not.toContain("HIDDEN_SECTION_SECRET");
    expect(flat).not.toContain(work.doc.sections[4].title);
    expect(flat).toContain("VISIBLE_SUMMARY");
  });
});

describe("R11 photo and templates", () => {
  it("embeds a PNG photo and omits images when no photo is set", async () => {
    const plain = await generateResumePdf(baseWork());
    expect(await imageCount(plain.bytes)).toBe(0);
    const work = baseWork();
    work.photo = PNG_1PX;
    const result = await generateResumePdf(work);
    // An RGBA PNG embeds as colour + alpha soft-mask images, so at least one image.
    expect(await imageCount(result.bytes)).toBeGreaterThanOrEqual(1);
    expect(sameBytes(plain.bytes, result.bytes)).toBe(false);
    const { flat } = await extract(result.bytes);
    expect(flat).toContain("林晓舟"); // i18n-ok: 测试夹具中文数据
    expect(await imageCount(result.bytes)).toBeGreaterThan(await imageCount(plain.bytes));
  });

  it("embeds a JPEG photo and keeps text export working", async () => {
    const work = baseWork();
    work.photo = JPEG_1PX;
    const result = await generateResumePdf(work);
    expect(await imageCount(result.bytes)).toBe(1);
    expect((await extract(result.bytes)).flat).toContain("VISIBLE_SUMMARY");
  });

  it("still exports searchable text when the photo payload is not embeddable", async () => {
    const work = baseWork();
    work.photo = "data:image/png;base64,!!!not-an-image";
    const result = await generateResumePdf(work);
    expect(await imageCount(result.bytes)).toBe(0);
    expect((await extract(result.bytes)).flat).toContain("VISIBLE_SUMMARY");
  });

  it("generates distinct non-empty PDFs for all six templates", async () => {
    expect(TEMPLATE_ORDER).toHaveLength(6);
    const produced: { template: string; bytes: Uint8Array }[] = [];
    for (const template of TEMPLATE_ORDER) {
      const work = baseWork();
      work.template = template;
      const result = await generateResumePdf(work);
      expect(result.bytes.byteLength).toBeGreaterThan(1000);
      expect(result.pageCount).toBeGreaterThanOrEqual(1);
      expect((await extract(result.bytes)).flat).toContain("林晓舟"); // i18n-ok: 测试夹具中文数据
      produced.push({ template, bytes: result.bytes });
    }
    for (let i = 0; i < produced.length; i += 1) {
      for (let j = i + 1; j < produced.length; j += 1) {
        expect(
          sameBytes(produced[i].bytes, produced[j].bytes),
          `${produced[i].template}/${produced[j].template}`,
        ).toBe(false);
      }
    }
  });

  it("keeps the exact-preview blob byte-identical to the downloadable bytes", async () => {
    const work = baseWork();
    work.photo = PNG_1PX;
    const result = await generateResumePdf(work);
    expect(result.blob.type).toBe("application/pdf");
    expect(result.blob.size).toBe(result.bytes.byteLength);
    expect(sameBytes(new Uint8Array(await result.blob.arrayBuffer()), result.bytes)).toBe(true);
    expect(new TextDecoder().decode(result.bytes.slice(0, 5))).toBe("%PDF-");
  });
});
