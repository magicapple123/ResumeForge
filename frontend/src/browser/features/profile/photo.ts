// SPDX-License-Identifier: Apache-2.0
/** Photo-field helpers: validation and data-URL reading for the built-in profile photo. */

export const MAX_PROFILE_PHOTO_BYTES = 2 * 1024 * 1024;

export const PROFILE_PHOTO_MIME_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

export const PROFILE_PHOTO_ACCEPT = PROFILE_PHOTO_MIME_TYPES.join(",");

export type PhotoFileProblem = "type" | "size" | "empty";

/** Returns the first problem with a chosen photo file, or null when it can be previewed and stored. */
export function validatePhotoFile(
  file: { type: string; size: number },
  maxBytes: number = MAX_PROFILE_PHOTO_BYTES,
): PhotoFileProblem | null {
  const mime = (file.type || "").toLowerCase();
  if (!(PROFILE_PHOTO_MIME_TYPES as readonly string[]).includes(mime)) return "type";
  if (file.size <= 0) return "empty";
  if (file.size > maxBytes) return "size";
  return null;
}

export function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("profile_photo_reader_result"));
    };
    reader.onerror = () => reject(reader.error ?? new Error("profile_photo_reader_failed"));
    reader.readAsDataURL(file);
  });
}

// Only JPEG/PNG/WebP base64 data URLs can be shown as an <img> preview; desktop references stay opaque.
const PHOTO_DATA_URL = /^data:image\/(?:png|jpeg|webp);base64,/i;

export function isPreviewablePhoto(value: string | null | undefined): boolean {
  return typeof value === "string" && PHOTO_DATA_URL.test(value.trim());
}
