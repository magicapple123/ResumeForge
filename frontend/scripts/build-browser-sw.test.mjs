// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import {
  CACHE_PREFIX,
  DEFAULT_BASE,
  classifyPrecacheFile,
  collectPrecacheFiles,
  computeCacheName,
  createServiceWorkerSource,
  generateServiceWorker,
  normalizeBase,
} from "./build-browser-sw.mjs";

const SCRIPT_PATH = fileURLToPath(new URL("./build-browser-sw.mjs", import.meta.url));
const ORIGIN = "https://preview.example.test";
const BASE = "/ResumeForge/";
const VERSION = "2.6.6-browser.20261228.abc1234";
const COMMIT = "abc1234";
const BUILT_AT = "2026-12-28T13:00:00.000Z";
const CACHE_NAME = `resumeforge-browser-shell-${VERSION}-${COMMIT}`;

const EXPECTED_FILES = [
  "index.html",
  "apple-touch-icon-180.png",
  "assets/app-abc123.css",
  "assets/app-abc123.js",
  "assets/font-abc.woff2",
  "assets/sqlite3-xyz.wasm",
  "browser/browser-version.json",
  "browser/empty-v7.db",
  "browser/icons/icon-192.png",
  "browser/manifest.webmanifest",
  "resumeforge-icon-32.png",
];

function makeDist() {
  const root = mkdtempSync(join(tmpdir(), "rf-browser-sw-"));
  const dist = join(root, "dist-browser");
  const files = {
    "index.html":
      "<!doctype html><html><head>" +
      '<link rel="stylesheet" href="/ResumeForge/assets/app-abc123.css">' +
      '<link rel="modulepreload" href="/ResumeForge/assets/app-abc123.js">' +
      '<link rel="preload" href="/ResumeForge/assets/font-abc.woff2">' +
      '</head><body><div id="root"></div>' +
      '<script type="module" src="/ResumeForge/assets/app-abc123.js"></script></body></html>',
    "apple-touch-icon-180.png": "apple180",
    "resumeforge-icon-32.png": "icon32",
    "assets/app-abc123.css": "css",
    "assets/app-abc123.js": "js",
    "assets/font-abc.woff2": "font",
    "assets/sqlite3-xyz.wasm": "wasm",
    "assets/app-abc123.js.map": "map",
    "assets/notes.txt": "notes",
    "assets/lazy-route-xyz.js": "lazy chunk",
    "browser/browser-version.json": JSON.stringify({
      browserVersion: VERSION,
      commit: COMMIT,
      builtAt: BUILT_AT,
    }),
    "browser/manifest.webmanifest": "{}",
    "browser/icons/icon-192.png": "icon192",
    "browser/empty-v7.db": "seed",
    "browser/sw.js": "old nested sw",
    "version.json": '{"version":"2.6.6"}',
    "404.html": "fallback-404",
    "api/jobs.js": "api",
    "downloads/backup.zip": "zip",
    "secrets/config.json": "secret",
    ".well-known/security.txt": "hidden",
  };
  for (const [relativePath, content] of Object.entries(files)) {
    const absolute = join(dist, relativePath);
    mkdirSync(dirname(absolute), { recursive: true });
    writeFileSync(absolute, content, "utf8");
  }
  return { root, dist, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

function generate(dist, options = {}) {
  return generateServiceWorker({
    distDir: dist,
    base: BASE,
    version: VERSION,
    commit: COMMIT,
    builtAt: BUILT_AT,
    ...options,
  });
}

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

test("generateServiceWorker precaches only the static app shell and writes a versioned sw.js", () => {
  const project = makeDist();
  try {
    const result = generate(project.dist);
    assert.equal(result.cacheName, CACHE_NAME);
    assert.deepEqual(result.files, EXPECTED_FILES);
    // R20: lazy route chunks are cached on demand, never precached on first visit.
    assert.ok(!result.files.includes("assets/lazy-route-xyz.js"));
    assert.deepEqual(
      result.precacheUrls,
      EXPECTED_FILES.map((file) => `${BASE}${file}`),
    );
    assert.deepEqual(result.warnings, []);
    assert.equal(result.outputPath, join(project.dist, "sw.js"));
    const source = readFileSync(result.outputPath, "utf8");
    const match = /const SW_BUILD = (\{[\s\S]*?\n\});/.exec(source);
    assert.ok(match, "generated worker embeds its build descriptor");
    const build = JSON.parse(match[1]);
    assert.equal(build.cacheName, CACHE_NAME);
    assert.equal(build.version, VERSION);
    assert.equal(build.commit, COMMIT);
    assert.equal(build.base, BASE);
    assert.equal(build.navigationFallback, `${BASE}index.html`);
    assert.deepEqual(build.precacheUrls, result.precacheUrls);
    assert.ok(source.includes('self.addEventListener("install"'));
    const installBlock = source.slice(
      source.indexOf('self.addEventListener("install"'),
      source.indexOf('self.addEventListener("activate"'),
    );
    assert.ok(!installBlock.includes("skipWaiting"), "install must not activate on its own");
    assert.equal(
      (source.match(/skipWaiting\(/g) ?? []).length,
      1,
      "skipWaiting is only reachable from the message handler",
    );
    assert.ok(source.includes("clients.claim"));
    assert.ok(source.includes("caches.delete"));
    assert.ok(source.includes("SKIP_WAITING"));
    assert.ok(source.includes("GET_VERSION"));
    assert.ok(source.includes("SW_VERSION"));
    assert.ok(source.includes("url.origin !== self.location.origin"));
    for (const excluded of [
      "sw.js",
      "version.json",
      ".map",
      "404.html",
      "api/",
      "downloads",
      "secrets",
      "notes.txt",
    ]) {
      const hit =
        excluded === "version.json"
          ? result.files.includes(excluded)
          : result.files.some((file) => file.includes(excluded));
      assert.ok(!hit, `must not precache ${excluded}`);
    }
  } finally {
    project.cleanup();
  }
});

test("normalizeBase, classifyPrecacheFile and computeCacheName enforce safe values", () => {
  assert.equal(normalizeBase("/ResumeForge"), "/ResumeForge/");
  assert.equal(normalizeBase("/"), "/");
  assert.throws(() => normalizeBase("ResumeForge/"));
  assert.throws(() => normalizeBase("//evil.example/"));
  assert.throws(() => normalizeBase("/ResumeForge/?x=1"));
  assert.equal(classifyPrecacheFile("index.html"), "index.html");
  assert.equal(classifyPrecacheFile("sw.js"), null);
  assert.equal(classifyPrecacheFile("browser/sw.js"), null);
  assert.equal(classifyPrecacheFile("version.json"), null);
  assert.equal(classifyPrecacheFile("404.html"), null);
  assert.equal(classifyPrecacheFile("assets/app-abc.js"), "assets/app-abc.js");
  assert.equal(classifyPrecacheFile("assets/app-abc.js.map"), null);
  assert.equal(classifyPrecacheFile("assets/notes.txt"), null);
  assert.equal(classifyPrecacheFile("api/jobs.js"), null);
  assert.equal(classifyPrecacheFile("browser/empty-v7.db"), "browser/empty-v7.db");
  assert.equal(classifyPrecacheFile("browser/icons/icon-192.png"), "browser/icons/icon-192.png");
  assert.equal(classifyPrecacheFile("browser/icons/icon.svg"), null);
  assert.equal(classifyPrecacheFile("../secrets.js"), null);
  assert.equal(classifyPrecacheFile("assets/.hidden.js"), null);
  assert.equal(computeCacheName("v 1/2", "a b"), `${CACHE_PREFIX}v-1-2-a-b`);
  assert.equal(computeCacheName(VERSION, ""), `${CACHE_PREFIX}${VERSION}-nogit`);
});

test("collectPrecacheFiles warns when optional metadata or WASM is absent", () => {
  const root = mkdtempSync(join(tmpdir(), "rf-browser-sw-min-"));
  try {
    writeFileSync(join(root, "index.html"), "index", "utf8");
    const scan = collectPrecacheFiles(root, DEFAULT_BASE);
    assert.deepEqual(scan.files, ["index.html"]);
    assert.equal(scan.warnings.length, 2);
    assert.ok(scan.warnings.some((warning) => warning.includes("browser-version.json")));
    assert.ok(scan.warnings.some((warning) => warning.includes(".wasm")));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  assert.throws(
    () => collectPrecacheFiles(join(tmpdir(), "definitely-missing-rf-dist")),
    /dist directory not found/,
  );
  assert.throws(
    () => generateServiceWorker({ distDir: root, version: VERSION }),
    /dist directory not found/,
  );
});

test("createServiceWorkerSource rejects escaping and forbidden precache URLs", () => {
  assert.throws(
    () =>
      createServiceWorkerSource({
        base: BASE,
        version: VERSION,
        commit: COMMIT,
        builtAt: BUILT_AT,
        precacheUrls: ["/other/index.html"],
      }),
    /escapes base/,
  );
  assert.throws(
    () =>
      createServiceWorkerSource({
        base: BASE,
        version: VERSION,
        commit: COMMIT,
        builtAt: BUILT_AT,
        precacheUrls: [`${BASE}api/jobs.js`],
      }),
    /forbidden segment/,
  );
  assert.throws(
    () =>
      createServiceWorkerSource({
        base: BASE,
        version: "",
        commit: COMMIT,
        builtAt: BUILT_AT,
        precacheUrls: [`${BASE}index.html`],
      }),
    /version is required/,
  );
});

test("CLI reads browser-version.json from dist and writes sw.js", () => {
  const project = makeDist();
  try {
    const run = spawnSync(process.execPath, [SCRIPT_PATH, "--dist", project.dist], {
      encoding: "utf8",
    });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /\[browser-sw\] wrote/);
    const source = readFileSync(join(project.dist, "sw.js"), "utf8");
    assert.ok(source.includes(CACHE_NAME));
    assert.ok(source.includes(BUILT_AT));
  } finally {
    project.cleanup();
  }
});

// ---------------------------------------------------------------------------
// Execute the generated worker inside a minimal ServiceWorkerGlobalScope fake.
// ---------------------------------------------------------------------------

class FakeResponse {
  constructor(body, init = {}) {
    this.body = body;
    this.status = init.status ?? 200;
    this.ok = init.ok ?? (this.status >= 200 && this.status < 300);
    this.type = init.type ?? "basic";
  }
  clone() {
    return new FakeResponse(this.body, { status: this.status, ok: this.ok, type: this.type });
  }
  static error() {
    return new FakeResponse("", { status: 0, ok: false, type: "error" });
  }
}

function createHarness(source, options = {}) {
  const origin = options.origin ?? ORIGIN;
  const base = options.base ?? BASE;
  class FakeRequest {
    constructor(input, init = {}) {
      const raw = typeof input === "string" ? input : input.url;
      this.url = new URL(raw, origin + base).href;
      this.method =
        init.method ?? (typeof input === "object" && input ? input.method : "GET") ?? "GET";
      this.mode = init.mode ?? (typeof input === "object" && input ? input.mode : "cors") ?? "cors";
      this.cache = init.cache ?? "default";
    }
  }
  const listeners = new Map();
  const calls = [];
  const skipped = [];
  const claims = [];
  const clientMessages = [];
  const windowClients = options.windowClients ?? [
    {
      postMessage(data) {
        clientMessages.push(plain(data));
      },
    },
  ];
  let networkHandler = async (url) => new FakeResponse(`network:${url}`);
  const stores = new Map();
  const storeFor = (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    return stores.get(name);
  };
  const absolute = (input) => {
    const raw = typeof input === "string" ? input : input.url;
    return new URL(raw, origin + base);
  };
  const fetchLike = async (input, init) => {
    const url = typeof input === "string" ? new URL(input, origin + base).href : input.url;
    calls.push({
      url,
      mode: typeof input === "object" && input ? input.mode : undefined,
      cache: init?.cache,
    });
    return networkHandler(url, input, init);
  };
  const cacheApi = {
    async open(name) {
      const map = storeFor(name);
      return {
        async addAll(requests) {
          for (const request of requests) {
            const response = await fetchLike(request);
            if (!response || !response.ok) throw new Error(`precache failed: ${request.url}`);
            // Simulate Vite preview / CDN responses carrying `Vary: Origin`: precache requests have
            // no Origin header while module-script requests do, so cache.match must ignore Vary.
            map.set(request.url, { ...response, varyOrigin: true });
          }
        },
        async match(input, matchOptions = {}) {
          const url = absolute(input);
          if (matchOptions.ignoreSearch) url.search = "";
          const entry = map.get(url.href);
          if (entry?.varyOrigin && !matchOptions.ignoreVary) return undefined;
          return entry;
        },
        async put(input, response) {
          map.set(absolute(input).href, response);
        },
      };
    },
    async keys() {
      return [...stores.keys()];
    },
    async delete(name) {
      return stores.delete(name);
    },
  };
  const self = {
    location: { origin, href: `${origin}${base}` },
    addEventListener(type, listener) {
      const list = listeners.get(type) ?? [];
      list.push(listener);
      listeners.set(type, list);
    },
    skipWaiting() {
      skipped.push(true);
      return Promise.resolve();
    },
    clients: {
      async claim() {
        claims.push(true);
      },
      async matchAll() {
        return windowClients;
      },
    },
  };
  const context = vm.createContext({
    self,
    caches: cacheApi,
    fetch: fetchLike,
    Request: FakeRequest,
    Response: FakeResponse,
    URL,
    console,
  });
  new vm.Script(source, { filename: "dist-browser/sw.js" }).runInContext(context);
  const dispatch = async (type, eventInit = {}) => {
    const waits = [];
    let responded;
    const event = {
      ...eventInit,
      respondWith(value) {
        responded = Promise.resolve(value);
      },
      waitUntil(value) {
        waits.push(Promise.resolve(value));
      },
    };
    for (const listener of listeners.get(type) ?? []) listener(event);
    await Promise.all(waits);
    return { response: responded ? await responded : undefined };
  };
  return {
    calls,
    skipped,
    claims,
    clientMessages,
    stores,
    setNetwork(handler) {
      networkHandler = handler;
    },
    install: () => dispatch("install"),
    activate: () => dispatch("activate"),
    message: (data, source) => dispatch("message", { data, source }),
    fetchRequest: (request) =>
      dispatch("fetch", { request: { method: "GET", mode: "cors", ...request } }),
    cached(pathOrUrl) {
      return storeFor(CACHE_NAME).get(absolute(pathOrUrl).href);
    },
    cacheNames() {
      return [...stores.keys()];
    },
    seedCache(name, entries = {}) {
      const map = storeFor(name);
      for (const [url, response] of Object.entries(entries)) map.set(absolute(url).href, response);
    },
  };
}

function installedWorker() {
  const project = makeDist();
  try {
    const result = generate(project.dist);
    const source = readFileSync(result.outputPath, "utf8");
    const harness = createHarness(source);
    return { harness, result, source, project };
  } catch (error) {
    project.cleanup();
    throw error;
  }
}

test("install precaches the shell, stays waiting, and activate cleans only old shell caches", async () => {
  const { harness, result, project } = installedWorker();
  try {
    harness.seedCache("resumeforge-browser-shell-old", {
      [`${BASE}index.html`]: new FakeResponse("old"),
    });
    harness.seedCache("unrelated-app-cache", { [`${BASE}index.html`]: new FakeResponse("other") });
    await harness.install();
    assert.equal(harness.skipped.length, 0, "install must not skipWaiting");
    assert.equal(harness.claims.length, 0, "install must not claim clients");
    assert.equal(harness.calls.length, result.precacheUrls.length);
    assert.equal(harness.cached(`${BASE}index.html`).body, `network:${ORIGIN}${BASE}index.html`);
    assert.equal(
      harness.cached(`${BASE}browser/empty-v7.db`).body,
      `network:${ORIGIN}${BASE}browser/empty-v7.db`,
    );
    await harness.message({ type: "SKIP_WAITING" });
    assert.equal(harness.skipped.length, 1);
    await harness.activate();
    assert.deepEqual(harness.cacheNames().sort(), [CACHE_NAME, "unrelated-app-cache"].sort());
    assert.equal(harness.claims.length, 1);
    const activated = harness.clientMessages.find((message) => message.type === "SW_ACTIVATED");
    assert.deepEqual(activated, {
      type: "SW_ACTIVATED",
      version: {
        version: VERSION,
        commit: COMMIT,
        builtAt: BUILT_AT,
        cacheName: CACHE_NAME,
        base: BASE,
      },
    });
  } finally {
    project.cleanup();
  }
});

test("GET_VERSION answers the asking page and falls back to broadcasting", async () => {
  const { harness, project } = installedWorker();
  try {
    const direct = [];
    await harness.message(
      { type: "GET_VERSION" },
      {
        postMessage(data) {
          direct.push(plain(data));
        },
      },
    );
    assert.deepEqual(direct, [
      {
        type: "SW_VERSION",
        version: {
          version: VERSION,
          commit: COMMIT,
          builtAt: BUILT_AT,
          cacheName: CACHE_NAME,
          base: BASE,
        },
      },
    ]);
    await harness.message({ type: "GET_VERSION" });
    assert.ok(harness.clientMessages.some((message) => message.type === "SW_VERSION"));
  } finally {
    project.cleanup();
  }
});

test("navigation is network-first and falls back to the cached index for offline and 404 deep links", async () => {
  const { harness, project } = installedWorker();
  try {
    await harness.install();
    const online = await harness.fetchRequest({
      url: `${ORIGIN}${BASE}jobs/123`,
      mode: "navigate",
    });
    assert.equal(online.response.ok, true);
    assert.equal(online.response.body, `network:${ORIGIN}${BASE}jobs/123`);
    const onlineCall = harness.calls[harness.calls.length - 1];
    assert.equal(onlineCall.url, `${ORIGIN}${BASE}jobs/123`);
    assert.equal(onlineCall.cache, "no-store");
    const cachedIndex = harness.cached(`${BASE}index.html`);
    assert.equal(cachedIndex.body, `network:${ORIGIN}${BASE}index.html`);
    harness.setNetwork(async () => {
      throw new Error("offline");
    });
    const offline = await harness.fetchRequest({
      url: `${ORIGIN}${BASE}jobs/456`,
      mode: "navigate",
    });
    assert.equal(offline.response.body, cachedIndex.body);
    harness.setNetwork(async () => new FakeResponse("not-found", { status: 404, ok: false }));
    const deep = await harness.fetchRequest({ url: `${ORIGIN}${BASE}jobs/404`, mode: "navigate" });
    assert.equal(deep.response.body, cachedIndex.body);
    const outside = await harness.fetchRequest({ url: `${ORIGIN}/other/`, mode: "navigate" });
    assert.equal(outside.response, undefined);
  } finally {
    project.cleanup();
  }
});

test("static assets are cache-first; API, downloads, secrets, cross-origin and non-GET are untouched", async () => {
  const { harness, result, project } = installedWorker();
  try {
    await harness.install();
    const beforePrecached = harness.calls.length;
    const precached = await harness.fetchRequest({
      url: `${ORIGIN}${BASE}assets/app-abc123.js`,
      mode: "cors",
    });
    assert.equal(precached.response.body, `network:${ORIGIN}${BASE}assets/app-abc123.js`);
    assert.equal(harness.calls.length, beforePrecached, "precached asset must not hit the network");
    const extraUrl = `${ORIGIN}${BASE}browser/icons/extra.png`;
    const first = await harness.fetchRequest({ url: extraUrl, mode: "cors" });
    assert.equal(first.response.body, `network:${extraUrl}`);
    const afterFirst = harness.calls.length;
    const second = await harness.fetchRequest({ url: extraUrl, mode: "cors" });
    assert.equal(second.response.body, first.response.body);
    assert.equal(
      harness.calls.length,
      afterFirst,
      "runtime-cached static asset is served cache-first",
    );
    assert.equal(harness.cached(`${BASE}browser/icons/extra.png`).body, first.response.body);
    const beforeQuery = harness.calls.length;
    const versioned = await harness.fetchRequest({
      url: `${ORIGIN}${BASE}browser/browser-version.json?t=123`,
      mode: "cors",
    });
    assert.equal(versioned.response.body, `network:${ORIGIN}${BASE}browser/browser-version.json`);
    assert.equal(
      harness.calls.length,
      beforeQuery,
      "query strings still match the precached static file",
    );
    const beforeForbidden = harness.calls.length;
    const untouched = [
      `${ORIGIN}${BASE}api/datasets`,
      `${ORIGIN}${BASE}api/static.js`,
      `${ORIGIN}${BASE}downloads/backup.zip`,
      `${ORIGIN}${BASE}secrets/config.json`,
      `${ORIGIN}${BASE}browser/empty-v7.db/../export/x`,
      `${ORIGIN}/other/ResumeForge/assets/app-abc123.js`,
      "https://thirdparty.example/ResumeForge/assets/app-abc123.js",
    ];
    for (const url of untouched) {
      const response = await harness.fetchRequest({ url, mode: "cors" });
      assert.equal(response.response, undefined, `must not intercept ${url}`);
    }
    const post = await harness.fetchRequest({
      url: `${ORIGIN}${BASE}assets/app-abc123.js`,
      method: "POST",
      mode: "cors",
    });
    assert.equal(post.response, undefined, "non-GET requests are never intercepted");
    assert.equal(
      harness.calls.length,
      beforeForbidden,
      "untouched requests do not reach the worker fetch",
    );
    assert.equal(result.precacheUrls.length, 11);
    harness.setNetwork(async () => new FakeResponse("missing", { status: 404, ok: false }));
    const missingUrl = `${ORIGIN}${BASE}browser/icons/missing.png`;
    const missing = await harness.fetchRequest({ url: missingUrl, mode: "cors" });
    assert.equal(missing.response.status, 404);
    assert.equal(
      harness.cached(`${BASE}browser/icons/missing.png`),
      undefined,
      "non-OK responses are never cached",
    );
    harness.setNetwork(async (url) => new FakeResponse(`back:${url}`));
    const retry = await harness.fetchRequest({ url: missingUrl, mode: "cors" });
    assert.equal(
      retry.response.body,
      `back:${missingUrl}`,
      "a previously failed asset is fetched again",
    );
  } finally {
    project.cleanup();
  }
});

test("offline navigation without a cached shell returns an error response and failed install rejects", async () => {
  const { harness, project } = installedWorker();
  try {
    harness.setNetwork(async () => {
      throw new Error("offline");
    });
    const navigation = await harness.fetchRequest({
      url: `${ORIGIN}${BASE}jobs/1`,
      mode: "navigate",
    });
    assert.equal(navigation.response.type, "error");
    assert.equal(navigation.response.ok, false);
    await assert.rejects(() => harness.install(), /offline|precache failed/);
  } finally {
    project.cleanup();
  }
});
