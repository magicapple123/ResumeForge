// SPDX-License-Identifier: Apache-2.0
/**
 * Local, text-based PDF generation for the Lite resume workbench (RF-04, R10).
 *
 * Uses pdf-lib + fontkit with a lazily loaded, openly licensed font per font
 * choice (see `pdfFonts.ts`) so Chinese text is embedded as real
 * searchable/copyable text (never a page screenshot) and the typeface the user
 * picked in the workbench is the typeface inside the file. Every layout
 * parameter of the resume style — font, body/name/heading size, text colours,
 * line height, paragraph and entry spacing, alignment, page margins, forced
 * page breaks and the photo — is read from the same `Work` snapshot the paper
 * preview renders, so preview and download stay pixel-comparable.
 */
import { PDFDocument, rgb, type PDFFont, type PDFPage, type RGB } from "pdf-lib";
import type {
  BrowserResumeEntry,
  ResumeFieldItem,
  ResumeListItem,
} from "../../domain/resumeDocument";
import { V3 } from "../../../i18n/messages/browser/v3/browserV3";
import { contactText, headerText, runsOf } from "../../v3/pages/resumes/workbenchDoc";
import { TEMPLATE_COLOR, TEMPLATE_ORDER, type Work } from "../../v3/pages/resumes/workbenchTypes";
import { templateKeyFrom } from "../../v3/ui/resumeLabels";
import {
  embedPdfFont,
  missingFromCoverage,
  pdfFontPlan,
  pdfFontkit,
  type EmbeddedPdfFont,
} from "./pdfFonts";
import { drawTextLine, layoutRuns, type PdfTypeface, type StyledRun } from "./pdfText";

const A4_W = 595.28;
const A4_H = 841.89;
const MM_TO_PT = 72 / 25.4;
const PX_TO_PT = 0.75;

export interface ResumePdfResult {
  bytes: Uint8Array;
  pageCount: number;
  blob: Blob;
  /** Family of the embedded primary face, e.g. `Noto Serif SC`. */
  fontFamily: string;
  /** Font file the export downloaded, e.g. `fonts/NotoSerifSC-Regular.otf`. */
  fontFile: string;
}

interface RenderState {
  pdf: PDFDocument;
  face: PdfTypeface;
  pages: PDFPage[];
  page: PDFPage;
  y: number;
  left: number;
  width: number;
  top: number;
  bottom: number;
  lineHeight: number;
  accent: RGB;
  body: RGB;
  muted: RGB;
  centered: boolean;
  /** True once real text has been drawn on the current page (rules alone don't count). */
  drawn: boolean;
}

/** One run of paragraph text as authored by the document, before styling. */
interface ParagraphRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  color?: RGB;
  size?: number;
}

interface ParagraphOptions {
  size: number;
  color?: RGB;
  bold?: boolean;
  italic?: boolean;
  indent?: number;
  bullet?: boolean;
  /** Available width override (header text when a photo sits on the right). */
  width?: number;
  center?: boolean;
  /** Distance between wrapped lines, in points. Defaults to `size * lineHeight`. */
  lineStep?: number;
  /** Cursor advance after the last line, in points. Defaults to `lineStep`. */
  advance?: number;
  /** Keep this many points free after the first two lines (widow control). */
  keepWith?: number;
}

type PhotoBytes = { bytes: Uint8Array; kind: "png" | "jpg" };

function hexColor(value: string, fallback: RGB): RGB {
  const match = /^#?([0-9a-f]{6})$/i.exec(value.trim());
  if (!match) return fallback;
  const n = parseInt(match[1], 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

function dataUrlBytes(url: string): PhotoBytes | null {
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
  state.drawn = false;
}

function ensureSpace(state: RenderState, height: number): void {
  if (state.y + height > A4_H - state.bottom) newPage(state);
}

function pdfTypefaceOf(primary: EmbeddedPdfFont, fallback: EmbeddedPdfFont | null): PdfTypeface {
  const coverage = primary.coverage;
  return {
    primary: primary.font,
    fallback: fallback ? fallback.font : null,
    family: primary.resource.family,
    fontFor(ch: string): PDFFont {
      if (!fallback) return primary.font;
      const codePoint = ch.codePointAt(0) ?? 0;
      // ASCII always stays on the primary face; only missing glyphs need the fallback.
      if (codePoint <= 0x7f) return primary.font;
      return coverage.has(codePoint) ? primary.font : fallback.font;
    },
  };
}

/** Wrap plain text to `width` with the real metrics of the selected face. */
export function wrapText(face: PdfTypeface, text: string, size: number, width: number): string[] {
  const lines = layoutRuns(face, [{ text, size, color: rgb(0, 0, 0) }], width);
  return lines.map((line) => line.segments.map((segment) => segment.text).join(""));
}

/**
 * Draw one paragraph and advance the vertical cursor.
 * Every run is measured and wrapped with the embedded font, then drawn segment
 * by segment so mixed faces/styles stay on one baseline.
 */
function drawParagraph(
  state: RenderState,
  paragraph: ParagraphRun[],
  opts: ParagraphOptions,
): void {
  const indent = opts.indent ?? 0;
  const width = Math.max(1, (opts.width ?? state.width) - indent);
  const color = opts.color ?? state.body;
  const lineStep = opts.lineStep ?? opts.size * state.lineHeight;
  const advance = opts.advance ?? lineStep;
  const runs: StyledRun[] = [];
  if (opts.bullet) runs.push({ text: "• ", size: opts.size, color });
  for (const run of paragraph) {
    if (!run.text) continue;
    runs.push({
      text: run.text,
      size: run.size ?? opts.size,
      color: run.color ?? color,
      bold: run.bold ?? opts.bold,
      italic: run.italic ?? opts.italic,
      underline: run.underline,
    });
  }
  const lines = layoutRuns(state.face, runs, width);
  if (opts.keepWith) ensureSpace(state, lineStep * Math.min(2, lines.length) + opts.keepWith);
  lines.forEach((line, index) => {
    if (state.y + lineStep > A4_H - state.bottom) newPage(state);
    if (line.segments.length > 0) {
      const offset = opts.center ? Math.max(0, (width - line.width) / 2) : 0;
      drawTextLine(state.page, line, state.left + indent + offset, A4_H - state.y);
      if (line.segments.some((segment) => segment.text.trim())) state.drawn = true;
    }
    state.y += index === lines.length - 1 ? advance : lineStep;
  });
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

async function drawHeader(state: RenderState, work: Work, photo: PhotoBytes | null): Promise<void> {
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
    drawParagraph(state, [{ text: name }], {
      size: nameSize,
      color: state.accent,
      bold: true,
      width: textWidth,
      center: state.centered,
      lineStep: nameSize * 1.35,
    });
  }
  if (subtitle) {
    drawParagraph(state, [{ text: subtitle }], {
      size: bodySize,
      width: textWidth,
      center: state.centered,
      lineStep: bodySize * 1.5,
    });
  }
  if (contact) {
    const contactSize = bodySize * 0.94;
    drawParagraph(state, [{ text: contact }], {
      size: contactSize,
      color: state.muted,
      width: textWidth,
      center: state.centered,
      lineStep: contactSize * 1.5,
    });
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
  drawParagraph(state, [{ text: title }], {
    size: headingSize,
    color: state.accent,
    bold: true,
    lineStep: headingSize * 1.6,
    advance: 3,
  });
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
    const headRuns: ParagraphRun[] = [];
    if (head.left) headRuns.push({ text: head.left, bold: true, color: state.body });
    if (head.right) {
      headRuns.push({ text: (head.left ? "  " : "") + head.right, color: state.muted });
    }
    drawParagraph(state, headRuns, {
      size: bodySize * 1.04,
      lineStep: bodySize * 1.5,
      keepWith: bodySize * 1.5,
    });
  }
  for (const meta of head.longMeta) {
    drawParagraph(state, [{ text: meta }], { size: bodySize * 0.96, color: state.muted });
  }
  for (const fieldText of head.bodyFields) {
    drawParagraph(state, [{ text: fieldText }], { size: bodySize });
  }
  for (const item of listsOf(entry)) {
    const text = item.values
      .map((v) => v.trim())
      .filter(Boolean)
      .join(" / ");
    if (text) {
      drawParagraph(state, [{ text }], {
        size: bodySize,
        indent: 8,
        bullet: item.body_style === "bullet",
      });
    }
  }
  for (const item of entry.items) {
    if (item.kind !== "text" || item.hidden) continue;
    if (!item.text.trim()) continue;
    // Rich runs carry the bold / italic / underline marks from the editor.
    const runs: ParagraphRun[] = runsOf(item).map((run) => ({
      text: run.t,
      bold: run.b,
      italic: run.i,
      underline: run.u,
    }));
    drawParagraph(state, runs, { size: bodySize, bullet: item.style === "bullet" });
  }
  state.y += work.style.entry * PX_TO_PT * 0.6;
}

/** Honour a forced page break without ever leaving a blank page behind. */
function breakBefore(state: RenderState): void {
  if (state.drawn && state.y > state.top + 0.01) newPage(state);
}

async function drawDocument(
  state: RenderState,
  work: Work,
  photo: PhotoBytes | null,
): Promise<void> {
  await drawHeader(state, work, photo);
  for (const section of work.doc.sections) {
    const allEntries = section.entries;
    const entries = visibleEntries(allEntries);
    if (allEntries.length > 0 && entries.length === 0) continue;
    const sectionBreaks = section.layout.start_on_new_page === true;
    if (entries.length === 0) {
      if (sectionBreaks) breakBefore(state);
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
        if (sectionBreaks) breakBefore(state);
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
  const plan = pdfFontPlan(work.style.font, work.template);
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(pdfFontkit as never);
  const primary = await embedPdfFont(pdf, plan.primary);
  // A fallback is either part of the choice (western serif needs a CJK face) or
  // pulled in only when the primary face lacks glyphs the snapshot actually uses.
  const needsFallback =
    Boolean(plan.fallback) &&
    (!plan.fallbackOnDemand || missingFromCoverage(work, primary.coverage));
  const fallback = needsFallback && plan.fallback ? await embedPdfFont(pdf, plan.fallback) : null;
  const face = pdfTypefaceOf(primary, fallback);
  const embedded = fallback ? [primary, fallback] : [primary];
  pdf.setTitle(work.title || "Resume");
  pdf.setCreator("ResumeForge Lite");
  pdf.setProducer(`ResumeForge Lite (pdf-lib, ${primary.resource.family})`);
  // Export note: state which openly licensed face is actually inside the file.
  pdf.setSubject(
    `Embedded font: ${embedded
      .map((item) => `${item.resource.family} (${item.resource.license})`)
      .join(", ")}`,
  );
  pdf.setKeywords([...embedded.map((item) => item.resource.family), "ResumeForge"]);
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
    face,
    pages: [first],
    page: first,
    y: margin.top,
    left: margin.left,
    width: A4_W - margin.left - margin.right,
    top: margin.top,
    bottom: margin.bottom,
    // A stored zero would collapse every line onto one baseline.
    lineHeight: work.style.line > 0 ? work.style.line : 1.7,
    accent,
    body,
    muted: hexColor("#526275", body),
    centered,
    drawn: false,
  };
  const photo = work.photo ? dataUrlBytes(work.photo) : null;
  await drawDocument(state, work, photo);
  const bytes = await pdf.save();
  return {
    bytes,
    pageCount: state.pages.length,
    blob: new Blob([bytes.slice().buffer], { type: "application/pdf" }),
    fontFamily: primary.resource.family,
    fontFile: `fonts/${primary.resource.file}`,
  };
}
