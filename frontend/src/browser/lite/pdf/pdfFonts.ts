// SPDX-License-Identifier: Apache-2.0
/**
 * Embedded font registry for the Lite resume PDF (R10).
 *
 * The workbench offers four font choices (system sans, song/serif, kai and a
 * western serif). The operating-system faces behind those names cannot be
 * legally redistributed inside a PDF, so every choice maps to a real, openly
 * licensed font file shipped in `public/fonts`. Files are 0.5-14 MB and are
 * fetched on demand, so they never enter the JS bundle or the first paint.
 *
 * When the file for the selected choice cannot be fetched or decoded the export
 * fails with {@link PdfFontLoadError}; it never silently swaps in another face,
 * because a PDF that claims a typeface it does not embed is worse than an error.
 */
import * as rawFontkit from "fontkit";
import type { PDFDocument, PDFFont } from "pdf-lib";
import { V3 } from "../../../i18n/messages/browser/v3/browserV3";

export type PdfFontChoice = "sans" | "serif" | "kai" | "latinSerif";

export interface PdfFontResource {
  /** File name inside `public/fonts` (also the fetch path segment). */
  file: string;
  /** Family name a PDF reader shows for the embedded subset. */
  family: string;
  license: string;
}

export const PDF_FONT_RESOURCES: Record<"sans" | "serif" | "kai" | "latin", PdfFontResource> = {
  // The shipped NotoSansSC-Regular.ttf is a true Regular face: OS/2 usWeightClass
  // is 400, fsSelection is regular and the outlines are Regular weight. Only its
  // internal `name` table still reads "Noto Sans SC Thin" / "NotoSansSC-Thin"
  // (the variable font's default instance name), so a PDF reader's font-info
  // dialog shows a subset of `NotoSansSC-Thin` while the visible glyphs, the
  // export note and the UI label ("Noto Sans SC") are Regular. We do not patch
  // the font binary; `resumePdfMatrix.test.ts` pins these facts.
  sans: {
    file: "NotoSansSC-Regular.ttf",
    family: "Noto Sans SC",
    license: "SIL OFL 1.1",
  },
  serif: {
    file: "NotoSerifSC-Regular.otf",
    family: "Noto Serif SC",
    license: "SIL OFL 1.1",
  },
  kai: {
    file: "LXGWWenKaiLite-Regular.ttf",
    family: "LXGW WenKai Lite",
    license: "SIL OFL 1.1",
  },
  latin: {
    file: "Tinos-Regular.ttf",
    family: "Tinos",
    license: "SIL OFL 1.1",
  },
};

export interface PdfFontPlan {
  choice: PdfFontChoice;
  primary: PdfFontResource;
  /** Face used for characters the primary cannot draw (Latin-only faces, gaps). */
  fallback: PdfFontResource | null;
  /** True when the fallback is only embedded if the snapshot really needs it. */
  fallbackOnDemand: boolean;
}

/** Canonical ids and English words used by stored resumes / API payloads. */
const CHOICE_ALIASES: Record<string, PdfFontChoice> = {
  sans: "sans",
  hei: "sans",
  heiti: "sans",
  "sans-serif": "sans",
  serif: "serif",
  song: "serif",
  songti: "serif",
  simsun: "serif",
  kai: "kai",
  kaiti: "kai",
  simkai: "kai",
  "latin-serif": "latinSerif",
  latinserif: "latinSerif",
  latin: "latinSerif",
  tinos: "latinSerif",
  western: "latinSerif",
};

/**
 * Legacy rows stored the localized label, and the catalog translation for the
 * four options is still missing in some locales; keyword hints keep those rows
 * on the right face. "latin" is tested first so western serif never collapses
 * into the CJK serif.
 */
const CHOICE_HINTS: [RegExp, PdfFontChoice][] = [
  [/latin|west|tinos|\u897f\u6587/, "latinSerif"],
  [/kai|\u6977/, "kai"],
  [/serif|song|simsun|\u5b8b/, "serif"],
  [/sans|hei|yahei|\u9ed1/, "sans"],
];

/** Map the stored `style.font` value to one of the four embedded faces. */
export function fontChoiceOf(value: string): PdfFontChoice | null {
  const raw = value.trim();
  if (!raw) return null;
  // The catalog labels the picker writes into `style.font`.
  if (raw === V3.s_1add95d5) return "sans";
  if (raw === V3.s_927122dc) return "serif";
  if (raw === V3.s_348fef8d) return "kai";
  if (raw === V3.s_83feb082) return "latinSerif";
  const key = raw.toLowerCase();
  const alias = CHOICE_ALIASES[key] ?? CHOICE_ALIASES[key.replace(/[\s_]+/g, "-")];
  if (alias) return alias;
  for (const [pattern, choice] of CHOICE_HINTS) {
    if (pattern.test(key)) return choice;
  }
  return null;
}

/**
 * Resolve the embedded faces for a resume. An unknown stored label falls back
 * exactly like the paper preview: serif for the two classic templates, sans
 * otherwise.
 */
export function pdfFontPlan(styleFont: string, template: string): PdfFontPlan {
  const known = fontChoiceOf(styleFont);
  const choice: PdfFontChoice =
    known ?? (template === "elegant" || template === "scholar" ? "serif" : "sans");
  if (choice === "serif") {
    return { choice, primary: PDF_FONT_RESOURCES.serif, fallback: null, fallbackOnDemand: false };
  }
  if (choice === "kai") {
    // LXGW WenKai Lite drops a few rare glyphs; Noto Sans SC fills those gaps.
    return {
      choice,
      primary: PDF_FONT_RESOURCES.kai,
      fallback: PDF_FONT_RESOURCES.sans,
      fallbackOnDemand: true,
    };
  }
  if (choice === "latinSerif") {
    return {
      choice,
      primary: PDF_FONT_RESOURCES.latin,
      fallback: PDF_FONT_RESOURCES.serif,
      fallbackOnDemand: false,
    };
  }
  return {
    choice: "sans",
    primary: PDF_FONT_RESOURCES.sans,
    fallback: null,
    fallbackOnDemand: false,
  };
}

/** True when `coverage` lacks a non-ASCII code point that appears in `snapshot`. */
export function missingFromCoverage(snapshot: unknown, coverage: Set<number>): boolean {
  const text = JSON.stringify(snapshot) ?? "";
  for (const ch of text) {
    const codePoint = ch.codePointAt(0) ?? 0;
    if (codePoint > 0x7f && !coverage.has(codePoint)) return true;
  }
  return false;
}

/** Raised when the font file a resume needs is missing or unreadable. */
export class PdfFontLoadError extends Error {
  readonly file: string;
  readonly reason: string;

  constructor(file: string, reason: string) {
    super(`Embedded resume font unavailable: ${file} (${reason})`);
    this.name = "PdfFontLoadError";
    this.file = file;
    this.reason = reason;
  }
}

const fontCache = new Map<string, Promise<Uint8Array>>();

export function pdfFontUrl(file: string): string {
  return `${import.meta.env.BASE_URL || "/"}fonts/${file}`;
}

/** Fetch a font file at most once per session; failures stay retryable. */
export function loadPdfFontBytes(file: string): Promise<Uint8Array> {
  const cached = fontCache.get(file);
  if (cached) return cached;
  const pending = fetch(pdfFontUrl(file))
    .then((response) => {
      if (!response.ok) throw new PdfFontLoadError(file, `HTTP ${response.status}`);
      return response.arrayBuffer();
    })
    .then((buffer) => {
      if (buffer.byteLength === 0) throw new PdfFontLoadError(file, "empty response body");
      return new Uint8Array(buffer);
    })
    .catch((error: unknown) => {
      // A failed download must not be cached, otherwise "retry" can never succeed.
      fontCache.delete(file);
      if (error instanceof PdfFontLoadError) throw error;
      throw new PdfFontLoadError(file, error instanceof Error ? error.message : String(error));
    });
  fontCache.set(file, pending);
  return pending;
}

/** Drop the download cache so the next export fetches again. */
export function resetPdfFontCache(): void {
  fontCache.clear();
}

type FontkitSubsetStream = {
  on(event: string, listener: (chunk?: unknown) => void): FontkitSubsetStream;
};
type NativeFont = ReturnType<typeof rawFontkit.create>;
type NativeSubset = ReturnType<NativeFont["createSubset"]>;

/**
 * pdf-lib 1.17 expects fontkit's older `subset.encodeStream()`, while fontkit 2
 * removes that method. Bridging `encode()` lets pdf-lib subset CJK fonts
 * correctly (the bundled @pdf-lib/fontkit 1.1.1 drops most CJK glyphs).
 */
export const pdfFontkit: { create(bytes: Uint8Array): NativeFont } = {
  create(bytes) {
    const font = rawFontkit.create(bytes);
    const original = font.createSubset.bind(font);
    font.createSubset = (): NativeSubset => {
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

export interface EmbeddedPdfFont {
  resource: PdfFontResource;
  font: PDFFont;
  /** Unicode code points the embedded face can actually draw. */
  coverage: Set<number>;
}

/** Embed one font file into `pdf`, reporting a readable error when it cannot. */
export async function embedPdfFont(
  pdf: PDFDocument,
  resource: PdfFontResource,
): Promise<EmbeddedPdfFont> {
  const bytes = await loadPdfFontBytes(resource.file);
  let coverage: Set<number>;
  try {
    coverage = new Set(rawFontkit.create(bytes).characterSet);
  } catch (error) {
    throw new PdfFontLoadError(
      resource.file,
      `unreadable font data: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  try {
    const font = await pdf.embedFont(bytes, { subset: true });
    return { resource, font, coverage };
  } catch (error) {
    throw new PdfFontLoadError(
      resource.file,
      `cannot embed font: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
