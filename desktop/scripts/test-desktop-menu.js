// SPDX-License-Identifier: Apache-2.0
// Q18：桌面壳默认应用菜单清理（从 test-desktop-shell.js 拆出：那边已贴 500 行预算）。
const test = require("node:test");
const assert = require("node:assert");
const { createTitleBarController } = require("../lib/titlebar");

test("Q18：win32/linux 清空 Electron 默认应用菜单，macOS 保留", () => {
  const calls = [];
  const Menu = { setApplicationMenu: (value) => calls.push(value) };

  createTitleBarController({ getWindow: () => null, platform: "win32", Menu });
  assert.deepEqual(calls, [null], "win32 必须以 null 清空一次");

  createTitleBarController({ getWindow: () => null, platform: "linux", Menu });
  assert.deepEqual(calls, [null, null], "linux 同样清空");

  createTitleBarController({ getWindow: () => null, platform: "darwin", Menu });
  assert.deepEqual(calls, [null, null], "macOS 保留系统应用菜单");

  // 替身没有 setApplicationMenu 时静默跳过，不抛错。
  createTitleBarController({ getWindow: () => null, platform: "win32", Menu: {} });
});

test("Q18：setApplicationMenu 抛错只写日志，不影响控制器创建", () => {
  const logs = [];
  const Menu = {
    setApplicationMenu: () => {
      throw new Error("menu unavailable");
    },
  };
  const controller = createTitleBarController({
    getWindow: () => null,
    platform: "win32",
    Menu,
    logLine: (line) => logs.push(line),
  });
  assert.equal(typeof controller.applyTheme, "function");
  assert.equal(logs.length, 1);
  assert.match(logs[0], /failed to clear application menu/);
});
