// SPDX-License-Identifier: Apache-2.0
/** ZIP preflight (central directory) + JSZip access with desktop-parity path safety. */
import JSZip from "jszip";
import { MAX_ARCHIVE_MEMBERS, MAX_UNCOMPRESSED_BYTES } from "../contract";
import { BrowserError } from "../errors";
import { utf8Text } from "../hash";

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const UNSAFE_CHARS = new Set(["/", "\\", ":", "<", ">", '"', "|", "?", "*"]);
const DEVICE_NAME =
  /^(?:CON|PRN|AUX|NUL|COM[1-9\u00b9\u00b2\u00b3]|LPT[1-9\u00b9\u00b2\u00b3])(?:\.|$)/i;

export interface ZipEntryInfo {
  name: string;
  directory: boolean;
  uncompressedSize: number;
  encrypted: boolean;
}

export interface ZipPreflight {
  entries: ZipEntryInfo[];
  files: Map<string, ZipEntryInfo>;
  totalUncompressed: number;
}

function u16(view: DataView, offset: number): number {
  return view.getUint16(offset, true);
}
function u32(view: DataView, offset: number): number {
  return view.getUint32(offset, true);
}

/** Mirrors backend safe_asset_name: a real basename on Windows and POSIX, never a path. */
export function assertSafeAssetName(value: unknown, category = "asset"): string {
  if (
    typeof value !== "string" ||
    !value ||
    value.startsWith(".") ||
    value !== value.replace(/[ .]+$/u, "") ||
    new TextEncoder().encode(value).length > 255 ||
    /^[A-Za-z]:/.test(value) ||
    [...value].some((char) => {
      const code = char.codePointAt(0) ?? 0;
      return (
        UNSAFE_CHARS.has(char) || code < 32 || code === 127 || (code >= 0xd800 && code <= 0xdfff)
      );
    }) ||
    DEVICE_NAME.test(value.split(".", 1)[0].replace(/ +$/u, ""))
  ) {
    throw new BrowserError("backup.unsafePath", { params: { category } });
  }
  return value;
}

export function normalizeNameKey(value: string): string {
  return value.normalize("NFC").toLowerCase();
}

/** Reject absolute paths, traversal, backslashes, unsafe basenames and duplicate aliases. */
export function validateMemberPath(name: string): string[] {
  if (!name || name.startsWith("/") || name.includes("\\") || /^[A-Za-z]:/.test(name)) {
    throw new BrowserError("backup.unsafePath");
  }
  const trimmed = name.endsWith("/") ? name.slice(0, -1) : name;
  if (!trimmed) throw new BrowserError("backup.unsafePath");
  const parts = trimmed.split("/");
  if (parts.some((part) => !part || part === "." || part === "..")) {
    throw new BrowserError("backup.unsafePath");
  }
  for (const part of parts) assertSafeAssetName(part);
  return parts;
}

function fail(detail: string): never {
  throw new BrowserError("backup.invalidArchive", { detail });
}

/** Parse the central directory before handing bytes to JSZip. Catches duplicate names/zip bombs. */
export function preflightZip(bytes: Uint8Array): ZipPreflight {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const minEocd = Math.max(0, bytes.length - 65557);
  let eocd = -1;
  for (let offset = bytes.length - 22; offset >= minEocd; offset -= 1) {
    if (u32(view, offset) === EOCD_SIGNATURE) {
      eocd = offset;
      break;
    }
  }
  if (eocd < 0) fail("missing end-of-central-directory");
  const disk = u16(view, eocd + 4);
  const cdDisk = u16(view, eocd + 6);
  const diskEntries = u16(view, eocd + 8);
  const totalEntries = u16(view, eocd + 10);
  const cdSize = u32(view, eocd + 12);
  const cdOffset = u32(view, eocd + 16);
  if (disk !== 0 || cdDisk !== 0 || diskEntries !== totalEntries)
    fail("multi-disk archives are unsupported");
  if (totalEntries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw new BrowserError("backup.invalidArchive", {
      detail: "ZIP64 archives are not supported by the browser build",
    });
  }
  if (totalEntries > MAX_ARCHIVE_MEMBERS)
    throw new BrowserError("backup.limitExceeded", { params: { limit: "members" } });
  if (cdOffset + cdSize > eocd || cdOffset + cdSize > bytes.length)
    fail("central directory is out of bounds");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const entries: ZipEntryInfo[] = [];
  const files = new Map<string, ZipEntryInfo>();
  const seen = new Set<string>();
  let cursor = cdOffset;
  let total = 0;
  for (let index = 0; index < totalEntries; index += 1) {
    if (cursor + 46 > cdOffset + cdSize || u32(view, cursor) !== CENTRAL_SIGNATURE)
      fail("bad central directory entry");
    const flags = u16(view, cursor + 8);
    const uncompressed = u32(view, cursor + 24);
    const nameLen = u16(view, cursor + 28);
    const extraLen = u16(view, cursor + 30);
    const commentLen = u16(view, cursor + 32);
    const next = cursor + 46 + nameLen + extraLen + commentLen;
    if (next > cdOffset + cdSize) fail("truncated central directory entry");
    let name: string;
    try {
      name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen));
    } catch {
      fail("member name is not valid UTF-8");
    }
    const parts = validateMemberPath(name);
    const directory = name.endsWith("/");
    if (flags & 0x1) {
      throw new BrowserError("backup.unsafePath", { detail: "encrypted member" });
    }
    const key = parts.map(normalizeNameKey).join("/");
    if (seen.has(key)) throw new BrowserError("backup.unsafePath", { detail: "duplicate member" });
    seen.add(key);
    total += uncompressed;
    if (total > MAX_UNCOMPRESSED_BYTES)
      throw new BrowserError("backup.limitExceeded", { params: { limit: "uncompressed" } });
    const info: ZipEntryInfo = {
      name,
      directory,
      uncompressedSize: uncompressed,
      encrypted: false,
    };
    entries.push(info);
    if (!directory) files.set(name, info);
    cursor = next;
  }
  return { entries, files, totalUncompressed: total };
}

export interface OpenedArchive {
  preflight: ZipPreflight;
  zip: JSZip;
  has(name: string): boolean;
  text(name: string): Promise<string>;
  bytes(name: string): Promise<Uint8Array>;
}

export async function openArchive(input: Uint8Array | ArrayBuffer): Promise<OpenedArchive> {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const preflight = preflightZip(bytes);
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bytes, { checkCRC32: true });
  } catch (error) {
    throw new BrowserError("backup.invalidArchive", {
      detail: error instanceof Error ? error.message : "load failed",
      cause: error,
    });
  }
  const readBudget = { used: 0 };
  const readBytes = async (name: string): Promise<Uint8Array> => {
    const info = preflight.files.get(name);
    if (!info)
      throw new BrowserError("backup.invalidArchive", { detail: `missing member ${name}` });
    let data: Uint8Array;
    try {
      data = await zip.files[name].async("uint8array");
    } catch (error) {
      throw new BrowserError("backup.invalidArchive", {
        detail: `cannot read ${name}`,
        cause: error,
      });
    }
    if (data.byteLength !== info.uncompressedSize) {
      throw new BrowserError("backup.invalidArchive", { detail: `size mismatch for ${name}` });
    }
    readBudget.used += data.byteLength;
    if (readBudget.used > MAX_UNCOMPRESSED_BYTES)
      throw new BrowserError("backup.limitExceeded", { params: { limit: "uncompressed" } });
    return data;
  };
  return {
    preflight,
    zip,
    has: (name) => preflight.files.has(name),
    text: async (name) => {
      try {
        return utf8Text(await readBytes(name));
      } catch (error) {
        if (error instanceof BrowserError) throw error;
        throw new BrowserError("backup.invalidArchive", {
          detail: `invalid UTF-8 in ${name}`,
          cause: error,
        });
      }
    },
    bytes: readBytes,
  };
}
