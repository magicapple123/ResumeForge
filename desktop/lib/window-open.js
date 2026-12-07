// SPDX-License-Identifier: Apache-2.0
/**
 * 子窗口策略（Q18）。
 *
 * 背景：渲染层的「在新窗口打开」、打印、外链都是 `target="_blank"` / `window.open`。
 * 主进程不接管时 Electron 走默认行为：new BrowserWindow + **Electron 默认英文菜单**，
 * 而且会继承主窗口的 preload 桥（`desktopShell` / `resumeForge`），等于把桥暴露给
 * 随便一个远程页面。
 *
 * 策略（2026-12-07 定稿）：
 * - `http(s)` 且与后端不同源 → 交给系统浏览器 + `deny`；
 * - 同源（后端 URL）与 `blob:`（打印）→ `allow`，并给子窗口 `autoHideMenuBar` 双保险；
 * - `file:` / `javascript:` / 其它协议 → `deny`，且绝不交给 `shell.openExternal`。
 *
 * 模块不 require("electron")：离线用例直接注入假 `shell`。
 */

/** 同源判定：协议 + 主机 + 端口都必须一致（`backend.url` 本身就是 http）。 */
function isSameOrigin(target, backendUrl) {
  try {
    return target.origin === new URL(backendUrl).origin;
  } catch {
    return false;
  }
}

function isHttpProtocol(protocol) {
  return protocol === "http:" || protocol === "https:";
}

/**
 * 生成 `webContents.setWindowOpenHandler` 的回调。
 *
 * @param {object} deps
 * @param {string} deps.backendUrl 后端根 URL（同源判定基准）
 * @param {function(string): (Promise<unknown>|unknown)} deps.openExternal shell.openExternal
 * @param {function(string): void} [deps.logLine]
 */
function createWindowOpenHandler({ backendUrl, openExternal, logLine = () => {} }) {
  return (details) => {
    const raw = typeof details?.url === "string" ? details.url : "";
    let target;
    try {
      target = new URL(raw);
    } catch {
      logLine(`window-open: deny unparsable url ${JSON.stringify(raw)}`);
      return { action: "deny" };
    }

    if (target.protocol === "blob:") {
      return { action: "allow", overrideBrowserWindowOptions: { autoHideMenuBar: true } };
    }

    if (!isHttpProtocol(target.protocol)) {
      // 不受信任的协议不交给系统浏览器：file:/javascript: 都可能被当作本地代码执行。
      logLine(`window-open: deny protocol ${target.protocol}`);
      return { action: "deny" };
    }

    if (isSameOrigin(target, backendUrl)) {
      return { action: "allow", overrideBrowserWindowOptions: { autoHideMenuBar: true } };
    }

    try {
      const result = openExternal(raw);
      if (result && typeof result.catch === "function") {
        result.catch((error) => logLine(`window-open: openExternal failed: ${error}`));
      }
    } catch (error) {
      logLine(`window-open: openExternal threw: ${error}`);
    }
    return { action: "deny" };
  };
}

/** 把策略装到主窗口；`setWindowOpenHandler` 缺失时静默跳过（老 Electron / 测试替身）。 */
function installWindowOpenHandler({ webContents, backendUrl, openExternal, logLine = () => {} }) {
  if (!webContents || typeof webContents.setWindowOpenHandler !== "function") return false;
  webContents.setWindowOpenHandler(
    createWindowOpenHandler({ backendUrl, openExternal, logLine }),
  );
  return true;
}

module.exports = { createWindowOpenHandler, installWindowOpenHandler, isSameOrigin };
