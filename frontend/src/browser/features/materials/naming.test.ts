import { describe, expect, it } from "vitest";
import {
  MATERIAL_SOURCES_JSON,
  MAX_MATERIAL_UPLOAD_BYTES,
  checkUploadSize,
  materialDiskName,
  normalizeMaterialMime,
  safeOriginalName,
} from "./naming";

const SHA = "0123456789abcdef".repeat(4);

describe("safeOriginalName (desktop user_files parity)", () => {
  it("keeps only the basename for POSIX and Windows paths", () => {
    expect(safeOriginalName("/home/me/docs/简历.pdf")).toBe("简历.pdf");
    expect(safeOriginalName("C:\\Users\\me\\resume 2026.docx")).toBe("resume_2026.docx");
    expect(safeOriginalName("../../secret.txt")).toBe("secret.txt");
  });

  it("replaces unsafe characters with _ while keeping CJK, letters, digits, . _ -", () => {
    expect(safeOriginalName('a b?c*d:e|f<g>h"i.txt')).toBe("a_b_c_d_e_f_g_h_i.txt");
    expect(safeOriginalName("项目-2026_v1.final.PDF")).toBe("项目-2026_v1.final.PDF");
    expect(safeOriginalName("emoji😀name.txt")).toBe("emoji_name.txt");
  });

  it("trims surrounding spaces and leading/trailing dots or underscores", () => {
    expect(safeOriginalName("  ._hidden_.txt_  ")).toBe("hidden_.txt");
    expect(safeOriginalName("...")).toBe("file");
    expect(safeOriginalName("")).toBe("file");
    expect(safeOriginalName("___")).toBe("file");
  });

  it("caps the safe name at 120 characters", () => {
    const safe = safeOriginalName("a".repeat(200) + ".pdf");
    expect(safe).toHaveLength(120);
    expect(safe).toBe("a".repeat(120));
  });
});

describe("materialDiskName", () => {
  it("uses sha256[:16], the safe stem and the extension", () => {
    expect(materialDiskName(SHA, "C:\\docs\\简历 2026.PDF")).toBe("0123456789abcdef-简历_2026.PDF");
    expect(materialDiskName(SHA.toUpperCase(), "report.tar.gz")).toBe(
      "0123456789abcdef-report.tar.gz",
    );
  });

  it("keeps the desktop shape: stem[:100] + extension, at most 160 chars", () => {
    const name = materialDiskName(SHA, "a".repeat(100) + ".pdf");
    expect(name).toBe(`0123456789abcdef-${"a".repeat(100)}.pdf`);
    expect(name.length).toBeLessThanOrEqual(160);
    expect(materialDiskName(SHA, "a".repeat(130) + ".pdf")).toBe(
      `0123456789abcdef-${"a".repeat(100)}`,
    );
  });

  it("stays within 160 chars and 255 UTF-8 bytes for long CJK names, keeping the extension", () => {
    const name = materialDiskName(SHA, "简".repeat(100) + ".docx");
    expect(name.startsWith("0123456789abcdef-简")).toBe(true);
    expect(name.endsWith(".docx")).toBe(true);
    expect(name.length).toBeLessThanOrEqual(160);
    expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(255);
  });

  it("falls back to a usable name when there is no sha or usable name", () => {
    expect(materialDiskName("", "???")).toBe("-file");
    expect(materialDiskName(SHA, "???")).toBe("0123456789abcdef-file");
  });
});

describe("upload checks", () => {
  it("rejects empty and oversized files at the 25 MB boundary", () => {
    expect(MAX_MATERIAL_UPLOAD_BYTES).toBe(25 * 1024 * 1024);
    expect(checkUploadSize(0)).toBe("empty");
    expect(checkUploadSize(-1)).toBe("empty");
    expect(checkUploadSize(Number.NaN)).toBe("empty");
    expect(checkUploadSize(1)).toBeNull();
    expect(checkUploadSize(MAX_MATERIAL_UPLOAD_BYTES)).toBeNull();
    expect(checkUploadSize(MAX_MATERIAL_UPLOAD_BYTES + 1)).toBe("tooLarge");
  });

  it("normalizes MIME values and keeps the material source JSON", () => {
    expect(normalizeMaterialMime("")).toBe("application/octet-stream");
    expect(normalizeMaterialMime("  text/plain  ")).toBe("text/plain");
    expect(normalizeMaterialMime("x".repeat(200))).toHaveLength(120);
    expect(JSON.parse(MATERIAL_SOURCES_JSON)).toEqual([
      { source_type: "material", source_ref: "material:attachment" },
    ]);
  });
});
