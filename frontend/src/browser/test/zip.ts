// SPDX-License-Identifier: Apache-2.0
/** ZIP test utilities: raw writer for hostile archives, JSZip rewrites and member readers. */
import JSZip from "jszip";
import { utf8Bytes } from "../core/hash";

export interface RawZipEntry {
  name: string;
  data?: Uint8Array;
  flags?: number;
  declaredUncompressedSize?: number;
  crc32?: number;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function testError(message: string): Error {
  return new Error(message);
}

/** Build an uncompressed ZIP archive with full control over names, flags and declared sizes. */
export function buildRawZip(entries: RawZipEntry[]): Uint8Array {
  if (entries.length > 0xffff) throw testError("zip.tooManyEntries");
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = utf8Bytes(entry.name);
    const data = entry.data ?? new Uint8Array(0);
    const checksum = entry.crc32 ?? crc32(data);
    const uncompressed = entry.declaredUncompressedSize ?? data.byteLength;
    const flags = entry.flags ?? 0;
    const local = new Uint8Array(30 + name.length + data.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, flags, true);
    localView.setUint16(8, 0, true);
    localView.setUint16(10, 0, true);
    localView.setUint16(12, 0x21, true);
    localView.setUint32(14, checksum, true);
    localView.setUint32(18, data.length, true);
    localView.setUint32(22, uncompressed, true);
    localView.setUint16(26, name.length, true);
    localView.setUint16(28, 0, true);
    local.set(name, 30);
    local.set(data, 30 + name.length);
    localParts.push(local);
    const central = new Uint8Array(46 + name.length);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, flags, true);
    centralView.setUint16(10, 0, true);
    centralView.setUint16(12, 0, true);
    centralView.setUint16(14, 0x21, true);
    centralView.setUint32(16, checksum, true);
    centralView.setUint32(20, data.length, true);
    centralView.setUint32(24, uncompressed, true);
    centralView.setUint16(28, name.length, true);
    centralView.setUint16(30, 0, true);
    centralView.setUint16(32, 0, true);
    centralView.setUint16(34, 0, true);
    centralView.setUint16(36, 0, true);
    centralView.setUint32(38, 0, true);
    centralView.setUint32(42, offset, true);
    central.set(name, 46);
    centralParts.push(central);
    offset += local.length;
  }
  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const eocd = new Uint8Array(22);
  const endView = new DataView(eocd.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, entries.length, true);
  endView.setUint16(10, entries.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, offset, true);
  const output = new Uint8Array(offset + centralSize + 22);
  let cursor = 0;
  for (const part of [...localParts, ...centralParts, eocd]) {
    output.set(part, cursor);
    cursor += part.length;
  }
  return output;
}

export interface RezipOptions {
  /** Return the raw entry to emit (or null to drop it) for each existing regular file. */
  transform?: (name: string, data: Uint8Array) => RawZipEntry | null;
  extras?: RawZipEntry[];
}

/** Re-pack an existing archive as a raw ZIP, optionally altering entries and adding extras. */
export async function rezipRaw(
  zipBytes: Uint8Array,
  options: RezipOptions = {},
): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(zipBytes);
  const entries: RawZipEntry[] = [];
  for (const [name, file] of Object.entries(zip.files)) {
    if (file.dir) continue;
    const data = await file.async("uint8array");
    const transformed = options.transform ? options.transform(name, data) : { name, data };
    if (transformed) entries.push(transformed);
  }
  entries.push(...(options.extras ?? []));
  return buildRawZip(entries);
}

export interface ZipChanges {
  remove?: string[];
  replace?: Record<string, string | Uint8Array>;
  add?: Record<string, string | Uint8Array>;
}

/** Rewrite selected members with JSZip (compressed output, directory entries may be added). */
export async function rewriteZip(zipBytes: Uint8Array, changes: ZipChanges): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(zipBytes);
  for (const name of changes.remove ?? []) zip.remove(name);
  for (const [name, value] of Object.entries(changes.replace ?? {})) zip.file(name, value);
  for (const [name, value] of Object.entries(changes.add ?? {})) zip.file(name, value);
  return zip.generateAsync({
    type: "uint8array",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });
}

/** Replace the manifest JSON with a mutated copy. */
export async function rewriteManifest(
  zipBytes: Uint8Array,
  mutate: (manifest: Record<string, unknown>) => void | Record<string, unknown>,
): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(zipBytes);
  const manifest = JSON.parse(await zip.file("manifest.json")!.async("string")) as Record<
    string,
    unknown
  >;
  const replacement = mutate(manifest);
  zip.file("manifest.json", JSON.stringify(replacement ?? manifest, null, 2));
  return zip.generateAsync({
    type: "uint8array",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });
}

export async function zipFileNames(zipBytes: Uint8Array): Promise<string[]> {
  const zip = await JSZip.loadAsync(zipBytes);
  return Object.keys(zip.files)
    .filter((name) => !zip.files[name].dir)
    .sort();
}

export async function readZipBytes(zipBytes: Uint8Array, name: string): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(zipBytes);
  const file = zip.file(name);
  if (!file) throw testError(`zip.memberMissing: ${name}`);
  return file.async("uint8array");
}

export async function readZipJson<T = Record<string, unknown>>(
  zipBytes: Uint8Array,
  name: string,
): Promise<T> {
  const zip = await JSZip.loadAsync(zipBytes);
  const file = zip.file(name);
  if (!file) throw testError(`zip.memberMissing: ${name}`);
  return JSON.parse(await file.async("string")) as T;
}

/** True when any member's uncompressed bytes contain the UTF-8 needle. */
export async function zipContains(zipBytes: Uint8Array, needle: string): Promise<boolean> {
  const zip = await JSZip.loadAsync(zipBytes);
  const target = utf8Bytes(needle);
  for (const file of Object.values(zip.files)) {
    if (file.dir) continue;
    const data = await file.async("uint8array");
    if (indexOfBytes(data, target) >= 0) return true;
  }
  return false;
}

export function indexOfBytes(haystack: Uint8Array, needle: Uint8Array): number {
  if (needle.length === 0) return 0;
  outer: for (let index = 0; index <= haystack.length - needle.length; index += 1) {
    if (haystack[index] !== needle[0]) continue;
    for (let offset = 1; offset < needle.length; offset += 1) {
      if (haystack[index + offset] !== needle[offset]) continue outer;
    }
    return index;
  }
  return -1;
}
