// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  BROWSER_PREVIEW_LABEL,
  DESKTOP_RELEASES_URL,
  MAX_SUMMARY_LENGTH,
  MIN_DATA_FORMAT,
  MIN_DESKTOP_VERSION,
  buildBrowserVersionInfo,
  mergeSummaryItems,
  parseCommitSubjects,
  parseReleaseTag,
  parseUnreleasedChangelog,
  runBuildBrowserVersion,
  selectLatestReleaseTag,
  summarizeChangelogBullet,
  summarizeCommitSubject,
  truncateSummary,
} from "./build-browser-version.mjs";

const SCRIPT_PATH = fileURLToPath(new URL("./build-browser-version.mjs", import.meta.url));
const SAMPLE_CHANGELOG = [
  "# 变更记录",
  "",
  "## Unreleased",
  "",
  "### Added",
  "",
  "- **浏览器预览版新增版本面板（2026-12）：** 在抽屉里展示构建版本、提交与差异摘要，并提供 [发布页](https://example.invalid/releases) 链接。",
  "- 为离线模式补充 `Service Worker` 模板与安装引导，支持 SPA 深链回退。",
  "",
  "### Fixed",
  "",
  "- **修复更新提示在未保存时强制刷新：** 先引导保存，保存失败时保持当前页面。",
  "",
  "### Changed",
  "",
  "- **合并摘要整理规则：** 标记与链接先去除，再截断过长标题。",
  "",
  "### Security",
  "",
  "- 这一节不属于摘要范围，不应出现。",
  "",
  "## 2.6.6 - 2026-12-26",
  "",
  "### Added",
  "",
  "- 已发布版本条目不应计入 Unreleased 摘要。",
  "",
].join("\n");

function makeTempProject() {
  const root = mkdtempSync(join(tmpdir(), "rf-browser-version-"));
  const frontend = join(root, "frontend");
  const repo = join(root, "repo");
  mkdirSync(join(frontend, "public", "browser"), { recursive: true });
  mkdirSync(repo, { recursive: true });
  writeFileSync(join(frontend, "package.json"), JSON.stringify({ version: "2.6.6" }), "utf8");
  writeFileSync(join(repo, "CHANGELOG.md"), SAMPLE_CHANGELOG, "utf8");
  return { root, frontend, repo, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

function fakeCommands(options = {}) {
  const calls = [];
  const run = (command, args) => {
    calls.push([command, ...args]);
    if (command === "gh") {
      if (options.ghError) throw new Error("gh unavailable");
      return options.ghTag ?? "";
    }
    if (command === "git") {
      if (options.gitError) throw new Error("git unavailable");
      if (args[0] === "rev-parse" && args[1] === "HEAD")
        return options.fullCommit ?? "abc1234def5678";
      if (args[0] === "rev-parse" && args[1] === "--short") return options.commit ?? "abc1234";
      if (args[0] === "tag") return options.tags ?? "v2.6.6\nv2.6.5\n";
      if (args[0] === "describe") return options.describe ?? "";
      if (args[0] === "log") {
        if (options.logError) throw new Error("bad revision");
        if (options.logByRange) return options.logByRange[args[2]] ?? "";
        return options.log ?? "";
      }
    }
    throw new Error(`unexpected command: ${command} ${args.join(" ")}`);
  };
  return { run, calls };
}

test("parseUnreleasedChangelog keeps Added/Fixed/Changed bullets and drops sections outside Unreleased", () => {
  const items = parseUnreleasedChangelog(SAMPLE_CHANGELOG);
  assert.deepEqual(items, [
    "浏览器预览版新增版本面板",
    "为离线模式补充 Service Worker 模板与安装引导，支持 SPA 深链回退",
    "修复更新提示在未保存时强制刷新",
    "合并摘要整理规则",
  ]);
  assert.ok(!items.some((item) => item.includes("已发布版本条目")));
  assert.ok(!items.some((item) => item.includes("Security")));
});

test("parseUnreleasedChangelog tolerates missing/corrupt input and CRLF", () => {
  assert.deepEqual(parseUnreleasedChangelog(""), []);
  assert.deepEqual(parseUnreleasedChangelog("# 变更记录\n\n## 2.6.6\n- 条目"), []);
  const crlf = "## Unreleased\r\n\r\n### Fixed\r\n\r\n- **修复问题：** 说明。\r\n";
  assert.deepEqual(parseUnreleasedChangelog(crlf), ["修复问题"]);
});

test("summarizeChangelogBullet removes Markdown and uses title/first sentence with truncation", () => {
  assert.equal(summarizeChangelogBullet("**标题（2026-12）：** 说明文字。第二句。"), "标题");
  assert.equal(
    summarizeChangelogBullet(
      "为离线补充 `Service Worker` 与 [文档](https://example.invalid) 链接。后续说明。",
    ),
    "为离线补充 Service Worker 与 文档 链接",
  );
  const long = summarizeChangelogBullet(`- 这是一个很长的条目${"很长".repeat(80)}`);
  assert.ok(Array.from(long).length <= MAX_SUMMARY_LENGTH);
  assert.ok(long.endsWith("…"));
  assert.equal(summarizeChangelogBullet("   "), "");
  assert.equal(truncateSummary("短文本"), "短文本");
});

test("parseCommitSubjects filters merge/chore(release), strips prefixes and deduplicates", () => {
  const log = [
    "feat(browser): 新增版本面板 (#123)",
    "Merge branch 'main' into browser",
    "chore(release): 准备 2.6.6",
    "fix(browser)!: 修复更新提示",
    "新增版本面板",
    "docs: 同步说明",
    "",
  ].join("\n");
  assert.deepEqual(parseCommitSubjects(log), ["新增版本面板", "修复更新提示", "同步说明"]);
  assert.deepEqual(parseCommitSubjects(""), []);
  assert.equal(summarizeCommitSubject("chore(release): 准备 2.6.6"), "");
  assert.equal(summarizeCommitSubject("Merge pull request #1 from x/y"), "");
  assert.equal(summarizeCommitSubject("feat: 新增功能"), "新增功能");
});

test("mergeSummaryItems puts changelog first and removes near duplicates", () => {
  assert.deepEqual(mergeSummaryItems(["新增版本面板"], ["新增版本面板", "修复更新提示"]), [
    "新增版本面板",
    "修复更新提示",
  ]);
  assert.deepEqual(mergeSummaryItems(["浏览器预览版新增版本面板"], ["新增版本面板"]), [
    "浏览器预览版新增版本面板",
  ]);
});

test("release tag selection prefers the highest stable version and ignores non-version tags", () => {
  assert.equal(
    selectLatestReleaseTag("v2.6.5\nv2.6.6\nnightly\nv2.7.0-beta.1\n")?.normalized,
    "v2.6.6",
  );
  assert.equal(selectLatestReleaseTag("v1.9.9\nv1.10.0")?.normalized, "v1.10.0");
  assert.equal(selectLatestReleaseTag("latest\n"), null);
  assert.equal(parseReleaseTag("2.6.6")?.normalized, "v2.6.6");
  assert.equal(parseReleaseTag("not-a-tag"), null);
});

test("buildBrowserVersionInfo builds the frozen contract fields", () => {
  const info = buildBrowserVersionInfo({
    appVersion: "2.6.6",
    commit: "abc1234",
    commitFull: "abc1234def5678",
    builtAt: "2026-12-28T13:00:00.000Z",
    latestDesktopRelease: "v2.6.6",
    unreleasedItems: ["新增版本面板"],
    commitSubjects: ["修复更新提示"],
  });
  assert.equal(info.schemaVersion, 1);
  assert.equal(info.flavor, "browser");
  assert.equal(info.browserPreviewLabel, BROWSER_PREVIEW_LABEL);
  assert.equal(info.appVersion, "2.6.6");
  assert.equal(info.browserVersion, "2.6.6-browser.20261228.abc1234");
  assert.equal(info.commit, "abc1234");
  assert.equal(info.commitFull, "abc1234def5678");
  assert.equal(info.builtAt, "2026-12-28T13:00:00.000Z");
  assert.equal(info.generatedAt, info.builtAt);
  assert.equal(info.latestDesktopRelease, "v2.6.6");
  assert.equal(info.desktopReleaseUrl, DESKTOP_RELEASES_URL);
  assert.equal(info.minDataFormat, MIN_DATA_FORMAT);
  assert.equal(info.minDesktopVersion, MIN_DESKTOP_VERSION);
  assert.deepEqual(info.summary, {
    source: "changelog+git",
    items: ["新增版本面板", "修复更新提示"],
    unreleasedItems: ["新增版本面板"],
    commitSubjects: ["修复更新提示"],
  });
  const empty = buildBrowserVersionInfo({
    appVersion: "2.6.6",
    builtAt: "2026-12-28T13:00:00.000Z",
  });
  assert.equal(empty.browserVersion, "2.6.6-browser.20261228.nogit");
  assert.deepEqual(empty.summary.items, []);
  assert.equal(empty.summary.source, "none");
});

test("runBuildBrowserVersion combines changelog + git log and writes JSON", async () => {
  const project = makeTempProject();
  try {
    const fake = fakeCommands({
      ghTag: "v2.6.6\n",
      log: "feat(browser): 浏览器预览版新增版本面板\nchore(release): 准备 2.6.6\nMerge branch 'x'\nfix(browser): 修复更新提示\nfix(browser): 调整离线提示文案\n",
    });
    const result = await runBuildBrowserVersion({
      repoRoot: project.repo,
      frontendRoot: project.frontend,
      env: {},
      now: "2026-12-28T13:00:00.000Z",
      runCommand: fake.run,
      outFile: join(project.frontend, "public", "browser", "browser-version.json"),
    });
    assert.equal(result.releaseSource, "gh");
    const written = JSON.parse(readFileSync(result.outputPath, "utf8"));
    assert.deepEqual(written, result.info);
    assert.equal(written.latestDesktopRelease, "v2.6.6");
    assert.equal(written.browserVersion, "2.6.6-browser.20261228.abc1234");
    assert.equal(written.summary.source, "changelog+git");
    assert.deepEqual(written.summary.unreleasedItems, [
      "浏览器预览版新增版本面板",
      "为离线模式补充 Service Worker 模板与安装引导，支持 SPA 深链回退",
      "修复更新提示在未保存时强制刷新",
      "合并摘要整理规则",
    ]);
    assert.deepEqual(written.summary.commitSubjects, [
      "浏览器预览版新增版本面板",
      "修复更新提示",
      "调整离线提示文案",
    ]);
    assert.deepEqual(written.summary.items, [
      "浏览器预览版新增版本面板",
      "为离线模式补充 Service Worker 模板与安装引导，支持 SPA 深链回退",
      "修复更新提示在未保存时强制刷新",
      "合并摘要整理规则",
      "调整离线提示文案",
    ]);
    assert.ok(fake.calls.some(([command]) => command === "gh"));
    assert.ok(
      fake.calls.some(
        ([command, ...args]) =>
          command === "git" && args[0] === "log" && args[2] === "v2.6.6..HEAD",
      ),
    );
  } finally {
    project.cleanup();
  }
});

test("env override wins over gh api and normalizes a bare tag", async () => {
  const project = makeTempProject();
  try {
    const fake = fakeCommands({
      ghTag: "v9.9.9",
      tags: "v2.6.6",
      commit: "def5678",
      fullCommit: "def5678aaaa",
      log: "fix: 修复问题",
    });
    const result = await runBuildBrowserVersion({
      repoRoot: project.repo,
      frontendRoot: project.frontend,
      env: { BROWSER_LATEST_DESKTOP_RELEASE: "2.6.6" },
      now: "2026-12-28T13:00:00.000Z",
      runCommand: fake.run,
      write: false,
    });
    assert.equal(result.releaseSource, "env");
    assert.equal(result.info.latestDesktopRelease, "v2.6.6");
    assert.ok(!fake.calls.some(([command]) => command === "gh"));
    assert.ok(
      fake.calls.some(
        ([command, ...args]) => command === "git" && args[0] === "log" && args[2] === "2.6.6..HEAD",
      ),
    );
  } finally {
    project.cleanup();
  }
});

test("gh failure falls back to local git tags, and missing local tag retries the normalized ref", async () => {
  const project = makeTempProject();
  try {
    const fake = fakeCommands({
      ghError: true,
      tags: "v2.6.6\nv2.6.5\n",
      logByRange: { "v2.6.6..HEAD": "fix: 修复问题" },
      commit: "def5678",
      fullCommit: "def5678aaaa",
    });
    const result = await runBuildBrowserVersion({
      repoRoot: project.repo,
      frontendRoot: project.frontend,
      env: { BROWSER_LATEST_DESKTOP_RELEASE: "2.6.6" },
      now: "2026-12-28T13:00:00.000Z",
      runCommand: fake.run,
      write: false,
    });
    assert.equal(result.info.latestDesktopRelease, "v2.6.6");
    assert.deepEqual(result.info.summary.commitSubjects, ["修复问题"]);
    const tagged = await runBuildBrowserVersion({
      repoRoot: project.repo,
      frontendRoot: project.frontend,
      env: {},
      skipGhApi: true,
      now: "2026-12-28T13:00:00.000Z",
      runCommand: fake.run,
      write: false,
    });
    assert.equal(tagged.releaseSource, "git");
    assert.equal(tagged.info.latestDesktopRelease, "v2.6.6");
  } finally {
    project.cleanup();
  }
});

test("missing changelog, git failures and no tags degrade gracefully without throwing", async () => {
  const project = makeTempProject();
  try {
    rmSync(join(project.repo, "CHANGELOG.md"));
    rmSync(join(project.frontend, "package.json"));
    const fake = fakeCommands({ gitError: true, ghError: true });
    const result = await runBuildBrowserVersion({
      repoRoot: project.repo,
      frontendRoot: project.frontend,
      env: {},
      now: "2026-12-28T13:00:00.000Z",
      runCommand: fake.run,
      outFile: join(project.frontend, "public", "browser", "browser-version.json"),
    });
    const written = JSON.parse(readFileSync(result.outputPath, "utf8"));
    assert.equal(written.appVersion, "0.0.0");
    assert.equal(written.browserVersion, "0.0.0-browser.20261228.nogit");
    assert.equal(written.commit, "");
    assert.equal(written.commitFull, "");
    assert.equal(written.latestDesktopRelease, "");
    assert.equal(written.desktopReleaseUrl, DESKTOP_RELEASES_URL);
    assert.equal(written.minDataFormat, 7);
    assert.equal(written.minDesktopVersion, "2.6.6");
    assert.deepEqual(written.summary, {
      source: "none",
      items: [],
      unreleasedItems: [],
      commitSubjects: [],
    });
    assert.ok(result.warnings.some((message) => message.includes("CHANGELOG.md")));
    assert.ok(result.warnings.some((message) => message.includes("package.json")));
    assert.ok(result.warnings.some((message) => message.includes("desktop release")));
    assert.ok(result.warnings.some((message) => message.includes("git commit")));
  } finally {
    project.cleanup();
  }
});

test("CLI writes to --out and exits 0 even without git metadata", () => {
  const project = makeTempProject();
  try {
    const out = join(project.root, "out", "browser-version.json");
    const run = spawnSync(
      process.execPath,
      [
        SCRIPT_PATH,
        "--skip-gh-api",
        "--latest-release",
        "v2.6.6",
        "--now",
        "2026-12-28T13:00:00.000Z",
        "--repo-root",
        join(project.root, "missing-repo"),
        "--changelog",
        join(project.repo, "CHANGELOG.md"),
        "--frontend-root",
        project.frontend,
        "--out",
        out,
      ],
      { encoding: "utf8", env: { ...process.env, BROWSER_SKIP_GH_API: "1" } },
    );
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /\[browser-version\] wrote/);
    const written = JSON.parse(readFileSync(out, "utf8"));
    assert.equal(written.browserVersion, "2.6.6-browser.20261228.nogit");
    assert.equal(written.summary.unreleasedItems.length, 4);
  } finally {
    project.cleanup();
  }
});

test("the checked-in CHANGELOG parses without throwing", () => {
  const changelog = readFileSync(resolve(dirname(SCRIPT_PATH), "..", "..", "CHANGELOG.md"), "utf8");
  const items = parseUnreleasedChangelog(changelog);
  assert.ok(Array.isArray(items));
  assert.ok(items.every((item) => typeof item === "string" && item.length > 0));
});
