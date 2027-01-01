// SPDX-License-Identifier: Apache-2.0
/** Lazy browser-local OCR for job screenshots (tesseract.js loaded only when requested). */
export type OcrPhase = "load" | "run";

interface OcrLoggerMessage {
  status?: string;
  progress?: number;
}

interface OcrWorker {
  recognize(image: Blob): Promise<{ data: { text: string } }>;
}

interface TesseractModule {
  createWorker?: (
    langs: string[],
    oem: number,
    options: Record<string, unknown>,
  ) => Promise<OcrWorker>;
  default?: { createWorker?: TesseractModule["createWorker"] };
}

let workerPromise: Promise<OcrWorker> | null = null;
let activeProgress: ((phase: OcrPhase, percent: number) => void) | null = null;

async function createOcrWorker(): Promise<OcrWorker> {
  const mod = (await import("tesseract.js")) as unknown as TesseractModule;
  const createWorker = mod.createWorker ?? mod.default?.createWorker;
  if (!createWorker) throw new Error("ocr-worker-unavailable");
  const base = import.meta.env.BASE_URL || "/";
  const ocrBase = `${base.replace(/\/?$/, "/")}ocr`;
  return createWorker(["chi_sim", "eng"], 1, {
    workerPath: `${ocrBase}/worker.min.js`,
    corePath: ocrBase,
    langPath: ocrBase,
    gzip: true,
    logger: (message: OcrLoggerMessage) => {
      if (!activeProgress) return;
      const status = String(message.status ?? "");
      const phase: OcrPhase = status.includes("recognizing") ? "run" : "load";
      activeProgress(phase, Math.max(0, Math.min(1, Number(message.progress ?? 0))));
    },
  });
}

async function getWorker(): Promise<OcrWorker> {
  if (!workerPromise) {
    workerPromise = createOcrWorker().catch((error) => {
      workerPromise = null;
      throw error;
    });
  }
  return workerPromise;
}

function normalizeOcrText(input: string): string {
  return input
    .replace(/\r\n?/g, "\n")
    .replace(/([\u4e00-\u9fa5]) +(?=[\u4e00-\u9fa5])/g, "$1")
    .replace(/ +([\uff0c\u3002\uff1b\uff1a\uff01\uff1f\u3001])/g, "$1")
    .replace(/([\uff0c\u3002\uff1b\uff1a\uff01\uff1f\u3001]) +/g, "$1")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function recognizeJobImage(
  image: Blob,
  onProgress?: (phase: OcrPhase, percent: number) => void,
): Promise<string> {
  activeProgress = onProgress ?? null;
  try {
    const worker = await getWorker();
    const result = await worker.recognize(image);
    return normalizeOcrText(result.data.text ?? "");
  } catch (error) {
    workerPromise = null;
    throw error;
  } finally {
    activeProgress = null;
  }
}
