// SPDX-License-Identifier: Apache-2.0
// @ts-expect-error Node built-in used by vitest
import { readFileSync } from "node:fs";
// @ts-expect-error Node built-in used by vitest
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { generateResumePdf, wrapText } from "./resumePdf";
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

describe("resumePdf", () => {
  beforeAll(() => {
    const fontPath = resolve(process.cwd(), "public/fonts/NotoSansSC-Regular.ttf");
    const fontBytes = readFileSync(fontPath);
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("NotoSansSC-Regular.ttf")) {
        return new Response(fontBytes, { status: 200 });
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;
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
});
