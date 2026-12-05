// SPDX-License-Identifier: Apache-2.0
"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createDesktopUpdateSession: createSession } = require("../lib/desktop-update-session");
const { registerDesktopShellIpc } = require("../lib/desktop-shell-ipc");
const { recordUpdateAttempt } = require("../lib/update-attempt");
const { loadUpdater } = require("./updater-sandbox");

test("a manual check joins startup and one user confirmation installs the offered version", async () => {
  assert.equal(typeof createSession, "function", "packaged Windows needs one in-app update session");
  const events = [];
  const offer = { current: "2.2.2", latest: "2.2.3", notes: "Notes", size: 100, installer: {}, checksum: {} };
  let checks = 0;
  let installs = 0;
  let resolveOffer;
  let finishInstall;
  const session = createSession({
    current: offer.current,
    publish: state => events.push(state),
    inspect: () => { checks++; return new Promise(resolve => { resolveOffer = resolve; }); },
    install: async (approved, report) => {
      assert.equal(approved, offer);
      installs++;
      report({ phase: "downloading", received: 50, total: 100 });
      await new Promise(resolve => { finishInstall = resolve; });
      report({ phase: "verifying" });
      report({ phase: "installing" });
    },
  });
  const startup = session.check(false);
  const manual = session.check(true);
  await Promise.resolve();
  resolveOffer(offer);
  await Promise.all([startup, manual]);
  assert.equal(checks, 1);
  assert.equal(session.snapshot().manual, true);
  assert.equal(session.snapshot().phase, "available");
  assert.equal(session.start("2.9.9"), false, "never replace the release the user approved");
  assert.equal(session.start(offer.latest), true);
  assert.equal(session.start(offer.latest), false);
  await session.check(true);
  assert.equal(session.snapshot().received, 50);
  finishInstall();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(installs, 1);
  assert.ok(events.some(s => s.phase === "verifying"));
  assert.equal(session.snapshot().phase, "installing");
});

test("manual checks recover from missing assets and network errors without installing", async () => {
  const results = [new Error("offline"), { latest: "2.2.3", missing: "Setup.exe.sha256" },
    { latest: "2.2.2", upToDate: true }];
  const session = createSession({
    current: "2.2.2", publish() {},
    inspect: async () => {
      const result = results.shift();
      if (result instanceof Error) throw result;
      return result;
    },
    install: assert.fail,
  });
  await session.check(false);
  assert.equal(session.snapshot().error, "check");
  assert.equal(session.snapshot().manual, false);
  // 阶段码是兼容契约（渲染层按它选固定文案），原因必须单独带出去：只有 `error:"check"`
  // 时弹窗里只剩「检查更新失败」五个字（第 11 条）。
  assert.match(session.snapshot().errorDetail, /offline/, "failed() 要把 err.message 带出来");
  await session.check(true);
  assert.equal(session.snapshot().error, "incomplete");
  // 清空：否则上一次的原因会粘在这次的结果上（用户会在「发布包尚未齐备」下面看到 offline）。
  assert.equal(session.snapshot().errorDetail, "", "下一次检查开始时必须清空上一次的原文");
  assert.equal(session.start("2.2.3"), false);
  await session.check(true);
  assert.equal(session.snapshot().phase, "current");
  assert.equal(session.snapshot().errorDetail, "");
  session.interrupted("2.2.3");
  assert.equal(session.snapshot().error, "interrupted");
  assert.equal(session.snapshot().errorDetail, "", "interrupted 没有可展示的原文，也要清空");
  assert.equal(session.start("2.2.3"), false);
});

test("a failed download carries its own reason without inventing a new error code", async () => {
  const session = createSession({
    current: "2.2.2", publish() {},
    inspect: async () => ({ latest: "2.2.3", notes: "", size: 100, installer: {}, checksum: {} }),
    install: async () => {
      throw new Error("getaddrinfo ENOTFOUND release-assets.githubusercontent.com");
    },
  });
  await session.check(true);
  assert.equal(session.snapshot().phase, "available");
  assert.equal(session.snapshot().errorDetail, "", "成功的检查不该带原因");
  assert.equal(session.start("2.2.3"), true);
  // failed() 在 install 的 .catch 里跑，需要让微任务队列转几圈。
  for (let i = 0; i < 20 && session.snapshot().phase !== "failed"; i += 1) {
    await new Promise(resolve => setImmediate(resolve));
  }
  const state = session.snapshot();
  assert.equal(state.phase, "failed");
  assert.equal(state.error, "download", "下载阶段仍用既有的 download 码");
  assert.match(state.errorDetail, /ENOTFOUND release-assets\.githubusercontent\.com/);
});

// ── 装成了以后的那条粘性相位（S4-1 / S4-2）────────────────────────────────
// 2026-12-05：更新装成之后应用没有任何可读提示，用户看到窗口直接消失。主进程现在把
// 启动对账的 installed 结论落成 `phase:"updated"`；这里钉住它的三条语义。

/**
 * 只关心相位的会话：inspect 记次数，install 不该被调用。
 * `clock` 由用例自己推进——`updated` 的放行窗口是十分钟，等真实时间不现实。
 */
function createInstalledSession(clock = { t: 1_000_000 }) {
  const counts = { checks: 0, installs: 0 };
  const session = createSession({
    current: "2.4.2",
    publish() {},
    now: () => clock.t,
    inspect: async () => {
      counts.checks += 1;
      return { latest: "2.4.2", upToDate: true };
    },
    install: async () => {
      counts.installs += 1;
    },
  });
  return { session, counts, clock };
}

test("updated() puts the session in the updated phase with the version that landed", () => {
  const { session, counts } = createInstalledSession();
  session.updated("2.4.2");
  const state = session.snapshot();
  assert.equal(state.phase, "updated");
  assert.equal(state.latest, "2.4.2");
  // manual:false 是契约的一部分：这条结论是主进程自己下的，不是用户点出来的。
  assert.equal(state.manual, false);
  assert.equal(state.error, "");
  assert.equal(counts.checks, 0, "updated() 只改状态，不发检查");
  assert.equal(counts.installs, 0);
});

test("an automatic check never overwrites the updated phase", async () => {
  const { session, counts } = createInstalledSession();
  session.updated("2.4.2");
  // 启动 30 秒后 / 每 6 小时的那两次后台检查都是 check(false)：它们一跑就把相位改成
  // `checking`，那条"已更新到 2.4.2"的提示还没等人看见就没了。
  await session.check(false);
  assert.equal(counts.checks, 0, "updated 相位下自动检查直接返回，连 inspect 都不调");
  assert.equal(session.snapshot().phase, "updated");
  assert.equal(session.snapshot().latest, "2.4.2");
});

test("a manual check still overrides the updated phase", async () => {
  const { session, counts } = createInstalledSession();
  session.updated("2.4.2");
  await session.check(true);
  assert.equal(counts.checks, 1, "用户主动点检查，必须真的查一次");
  assert.equal(session.snapshot().phase, "current", "查询结论照常覆盖粘性相位");
  assert.equal(session.snapshot().manual, true);
});

test("十分钟窗口过后，自动检查必须恢复（updated 不能变成终态）", async () => {
  // 反证的是"早退把 6 小时那次 setInterval 永久挡住"这个回归：没有时间窗时，本用例
  // 的 counts.checks 会是 0——本次会话从此不再查更新，而用户完全看不出来。
  const { session, counts, clock } = createInstalledSession();
  session.updated("2.4.2");
  clock.t += 10 * 60 * 1000 + 1;
  await session.check(false);
  assert.equal(counts.checks, 1, "窗口过后自动检查要真的发起");
  assert.equal(session.snapshot().phase, "current");
  assert.equal(session.snapshot().manual, false, "这是后台检查，不是用户点的");
});

test("startup reconciliation says 'installed' once and brings the window back", () => {
  // 为什么这条放在本文件而不是 test-updater.js：那份文件已经 481 行（desktop 预算 500），
  // 再塞一条就过线；本文件已经用同一个 updater-sandbox 加载 updater.js，是这条链路的
  // 天然落点。全程离线：electron 与 inApp 都是替身，一次网络请求都不会发生。
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rf-update-installed-"));
  try {
    assert.equal(recordUpdateAttempt(dir, { from: "2.4.1", to: "2.4.2" }), true);
    const logs = [];
    const calls = [];
    const window = {
      isDestroyed: () => false,
      show: () => calls.push("show"),
      focus: () => calls.push("focus"),
    };
    const updater = loadUpdater(
      {
        module: { exports: {} },
        Buffer,
        process: { ...process, platform: "win32" },
        setTimeout, clearTimeout, setInterval, clearInterval,
      },
      { app: { isPackaged: true, getVersion: () => "2.4.2", getPath: () => dir } },
    );
    updater.scheduleUpdateCheck(window, (line) => logs.push(line), {
      inApp: {
        updated: (version) => calls.push(`updated:${version}`),
        interrupted: (version) => calls.push(`interrupted:${version}`),
        snapshot: () => ({ phase: "updated" }),
        check: () => {
          calls.push("check");
          return Promise.resolve();
        },
      },
    });
    assert.ok(
      logs.includes("update attempt: installed from 2.4.1 to 2.4.2"),
      "装成了必须留一行日志，否则「有没有更新成功」只能靠猜",
    );
    assert.deepEqual(calls, ["updated:2.4.2", "show", "focus"], "先给相位，再把窗口带到前台");
    assert.equal(
      fs.existsSync(path.join(dir, "update-attempt.json")),
      false,
      "installed 的标记由对账自己清掉，不能留到下次启动误报",
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("only the app's top-level frame can authorize the displayed release", () => {
  const handlers = new Map();
  const frame = { url: "http://127.0.0.1:4189/settings?tab=about" };
  const contents = { mainFrame: frame };
  const win = { isDestroyed: () => false, webContents: contents };
  let starts = 0;
  registerDesktopShellIpc({
    getWindow: () => win, getBackendUrl: () => "http://127.0.0.1:4189",
    ipcMain: { handle: (key, fn) => handlers.set(key, fn), on() {} },
    app: {}, shell: {}, titleBar: {}, updateSession: { start: () => ++starts > 0 },
  });
  const start = handlers.get("desktop:start-update");
  assert.equal(start({sender: contents, senderFrame: { ...frame }}, "2.2.3"), false);
  frame.url = "http://127.0.0.1:9789";
  assert.equal(start({sender: contents, senderFrame: frame}, "2.2.3"), false);
  frame.url = "http://127.0.0.1:4189/settings";
  assert.equal(start({sender: contents, senderFrame: frame}, "2.2.3"), true);
  assert.equal(starts, 1);
});

test("the shell launches the verified installer itself, with no console helper", () => {
  // 第 17 条：原来这里断言的是 `cmd.exe /c powershell -EncodedCommand …` 那条
  // "等 pid 退出再 Start-Process"的等待链 —— 那两个进程都是控制台子系统程序，
  // 用户点完「立即更新」看到的就是它们那个黑框。现在 spawn 的目标是安装器本体
  // （GUI 子系统），等待交给 NSIS 的 customInit（RF_WAIT_APP_EXIT_SOFT）。
  const updater = loadUpdater({ module: { exports: {} }, Buffer, process }, {});
  const installer = "C:/Alice & Bob/100%/it's ready/ResumeForge-Setup-2.2.3.exe";
  const {file, args} = updater.installerWaitCommand(installer, 42);
  assert.equal(file, installer, "the installer is the executable: a console helper would flash a black window");
  // Array.from：这个数组来自 VM 里的另一个 realm，跨 realm 的 deepEqual 会因原型不同而失败。
  assert.deepEqual(Array.from(args), ["/S", "--force-run"],
    "silent install, and --force-run so NSIS restarts the app when it is done");
});
