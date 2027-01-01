// SPDX-License-Identifier: Apache-2.0
/**
 * Styled text layout for the Lite resume PDF (R10).
 *
 * The document model carries rich runs (bold / italic / underline) and the
 * embedded face may be Latin-only, so the renderer cannot hand whole strings to
 * `page.drawText`. This module turns styled runs into measured lines:
 *
 *  - every character picks its face through {@link PdfTypeface.fontFor}, so a
 *    western serif falls back to a CJK serif for Han characters;
 *  - Latin words stay unbroken while CJK and over-long tokens wrap per glyph;
 *  - lines are split into segments that share one face and one style, and each
 *    segment is drawn with the real metrics of the embedded font.
 */
import {
  degrees,
  popGraphicsState,
  pushGraphicsState,
  setLineWidth,
  setStrokingColor,
  setTextRenderingMode,
  TextRenderingMode,
  type PDFFont,
  type PDFPage,
  type PDFPageDrawTextOptions,
  type RGB,
} from "pdf-lib";

/** Skew applied to synthetic italic runs, in degrees. */
const ITALIC_SKEW_DEGREES = 12;
/** Stroke width of synthetic bold runs, as a fraction of the font size. */
const BOLD_STROKE_RATIO = 0.035;
/** Tolerance (points) so a line that ends exactly at the margin never wraps. */
const FIT_TOLERANCE = 0.01;

export interface StyledRun {
  text: string;
  size: number;
  color: RGB;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
}

export interface PdfTypeface {
  primary: PDFFont;
  fallback: PDFFont | null;
  /** Family of the embedded primary face (export notes / diagnostics). */
  family: string;
  /** Face that must draw `ch`; equals `primary` unless the primary lacks the glyph. */
  fontFor(ch: string): PDFFont;
}

export interface TextSegment {
  text: string;
  font: PDFFont;
  size: number;
  color: RGB;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  /** Offset from the left edge of the line, in points. */
  x: number;
  width: number;
}

export interface TextLine {
  segments: TextSegment[];
  width: number;
}

interface TextStyle {
  font: PDFFont;
  size: number;
  color: RGB;
  bold: boolean;
  italic: boolean;
  underline: boolean;
}

interface Atom extends TextStyle {
  text: string;
  width: number;
}

/** Characters that keep a Latin word together (so words wrap instead of splitting). */
const WORD_CHAR = /[0-9A-Za-z\u00C0-\u024F\u1E00-\u1EFF'._@/:+#-]/;

function sameStyle(a: TextStyle, b: TextStyle): boolean {
  return (
    a.font === b.font &&
    a.size === b.size &&
    a.bold === b.bold &&
    a.italic === b.italic &&
    a.underline === b.underline &&
    a.color.red === b.color.red &&
    a.color.green === b.color.green &&
    a.color.blue === b.color.blue
  );
}

/** Split styled runs into wrap units: whole Latin words, single CJK glyphs, newlines. */
function atomsOf(typeface: PdfTypeface, runs: StyledRun[]): Atom[] {
  const atoms: Atom[] = [];
  for (const run of runs) {
    const style = {
      size: run.size,
      color: run.color,
      bold: Boolean(run.bold),
      italic: Boolean(run.italic),
      underline: Boolean(run.underline),
    };
    let word = "";
    let wordFont: PDFFont | null = null;
    const flushWord = (): void => {
      if (!word || !wordFont) return;
      atoms.push({
        text: word,
        font: wordFont,
        width: wordFont.widthOfTextAtSize(word, run.size),
        ...style,
      });
      word = "";
      wordFont = null;
    };
    for (const ch of Array.from(run.text)) {
      if (ch === "\n") {
        flushWord();
        atoms.push({ text: "\n", font: typeface.primary, width: 0, ...style });
        continue;
      }
      const font = typeface.fontFor(ch);
      if (WORD_CHAR.test(ch)) {
        if (word && wordFont !== font) flushWord();
        word += ch;
        wordFont = font;
        continue;
      }
      flushWord();
      atoms.push({ text: ch, font, width: font.widthOfTextAtSize(ch, run.size), ...style });
    }
    flushWord();
  }
  return atoms;
}

function lineOf(atoms: Atom[]): TextLine {
  const segments: TextSegment[] = [];
  let x = 0;
  for (const atom of atoms) {
    const last = segments[segments.length - 1];
    if (last && sameStyle(atom, last)) {
      last.text += atom.text;
      last.width += atom.width;
    } else {
      segments.push({
        text: atom.text,
        font: atom.font,
        size: atom.size,
        color: atom.color,
        bold: atom.bold,
        italic: atom.italic,
        underline: atom.underline,
        x,
        width: atom.width,
      });
    }
    x += atom.width;
  }
  return { segments, width: x };
}

/**
 * Lay out styled runs into lines no wider than `width` points.
 * Returns at least one line so empty paragraphs still advance the cursor.
 */
export function layoutRuns(typeface: PdfTypeface, runs: StyledRun[], width: number): TextLine[] {
  const limit = Math.max(1, width);
  const lines: TextLine[] = [];
  let current: Atom[] = [];
  let currentWidth = 0;

  const flush = (): void => {
    lines.push(lineOf(current));
    current = [];
    currentWidth = 0;
  };

  const place = (atom: Atom): void => {
    if (atom.text === "\n") {
      flush();
      return;
    }
    if (currentWidth + atom.width <= limit + FIT_TOLERANCE) {
      // A leading space is produced by wrapping; drop it instead of indenting the line.
      if (atom.text === " " && current.length === 0) return;
      current.push(atom);
      currentWidth += atom.width;
      return;
    }
    if (atom.text === " ") {
      flush();
      return;
    }
    if (current.length > 0) {
      flush();
      place(atom);
      return;
    }
    // A single atom wider than the whole line (long URL, unbroken token): wrap per glyph.
    for (const ch of Array.from(atom.text)) {
      const charWidth = atom.font.widthOfTextAtSize(ch, atom.size);
      if (current.length > 0 && currentWidth + charWidth > limit + FIT_TOLERANCE) flush();
      current.push({ ...atom, text: ch, width: charWidth });
      currentWidth += charWidth;
    }
  };

  for (const atom of atomsOf(typeface, runs)) place(atom);
  flush();
  return lines;
}

function drawSegment(page: PDFPage, segment: TextSegment, x: number, baselineY: number): void {
  if (!segment.text) return;
  const options: PDFPageDrawTextOptions = {
    x,
    y: baselineY,
    size: segment.size,
    font: segment.font,
    color: segment.color,
  };
  if (segment.italic) options.xSkew = degrees(ITALIC_SKEW_DEGREES);
  if (segment.bold) {
    // Synthetic bold keeps CJK text searchable (one glyph run, stroked and filled).
    page.pushOperators(
      pushGraphicsState(),
      setTextRenderingMode(TextRenderingMode.FillAndOutline),
      setLineWidth(Math.max(0.2, segment.size * BOLD_STROKE_RATIO)),
      setStrokingColor(segment.color),
    );
    page.drawText(segment.text, options);
    page.pushOperators(popGraphicsState());
  } else {
    page.drawText(segment.text, options);
  }
  if (segment.underline) {
    const underlineY = baselineY - segment.size * 0.12;
    page.drawLine({
      start: { x, y: underlineY },
      end: { x: x + segment.width, y: underlineY },
      thickness: Math.max(0.5, segment.size * 0.06),
      color: segment.color,
    });
  }
}

/** Draw one laid-out line with its baseline at `baselineY`, starting at `x`. */
export function drawTextLine(page: PDFPage, line: TextLine, x: number, baselineY: number): void {
  for (const segment of line.segments) {
    drawSegment(page, segment, x + segment.x, baselineY);
  }
}
