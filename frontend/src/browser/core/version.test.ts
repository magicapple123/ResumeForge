// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from "vitest";
import type { BrowserVersionInfo } from "../platform/contracts";
import {
  BROWSER_MIN_DATA_FORMAT,
  BROWSER_MIN_DESKTOP_VERSION,
  BROWSER_RELEASES_URL,
  BROWSER_VERSION_PATH,
  BROWSER_VERSION_UNAVAILABLE_SOURCE,
  browserVersionJsonUrl,
  createUnavailableBrowserVersionInfo,
  createVersionPort,
  isBrowserVersionInfoAvailable,
  loadBrowserVersionInfo,
  parseBrowserVersionInfo,
} from "./version";

const SAMPLE: BrowserVersionInfo = {
  schemaVersion: 1,
  flavor: "browser",
  browserPreviewLabel: "Browser Preview",
  appVersion: "2.6.6",
  browserVersion: "2.6.6-browser.20261228.abc1234",
  commit: "abc1234",
  commitFull: "abc1234def5678",
  builtAt: "2026-12-28T13:00:00.000Z",
  latestDesktopRelease: "v2.6.6",
  desktopReleaseUrl: BROWSER_RELEASES_URL,
  minDataFormat: 7,
  minDesktopVersion: "2.6.6",
  summary: {
    source: "changelog+git",
    items: ["新增版本面板", "修复更新提示"],
    unreleasedItems: ["新增版本面板"],
    commitSubjects: ["修复更新提示"],
  },
  generatedAt: "2026-12-28T13:00:00.000Z",
};

function jsonResponse(body: unknown, init: { ok?: boolean; status?: number } = {}): Response {
  return {
    ok: init.ok ?? true,
    status: init.status ?? 200,
    json: async () => body,
  } as unknown as Response;
}

describe("browserVersionJsonUrl", () => {
  it("resolves the static metadata path for path and absolute-URL bases", () => {
    expect(browserVersionJsonUrl("/ResumeForge/")).toBe(`/ResumeForge/${BROWSER_VERSION_PATH}`);
    expect(browserVersionJsonUrl("/ResumeForge")).toBe(`/ResumeForge/${BROWSER_VERSION_PATH}`);
    expect(browserVersionJsonUrl("/")).toBe(`/${BROWSER_VERSION_PATH}`);
    expect(browserVersionJsonUrl("ResumeForge/")).toBe(`/ResumeForge/${BROWSER_VERSION_PATH}`);
    expect(browserVersionJsonUrl("https://pages.example/ResumeForge/")).toBe(
      `https://pages.example/ResumeForge/${BROWSER_VERSION_PATH}`,
    );
  });

  it("falls back to the build base when no explicit base is provided", () => {
    expect(browserVersionJsonUrl()).toMatch(/^\/.*browser\/browser-version\.json$/);
  });
});

describe("loadBrowserVersionInfo", () => {
  it("fetches no-store from the static path and returns validated metadata", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(SAMPLE));
    const result = await loadBrowserVersionInfo(
      fetchImpl as unknown as typeof fetch,
      "/ResumeForge/",
    );
    expect(result).toEqual(SAMPLE);
    expect(fetchImpl).toHaveBeenCalledWith(`/ResumeForge/${BROWSER_VERSION_PATH}`, {
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
  });

  it("returns the unavailable fallback for HTTP errors, invalid JSON, rejection and schema drift", async () => {
    const cases: (() => Promise<Response>)[] = [
      async () => jsonResponse({}, { ok: false, status: 404 }),
      async () =>
        ({
          ok: true,
          status: 200,
          json: async () => {
            throw new SyntaxError("bad json");
          },
        }) as unknown as Response,
      async () => {
        throw new TypeError("network down");
      },
      async () => jsonResponse({ ...SAMPLE, schemaVersion: 2 }),
      async () => jsonResponse({ ...SAMPLE, flavor: "desktop" }),
      async () => jsonResponse({ ...SAMPLE, summary: null }),
      async () => jsonResponse(null),
      async () => jsonResponse([]),
    ];
    for (const impl of cases) {
      const result = await loadBrowserVersionInfo(impl as unknown as typeof fetch, "/ResumeForge/");
      expect(result.browserVersion).toBe("");
      expect(result.summary.source).toBe(BROWSER_VERSION_UNAVAILABLE_SOURCE);
      expect(isBrowserVersionInfoAvailable(result)).toBe(false);
    }
  });

  it("uses the fallback constants when metadata is unavailable", async () => {
    const result = await loadBrowserVersionInfo(
      (async () => {
        throw new Error("offline");
      }) as unknown as typeof fetch,
      "/ResumeForge/",
    );
    expect(result).toMatchObject({
      schemaVersion: 1,
      flavor: "browser",
      desktopReleaseUrl: BROWSER_RELEASES_URL,
      minDataFormat: BROWSER_MIN_DATA_FORMAT,
      minDesktopVersion: BROWSER_MIN_DESKTOP_VERSION,
      summary: {
        source: BROWSER_VERSION_UNAVAILABLE_SOURCE,
        items: [],
        unreleasedItems: [],
        commitSubjects: [],
      },
    });
    expect(result.browserVersion).toBe("");
    expect(isBrowserVersionInfoAvailable(result)).toBe(false);
  });
});

describe("parseBrowserVersionInfo", () => {
  it("sanitizes optional fields and unsafe release URLs", () => {
    const parsed = parseBrowserVersionInfo({
      ...SAMPLE,
      desktopReleaseUrl: "javascript:alert(1)",
      minDataFormat: "not-a-number",
      minDesktopVersion: "",
      browserPreviewLabel: 42,
      summary: {
        source: "changelog",
        items: ["  keep  ", "", 7, null, "second"],
        unreleasedItems: "not-an-array",
        commitSubjects: ["commit"],
      },
    });
    expect(parsed?.desktopReleaseUrl).toBe(BROWSER_RELEASES_URL);
    expect(parsed?.minDataFormat).toBe(BROWSER_MIN_DATA_FORMAT);
    expect(parsed?.minDesktopVersion).toBe(BROWSER_MIN_DESKTOP_VERSION);
    expect(parsed?.browserPreviewLabel).toBe("");
    expect(parsed?.summary.items).toEqual(["keep", "second"]);
    expect(parsed?.summary.unreleasedItems).toEqual([]);
    expect(parsed?.summary.commitSubjects).toEqual(["commit"]);
  });

  it("keeps a valid https release URL and rejects malformed shapes", () => {
    expect(
      parseBrowserVersionInfo({ ...SAMPLE, desktopReleaseUrl: "https://example.test/releases" })
        ?.desktopReleaseUrl,
    ).toBe("https://example.test/releases");
    expect(parseBrowserVersionInfo(undefined)).toBeNull();
    expect(parseBrowserVersionInfo("text")).toBeNull();
    expect(parseBrowserVersionInfo({ ...SAMPLE, browserVersion: 7 })).toBeNull();
    expect(parseBrowserVersionInfo({ ...SAMPLE, summary: { source: 1, items: [] } })).toBeNull();
  });

  it("creates independent fallback instances", () => {
    const first = createUnavailableBrowserVersionInfo();
    const second = createUnavailableBrowserVersionInfo();
    expect(first.summary.items).not.toBe(second.summary.items);
    first.summary.items.push("mutated");
    expect(second.summary.items).toEqual([]);
  });
});

describe("isBrowserVersionInfoAvailable and createVersionPort", () => {
  it("distinguishes real metadata from the fallback", () => {
    expect(isBrowserVersionInfoAvailable(SAMPLE)).toBe(true);
    expect(isBrowserVersionInfoAvailable(createUnavailableBrowserVersionInfo())).toBe(false);
    expect(isBrowserVersionInfoAvailable(null)).toBe(false);
    expect(isBrowserVersionInfoAvailable({ ...SAMPLE, browserVersion: "  " })).toBe(false);
    expect(
      isBrowserVersionInfoAvailable({
        ...SAMPLE,
        summary: { ...SAMPLE.summary, source: BROWSER_VERSION_UNAVAILABLE_SOURCE },
      }),
    ).toBe(false);
  });

  it("wires the VersionPort contract", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(SAMPLE));
    const port = createVersionPort({
      fetchImpl: fetchImpl as unknown as typeof fetch,
      baseUrl: "/ResumeForge/",
    });
    expect(port.desktopReleasesUrl).toBe(BROWSER_RELEASES_URL);
    await expect(port.getInfo()).resolves.toEqual(SAMPLE);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
