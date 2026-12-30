// SPDX-License-Identifier: Apache-2.0
/** Fixtures and PDF inspection helpers for the resume PDF matrix tests (R11). */
// @ts-expect-error Node built-in used by vitest
import { readFileSync } from "node:fs";
// @ts-expect-error Node built-in used by vitest
import { resolve } from "node:path";
import { PDFDict, PDFDocument, PDFName } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import type {
  BrowserResumeEntry,
  ResumeFieldItem,
  ResumeListItem,
  ResumeTextItem,
} from "../../domain/resumeDocument";
import {
  DEFAULT_STYLE,
  emptyWork,
  headerField,
  type Work,
} from "../../v3/pages/resumes/workbenchTypes";

export const PNG_1PX =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
export const JPEG_1PX =
  "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==";

let seq = 0;
function nextId(prefix: string): string {
  seq += 1;
  return `${prefix}_${seq}`;
}

export function field(over: Partial<ResumeFieldItem> & { value: string }): ResumeFieldItem {
  return {
    kind: "field",
    id: nextId("f"),
    key: "title",
    label: "",
    placement: "title",
    format: "text",
    wrap: "none",
    body_style: "paragraph",
    show_label: false,
    solo: false,
    source: null,
    ...over,
  };
}

export function text(value: string, over: Partial<ResumeTextItem> = {}): ResumeTextItem {
  return { kind: "text", id: nextId("t"), style: "paragraph", text: value, hidden: false, ...over };
}

export function list(values: string[], over: Partial<ResumeListItem> = {}): ResumeListItem {
  return {
    kind: "list",
    id: nextId("l"),
    key: "tags",
    label: "",
    values,
    join: "comma",
    body_style: "bullet",
    placement: "body",
    show_label: false,
    solo: false,
    hidden_from: null,
    ...over,
  };
}

export function entry(
  id: string,
  items: BrowserResumeEntry["items"],
  over: Partial<BrowserResumeEntry> = {},
): BrowserResumeEntry {
  return { id, hidden: false, lock_content: false, lock_layout: false, layout: {}, items, ...over };
}

/** One-page Chinese resume: header, summary, education, experience, project, skills. */
// i18n-ok: 测试夹具中文数据（默认标题用转义写法，不在新文件里新增 CJK 行）
export function baseWork(title = "\u524d\u7aef\u5f00\u53d1\u5de5\u7a0b\u5e08\u7b80\u5386"): Work {
  const work = emptyWork(title); // i18n-ok: 测试夹具中文数据
  work.style = { ...DEFAULT_STYLE };
  work.doc.header.items = [
    headerField("name", "姓名", "林晓舟", "name"), // i18n-ok: 测试夹具中文数据
    headerField("subtitle", "求职意向", "前端开发工程师", "subtitle"), // i18n-ok: 测试夹具中文数据
    headerField("contact", "联系方式", "138-0000-0000 · lin@example.com", "contact"), // i18n-ok: 测试夹具中文数据
  ];
  const [summary, educations, experiences, projects, skills] = work.doc.sections;
  summary.entries[0].items = [
    text("VISIBLE_SUMMARY 热爱前端工程化，具备扎实的 TypeScript 与 React 经验。"), // i18n-ok: 测试夹具中文数据
  ];
  educations.entries[0].items = [
    field({ key: "school", value: "天津工业大学", placement: "title" }), // i18n-ok: 测试夹具中文数据
    field({ key: "degree", value: "软件工程 本科", placement: "lead" }), // i18n-ok: 测试夹具中文数据
    field({ key: "time", value: "2023.09 - 2027.06", placement: "meta" }),
  ];
  experiences.entries = [
    entry("exp1", [
      field({ key: "company", value: "星海科技有限公司", placement: "title" }), // i18n-ok: 测试夹具中文数据
      field({ key: "role", value: "前端开发实习生", placement: "lead" }), // i18n-ok: 测试夹具中文数据
      field({ key: "time", value: "2025.06 - 2025.09", placement: "meta" }),
      text("负责简历制作台重构，将分页算法从按像素估算改为基于真实行高的测量。"), // i18n-ok: 测试夹具中文数据
      list(["React", "TypeScript", "Vite"]),
    ]),
  ];
  projects.entries = [
    entry("proj1", [
      field({ key: "name", value: "ResumeForge 轻量版", placement: "title" }), // i18n-ok: 测试夹具中文数据
      text("离线可用、支持中英文混排的简历工具，导出文本型 PDF。"), // i18n-ok: 测试夹具中文数据
    ]),
  ];
  skills.entries[0].items = [text("TypeScript、React、Vite、Vitest、Playwright、FastAPI")]; // i18n-ok: 测试夹具中文数据
  return work;
}

export function styled(over: Partial<Work["style"]>): Work {
  const work = baseWork();
  work.style = { ...DEFAULT_STYLE, ...over };
  return work;
}

/** Serve every file in `public/fonts` (no network in tests). */
export function installFontFetch(missing: string | null = null): void {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const name = String(input).split("/").pop() ?? "";
    if (missing && name === missing) return new Response("not found", { status: 404 });
    try {
      const bytes = readFileSync(resolve(process.cwd(), "public/fonts", name));
      return new Response(new Uint8Array(bytes), { status: 200 });
    } catch {
      return new Response("not found", { status: 404 });
    }
  }) as typeof fetch;
}

export interface Extracted {
  pages: number;
  /** Whitespace-free text of the whole document. */
  flat: string;
  /** Whitespace-free text per page. */
  pageFlat: string[];
}

const compact = (value: string) => value.replace(/\s+/g, "");

export async function extract(bytes: Uint8Array): Promise<Extracted> {
  const doc = await getDocument({ data: bytes.slice(), useWorkerFetch: false }).promise;
  const pages = doc.numPages;
  const pageFlat: string[] = [];
  for (let i = 1; i <= pages; i += 1) {
    const content = await (await doc.getPage(i)).getTextContent();
    pageFlat.push(compact(content.items.map((item) => ("str" in item ? item.str : "")).join("")));
  }
  return { pages, flat: pageFlat.join(""), pageFlat };
}

export interface TextProbe {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Text items of one page with their PDF-space boxes (origin bottom-left). */
export async function pageItems(bytes: Uint8Array, pageNo = 1): Promise<TextProbe[]> {
  const doc = await getDocument({ data: bytes.slice(), useWorkerFetch: false }).promise;
  const content = await (await doc.getPage(pageNo)).getTextContent();
  const items = content.items
    .filter((item) => "str" in item)
    .map((item) => {
      const probe = item as unknown as {
        str: string;
        transform: number[];
        width: number;
        height: number;
      };
      return {
        str: probe.str,
        x: probe.transform[4],
        y: probe.transform[5],
        width: probe.width,
        height: probe.height,
      };
    });
  return items;
}

/** Count how many times `token` occurs in the compacted text. */
export function occurrences(haystack: string, token: string): number {
  return haystack.split(token).length - 1;
}

export async function baseFontNames(bytes: Uint8Array): Promise<string[]> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const names = new Set<string>();
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFDict)) continue;
    const base = obj.get(PDFName.of("BaseFont"));
    if (base) names.add(base.toString().replace(/^\//, ""));
  }
  return [...names].sort();
}

/** Number of image XObjects embedded in the PDF. */
export async function imageCount(bytes: Uint8Array): Promise<number> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  let count = 0;
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    const dict = (obj as { dict?: PDFDict }).dict;
    if (!(dict instanceof PDFDict)) continue;
    if (dict.get(PDFName.of("Subtype"))?.toString() === "/Image") count += 1;
  }
  return count;
}

export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  for (let i = 0; i < a.byteLength; i += 1) if (a[i] !== b[i]) return false;
  return true;
}
