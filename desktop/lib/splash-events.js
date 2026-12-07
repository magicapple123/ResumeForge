// SPDX-License-Identifier: Apache-2.0
// 启动页阶段事件的发送入口。抽成 lib：main.js 已贴 500 行预算，且这里的
// 「窗口还在不在」判断可以直接用假窗口做离线用例。

function createStageSender({ getWindow }) {
  return function sendStage(stage, detail) {
    const win = getWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send("splash:stage", { stage, detail });
    }
  };
}

module.exports = { createStageSender };
