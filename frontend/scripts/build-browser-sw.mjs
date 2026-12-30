#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * Build-time generator for the browser preview service worker (dist-browser/sw.js).
 *
 * Reads the emitted dist directory, selects same-origin static app-shell files only, and writes
 * a versioned service worker from scripts/browser-sw.template.js. Node-callable from a Vite
 * closeBundle hook:
 *
 *   import { generateServiceWorker } from "./scripts/build-browser-sw.mjs";
 *   generateServiceWorker({
 *     distDir: path.resolve(outDir),
 *     base: "/ResumeForge/",
 *     version: browserInfo.browserVersion,
 *     commit: browserInfo.commit,
 *     builtAt: browserInfo.builtAt,
 *   });
 *
 * CLI (from frontend/): node scripts/build-browser-sw.mjs --dist dist-browser
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const SW_FILE_NAME = "sw.js";
export const CACHE_PREFIX = "resumeforge-browser-shell-";
export const DEFAULT_BASE = "/ResumeForge/";
export const BROWSER_VERSION_FILE = "browser-version.json";
export const FORBIDDEN_SEGMENTS = Object.freeze([
  "api",
  "auth",
  "login",
  "logout",
  "oauth",
  "token",
  "tokens",
  "secret",
  "secrets",
  "backup",
  "backups",
  "export",
  "exports",
  "download",
  "downloads",
  "upload",
  "uploads",
]);
const FORBIDDEN_SET = new Set(FORBIDDEN_SEGMENTS);
const STATIC_ASSET_EXTENSIONS = /\.(?:js|css|wasm|woff2?|ttf|otf|png|jpe?g|svg|webp|ico)$/i;
const ROOT_ICON = /^(?:resumeforge-icon(?:-[\w-]+)?|apple-touch-icon(?:-[\w-]+)?)\.png$/i;
const SCRIPT_PATH = fileURLToPath(import.meta.url);
const FRONTEND_ROOT = resolve(dirname(SCRIPT_PATH), "..");
const TEMPLATE_PATH = resolve(dirname(SCRIPT_PATH), "browser-sw.template.js");

let cachedTemplate = null;

function readTemplate() {
  cachedTemplate ??= readFileSync(TEMPLATE_PATH, "utf8");
  return cachedTemplate;
}

/** Validate and normalize a same-origin absolute base path such as `/ResumeForge/`. */
export function normalizeBase(base = DEFAULT_BASE) {
  const value = String(base ?? "").trim();
  if (!value.startsWith("/") || value.startsWith("//") || /[?#]/.test(value)) {
    throw new Error(
      `base must be an absolute path without query/hash, got: ${JSON.stringify(base)}`,
    );
  }
  const normalized = value.endsWith("/") ? value : `${value}/`;
  if (normalized.split("/").includes("..")) throw new Error(`base must not contain '..': ${value}`);
  return normalized;
}

export function sanitizeCacheSegment(value) {
  const cleaned = String(value ?? "")
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || "unknown";
}

/** Cache name contains both the build version and commit; old names are removed on activate. */
export function computeCacheName(version, commit = "") {
  return `${CACHE_PREFIX}${sanitizeCacheSegment(version)}-${sanitizeCacheSegment(commit || "nogit")}`;
}

export function isForbiddenPathname(pathname) {
  const segments = String(pathname ?? "")
    .toLowerCase()
    .split("/")
    .filter(Boolean);
  return segments.some((segment) => FORBIDDEN_SET.has(segment));
}

/**
 * Return the precache-relative path when a dist file is allowed to enter Cache Storage, else null.
 * Only static app shell files are allowed: index.html, built assets, version metadata, manifest,
 * icons and the empty seed database. Never sw.js, source maps, 404.html, API paths or sensitive
 * segments.
 */
export function classifyPrecacheFile(relativePath) {
  const rel = String(relativePath ?? "")
    .replace(/\\/g, "/")
    .replace(/^\.\//, "");
  if (!rel || rel.startsWith("/") || rel.split("/").includes("..")) return null;
  if (rel.split("/").some((segment) => segment.startsWith("."))) return null;
  if (
    rel === SW_FILE_NAME ||
    rel === "browser/sw.js" ||
    rel === "version.json" ||
    rel === "404.html"
  )
    return null;
  if (/\.map$/i.test(rel)) return null;
  if (isForbiddenPathname(rel)) return null;
  if (rel === "index.html") return rel;
  if (rel.startsWith("assets/") && STATIC_ASSET_EXTENSIONS.test(rel)) return rel;
  if (
    rel === `browser/${BROWSER_VERSION_FILE}` ||
    rel === "browser/manifest.webmanifest" ||
    rel === "browser/empty-v7.db"
  )
    return rel;
  if (/^browser\/icons\/[A-Za-z0-9._-]+\.png$/i.test(rel)) return rel;
  if (ROOT_ICON.test(rel)) return rel;
  return null;
}

function toUrlPath(base, relativePath) {
  const encodedPath = relativePath
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  return `${encodeURI(base)}${encodedPath}`;
}

/**
 * Enumerate allowed precache files in an emitted dist directory. index.html is required;
 * missing version metadata or a missing WASM artifact produces a warning rather than a hard fail.
 */
/**
 * R20: lazy route chunks must NOT be downloaded during the first visit. Only the
 * assets referenced by index.html (entry scripts, styles, module preloads) plus
 * the SQLite boot assets ship in the precache list; every other chunk is cached on
 * demand by the worker's runtime cache-first handler the first time it is fetched.
 */
const ENTRY_ASSET_RE = /(?:src|href)="([^"]*assets\/[^"?#]+)/g;

export function entryAssetsOfIndexHtml(html) {
  const entries = new Set();
  for (const match of String(html ?? "").matchAll(ENTRY_ASSET_RE)) {
    const url = match[1];
    const index = url.indexOf("assets/");
    if (index >= 0) entries.add(url.slice(index));
  }
  return entries;
}

function isBootAsset(rel, entryAssets) {
  if (entryAssets.has(rel)) return true;
  if (/\.wasm$/i.test(rel)) return true;
  return /^assets\/sqlite3[^/]*\.js$/i.test(rel);
}

export function collectPrecacheFiles(distDir, base = DEFAULT_BASE) {
  const normalizedBase = normalizeBase(base);
  const root = resolve(distDir);
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    throw new Error(`dist directory not found: ${root}`);
  }
  const indexPath = resolve(root, "index.html");
  const entryAssets = existsSync(indexPath)
    ? entryAssetsOfIndexHtml(readFileSync(indexPath, "utf8"))
    : new Set();
  const files = [];
  const walk = (directory, prefix) => {
    const entries = readdirSync(directory, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name, "en"),
    );
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const rel = `${prefix}${entry.name}`;
      if (entry.isDirectory()) {
        walk(resolve(directory, entry.name), `${rel}/`);
        continue;
      }
      if (!entry.isFile()) continue;
      const allowed = classifyPrecacheFile(rel);
      if (!allowed) continue;
      if (allowed.startsWith("assets/") && !isBootAsset(allowed, entryAssets)) continue;
      files.push(allowed);
    }
  };
  walk(root, "");
  if (!files.includes("index.html")) {
    throw new Error(
      `index.html not found in ${root}; run the Vite build before generating ${SW_FILE_NAME}`,
    );
  }
  files.sort((left, right) => {
    if (left === "index.html") return -1;
    if (right === "index.html") return 1;
    return left.localeCompare(right, "en");
  });
  const warnings = [];
  if (!files.includes(`browser/${BROWSER_VERSION_FILE}`)) {
    warnings.push(
      `browser/${BROWSER_VERSION_FILE} is missing from dist; version metadata will not be precached`,
    );
  }
  if (!files.some((file) => /\.wasm$/i.test(file))) {
    warnings.push("no .wasm asset found in dist; SQLite WASM will not be precached");
  }
  const urls = files.map((file) => toUrlPath(normalizedBase, file));
  return { base: normalizedBase, files, urls, warnings };
}

/** Render the service worker source from a build descriptor (pure, deterministic). */
export function createServiceWorkerSource(input) {
  const base = normalizeBase(input.base ?? DEFAULT_BASE);
  const version = String(input.version ?? "").trim();
  if (!version) throw new Error("version is required to generate a versioned service worker");
  const commit = String(input.commit ?? "").trim();
  const builtAt = String(input.builtAt ?? new Date().toISOString());
  const precacheUrls = [...new Set((input.precacheUrls ?? []).map((url) => String(url)))];
  if (precacheUrls.length === 0) throw new Error("precacheUrls must not be empty");
  for (const url of precacheUrls) {
    if (!url.startsWith(base)) throw new Error(`precache URL escapes base ${base}: ${url}`);
    if (isForbiddenPathname(new URL(url, "https://resumeforge.invalid").pathname)) {
      throw new Error(`precache URL contains a forbidden segment: ${url}`);
    }
  }
  const cacheName = computeCacheName(version, commit);
  const build = {
    schemaVersion: 1,
    base,
    version,
    commit,
    builtAt,
    cachePrefix: CACHE_PREFIX,
    cacheName,
    navigationFallback: `${base}index.html`,
    precacheUrls,
  };
  const template = readTemplate();
  if (!template.includes("__SW_BUILD__"))
    throw new Error("service worker template is missing its build placeholder");
  const source = template.replace("__SW_BUILD__", JSON.stringify(build, null, 2));
  return { build, cacheName, source };
}

/** Scan distDir and write sw.js (default `<distDir>/sw.js`). Returns generation details. */
export function generateServiceWorker(options = {}) {
  if (!options.distDir) throw new Error("distDir is required");
  const base = normalizeBase(options.base ?? DEFAULT_BASE);
  const version = String(options.version ?? "").trim();
  if (!version) throw new Error("version is required (pass the browser build version)");
  const commit = String(options.commit ?? "").trim();
  const builtAt = String(options.builtAt ?? new Date().toISOString());
  const scan = collectPrecacheFiles(options.distDir, base);
  const rendered = createServiceWorkerSource({
    base,
    version,
    commit,
    builtAt,
    precacheUrls: scan.urls,
  });
  const outputPath = options.outFile
    ? resolve(options.outFile)
    : resolve(options.distDir, SW_FILE_NAME);
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, rendered.source, "utf8");
  return {
    outputPath,
    base,
    version,
    commit,
    builtAt,
    cacheName: rendered.cacheName,
    files: scan.files,
    precacheUrls: scan.urls,
    warnings: scan.warnings,
  };
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") {
      args.help = true;
      continue;
    }
    if (["--dist", "--base", "--version", "--commit", "--built-at", "--out"].includes(arg)) {
      const value = argv[index + 1];
      if (!value) throw new Error(`Missing value for ${arg}`);
      args[arg.slice(2).replace(/-(\w)/g, (_, letter) => letter.toUpperCase())] = value;
      index += 1;
      continue;
    }
    throw new Error(`Unknown argument: ${arg}`);
  }
  return args;
}

function printHelp() {
  console.log(
    [
      "Usage: node scripts/build-browser-sw.mjs [options]",
      "  --dist <dir>        emitted browser dist directory (default: dist-browser)",
      "  --base <path>       deployed base path (default: /ResumeForge/)",
      "  --version <text>    browser build version (default: read from browser-version.json)",
      "  --commit <sha>      git commit (default: read from browser-version.json)",
      "  --built-at <iso>    build timestamp (default: read from browser-version.json)",
      "  --out <file>        output path (default: <dist>/sw.js)",
    ].join("\n"),
  );
}

function readVersionMetadata(distDir) {
  const file = resolve(distDir, "browser", BROWSER_VERSION_FILE);
  if (!existsSync(file)) return {};
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8"));
    return {
      version: typeof parsed.browserVersion === "string" ? parsed.browserVersion : undefined,
      commit: typeof parsed.commit === "string" ? parsed.commit : undefined,
      builtAt: typeof parsed.builtAt === "string" ? parsed.builtAt : undefined,
    };
  } catch {
    return {};
  }
}

function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  if (args.help) {
    printHelp();
    return;
  }
  const cwd = process.cwd();
  const distDir = resolve(cwd, args.dist ?? resolve(FRONTEND_ROOT, "dist-browser"));
  const metadata = readVersionMetadata(distDir);
  const version = args.version ?? metadata.version;
  if (!version) {
    throw new Error(
      `No version found. Pass --version or generate browser/${BROWSER_VERSION_FILE} in ${distDir} first.`,
    );
  }
  const result = generateServiceWorker({
    distDir,
    base: args.base ?? DEFAULT_BASE,
    version,
    commit: args.commit ?? metadata.commit ?? "",
    builtAt: args.builtAt ?? metadata.builtAt ?? new Date().toISOString(),
    outFile: args.out ? resolve(cwd, args.out) : undefined,
  });
  console.log(`[browser-sw] wrote ${result.outputPath}`);
  console.log(
    `[browser-sw] cache=${result.cacheName} precache=${result.precacheUrls.length} base=${result.base}`,
  );
  for (const warning of result.warnings) console.warn(`[browser-sw] warning: ${warning}`);
}

const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === SCRIPT_PATH;
if (invokedDirectly) {
  try {
    main();
  } catch (error) {
    console.error(`[browser-sw] failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
