// SPDX-License-Identifier: Apache-2.0
/** Static build metadata loader for the browser preview (browser/browser-version.json). */
import type { BrowserVersionInfo, VersionPort } from "../platform/contracts";

export const BROWSER_VERSION_SCHEMA_VERSION = 1;
export const BROWSER_MIN_DATA_FORMAT = 7;
export const BROWSER_MIN_DESKTOP_VERSION = "2.6.6";
export const BROWSER_RELEASES_URL = "https://github.com/magicapple123/ResumeForge/releases";
export const BROWSER_VERSION_PATH = "browser/browser-version.json";
export const BROWSER_VERSION_UNAVAILABLE_SOURCE = "unavailable";
const DEFAULT_BASE_PATH = "/ResumeForge/";

function envBasePath(): string {
  const env = (import.meta as ImportMeta & { env?: { BASE_URL?: string } }).env;
  const raw = env?.BASE_URL;
  return typeof raw === "string" && raw.startsWith("/") ? raw : DEFAULT_BASE_PATH;
}

/** Resolve the URL of the static metadata file for the given (or build) base path. */
export function browserVersionJsonUrl(baseUrl?: string): string {
  const base = baseUrl ?? envBasePath();
  const withSlash = base.endsWith("/") ? base : `${base}/`;
  if (/^https?:\/\//i.test(withSlash)) return new URL(BROWSER_VERSION_PATH, withSlash).toString();
  const absolutePath = withSlash.startsWith("/") ? withSlash : `/${withSlash}`;
  return `${absolutePath}${BROWSER_VERSION_PATH}`;
}

export function safeDesktopReleaseUrl(value: unknown): string {
  if (typeof value === "string" && /^https:\/\//i.test(value.trim())) return value.trim();
  return BROWSER_RELEASES_URL;
}

function stringValue(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean);
}

/** Metadata used when browser-version.json cannot be fetched or fails validation. */
export function createUnavailableBrowserVersionInfo(): BrowserVersionInfo {
  return {
    schemaVersion: BROWSER_VERSION_SCHEMA_VERSION,
    flavor: "browser",
    browserPreviewLabel: "",
    appVersion: "",
    browserVersion: "",
    commit: "",
    commitFull: "",
    builtAt: "",
    latestDesktopRelease: "",
    desktopReleaseUrl: BROWSER_RELEASES_URL,
    minDataFormat: BROWSER_MIN_DATA_FORMAT,
    minDesktopVersion: BROWSER_MIN_DESKTOP_VERSION,
    summary: {
      source: BROWSER_VERSION_UNAVAILABLE_SOURCE,
      items: [],
      unreleasedItems: [],
      commitSubjects: [],
    },
    generatedAt: "",
  };
}

/** Parse and validate untrusted JSON from browser-version.json; null means "use fallback". */
export function parseBrowserVersionInfo(raw: unknown): BrowserVersionInfo | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  if (value.schemaVersion !== BROWSER_VERSION_SCHEMA_VERSION) return null;
  if (value.flavor !== "browser") return null;
  if (typeof value.browserVersion !== "string") return null;
  if (!value.summary || typeof value.summary !== "object" || Array.isArray(value.summary))
    return null;
  const summary = value.summary as Record<string, unknown>;
  if (typeof summary.source !== "string") return null;
  const minDataFormat =
    typeof value.minDataFormat === "number" && Number.isFinite(value.minDataFormat)
      ? value.minDataFormat
      : BROWSER_MIN_DATA_FORMAT;
  return {
    schemaVersion: BROWSER_VERSION_SCHEMA_VERSION,
    flavor: "browser",
    browserPreviewLabel: stringValue(value.browserPreviewLabel),
    appVersion: stringValue(value.appVersion),
    browserVersion: value.browserVersion,
    commit: stringValue(value.commit),
    commitFull: stringValue(value.commitFull),
    builtAt: stringValue(value.builtAt),
    latestDesktopRelease: stringValue(value.latestDesktopRelease),
    desktopReleaseUrl: safeDesktopReleaseUrl(value.desktopReleaseUrl),
    minDataFormat,
    minDesktopVersion:
      stringValue(value.minDesktopVersion, BROWSER_MIN_DESKTOP_VERSION) ||
      BROWSER_MIN_DESKTOP_VERSION,
    summary: {
      source: summary.source,
      items: stringList(summary.items),
      unreleasedItems: stringList(summary.unreleasedItems),
      commitSubjects: stringList(summary.commitSubjects),
    },
    generatedAt: stringValue(value.generatedAt),
  };
}

/** True when the metadata came from a real generated file rather than the unavailable fallback. */
export function isBrowserVersionInfoAvailable(
  info: BrowserVersionInfo | null | undefined,
): boolean {
  return Boolean(
    info &&
    info.browserVersion.trim().length > 0 &&
    info.summary.source !== BROWSER_VERSION_UNAVAILABLE_SOURCE,
  );
}

/**
 * Fetch browser-version.json. Never rejects: network, HTTP, JSON and validation failures all
 * resolve to the unavailable fallback so the version UI can show a retry state instead of crashing.
 */
export async function loadBrowserVersionInfo(
  fetchImpl: typeof fetch = fetch,
  baseUrl?: string,
): Promise<BrowserVersionInfo> {
  const url = browserVersionJsonUrl(baseUrl);
  try {
    const response = await fetchImpl(url, {
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    if (!response || !response.ok) return createUnavailableBrowserVersionInfo();
    const payload: unknown = await response.json();
    return parseBrowserVersionInfo(payload) ?? createUnavailableBrowserVersionInfo();
  } catch {
    return createUnavailableBrowserVersionInfo();
  }
}

/** Convenience port factory for platform/impl.ts; the shell may also wrap loadBrowserVersionInfo itself. */
export function createVersionPort(
  options: { fetchImpl?: typeof fetch; baseUrl?: string } = {},
): VersionPort {
  return {
    getInfo: () => loadBrowserVersionInfo(options.fetchImpl, options.baseUrl),
    desktopReleasesUrl: BROWSER_RELEASES_URL,
  };
}
