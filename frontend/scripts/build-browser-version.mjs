#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * Build-time generator for frontend/public/browser/browser-version.json.
 *
 * The file is static metadata for the browser preview build: the build version, commit,
 * latest desktop release, and a curated change summary. All network/git access is injectable
 * so the pure functions and the orchestration can be tested without a repository or network.
 *
 * CLI (from frontend/):
 *   node scripts/build-browser-version.mjs [--out <file>] [--skip-gh-api] [--now <iso>]
 * Environment:
 *   BROWSER_LATEST_DESKTOP_RELEASE   explicit tag override (otherwise gh api -> git tag)
 *   BROWSER_SKIP_GH_API=1            skip the gh api attempt
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const VERSION_SCHEMA_VERSION = 1;
export const BROWSER_FLAVOR = "browser";
export const BROWSER_PREVIEW_LABEL = "Browser Preview";
export const MIN_DATA_FORMAT = 7;
export const MIN_DESKTOP_VERSION = "2.6.6";
export const DESKTOP_RELEASES_URL = "https://github.com/magicapple123/ResumeForge/releases";
export const RELEASE_REPOSITORY = "magicapple123/ResumeForge";
export const MAX_SUMMARY_LENGTH = 120;
export const BROWSER_VERSION_FILE = "browser-version.json";

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const FRONTEND_ROOT = resolve(dirname(SCRIPT_PATH), "..");
const REPO_ROOT = resolve(FRONTEND_ROOT, "..");

const RELEASE_TAG_PATTERN = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;
const SUPPORTED_CHANGELOG_SECTIONS = new Set(["added", "fixed", "changed"]);
const CONVENTIONAL_PREFIX =
  /^(?:feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(?:\([^)]+\))?!?:\s*/i;

/** @typedef {"env" | "gh" | "git" | "input" | "none"} ReleaseSource */

// ---------------------------------------------------------------------------
// Pure text helpers (exported for node:test)
// ---------------------------------------------------------------------------

export function stripInlineMarkdown(input) {
  let text = String(input ?? "");
  text = text.replace(/<!--[\s\S]*?-->/g, " ");
  text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1");
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
  text = text.replace(/`([^`]*)`/g, "$1");
  text = text.replace(/(\*\*|__)(.*?)\1/g, "$2");
  text = text.replace(/(^|[^\w*])\*(?!\s)([^*]+)\*(?![\w*])/g, "$1$2");
  text = text.replace(/(^|[^\w_])_(?!\s)([^_]+)_(?![\w_])/g, "$1$2");
  text = text.replace(/<[^>]*>/g, " ");
  return text.replace(/\s+/g, " ").trim();
}

/** Cut to `max` code points and mark truncation with a single ellipsis. */
export function truncateSummary(text, max = MAX_SUMMARY_LENGTH) {
  const chars = Array.from(String(text ?? "").trim());
  if (chars.length <= max) return chars.join("");
  return `${chars
    .slice(0, Math.max(1, max - 1))
    .join("")
    .trimEnd()}…`;
}

function firstSentence(text) {
  const trimmed = text.trim();
  if (!trimmed) return "";
  const match = /^[\s\S]*?(?=。|！|？|(?<=[.!?])\s)/u.exec(trimmed);
  return (match ? match[0] : trimmed).trim();
}

/**
 * Turn one Markdown changelog bullet into one readable line:
 * bold lead-in title when present, else the first sentence; Markdown removed; trailing
 * date annotations and sentence punctuation dropped; long text truncated.
 */
export function summarizeChangelogBullet(rawBullet) {
  const raw = String(rawBullet ?? "")
    .replace(/^\s*[-*]\s+/, "")
    .trim();
  if (!raw) return "";
  const boldTitle = /^\*\*(.+?)\*\*\s*[:：]?\s*([\s\S]*)$/.exec(raw);
  let summary = "";
  if (boldTitle) {
    summary = stripInlineMarkdown(boldTitle[1]);
    if (Array.from(summary).length < 3) summary = firstSentence(stripInlineMarkdown(raw));
  } else {
    summary = firstSentence(stripInlineMarkdown(raw));
  }
  summary = summary
    .replace(/[。．.!！?？；;：:]+$/u, "")
    .replace(/[（(]\s*\d{4}[-/.]\d{1,2}(?:[-/.]\d{1,2})?\s*[）)]\s*$/u, "")
    .replace(/[。．.!！?？；;：:]+$/u, "")
    .replace(/\s+/g, " ")
    .trim();
  return truncateSummary(summary);
}

/** Compare two release tags (semver-ish). Stable tags sort above prereleases. */
export function compareReleaseTags(left, right) {
  const a = parseReleaseTag(left);
  const b = parseReleaseTag(right);
  if (!a || !b) return 0;
  for (const key of ["major", "minor", "patch"]) {
    if (a[key] !== b[key]) return a[key] - b[key];
  }
  if (a.prerelease === b.prerelease) return 0;
  if (a.prerelease === "") return 1;
  if (b.prerelease === "") return -1;
  return a.prerelease.localeCompare(b.prerelease, "en");
}

export function parseReleaseTag(tag) {
  const raw = String(tag ?? "").trim();
  const match = RELEASE_TAG_PATTERN.exec(raw);
  if (!match) return null;
  const normalized = `v${match[1]}.${match[2]}.${match[3]}${match[4] ? `-${match[4]}` : ""}`;
  return {
    raw,
    normalized,
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ?? "",
  };
}

/** Pick the highest version-like tag from a newline-separated git tag list. */
export function selectLatestReleaseTag(tagText) {
  const parsed = String(tagText ?? "")
    .split(/\r?\n/)
    .map((line) => parseReleaseTag(line))
    .filter(Boolean);
  // Prefer the newest stable tag; fall back to prereleases only when no stable tag exists.
  const stable = parsed.filter((candidate) => candidate.prerelease === "");
  const pool = stable.length > 0 ? stable : parsed;
  pool.sort((a, b) => compareReleaseTags(a.normalized, b.normalized));
  const latest = pool[pool.length - 1];
  return latest ? { raw: latest.raw, normalized: latest.normalized } : null;
}

function normalizedKey(text) {
  return String(text ?? "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

function isNearDuplicate(key, seenKeys) {
  if (!key) return true;
  if (seenKeys.has(key)) return true;
  if (Array.from(key).length >= 6) {
    for (const existing of seenKeys) {
      if (Array.from(existing).length >= 6 && (existing.includes(key) || key.includes(existing))) {
        return true;
      }
    }
  }
  return false;
}

function dedupeSummary(items) {
  const result = [];
  const seen = new Set();
  for (const item of items) {
    const key = normalizedKey(item);
    if (!key || isNearDuplicate(key, seen)) continue;
    seen.add(key);
    result.push(item);
  }
  return result;
}

/**
 * Parse the `## Unreleased` block of CHANGELOG.md and summarize its Added / Fixed / Changed
 * bullets. Missing block, other headings and malformed input simply yield fewer items.
 */
export function parseUnreleasedChangelog(changelogText) {
  const lines = String(changelogText ?? "").split(/\r?\n/);
  const items = [];
  let inUnreleased = false;
  let section = null;
  let currentBullet = null;
  let inFence = false;
  const flush = () => {
    if (currentBullet === null) return;
    const summary = summarizeChangelogBullet(currentBullet);
    if (summary) items.push(summary);
    currentBullet = null;
  };
  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+$/, "");
    if (/^```/.test(line.trim())) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const h2 = /^##\s+(.+?)\s*$/.exec(line);
    if (h2) {
      flush();
      inUnreleased = /^unreleased$/i.test(h2[1]);
      section = null;
      continue;
    }
    if (!inUnreleased) continue;
    const h3 = /^###\s+(.+?)\s*$/.exec(line);
    if (h3) {
      flush();
      const name = h3[1]
        .replace(/[：:].*$/, "")
        .trim()
        .toLowerCase();
      section = SUPPORTED_CHANGELOG_SECTIONS.has(name) ? name : null;
      continue;
    }
    if (!section) continue;
    if (/^\s*$/.test(line)) {
      flush();
      continue;
    }
    const bullet = /^\s*[-*]\s+(.+)$/.exec(line);
    if (bullet) {
      flush();
      currentBullet = bullet[1];
      continue;
    }
    if (currentBullet !== null && /^\s+/.test(line)) {
      currentBullet += ` ${line.trim()}`;
    }
  }
  flush();
  return dedupeSummary(items);
}

/** Strip Conventional Commit prefixes and Markdown; merge/chore(release) return an empty string. */
export function summarizeCommitSubject(subject) {
  const raw = String(subject ?? "").trim();
  if (!raw) return "";
  if (/^merge\b/i.test(raw)) return "";
  if (/^chore\(release\)(?:\s*[:：(]|$)/i.test(raw)) return "";
  let text = raw.replace(CONVENTIONAL_PREFIX, "");
  text = stripInlineMarkdown(text);
  text = text.replace(/\s*\(#\d+\)\s*$/u, "");
  text = text.replace(/[。．.!！?？；;：:]+$/u, "").trim();
  return truncateSummary(text);
}

/** Parse `git log --format=%s` output into cleaned, deduplicated commit subjects. */
export function parseCommitSubjects(logText) {
  const subjects = String(logText ?? "")
    .split(/\r?\n/)
    .map((line) => summarizeCommitSubject(line))
    .filter(Boolean);
  return dedupeSummary(subjects);
}

/** Changelog items first, then commit subjects that are not near-duplicates of an earlier item. */
export function mergeSummaryItems(unreleasedItems, commitSubjects) {
  return dedupeSummary([...(unreleasedItems ?? []), ...(commitSubjects ?? [])]);
}

// ---------------------------------------------------------------------------
// Build orchestration (all I/O injectable)
// ---------------------------------------------------------------------------

function defaultRunCommand(command, args, options = {}) {
  return execFileSync(command, args, {
    cwd: options.cwd,
    encoding: "utf8",
    timeout: options.timeout ?? 5000,
    stdio: ["ignore", "pipe", "ignore"],
    windowsHide: true,
    env: { ...process.env, GH_PROMPT_DISABLED: "1" },
  }).trim();
}

function normalizeIso(value) {
  const date = value instanceof Date ? value : new Date(value ?? Date.now());
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

function readText(file, warnings, label) {
  try {
    return readFileSync(file, "utf8");
  } catch {
    warnings.push(`${label} not found; continuing with fallback content`);
    return null;
  }
}

function resolveLatestRelease({ env, repoRoot, runCommand, skipGhApi, latestRelease }) {
  const overrides = [latestRelease, env.BROWSER_LATEST_DESKTOP_RELEASE].filter(
    (value) => typeof value === "string" && value.trim(),
  );
  for (const raw of overrides) {
    const parsed = parseReleaseTag(raw);
    if (parsed)
      return {
        release: parsed.normalized,
        gitRef: parsed.raw,
        source: raw === latestRelease ? "input" : "env",
      };
  }
  if (!skipGhApi) {
    try {
      const output = runCommand(
        "gh",
        ["api", `repos/${RELEASE_REPOSITORY}/releases/latest`, "--jq", ".tag_name"],
        { cwd: repoRoot, timeout: 4000 },
      );
      const parsed = parseReleaseTag(output);
      if (parsed) return { release: parsed.normalized, gitRef: parsed.raw, source: "gh" };
    } catch {
      // gh missing/unauthenticated/offline: fall through to local tags.
    }
  }
  try {
    const latest = selectLatestReleaseTag(
      runCommand("git", ["tag", "--list"], { cwd: repoRoot, timeout: 4000 }),
    );
    if (latest) return { release: latest.normalized, gitRef: latest.raw, source: "git" };
  } catch {
    // not a git checkout or git unavailable: try describe below.
  }
  try {
    const described = parseReleaseTag(
      runCommand("git", ["describe", "--tags", "--abbrev=0"], { cwd: repoRoot, timeout: 4000 }),
    );
    if (described) return { release: described.normalized, gitRef: described.raw, source: "git" };
  } catch {
    // no tags reachable.
  }
  return { release: "", gitRef: "", source: "none" };
}

function readGitIdentity({ repoRoot, runCommand, warnings }) {
  let commitFull = "";
  let commit = "";
  try {
    commitFull = runCommand("git", ["rev-parse", "HEAD"], { cwd: repoRoot, timeout: 4000 }).trim();
    commit = runCommand("git", ["rev-parse", "--short", "HEAD"], {
      cwd: repoRoot,
      timeout: 4000,
    }).trim();
  } catch {
    // git unavailable; keep empty values and fall back to a nogit build version.
  }
  if (!commit && commitFull) commit = commitFull.slice(0, 7);
  if (!commitFull && commit) commitFull = commit;
  if (!commit) warnings.push("git commit unavailable; browserVersion uses nogit");
  return { commit, commitFull };
}

function readCommitSubjects({ repoRoot, releaseRef, fallbackRef, runCommand, warnings }) {
  const refs = [...new Set([releaseRef, fallbackRef].filter(Boolean))];
  if (refs.length === 0) return [];
  let attempted = false;
  for (const ref of refs) {
    try {
      attempted = true;
      const subjects = parseCommitSubjects(
        runCommand("git", ["log", "--format=%s", `${ref}..HEAD`], { cwd: repoRoot, timeout: 5000 }),
      );
      if (subjects.length > 0) return subjects;
    } catch {
      // Tag may not exist in a shallow clone; try the normalized fallback ref next.
    }
  }
  if (!attempted)
    warnings.push("git log since the latest desktop release unavailable; commit subjects omitted");
  return [];
}

/** Assemble the JSON object from already-collected inputs (pure, deterministic). */
export function buildBrowserVersionInfo(input) {
  const appVersion = String(input.appVersion ?? "").trim() || "0.0.0";
  const commit = String(input.commit ?? "").trim();
  const commitFull = String(input.commitFull ?? "").trim();
  const builtAt = normalizeIso(input.builtAt);
  const dateStamp = builtAt.slice(0, 10).replace(/-/g, "");
  const unreleasedItems = dedupeSummary(input.unreleasedItems ?? []);
  const commitSubjects = dedupeSummary(input.commitSubjects ?? []);
  const items = mergeSummaryItems(unreleasedItems, commitSubjects);
  const sourceParts = [];
  if (unreleasedItems.length > 0) sourceParts.push("changelog");
  if (commitSubjects.length > 0) sourceParts.push("git");
  return {
    schemaVersion: VERSION_SCHEMA_VERSION,
    flavor: BROWSER_FLAVOR,
    browserPreviewLabel: BROWSER_PREVIEW_LABEL,
    appVersion,
    browserVersion: `${appVersion}-browser.${dateStamp}.${commit || "nogit"}`,
    commit,
    commitFull,
    builtAt,
    latestDesktopRelease: String(input.latestDesktopRelease ?? "").trim(),
    desktopReleaseUrl: DESKTOP_RELEASES_URL,
    minDataFormat: MIN_DATA_FORMAT,
    minDesktopVersion: MIN_DESKTOP_VERSION,
    summary: {
      source: sourceParts.join("+") || "none",
      items,
      unreleasedItems,
      commitSubjects,
    },
    generatedAt: builtAt,
  };
}

export async function runBuildBrowserVersion(options = {}) {
  const repoRoot = resolve(options.repoRoot ?? REPO_ROOT);
  const frontendRoot = resolve(options.frontendRoot ?? FRONTEND_ROOT);
  const outputPath = resolve(
    options.outFile ?? resolve(frontendRoot, "public", "browser", BROWSER_VERSION_FILE),
  );
  const packageFile = resolve(options.packageFile ?? resolve(frontendRoot, "package.json"));
  const changelogFile = resolve(options.changelogFile ?? resolve(repoRoot, "CHANGELOG.md"));
  const env = options.env ?? process.env;
  const runCommand = options.runCommand ?? defaultRunCommand;
  const warnings = [];

  let appVersion = "0.0.0";
  const packageText = readText(packageFile, warnings, "package.json");
  if (packageText) {
    try {
      appVersion = String(JSON.parse(packageText).version ?? "").trim() || "0.0.0";
    } catch {
      warnings.push("package.json is not valid JSON; appVersion falls back to 0.0.0");
    }
  }

  const changelogText = readText(changelogFile, warnings, "CHANGELOG.md");
  const unreleasedItems = changelogText ? parseUnreleasedChangelog(changelogText) : [];

  const skipGhApi = options.skipGhApi ?? env.BROWSER_SKIP_GH_API === "1";
  const release = resolveLatestRelease({
    env,
    repoRoot,
    runCommand,
    skipGhApi,
    latestRelease: options.latestRelease,
  });
  if (!release.release)
    warnings.push("latest desktop release unavailable; latestDesktopRelease is empty");

  const { commit, commitFull } = readGitIdentity({ repoRoot, runCommand, warnings });
  const commitSubjects = readCommitSubjects({
    repoRoot,
    releaseRef: release.gitRef,
    fallbackRef: release.release,
    runCommand,
    warnings,
  });

  const info = buildBrowserVersionInfo({
    appVersion,
    commit,
    commitFull,
    builtAt: normalizeIso(options.now ?? new Date()),
    latestDesktopRelease: release.release,
    unreleasedItems,
    commitSubjects,
  });

  if (options.write !== false) {
    mkdirSync(dirname(outputPath), { recursive: true });
    writeFileSync(outputPath, `${JSON.stringify(info, null, 2)}\n`, "utf8");
  }
  return { info, outputPath, warnings, releaseSource: release.source };
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const args = { skipGhApi: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--skip-gh-api") args.skipGhApi = true;
    else if (arg === "--help" || arg === "-h") args.help = true;
    else if (
      [
        "--out",
        "--changelog",
        "--package",
        "--latest-release",
        "--now",
        "--repo-root",
        "--frontend-root",
      ].includes(arg)
    ) {
      const value = argv[index + 1];
      if (!value) throw new Error(`Missing value for ${arg}`);
      args[arg.slice(2).replace(/-(\w)/g, (_, letter) => letter.toUpperCase())] = value;
      index += 1;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return args;
}

function printHelp() {
  console.log(
    [
      "Usage: node scripts/build-browser-version.mjs [options]",
      "  --out <file>             output path (default: public/browser/browser-version.json)",
      "  --changelog <file>       CHANGELOG.md path (default: ../CHANGELOG.md)",
      "  --package <file>         package.json path (default: ./package.json)",
      "  --latest-release <tag>   override latest desktop release tag",
      "  --now <iso>              deterministic build timestamp",
      "  --repo-root <dir>        repository root for git commands",
      "  --frontend-root <dir>    frontend root for default paths",
      "  --skip-gh-api            do not call gh api; use env or git tags",
    ].join("\n"),
  );
}

async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  if (args.help) {
    printHelp();
    return;
  }
  const cwd = process.cwd();
  const rel = (value) => resolve(cwd, value);
  const result = await runBuildBrowserVersion({
    outFile: args.out ? rel(args.out) : undefined,
    changelogFile: args.changelog ? rel(args.changelog) : undefined,
    packageFile: args.package ? rel(args.package) : undefined,
    repoRoot: args.repoRoot ? rel(args.repoRoot) : undefined,
    frontendRoot: args.frontendRoot ? rel(args.frontendRoot) : undefined,
    latestRelease: args.latestRelease,
    now: args.now,
    skipGhApi: args.skipGhApi || undefined,
  });
  const { info, outputPath, warnings } = result;
  console.log(`[browser-version] wrote ${outputPath}`);
  console.log(
    `[browser-version] version=${info.browserVersion} commit=${info.commit || "none"} release=${info.latestDesktopRelease || "none"} items=${info.summary.items.length}`,
  );
  for (const warning of warnings) console.warn(`[browser-version] warning: ${warning}`);
}

const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === SCRIPT_PATH;
if (invokedDirectly) {
  main().catch((error) => {
    console.error(
      `[browser-version] failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  });
}
