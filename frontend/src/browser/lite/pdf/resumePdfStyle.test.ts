// SPDX-License-Identifier: Apache-2.0
/** R11 style parameters: every workbench layout control must reach the PDF geometry. */
import { PDFDocument } from "pdf-lib";
import { beforeAll, describe, expect, it } from "vitest";
import { V3 } from "../../../i18n/messages/browser/v3/browserV3";
import type { Work } from "../../v3/pages/resumes/workbenchTypes";
import { generateResumePdf } from "./resumePdf";
import {
  baseWork,
  extract,
  field,
  installFontFetch,
  occurrences,
  pageItems,
  sameBytes,
  styled,
  text,
  type TextProbe,
} from "./pdfTestKit";

const MM = 72 / 25.4;
const A4_W = 595.28;
const A4_H = 841.89;

beforeAll(() => {
  installFontFetch();
});

function denseWork(lines: number): Work {
  const work = baseWork();
  const body = Array.from(
    { length: lines },
    (_, i) => `D${String(i + 1).padStart(3, "0")} 用于验证分页与行距的正文内容。`, // i18n-ok: 测试夹具中文数据
  ).join("\n");
  work.doc.sections[2].entries[0].items.push(text(body));
  return work;
}

function find(items: TextProbe[], needle: string): TextProbe {
  const hit = items.find((item) => item.str.includes(needle));
  if (!hit) throw new Error(`text not found on page: ${needle}`);
  return hit;
}

/** Absolute distance from the top of page 1 across pages (A4 height per page). */
async function topOf(bytes: Uint8Array, needle: string): Promise<number> {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  for (let page = 1; page <= pdf.getPageCount(); page += 1) {
    const hit = (await pageItems(bytes, page)).find((item) => item.str.includes(needle));
    if (hit) return (page - 1) * A4_H + (A4_H - hit.y);
  }
  throw new Error(`text not found: ${needle}`);
}

describe("R11 style parameters reach the PDF", () => {
  it("changes the bytes for every layout control while keeping text extractable", async () => {
    const base = await generateResumePdf(styled({}));
    const variants: Record<string, Partial<Work["style"]>> = {
      font: { font: V3.s_927122dc },
      size: { size: 19 },
      heading: { heading: 24 },
      nameSize: { nameSize: 40 },
      line: { line: 1.2 },
      gap: { gap: 32 },
      entry: { entry: 18 },
      top: { top: 30 },
      left: { left: 30 },
      right: { right: 30 },
      accent: { accent: "#833349" },
      body: { body: "#222222" },
      align: { align: V3.s_50093247 },
    };
    for (const [key, over] of Object.entries(variants)) {
      const result = await generateResumePdf(styled(over));
      expect(sameBytes(base.bytes, result.bytes), `style.${key}`).toBe(false);
      const { flat, pages } = await extract(result.bytes);
      expect(flat, `style.${key} text`).toContain("林晓舟"); // i18n-ok: 测试夹具中文数据
      expect(flat, `style.${key} text`).toContain("VISIBLE_SUMMARY");
      expect(flat, `style.${key} text`).toContain("前端开发工程师"); // i18n-ok: 测试夹具中文数据
      expect(flat, `style.${key} text`).toContain("React/TypeScript/Vite");
      expect(pages).toBe(result.pageCount);
    }
  });

  it("uses the bottom margin for page breaks: a larger bottom margin paginates sooner", async () => {
    const work = denseWork(90);
    const small = await generateResumePdf({
      ...work,
      style: { ...work.style, bottom: 5 },
    });
    const large = await generateResumePdf({
      ...work,
      style: { ...work.style, bottom: 45 },
    });
    expect(large.pageCount).toBeGreaterThan(small.pageCount);
    const extracted = await extract(large.bytes);
    for (let i = 1; i <= 90; i += 1) {
      expect(occurrences(extracted.flat, `D${String(i).padStart(3, "0")}`)).toBe(1);
    }
    // Every page keeps the requested bottom margin free of text.
    for (let page = 1; page <= large.pageCount; page += 1) {
      for (const item of await pageItems(large.bytes, page)) {
        if (!item.str.trim()) continue;
        expect(item.y, `page ${page} bottom margin`).toBeGreaterThan(45 * MM - 2);
      }
    }
  });

  it("moves the text block with the top and left margins", async () => {
    const a = await generateResumePdf(styled({ left: 18, top: 17 }));
    const b = await generateResumePdf(styled({ left: 30, top: 30 }));
    const aItems = await pageItems(a.bytes);
    const bItems = await pageItems(b.bytes);
    const bodyA = find(aItems, "VISIBLE_SUMMARY");
    const bodyB = find(bItems, "VISIBLE_SUMMARY");
    expect(bodyB.x - bodyA.x).toBeCloseTo((30 - 18) * MM, 0);
    expect(bodyB.x - bodyA.x).toBeGreaterThan(30);
    expect(bodyA.x).toBeGreaterThanOrEqual(18 * MM - 1);
    expect(A4_H - find(bItems, "林晓舟").y - (A4_H - find(aItems, "林晓舟").y)).toBeCloseTo(
      // i18n-ok: 测试夹具中文数据
      (30 - 17) * MM,
      0,
    );
  });

  it("wraps every line inside the right margin for long URLs and long paragraphs", async () => {
    const work = baseWork();
    work.doc.sections[3].entries[0].items.push(
      text(
        "Path: https://example.com/a/very/long/path/that/keeps/going/and/going/without/any/spaces/at/all/until/it/wraps",
      ),
      text("中文长段落自动换行".repeat(18)), // i18n-ok: 测试夹具中文数据
    );
    for (const right of [18, 35]) {
      const result = await generateResumePdf({ ...work, style: { ...work.style, right } });
      const limit = A4_W - right * MM;
      let widest = 0;
      for (const item of await pageItems(result.bytes)) {
        if (!item.str.trim()) continue;
        widest = Math.max(widest, item.x + item.width);
        expect(item.x, `${right}mm left bound`).toBeGreaterThanOrEqual(18 * MM - 2);
        expect(item.x + item.width, `${right}mm right bound`).toBeLessThanOrEqual(limit + 2.5);
      }
      // The right margin is real: the widest line ends near the requested limit.
      expect(widest).toBeLessThanOrEqual(limit + 2.5);
      expect(widest).toBeGreaterThan(limit - 8);
    }
  });

  it("applies body size, name size and heading size to the measured type", async () => {
    const small = await generateResumePdf(styled({ size: 12, nameSize: 24, heading: 15 }));
    const large = await generateResumePdf(styled({ size: 19, nameSize: 42, heading: 24 }));
    const smallItems = await pageItems(small.bytes);
    const largeItems = await pageItems(large.bytes);
    expect(find(largeItems, "VISIBLE_SUMMARY").height).toBeGreaterThan(
      find(smallItems, "VISIBLE_SUMMARY").height,
    );
    expect(find(largeItems, "林晓舟").height).toBeGreaterThan(find(smallItems, "林晓舟").height); // i18n-ok: 测试夹具中文数据
    const heading = baseWork().doc.sections[1].title;
    expect(find(largeItems, heading).height).toBeGreaterThan(find(smallItems, heading).height);
  });

  it("applies line height, section gap and entry spacing to vertical positions", async () => {
    const tight = await generateResumePdf(styled({ line: 1.2, gap: 4, entry: 0 }));
    const loose = await generateResumePdf(styled({ line: 2, gap: 36, entry: 20 }));
    const heading = baseWork().doc.sections[1].title;
    expect(await topOf(loose.bytes, heading)).toBeGreaterThan(
      (await topOf(tight.bytes, heading)) + 15,
    );

    const lines = denseWork(12);
    const tightLines = await generateResumePdf({ ...lines, style: { ...lines.style, line: 1.2 } });
    const looseLines = await generateResumePdf({ ...lines, style: { ...lines.style, line: 2 } });
    expect(await topOf(looseLines.bytes, "D012")).toBeGreaterThan(
      (await topOf(tightLines.bytes, "D012")) + 20,
    );

    const spaced = styled({ entry: 20 });
    spaced.doc.sections[2].entries.push({
      ...spaced.doc.sections[2].entries[0],
      id: "exp2",
      items: [text("ENTRY_SPACING_PROBE")],
    });
    const compact = { ...spaced, style: { ...spaced.style, entry: 0 } };
    const bigPdf = await generateResumePdf(spaced);
    const smallPdf = await generateResumePdf(compact);
    expect(await topOf(bigPdf.bytes, "ENTRY_SPACING_PROBE")).toBeGreaterThan(
      await topOf(smallPdf.bytes, "ENTRY_SPACING_PROBE"),
    );
  });

  it("centres the header for explicit center and for template-centred classic templates", async () => {
    // The workbench align control styles the header block (see paperStyleOf /
    // EXPORT_PAPER_CSS `header{text-align:var(--align)}`); the PDF must match.
    const leftPdf = await generateResumePdf(styled({ align: V3.s_413f8db6 }));
    const centerPdf = await generateResumePdf(styled({ align: V3.s_50093247 }));
    const leftX = find(await pageItems(leftPdf.bytes), "林晓舟").x; // i18n-ok: 测试夹具中文数据
    const centerX = find(await pageItems(centerPdf.bytes), "林晓舟").x; // i18n-ok: 测试夹具中文数据
    expect(leftX).toBeCloseTo(18 * MM, 0);
    expect(centerX).toBeGreaterThan(leftX + 100);
    expect(sameBytes(leftPdf.bytes, centerPdf.bytes)).toBe(false);

    const elegant = styled({ align: V3.s_8d62c013 });
    elegant.template = "elegant";
    const elegantLeft = styled({ align: V3.s_413f8db6 });
    elegantLeft.template = "elegant";
    const elegantX = find(await pageItems((await generateResumePdf(elegant)).bytes), "林晓舟").x; // i18n-ok: 测试夹具中文数据
    const elegantLeftX = find(
      await pageItems((await generateResumePdf(elegantLeft)).bytes),
      "林晓舟", // i18n-ok: 测试夹具中文数据
    ).x;
    expect(elegantX).toBeGreaterThan(elegantLeftX + 100);
    expect((await extract(centerPdf.bytes)).flat).toContain("林晓舟"); // i18n-ok: 测试夹具中文数据
  });

  it("renders bold, italic and underline independently and keeps the text extractable", async () => {
    const body = "样式探针 STYLE_PROBE"; // i18n-ok: 测试夹具中文数据
    const make = (runs?: { t: string; b?: boolean; i?: boolean; u?: boolean }[]) => {
      const work = baseWork();
      const item = text(body);
      if (runs) Object.assign(item, { runs });
      work.doc.sections[4].entries[0].items = [item];
      return work;
    };
    const pdfs = {
      plain: await generateResumePdf(make()),
      bold: await generateResumePdf(make([{ t: body, b: true }])),
      italic: await generateResumePdf(make([{ t: body, i: true }])),
      underline: await generateResumePdf(make([{ t: body, u: true }])),
      boldItalic: await generateResumePdf(make([{ t: body, b: true, i: true }])),
    };
    const entries = Object.entries(pdfs);
    for (let i = 0; i < entries.length; i += 1) {
      for (let j = i + 1; j < entries.length; j += 1) {
        expect(
          sameBytes(entries[i][1].bytes, entries[j][1].bytes),
          `${entries[i][0]}/${entries[j][0]}`,
        ).toBe(false);
      }
      const { flat } = await extract(entries[i][1].bytes);
      expect(flat, entries[i][0]).toContain("样式探针STYLE_PROBE"); // i18n-ok: 测试夹具中文数据
    }
  });

  it("keeps every page A4 and still renders a custom-coloured body", async () => {
    const work = styled({ body: "#833349", accent: "#007864" });
    work.doc.sections[3].entries[0].items.push(
      field({ key: "link", value: "https://example.com/" + "x".repeat(180), placement: "trail" }),
    );
    const result = await generateResumePdf(work);
    const doc = await PDFDocument.load(result.bytes, { updateMetadata: false });
    expect(doc.getPageCount()).toBe(result.pageCount);
    for (const page of doc.getPages()) {
      expect(page.getWidth()).toBeCloseTo(A4_W, 1);
      expect(page.getHeight()).toBeCloseTo(A4_H, 1);
    }
    const { flat } = await extract(result.bytes);
    expect(flat).toContain("x".repeat(180));
    expect(flat).toContain("VISIBLE_SUMMARY");
  });
});
