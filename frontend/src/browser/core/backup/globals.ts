// SPDX-License-Identifier: Apache-2.0
/** Global members (LLM config, services, fonts) validation, merge and summaries. */
import { BACKUP_FORMAT, DESKTOP_CONTRACT } from "../contract";
import { BrowserError } from "../errors";
import { sha256Hex, utf8Bytes, utf8Text } from "../hash";
import { assertSafeAssetName, normalizeNameKey } from "./archive";
import type { GlobalSummary } from "./types";
import { HASH_RE, isRecord, validateGlobalSummary } from "./manifest";
import { assertNoResidualSecrets, sanitizeGlobalMembers } from "./sanitize";

const KNOWN_JSON = ["global_llm.json", "global_services.json", "global_assets.json"] as const;

export interface PreparedGlobals {
  globals: Map<string, Uint8Array>;
  extras: { path: string; bytes: Uint8Array }[];
  summary: GlobalSummary;
  globalSecrets: string[];
}

function parseJson(bytes: Uint8Array, label: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(utf8Text(bytes));
  } catch {
    throw new BrowserError("backup.invalidManifest", { detail: `${label}: invalid JSON` });
  }
  if (!isRecord(parsed))
    throw new BrowserError("backup.invalidManifest", { detail: `${label}: object expected` });
  return parsed;
}

async function validateGlobalAssets(
  files: Map<string, Uint8Array>,
  manifest: Record<string, unknown>,
): Promise<string[]> {
  const declared = new Set<string>();
  if (!files.has("global_assets.json")) {
    if (manifest.global_assets !== undefined) {
      throw new BrowserError("backup.invalidManifest", {
        detail: "global_assets summary without member",
      });
    }
    return [];
  }
  const payload = parseJson(files.get("global_assets.json")!, "global_assets.json");
  if (payload.version !== 1) {
    throw new BrowserError("backup.unsupportedVersion", {
      params: {
        format: 6,
        maxFormat: BACKUP_FORMAT.current,
        minVersion: `> ${DESKTOP_CONTRACT.appVersion}`,
      },
    });
  }
  if (!Array.isArray(payload.fonts))
    throw new BrowserError("backup.invalidManifest", { detail: "global_assets fonts" });
  for (const item of payload.fonts) {
    if (!isRecord(item))
      throw new BrowserError("backup.invalidManifest", { detail: "global font entry" });
    const name = assertSafeAssetName(item.name, "fonts");
    const expected = item.sha256;
    const size = item.size_bytes;
    if (
      typeof expected !== "string" ||
      !HASH_RE.test(expected) ||
      typeof size !== "number" ||
      !Number.isInteger(size) ||
      size < 0
    ) {
      throw new BrowserError("backup.invalidManifest", { detail: "global font hash/size" });
    }
    const key = normalizeNameKey(name);
    if (declared.has(key))
      throw new BrowserError("backup.invalidManifest", { detail: "duplicate global font" });
    declared.add(key);
    const bytes = files.get(`fonts/${name}`);
    if (!bytes)
      throw new BrowserError("backup.assetMismatch", { params: { name: `fonts/${name}` } });
    if (bytes.byteLength !== size || (await sha256Hex(bytes)) !== expected.toLowerCase()) {
      throw new BrowserError("backup.assetMismatch", { params: { name: `fonts/${name}` } });
    }
  }
  const summary = manifest.global_assets;
  if (
    isRecord(summary) &&
    typeof summary.fonts === "number" &&
    summary.fonts !== payload.fonts.length
  ) {
    throw new BrowserError("backup.invalidManifest", { detail: "global_assets count mismatch" });
  }
  return [...declared];
}

/** Validate outer/inner global members and strip secrets; unknown files are preserved. */
export async function prepareGlobals(
  files: Map<string, Uint8Array>,
  manifest: Record<string, unknown>,
): Promise<PreparedGlobals> {
  validateGlobalSummary(manifest);
  await validateGlobalAssets(files, manifest);
  const known = new Set<string>();
  const extras: { path: string; bytes: Uint8Array }[] = [];
  const declaredFonts = new Set<string>();
  if (files.has("global_assets.json")) {
    const payload = parseJson(files.get("global_assets.json")!, "global_assets.json");
    for (const item of payload.fonts as Record<string, unknown>[])
      declaredFonts.add(normalizeNameKey(String(item.name)));
  }
  for (const name of KNOWN_JSON) if (files.has(name)) known.add(name);
  for (const name of files.keys()) {
    if (name === "fonts/active.json" || name === "fonts/names.json") {
      known.add(name);
      continue;
    }
    if (name.startsWith("fonts/")) {
      const base = name.slice("fonts/".length);
      if (declaredFonts.has(normalizeNameKey(base))) known.add(name);
      else extras.push({ path: name, bytes: files.get(name)! });
    }
  }
  const knownFiles = new Map<string, Uint8Array>();
  for (const name of known) knownFiles.set(name, files.get(name)!);
  // Validate JSON members before any sanitisation so future formats fail closed.
  if (knownFiles.has("global_llm.json")) {
    const payload = parseJson(knownFiles.get("global_llm.json")!, "global_llm.json");
    if (![1, 2].includes(Number(payload.format)) || !Array.isArray(payload.profiles)) {
      throw new BrowserError("backup.unsupportedVersion", {
        params: {
          format: 5,
          maxFormat: BACKUP_FORMAT.current,
          minVersion: `> ${DESKTOP_CONTRACT.appVersion}`,
        },
      });
    }
    const summary = manifest.global_llm;
    if (
      isRecord(summary) &&
      typeof summary.profiles === "number" &&
      summary.profiles !== payload.profiles.length
    ) {
      throw new BrowserError("backup.invalidManifest", { detail: "global_llm count mismatch" });
    }
  }
  if (knownFiles.has("global_services.json")) {
    const payload = parseJson(knownFiles.get("global_services.json")!, "global_services.json");
    if (payload.format !== 1 || !isRecord(payload.services)) {
      throw new BrowserError("backup.unsupportedVersion", {
        params: {
          format: 7,
          maxFormat: BACKUP_FORMAT.current,
          minVersion: `> ${DESKTOP_CONTRACT.appVersion}`,
        },
      });
    }
    const summary = manifest.global_services;
    if (isRecord(summary)) {
      if (summary.version !== 1)
        throw new BrowserError("backup.unsupportedVersion", {
          params: {
            format: 7,
            maxFormat: BACKUP_FORMAT.current,
            minVersion: `> ${DESKTOP_CONTRACT.appVersion}`,
          },
        });
      if (
        typeof summary.sections === "number" &&
        summary.sections !== Object.keys(payload.services).length
      ) {
        throw new BrowserError("backup.invalidManifest", {
          detail: "global_services count mismatch",
        });
      }
    }
  }
  const sanitized = sanitizeGlobalMembers(knownFiles);
  // Fail closed if a secret survives in any JSON global member after sanitisation.
  assertNoResidualSecrets(
    new Uint8Array(0),
    [...sanitized.files.entries()]
      .filter(([name]) => name.endsWith(".json"))
      .map(([, bytes]) => utf8Text(bytes)),
    sanitized.secrets,
  );
  const summary: GlobalSummary = {
    llmProfiles: 0,
    servicesSections: 0,
    fonts: declaredFonts.size,
    files: [...sanitized.files.keys()]
      .filter(
        (name) =>
          !name.startsWith("fonts/") || name === "fonts/active.json" || name === "fonts/names.json",
      )
      .sort(),
  };
  if (sanitized.files.has("global_llm.json")) {
    try {
      const payload = JSON.parse(utf8Text(sanitized.files.get("global_llm.json")!)) as {
        profiles?: unknown[];
      };
      summary.llmProfiles = payload.profiles?.length ?? 0;
    } catch {
      summary.llmProfiles = 0;
    }
  }
  if (sanitized.files.has("global_services.json")) {
    try {
      const payload = JSON.parse(utf8Text(sanitized.files.get("global_services.json")!)) as {
        services?: Record<string, unknown>;
      };
      summary.servicesSections = Object.keys(payload.services ?? {}).length;
    } catch {
      summary.servicesSections = 0;
    }
  }
  return { globals: sanitized.files, extras, summary, globalSecrets: sanitized.secrets };
}

function profileKey(item: Record<string, unknown>): string {
  const name = typeof item.name === "string" ? item.name.trim() : "";
  return name ? `name:${name}` : `id:${String(item.id ?? "")}`;
}

/** Conservative merge: existing non-empty profiles win; missing records are added. */
function mergeProfiles(existing: unknown, incoming: unknown): unknown[] {
  const result: Record<string, unknown>[] = Array.isArray(existing)
    ? existing.map((item) => ({ ...(isRecord(item) ? item : {}) }))
    : [];
  const owners = new Map(result.map((item) => [profileKey(item), item]));
  for (const raw of Array.isArray(incoming) ? incoming : []) {
    if (!isRecord(raw)) continue;
    const key = profileKey(raw);
    const current = owners.get(key);
    if (current) continue;
    const added = { ...raw };
    result.push(added);
    owners.set(key, added);
  }
  return result;
}

function mergeGlobalLlm(existing: Uint8Array, incoming: Uint8Array): Uint8Array {
  const left = JSON.parse(utf8Text(existing)) as Record<string, unknown>;
  const right = JSON.parse(utf8Text(incoming)) as Record<string, unknown>;
  const profiles = mergeProfiles(left.profiles, right.profiles);
  const leftSources = isRecord(left.system_sources) ? left.system_sources : {};
  const rightSources = isRecord(right.system_sources) ? right.system_sources : {};
  return utf8Bytes(
    JSON.stringify(
      {
        ...left,
        format: Math.max(Number(left.format) || 1, Number(right.format) || 1),
        profiles,
        system_sources: { ...rightSources, ...leftSources },
      },
      null,
      2,
    ),
  );
}

function mergeGlobalServices(existing: Uint8Array, incoming: Uint8Array): Uint8Array {
  const left = JSON.parse(utf8Text(existing)) as Record<string, unknown>;
  const right = JSON.parse(utf8Text(incoming)) as Record<string, unknown>;
  const leftServices = isRecord(left.services) ? { ...left.services } : {};
  const rightServices = isRecord(right.services) ? right.services : {};
  for (const [section, rawIncoming] of Object.entries(rightServices)) {
    if (!isRecord(rawIncoming)) continue;
    const current = leftServices[section];
    if (!isRecord(current)) {
      leftServices[section] = { ...rawIncoming };
      continue;
    }
    if (Array.isArray(rawIncoming.profiles)) {
      leftServices[section] = {
        ...current,
        profiles: mergeProfiles(
          (current as Record<string, unknown>).profiles,
          rawIncoming.profiles,
        ),
      };
      continue;
    }
    leftServices[section] = { ...rawIncoming, ...current };
  }
  return utf8Bytes(JSON.stringify({ ...left, services: leftServices }, null, 2));
}

function mergeGlobalAssets(existing: Uint8Array, incoming: Uint8Array): Uint8Array {
  const left = JSON.parse(utf8Text(existing)) as Record<string, unknown>;
  const right = JSON.parse(utf8Text(incoming)) as Record<string, unknown>;
  const fonts: Record<string, unknown>[] = Array.isArray(left.fonts)
    ? left.fonts.filter(isRecord).map((item) => ({ ...item }))
    : [];
  const owners = new Set(fonts.map((item) => normalizeNameKey(String(item.name ?? ""))));
  for (const item of Array.isArray(right.fonts) ? right.fonts : []) {
    if (!isRecord(item)) continue;
    const key = normalizeNameKey(String(item.name ?? ""));
    if (owners.has(key)) continue;
    fonts.push({ ...item });
    owners.add(key);
  }
  return utf8Bytes(
    JSON.stringify(
      {
        ...left,
        fonts,
        font_count: fonts.length,
        names_included: Boolean(left.names_included || right.names_included),
      },
      null,
      2,
    ),
  );
}

function mergeJsonObject(existing: Uint8Array, incoming: Uint8Array): Uint8Array {
  const left = parseJson(existing, "fonts/metadata");
  const right = parseJson(incoming, "fonts/metadata");
  return utf8Bytes(JSON.stringify({ ...right, ...left }, null, 2));
}

/** Merge imported globals into existing browser globals without overwriting local content. */
export function mergeGlobalMembers(
  existing: Map<string, Uint8Array>,
  incoming: Map<string, Uint8Array>,
): Map<string, Uint8Array> {
  const merged = new Map<string, Uint8Array>();
  for (const [name, bytes] of existing) merged.set(name, bytes);
  for (const [name, bytes] of incoming) {
    const current = merged.get(name);
    if (!current) {
      merged.set(name, bytes);
      continue;
    }
    if (name === "global_llm.json") merged.set(name, mergeGlobalLlm(current, bytes));
    else if (name === "global_services.json") merged.set(name, mergeGlobalServices(current, bytes));
    else if (name === "global_assets.json") merged.set(name, mergeGlobalAssets(current, bytes));
    else if (name === "fonts/active.json" || name === "fonts/names.json")
      merged.set(name, mergeJsonObject(current, bytes));
    else if (name.startsWith("fonts/")) {
      // Font bytes are content-addressed by name; keep the local copy on conflict.
      merged.set(name, current);
    } else {
      merged.set(name, current);
    }
  }
  return merged;
}

export function summarizeGlobals(globals: Map<string, Uint8Array>): GlobalSummary {
  const summary: GlobalSummary = { llmProfiles: 0, servicesSections: 0, fonts: 0, files: [] };
  if (globals.has("global_llm.json")) {
    const payload = JSON.parse(utf8Text(globals.get("global_llm.json")!)) as {
      profiles?: unknown[];
    };
    summary.llmProfiles = payload.profiles?.length ?? 0;
  }
  if (globals.has("global_services.json")) {
    const payload = JSON.parse(utf8Text(globals.get("global_services.json")!)) as {
      services?: Record<string, unknown>;
    };
    summary.servicesSections = Object.keys(payload.services ?? {}).length;
  }
  if (globals.has("global_assets.json")) {
    const payload = JSON.parse(utf8Text(globals.get("global_assets.json")!)) as {
      fonts?: unknown[];
    };
    summary.fonts = payload.fonts?.length ?? 0;
  }
  summary.files = [...globals.keys()]
    .filter(
      (name) =>
        !name.startsWith("fonts/") || name === "fonts/active.json" || name === "fonts/names.json",
    )
    .sort();
  return summary;
}
