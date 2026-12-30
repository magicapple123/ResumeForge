// SPDX-License-Identifier: Apache-2.0
/**
 * Local, text-based PDF generation for the Lite resume workbench (RF-04).
 *
 * Uses pdf-lib + fontkit with a lazily loaded, OFL-licensed Noto Sans SC font
 * so Chinese text is embedded as real searchable/copyable text (never a page
 * screenshot). Layout mirrors the visible-only document model: hidden entries,
 * hidden text items and hidden fields are skipped before anything is drawn.
 */
import * as rawFontkit from "fontkit";
import { PDFDocument, rgb, type PDFFont, type PDFPage, type RGB } from "pdf-lib";
import type {
  BrowserResumeEntry,
  ResumeFieldItem,
  ResumeListItem,
} from "../../domain/resumeDocument";
import { V3 } from "../../../i18n/messages/browser/v3/browserV3";
import { contactText, headerText } from "../../v3/pages/resumes/workbenchDoc";
import { TEMPLATE_COLOR, TEMPLATE_ORDER, type Work } from "../../v3/pages/resumes/workbenchTypes";
import { templateKeyFrom } from "../../v3/ui/resumeLabels";

const A4_W = 595.28;
const A4_H = 841.89;
const MM_TO_PT = 72 / 25.4;
const PX_TO_PT = 0.75;

const FONT_URL = () => `${import.meta.env.BASE_URL || "/"}fonts/NotoSansSC-Regular.ttf`;

type FontkitSubsetStream = {
  on(event: string, listener: (chunk?: unknown) => void): FontkitSubsetStream;
};
type FontkitSubset = {
  encode(): Uint8Array;
  encodeStream?: () => FontkitSubsetStream;
};
type FontkitFont = {
  createSubset(): FontkitSubset;
};
type PdfFontkit = {
  create(bytes: Uint8Array): FontkitFont;
};

/**
 * pdf-lib 1.17 expects fontkit's older `subset.encodeStream()`, while fontkit 2
 * removes that method. Bridging `encode()` lets pdf-lib subset CJK fonts
 * correctly (the bundled @pdf-lib/fontkit 1.1.1 drops most CJK glyphs).
 */
const compatibleFontkit: PdfFontkit = {
  create(bytes) {
    const font = rawFontkit.create(bytes) as unknown as FontkitFont;
    const original = font.createSubset.bind(font);
    font.createSubset = () => {
      const subset = original();
      if (typeof subset.encodeStream !== "function") {
        subset.encodeStream = () => {
          const data = subset.encode();
          const handlers: Record<string, ((chunk?: unknown) => void) | undefined> = {};
          const stream: FontkitSubsetStream = {
            on(event, listener) {
              handlers[event] = listener;
              return stream;
            },
          };
          queueMicrotask(() => {
            handlers.data?.(data);
            handlers.end?.();
          });
          return stream;
        };
      }
      return subset;
    };
    return font;
  },
};

let fontCache: Promise<Uint8Array> | null = null;

/** Lazily fetched once per session; the 8 MB font is never part of the initial bundle. */
export function loadResumeFontBytes(): Promise<Uint8Array> {
  if (!fontCache) {
    fontCache = fetch(FONT_URL())
      .then((res) => {
        if (!res.ok) throw new Error(String(res.status));
        return res.arrayBuffer();
      })
      .then((buf) => new Uint8Array(buf))
      .catch((error) => {
        fontCache = null;
        throw error;
      });
  }
  return fontCache;
}

export interface ResumePdfResult {
  bytes: Uint8Array;
  pageCount: number;
  blob: Blob;
}

interface RenderState {
  pdf: PDFDocument;
  font: PDFFont;
  pages: PDFPage[];
  page: PDFPage;
  y: number;
  left: number;
  right: number;
  width: number;
  top: number;
  bottom: number;
  size: number;
  lineHeight: number;
  accent: RGB;
  body: RGB;
  centered: boolean;
}

function hexColor(value: string, fallback: RGB): RGB {
  const match = /^#?([0-9a-f]{6})$/i.exec(value.trim());
  if (!match) return fallback;
  const n = parseInt(match[1], 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

function dataUrlBytes(url: string): { bytes: Uint8Array; kind: "png" | "jpg" } | null {
  const match = /^data:image\/(png|jpe?g);base64,(.+)$/i.exec(url);
  if (!match) return null;
  try {
    const bin = atob(match[2]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    return { bytes, kind: match[1].toLowerCase() === "png" ? "png" : "jpg" };
  } catch {
    return null;
  }
}

function newPage(state: RenderState): void {
  state.page = state.pdf.addPage([A4_W, A4_H]);
  state.pages.push(state.page);
  state.y = state.top;
}

function ensureSpace(state: RenderState, height: number): void {
  if (state.y + height > A4_H - state.bottom) newPage(state);
}

/** Wrap text to `width` using the embedded font's real metrics; CJK breaks per char. */
export function wrapText(font: PDFFont, text: string, size: number, width: number): string[] {
  const paragraphs = text.split("\n");
  const out: string[] = [];
  for (const paragraph of paragraphs) {
    if (!paragraph) {
      out.push("");
      continue;
    }
    let line = "";
    let lineWidth = 0;
    for (const ch of Array.from(paragraph)) {
      const w = font.widthOfTextAtSize(ch, size);
      if (lineWidth + w > width && line.length > 0) {
        // Prefer breaking after a space or punctuation for Latin text.
        const lastSpace = line.lastIndexOf(" ");
        if (lastSpace > 0 && /[A-Za-z0-9]/.test(ch)) {
          out.push(line.slice(0, lastSpace));
          line = line.slice(lastSpace + 1) + ch;
          lineWidth = font.widthOfTextAtSize(line, size);
        } else {
          out.push(line);
          line = ch;
          lineWidth = w;
        }
      } else {
        line += ch;
        lineWidth += w;
      }
    }
    if (line) out.push(line);
  }
  return out.length ? out : [""];
}

function drawLine(
  state: RenderState,
  text: string,
  opts: { size: number; color?: RGB; x?: number; width?: number; center?: boolean },
): void {
  const size = opts.size;
  const width = opts.width ?? state.width;
  const x = opts.x ?? state.left;
  const color = opts.color ?? state.body;
  const y = A4_H - state.y;
  if (opts.center) {
    const textWidth = state.font.widthOfTextAtSize(text, size);
    state.page.drawText(text, {
      x: x + Math.max(0, (width - textWidth) / 2),
      y,
      size,
      font: state.font,
      color,
    });
  } else {
    state.page.drawText(text, { x, y, size, font: state.font, color });
  }
}

function drawWrapped(
  state: RenderState,
  text: string,
  opts: { size: number; color?: RGB; indent?: number; bullet?: boolean; keepWith?: number },
): void {
  const indent = opts.indent ?? 0;
  const marker = opts.bullet ? "• " : "";
  const width = state.width - indent;
  const lines = wrapText(state.font, marker + text, opts.size, width);
  const lineHeight = opts.size * state.lineHeight;
  if (opts.keepWith) ensureSpace(state, lineHeight * Math.min(2, lines.length) + opts.keepWith);
  for (let i = 0; i < lines.length; i += 1) {
    if (state.y + lineHeight > A4_H - state.bottom) newPage(state);
    if (lines[i])
      drawLine(state, lines[i], {
        size: opts.size,
        color: opts.color,
        x: state.left + indent,
        width,
      });
    state.y += lineHeight;
  }
}

function visibleEntries(entries: BrowserResumeEntry[]): BrowserResumeEntry[] {
  return entries.filter((entry) => !entry.hidden);
}

function fieldsBy(entry: BrowserResumeEntry, placements: string[]): ResumeFieldItem[] {
  return entry.items.filter(
    (item): item is ResumeFieldItem =>
      item.kind === "field" && item.placement !== "hidden" && placements.includes(item.placement),
  );
}

function listsOf(entry: BrowserResumeEntry): ResumeListItem[] {
  return entry.items.filter(
    (item): item is ResumeListItem => item.kind === "list" && item.placement !== "hidden",
  );
}

function entryHead(entry: BrowserResumeEntry): {
  left: string;
  right: string;
  longMeta: string[];
  bodyFields: string[];
} {
  const titles = fieldsBy(entry, ["title", "lead"])
    .map((f) => f.value.trim())
    .filter(Boolean);
  const metas = fieldsBy(entry, ["meta", "trail"])
    .map((f) => f.value.trim())
    .filter(Boolean);
  const longMeta = metas.filter((v) => v.length > 24);
  const right = metas.filter((v) => v.length <= 24).join(" · ");
  const bodyFields = fieldsBy(entry, ["body"])
    .map((f) => f.value.trim())
    .filter(Boolean);
  return { left: titles.join(" | "), right, longMeta, bodyFields };
}

async function drawHeader(
  state: RenderState,
  work: Work,
  photo: { bytes: Uint8Array; kind: "png" | "jpg" } | null,
): Promise<void> {
  const doc = work.doc;
  const name = headerText(doc, "name");
  const subtitle = headerText(doc, "subtitle");
  const contact = contactText(doc);
  const nameSize = work.style.nameSize * PX_TO_PT;
  const bodySize = work.style.size * PX_TO_PT;
  const photoW = 61.5;
  const photoH = 82.5;
  const textWidth = state.width - (photo ? photoW + 12 : 0);
  if (photo) {
    try {
      const img =
        photo.kind === "png"
          ? await state.pdf.embedPng(photo.bytes)
          : await state.pdf.embedJpg(photo.bytes);
      state.page.drawImage(img, {
        x: state.left + state.width - photoW,
        y: A4_H - state.y - photoH,
        width: photoW,
        height: photoH,
      });
    } catch {
      // Unsupported photo data must never block text export.
    }
  }
  if (name) {
    ensureSpace(state, nameSize * 1.35);
    drawLine(state, name, {
      size: nameSize,
      color: state.accent,
      width: textWidth,
      center: state.centered,
    });
    state.y += nameSize * 1.35;
  }
  if (subtitle) {
    const lines = wrapText(state.font, subtitle, bodySize, textWidth);
    for (const line of lines) {
      ensureSpace(state, bodySize * 1.5);
      drawLine(state, line, {
        size: bodySize,
        color: state.body,
        width: textWidth,
        center: state.centered,
      });
      state.y += bodySize * 1.5;
    }
  }
  if (contact) {
    const contactSize = bodySize * 0.94;
    const lines = wrapText(state.font, contact, contactSize, textWidth);
    for (const line of lines) {
      ensureSpace(state, contactSize * 1.5);
      drawLine(state, line, {
        size: contactSize,
        color: hexColor("#526275", state.body),
        width: textWidth,
        center: state.centered,
      });
      state.y += contactSize * 1.5;
    }
  }
  // Accent rule under the header.
  state.y += 3;
  ensureSpace(state, 4);
  const ruleY = A4_H - state.y;
  state.page.drawLine({
    start: { x: state.left, y: ruleY },
    end: { x: state.left + state.width, y: ruleY },
    thickness: 1.4,
    color: state.accent,
  });
  state.y += work.style.gap * PX_TO_PT * 0.7;
}

function drawSectionHeading(state: RenderState, title: string, work: Work): void {
  const headingSize = work.style.heading * PX_TO_PT;
  ensureSpace(state, headingSize * 1.6 + work.style.entry * PX_TO_PT);
  state.y += work.style.gap * PX_TO_PT * 0.55;
  drawLine(state, title, { size: headingSize, color: state.accent, width: state.width });
  state.y += 3;
  const ruleY = A4_H - state.y;
  state.page.drawLine({
    start: { x: state.left, y: ruleY },
    end: { x: state.left + state.width, y: ruleY },
    thickness: 0.7,
    color: state.accent,
  });
  state.y += 4 + work.style.entry * PX_TO_PT * 0.45;
}

function drawEntry(state: RenderState, entry: BrowserResumeEntry, work: Work): void {
  const bodySize = work.style.size * PX_TO_PT;
  const head = entryHead(entry);
  if (head.left || head.right) {
    const headText = [head.left, head.right].filter(Boolean).join("  ");
    const lines = wrapText(state.font, headText, bodySize * 1.04, state.width);
    ensureSpace(state, lines.length * bodySize * 1.5 + bodySize * 1.5);
    for (const line of lines) {
      ensureSpace(state, bodySize * 1.5);
      drawLine(state, line, { size: bodySize * 1.04, color: state.body, width: state.width });
      state.y += bodySize * 1.5;
    }
  }
  for (const meta of head.longMeta) {
    drawWrapped(state, meta, { size: bodySize * 0.96, color: hexColor("#526275", state.body) });
  }
  for (const fieldText of head.bodyFields) {
    drawWrapped(state, fieldText, { size: bodySize });
  }
  for (const item of listsOf(entry)) {
    const text = item.values
      .map((v) => v.trim())
      .filter(Boolean)
      .join(" / ");
    if (text)
      drawWrapped(state, text, { size: bodySize, indent: 8, bullet: item.body_style === "bullet" });
  }
  for (const item of entry.items) {
    if (item.kind !== "text" || item.hidden) continue;
    const text = item.text.trim();
    if (!text) continue;
    drawWrapped(state, text, { size: bodySize, bullet: item.style === "bullet" });
  }
  state.y += work.style.entry * PX_TO_PT * 0.6;
}

async function drawDocument(
  state: RenderState,
  work: Work,
  photo: { bytes: Uint8Array; kind: "png" | "jpg" } | null,
): Promise<void> {
  await drawHeader(state, work, photo);
  for (const section of work.doc.sections) {
    const allEntries = section.entries;
    const entries = visibleEntries(allEntries);
    if (allEntries.length > 0 && entries.length === 0) continue;
    if (entries.length === 0) {
      drawSectionHeading(state, section.title || section.key, work);
      continue;
    }
    let headingDrawn = false;
    for (const entry of entries) {
      const head = entryHead(entry);
      const hasBody =
        Boolean(head.left || head.right || head.longMeta.length || head.bodyFields.length) ||
        entry.items.some(
          (i) =>
            (i.kind === "text" && !i.hidden && i.text.trim()) ||
            (i.kind === "list" && i.placement !== "hidden" && i.values.length > 0),
        );
      if (!hasBody) continue;
      if (!headingDrawn) {
        drawSectionHeading(state, section.title || section.key, work);
        headingDrawn = true;
      } else if (entry.layout.start_on_new_page === true) {
        newPage(state);
      }
      drawEntry(state, entry, work);
    }
  }
}

/** Generate the authoritative PDF blob for the current work snapshot. */
export async function generateResumePdf(work: Work): Promise<ResumePdfResult> {
  const fontBytes = await loadResumeFontBytes();
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(compatibleFontkit as never);
  pdf.setTitle(work.title || "Resume");
  pdf.setCreator("ResumeForge Lite");
  pdf.setProducer("ResumeForge Lite (pdf-lib)");
  const font = await pdf.embedFont(fontBytes, { subset: true });
  const index = Math.max(0, TEMPLATE_ORDER.indexOf(templateKeyFrom(work.template)));
  const accent = hexColor(
    work.style.accent || TEMPLATE_COLOR[index] || "#193f67",
    rgb(0.1, 0.25, 0.4),
  );
  const body = hexColor(work.style.body || "#27364a", rgb(0.15, 0.2, 0.29));
  const margin = {
    top: work.style.top * MM_TO_PT,
    bottom: work.style.bottom * MM_TO_PT,
    left: work.style.left * MM_TO_PT,
    right: work.style.right * MM_TO_PT,
  };
  const centered =
    work.style.align === V3.s_50093247 ||
    (work.style.align === V3.s_8d62c013 && ["elegant", "minimal"].includes(work.template));
  const first = pdf.addPage([A4_W, A4_H]);
  const state: RenderState = {
    pdf,
    font,
    pages: [first],
    page: first,
    y: margin.top,
    left: margin.left,
    right: margin.right,
    width: A4_W - margin.left - margin.right,
    top: margin.top,
    bottom: margin.bottom,
    size: work.style.size * PX_TO_PT,
    lineHeight: work.style.line,
    accent,
    body,
    centered,
  };
  const photo = work.photo ? dataUrlBytes(work.photo) : null;
  await drawDocument(state, work, photo);
  const bytes = await pdf.save();
  return {
    bytes,
    pageCount: state.pages.length,
    blob: new Blob([bytes.slice().buffer], { type: "application/pdf" }),
  };
}
