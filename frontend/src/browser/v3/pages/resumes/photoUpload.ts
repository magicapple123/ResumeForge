// SPDX-License-Identifier: Apache-2.0
/** Resume photo input: validate the pick and turn it into a PDF-embeddable data URL. */
export const PHOTO_MAX_BYTES = 2 * 1024 * 1024;
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];

export function isAcceptedPhoto(file: { type: string; size: number }): boolean {
  return PHOTO_TYPES.includes(file.type) && file.size <= PHOTO_MAX_BYTES;
}

function readDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => reject(reader.error ?? new Error("photo.readFailed"));
    reader.readAsDataURL(file);
  });
}

/**
 * pdf-lib embeds PNG and JPEG only; a WebP photo is redrawn on a canvas as PNG
 * so the photo accepted by the editor is also the photo inside the PDF.
 */
async function embeddable(dataUrl: string, type: string): Promise<string | null> {
  if (type === "image/jpeg" || type === "image/png") return dataUrl;
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("photo.decodeFailed"));
    img.src = dataUrl;
  });
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth || img.width;
  canvas.height = img.naturalHeight || img.height;
  if (!canvas.width || !canvas.height) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0);
  return canvas.toDataURL("image/png");
}

/** Read an accepted photo file; returns null when it cannot be embedded. */
export async function photoDataUrl(file: File): Promise<string | null> {
  if (!isAcceptedPhoto(file)) return null;
  try {
    const raw = await readDataUrl(file);
    if (!raw) return null;
    return await embeddable(raw, file.type);
  } catch {
    return null;
  }
}
