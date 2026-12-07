// SPDX-License-Identifier: Apache-2.0
/**
 * Q18 子窗口策略的离线用例：外链交系统浏览器、同源与 blob 留在应用内、
 * 其它协议一律 deny 且不调用 openExternal。
 */
const assert = require("node:assert/strict");
const { test } = require("node:test");

const { createWindowOpenHandler, installWindowOpenHandler } = require("../lib/window-open");

const BACKEND = "http://127.0.0.1:8005";

function handler(openExternal = () => Promise.resolve()) {
  return createWindowOpenHandler({ backendUrl: BACKEND, openExternal });
}

test("外部 http(s)：交给系统浏览器并 deny", () => {
  const opened = [];
  const decide = handler((url) => {
    opened.push(url);
    return Promise.resolve();
  });

  assert.deepEqual(decide({ url: "https://github.com/example/repo" }), { action: "deny" });
  assert.deepEqual(opened, ["https://github.com/example/repo"]);
});

test("同源文件与内部路由：allow，且子窗口隐藏菜单栏", () => {
  const decide = handler();
  for (const url of [`${BACKEND}/api/external-resumes/3/file?download=true`, `${BACKEND}/settings`]) {
    assert.deepEqual(decide({ url }), {
      action: "allow",
      overrideBrowserWindowOptions: { autoHideMenuBar: true },
    });
  }
});

test("blob:（打印）留在应用内", () => {
  const decide = handler();
  assert.deepEqual(decide({ url: "blob:http://127.0.0.1:8005/abc-123" }), {
    action: "allow",
    overrideBrowserWindowOptions: { autoHideMenuBar: true },
  });
});

test("file: / javascript: / 非法 URL 一律 deny，且绝不交系统浏览器", () => {
  const opened = [];
  const decide = handler((url) => {
    opened.push(url);
    return Promise.resolve();
  });

  for (const url of ["file:///C:/Windows/win.ini", "javascript:alert(1)", "not a url"]) {
    assert.deepEqual(decide({ url }), { action: "deny" });
  }
  assert.deepEqual(opened, []);
});

test("openExternal 抛错或 reject 不把 deny 变成异常", async () => {
  const throwing = createWindowOpenHandler({
    backendUrl: BACKEND,
    openExternal: () => {
      throw new Error("no shell");
    },
  });
  assert.deepEqual(throwing({ url: "https://example.com" }), { action: "deny" });

  const rejecting = createWindowOpenHandler({
    backendUrl: BACKEND,
    openExternal: () => Promise.reject(new Error("boom")),
  });
  assert.deepEqual(rejecting({ url: "https://example.com" }), { action: "deny" });
  // 让 rejection 的 catch 跑完，避免 unhandledRejection 影响后续用例。
  await new Promise((resolve) => setImmediate(resolve));
});

test("installWindowOpenHandler 把策略装到 webContents；缺方法时跳过", () => {
  const installed = [];
  const ok = installWindowOpenHandler({
    webContents: { setWindowOpenHandler: (fn) => installed.push(fn) },
    backendUrl: BACKEND,
    openExternal: () => Promise.resolve(),
  });
  assert.equal(ok, true);
  assert.equal(installed.length, 1);
  assert.deepEqual(installed[0]({ url: "https://example.com" }), { action: "deny" });

  assert.equal(
    installWindowOpenHandler({ webContents: {}, backendUrl: BACKEND, openExternal: () => {} }),
    false,
  );
});
