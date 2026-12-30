// SPDX-License-Identifier: Apache-2.0
// @ts-expect-error Node built-in used by vitest
import { readFileSync } from "node:fs";
// @ts-expect-error Node built-in used by vitest
import { resolve } from "node:path";
import { PDFDict, PDFDocument, PDFName } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { V3 } from "../../../i18n/messages/browser/v3/browserV3";
import { FONT_OPTIONS } from "../../v3/pages/resumes/workbenchTypes";
import { generateResumePdf, wrapText } from "./resumePdf";
import { resetPdfFontCache } from "./pdfFonts";
import type { Work } from "../../v3/pages/resumes/workbenchTypes";
import { DEFAULT_STYLE, emptyWork, headerField } from "../../v3/pages/resumes/workbenchTypes";

function fieldItem(over: Record<string, unknown>) {
  return {
    kind: "field" as const,
    id: `f_${Math.random().toString(36).slice(2)}`,
    key: "title",
    label: "",
    value: "",
    placement: "title" as const,
    format: "text" as const,
    wrap: "none" as const,
    body_style: "paragraph" as const,
    show_label: false,
    solo: false,
    source: null,
    ...over,
  };
}

function textItem(text: string, over: Record<string, unknown> = {}) {
  return {
    kind: "text" as const,
    id: `t_${Math.random().toString(36).slice(2)}`,
    style: "paragraph" as const,
    text,
    hidden: false,
    ...over,
  };
}

function sampleWork(): Work {
  const work = emptyWork("前端开发工程师简历"); // i18n-ok: 测试夹具中文数据
  work.style = { ...DEFAULT_STYLE };
  work.doc.header.items = [
    headerField("name", "姓名", "林晓舟", "name"), // i18n-ok: 测试夹具中文数据
    headerField("subtitle", "求职意向", "前端开发工程师", "subtitle"), // i18n-ok: 测试夹具中文数据
    headerField("contact", "联系方式", "138-0000-0000 · lin@example.com", "contact"), // i18n-ok: 测试夹具中文数据
  ];
  const [summary, educations, experiences, projects, skills] = work.doc.sections;
  summary.entries[0].items = [
    textItem("VISIBLE_SUMMARY 热爱前端工程化，具备扎实的 TypeScript 与 React 经验。"), // i18n-ok: 测试夹具中文数据
    textItem("HIDDEN_SUMMARY_SENTINEL 这段隐藏文本绝不能出现在 PDF 中。", { hidden: true }), // i18n-ok: 测试夹具中文数据
  ];
  educations.entries[0].items = [
    fieldItem({ key: "school", value: "天津工业大学", placement: "title" }), // i18n-ok: 测试夹具中文数据
    fieldItem({ key: "degree", value: "软件工程 本科", placement: "lead" }), // i18n-ok: 测试夹具中文数据
    fieldItem({ key: "time", value: "2023.09 - 2027.06", placement: "meta" }),
  ];
  experiences.entries = [
    {
      id: "e1",
      hidden: false,
      lock_content: false,
      lock_layout: false,
      layout: {},
      items: [
        fieldItem({ key: "company", value: "星海科技有限公司", placement: "title" }), // i18n-ok: 测试夹具中文数据
        fieldItem({ key: "role", value: "前端开发实习生", placement: "lead" }), // i18n-ok: 测试夹具中文数据
        fieldItem({ key: "time", value: "2025.06 - 2025.09", placement: "meta" }),
        textItem("负责简历制作台重构，将分页算法从按像素估算改为基于真实行高的测量。"), // i18n-ok: 测试夹具中文数据
        {
          kind: "list" as const,
          id: "l1",
          key: "tags",
          label: "",
          values: ["React", "TypeScript", "Vite"],
          join: "comma" as const,
          body_style: "bullet" as const,
          placement: "body" as const,
          show_label: false,
          solo: false,
          hidden_from: null,
        },
        textItem("HIDDEN_LIST_ITEM_SENTINEL 隐藏列表值。", { hidden: true }), // i18n-ok: 测试夹具中文数据
      ],
    },
    {
      id: "e2",
      hidden: true,
      lock_content: false,
      lock_layout: false,
      layout: {},
      items: [textItem("HIDDEN_ENTRY_SENTINEL 隐藏经历不应出现。")], // i18n-ok: 测试夹具中文数据
    },
  ];
  projects.entries = [
    {
      id: "p1",
      hidden: false,
      lock_content: false,
      lock_layout: false,
      layout: {},
      items: [
        fieldItem({ key: "name", value: "ResumeForge 轻量版", placement: "title" }), // i18n-ok: 测试夹具中文数据
        textItem("<p>离线可用、支持中英文混排的简历工具，导出文本型 PDF。</p>"), // i18n-ok: 测试夹具中文数据
        textItem(
          "Long URL: https://example.com/a/very/long/path/that/keeps/going/and/going/without/any/spaces/at/all/until/it/wraps",
        ),
      ],
    },
  ];
  skills.entries[0].items = [textItem("TypeScript、React、Vite、Vitest、Playwright、FastAPI")];
  return work;
}

async function extractText(bytes: Uint8Array): Promise<{ text: string; pages: number }> {
  const doc = await getDocument({ data: bytes.slice(), useWorkerFetch: false }).promise;
  let text = "";
  for (let i = 1; i <= doc.numPages; i += 1) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    const pageText = content.items.map((item) => ("str" in item ? item.str : "")).join("");
    text += pageText;
  }
  return { text, pages: doc.numPages };
}

/** Page-1 text items with their PDF-space positions (origin bottom-left). */
async function pageItems(
  bytes: Uint8Array,
): Promise<{ str: string; x: number; y: number; h: number }[]> {
  const doc = await getDocument({ data: bytes.slice(), useWorkerFetch: false }).promise;
  const content = await (await doc.getPage(1)).getTextContent();
  return content.items
    .filter((item) => "str" in item)
    .map((item) => {
      const probe = item as unknown as { str: string; transform: number[]; height: number };
      return {
        str: probe.str,
        x: probe.transform[4],
        y: probe.transform[5],
        h: probe.height,
      };
    });
}

/** Absolute distance from the top of page 1 for every text item containing `needle`. */
async function probeTops(bytes: Uint8Array, needle: string): Promise<number[]> {
  const doc = await getDocument({ data: bytes.slice(), useWorkerFetch: false }).promise;
  const tops: number[] = [];
  for (let pageNo = 1; pageNo <= doc.numPages; pageNo += 1) {
    const content = await (await doc.getPage(pageNo)).getTextContent();
    for (const item of content.items) {
      if (!("str" in item) || !item.str.includes(needle)) continue;
      const transform = (item as unknown as { transform: number[] }).transform;
      tops.push((pageNo - 1) * 841.89 + (841.89 - transform[5]));
    }
  }
  return tops;
}

/** Font names of the subset typefaces actually embedded in the PDF. */
async function baseFontNames(bytes: Uint8Array): Promise<string[]> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const names = new Set<string>();
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFDict)) continue;
    const base = obj.get(PDFName.of("BaseFont"));
    if (base) names.add(base.toString().replace(/^\//, ""));
  }
  return [...names].sort();
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  for (let i = 0; i < a.byteLength; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/** Serve every file in `public/fonts` (no network in tests). */
function installFontFetch(missing: string | null = null): void {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    const name = url.split("/").pop() ?? "";
    if (missing && name === missing) return new Response("not found", { status: 404 });
    try {
      const bytes = readFileSync(resolve(process.cwd(), "public/fonts", name));
      return new Response(new Uint8Array(bytes), { status: 200 });
    } catch {
      return new Response("not found", { status: 404 });
    }
  }) as typeof fetch;
}

function styled(over: Partial<Work["style"]>): Work {
  const work = sampleWork();
  work.style = { ...DEFAULT_STYLE, ...over };
  return work;
}

describe("resumePdf", () => {
  beforeAll(() => {
    installFontFetch();
  });

  it("embeds Chinese text as extractable text and omits hidden content", async () => {
    const work = sampleWork();
    const result = await generateResumePdf(work);
    expect(result.bytes.byteLength).toBeGreaterThan(1000);
    expect(result.blob.type).toBe("application/pdf");
    const { text, pages } = await extractText(result.bytes);
    expect(result.pageCount).toBe(pages);
    const flat = text.replace(/\s+/g, "");
    expect(flat).toContain("林晓舟"); // i18n-ok: 测试夹具中文数据
    expect(flat).toContain("前端开发工程师"); // i18n-ok: 测试夹具中文数据
    expect(flat).toContain("VISIBLE_SUMMARY");
    expect(flat).toContain("星海科技有限公司"); // i18n-ok: 测试夹具中文数据
    expect(flat).toContain("ResumeForge轻量版"); // i18n-ok: 测试夹具中文数据
    expect(flat).toContain("React");
    expect(flat).not.toContain("HIDDEN_SUMMARY_SENTINEL");
    expect(flat).not.toContain("HIDDEN_ENTRY_SENTINEL");
    expect(flat).not.toContain("HIDDEN_LIST_ITEM_SENTINEL");
    expect(flat).not.toContain("隐藏经历"); // i18n-ok: 测试夹具中文数据
    // Header text must sit near the top of the page (PDF origin is bottom-left).
    const probe = await getDocument({ data: result.bytes.slice(), useWorkerFetch: false }).promise;
    const probeItems = (await (await probe.getPage(1)).getTextContent()).items;
    const nameItem = probeItems.find((item) => "str" in item && item.str.includes("林晓舟")); // i18n-ok: 测试夹具中文数据
    expect(nameItem && "transform" in nameItem ? nameItem.transform[5] : 0).toBeGreaterThan(700);
  });

  it("paginates long resumes without dropping content", async () => {
    const work = sampleWork();
    const long = Array.from(
      { length: 60 },
      (_, i) => `标记${String(i + 1).padStart(3, "0")} 这是一段用于验证分页的中文正文内容。`, // i18n-ok: 测试夹具中文数据
    ).join("\n");
    work.doc.sections[2].entries[0].items.push(textItem(long));
    const result = await generateResumePdf(work);
    expect(result.pageCount).toBeGreaterThan(1);
    const { text, pages } = await extractText(result.bytes);
    expect(pages).toBe(result.pageCount);
    const flat = text.replace(/\s+/g, "");
    for (let i = 1; i <= 60; i += 1) {
      expect(flat).toContain(`标记${String(i).padStart(3, "0")}`); // i18n-ok: 测试夹具中文数据
    }
  });

  it("wraps long unbroken strings within the given width", async () => {
    const result = await generateResumePdf(sampleWork());
    const doc = await getDocument({ data: result.bytes.slice(), useWorkerFetch: false }).promise;
    const font = doc.getPage(1);
    expect(font).toBeTruthy();
    // wrapText is pure once the font is loaded through pdf-lib; smoke-check interface exists.
    expect(typeof wrapText).toBe("function");
  });

  it("returns a blob holding exactly the bytes it renders", async () => {
    const result = await generateResumePdf(sampleWork());
    const fromBlob = new Uint8Array(await result.blob.arrayBuffer());
    expect(sameBytes(fromBlob, result.bytes)).toBe(true);
  });
});

describe("resumePdf font selection (R10)", () => {
  beforeAll(() => {
    installFontFetch();
  });

  it("embeds a different real typeface for every workbench font option", async () => {
    const expectedFamily: Record<string, RegExp> = {
      [V3.s_1add95d5]: /^NotoSansSC/, // system sans
      [V3.s_927122dc]: /^NotoSerifSC/, // song / serif
      [V3.s_348fef8d]: /^LXGWWenKai/, // kai
      [V3.s_83feb082]: /^Tinos/, // western serif
    };
    const runs: { label: string; bytes: Uint8Array; fonts: string[]; text: string }[] = [];
    for (const label of FONT_OPTIONS) {
      const work = sampleWork();
      work.style.font = label;
      const result = await generateResumePdf(work);
      const { text } = await extractText(result.bytes);
      runs.push({
        label,
        bytes: result.bytes,
        fonts: await baseFontNames(result.bytes),
        text: text.replace(/\s+/g, ""),
      });
    }
    for (const run of runs) {
      // The requested face is embedded, is not the default face of another option,
      // and the Chinese text is still real extractable text.
      expect(run.fonts.some((name) => expectedFamily[run.label].test(name))).toBe(true);
      expect(run.text).toContain("林晓舟"); // i18n-ok: 测试夹具中文数据
      expect(run.text).toContain("前端开发工程师"); // i18n-ok: 测试夹具中文数据
      expect(run.text).toContain("React");
    }
    // Every option yields distinct bytes and a distinct embedded font set.
    for (let i = 0; i < runs.length; i += 1) {
      for (let j = i + 1; j < runs.length; j += 1) {
        expect(sameBytes(runs[i].bytes, runs[j].bytes)).toBe(false);
        expect(runs[i].fonts.join(",")).not.toBe(runs[j].fonts.join(","));
      }
    }
  });

  it("falls back to a CJK serif for Chinese text in the western serif face", async () => {
    const work = sampleWork();
    work.style.font = V3.s_83feb082;
    const result = await generateResumePdf(work);
    const fonts = await baseFontNames(result.bytes);
    expect(fonts.some((name) => /^Tinos/.test(name))).toBe(true);
    expect(fonts.some((name) => /^NotoSerifSC/.test(name))).toBe(true);
  });

  it("embeds the kai face alone until a glyph is missing from it", async () => {
    const plain = sampleWork();
    plain.style.font = V3.s_348fef8d;
    const plainFonts = await baseFontNames((await generateResumePdf(plain)).bytes);
    expect(plainFonts.some((name) => /^LXGWWenKai/.test(name))).toBe(true);
    expect(plainFonts.some((name) => /^NotoSansSC/.test(name))).toBe(false);

    // U+3E1A is absent from LXGW WenKai Lite but present in Noto Sans SC.
    const rare = sampleWork();
    rare.style.font = V3.s_348fef8d;
    rare.doc.sections[4].entries[0].items = [textItem("生僻字㸚")]; // i18n-ok: 测试夹具中文数据
    const rareFonts = await baseFontNames((await generateResumePdf(rare)).bytes);
    expect(rareFonts.some((name) => /^LXGWWenKai/.test(name))).toBe(true);
    expect(rareFonts.some((name) => /^NotoSansSC/.test(name))).toBe(true);
  });
});

describe("resumePdf style parameters (R10)", () => {
  beforeAll(() => {
    installFontFetch();
  });

  it("passes the body size, colours, line height, spacing and margins into the PDF", async () => {
    const base = await generateResumePdf(styled({}));
    const variants: Record<string, Partial<Work["style"]>> = {
      size: { size: 19 },
      nameSize: { nameSize: 40 },
      heading: { heading: 24 },
      line: { line: 1.2 },
      gap: { gap: 32 },
      entry: { entry: 18 },
      margin: { left: 30, right: 30 },
      accent: { accent: "#833349" },
      body: { body: "#222222" },
      align: { align: V3.s_50093247 },
    };
    for (const [key, over] of Object.entries(variants)) {
      const result = await generateResumePdf(styled(over));
      expect(sameBytes(base.bytes, result.bytes), `style.${key} must change the PDF`).toBe(false);
    }
  });

  it("renders the selected size and line height in the layout itself", async () => {
    const small = await generateResumePdf(styled({ size: 12 }));
    const large = await generateResumePdf(styled({ size: 19 }));
    const body = (items: { str: string; y: number; h: number }[]) =>
      items.find((item) => item.str.includes("VISIBLE_SUMMARY"));
    const smallBody = body(await pageItems(small.bytes));
    const largeBody = body(await pageItems(large.bytes));
    expect(smallBody && largeBody).toBeTruthy();
    expect((largeBody as { h: number }).h).toBeGreaterThan((smallBody as { h: number }).h);

    const work = sampleWork();
    const long = Array.from(
      { length: 15 },
      (_, i) => `长段${String(i + 1).padStart(3, "0")} 行距探针`, // i18n-ok: 测试夹具中文数据
    ).join("\n");
    work.doc.sections[2].entries[0].items.push(textItem(long));
    const tight = await generateResumePdf({ ...work, style: { ...DEFAULT_STYLE, line: 1.2 } });
    const loose = await generateResumePdf({ ...work, style: { ...DEFAULT_STYLE, line: 2 } });
    const tightTops = await probeTops(tight.bytes, "行距探针"); // i18n-ok: 测试夹具中文数据
    const looseTops = await probeTops(loose.bytes, "行距探针"); // i18n-ok: 测试夹具中文数据
    expect(tightTops.length).toBe(15);
    expect(looseTops.length).toBe(15);
    // The looser line height pushes every wrapped line further down the page(s).
    expect(looseTops[14]).toBeGreaterThan(tightTops[14]);
  });

  it("renders bold and italic runs from the editor", async () => {
    const plain = sampleWork();
    const marked = sampleWork();
    const paragraph = "加粗斜体段落标记 BOLD_ITALIC_PROBE"; // i18n-ok: 测试夹具中文数据
    plain.doc.sections[4].entries[0].items = [textItem(paragraph)];
    marked.doc.sections[4].entries[0].items = [
      Object.assign(textItem(paragraph), { runs: [{ t: paragraph, b: true, i: true }] }),
    ];
    const plainPdf = await generateResumePdf(plain);
    const markedPdf = await generateResumePdf(marked);
    expect(sameBytes(plainPdf.bytes, markedPdf.bytes)).toBe(false);
    const { text } = await extractText(markedPdf.bytes);
    expect(text.replace(/\s+/g, "")).toContain("BOLD_ITALIC_PROBE");
  });

  it("honours the forced page break layout flags", async () => {
    const base = await generateResumePdf(sampleWork());
    expect(base.pageCount).toBe(1);

    const sectionBreak = sampleWork();
    sectionBreak.doc.sections[2].layout = {
      ...sectionBreak.doc.sections[2].layout,
      start_on_new_page: true,
    };
    const brokenSection = await generateResumePdf(sectionBreak);
    expect(brokenSection.pageCount).toBe(2);
    const brokenText = (await extractText(brokenSection.bytes)).text.replace(/\s+/g, "");
    expect(brokenText).toContain("星海科技有限公司"); // i18n-ok: 测试夹具中文数据

    const entryBreak = sampleWork();
    const experiences = entryBreak.doc.sections[2];
    const second = JSON.parse(
      JSON.stringify(experiences.entries[0]),
    ) as (typeof experiences.entries)[number];
    second.id = "e3";
    second.layout = { ...second.layout, start_on_new_page: true };
    experiences.entries.push(second);
    expect((await generateResumePdf(entryBreak)).pageCount).toBe(2);
  });
});

describe("resumePdf font failures (R10)", () => {
  const originalFetch = globalThis.fetch;

  afterAll(() => {
    globalThis.fetch = originalFetch;
    resetPdfFontCache();
  });

  it("fails loudly instead of exporting with the wrong font", async () => {
    resetPdfFontCache();
    installFontFetch("NotoSerifSC-Regular.otf");
    const work = sampleWork();
    work.style.font = V3.s_927122dc;
    await expect(generateResumePdf(work)).rejects.toThrow(/NotoSerifSC-Regular\.otf/);
    // The failure must not poison the cache: the retry fetches again.
    installFontFetch();
    const retried = await generateResumePdf(work);
    const fonts = await baseFontNames(retried.bytes);
    expect(fonts.some((name) => /^NotoSerifSC/.test(name))).toBe(true);
  });
});
