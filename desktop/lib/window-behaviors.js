// SPDX-License-Identifier: Apache-2.0
// Q18：把「新窗口 / 外链」策略挂到主窗口上。抽成一行式入口，主进程只留调用点
// （desktop/main.js 已贴 500 行预算；决策与测试仍在 lib/window-open.js）。
const { installWindowOpenHandler } = require("./window-open");

function installWindowBehaviors({ webContents, backendUrl, shell, logLine }) {
  return installWindowOpenHandler({
    webContents,
    backendUrl,
    openExternal: (target) => shell.openExternal(target),
    logLine,
  });
}

module.exports = { installWindowBehaviors };
