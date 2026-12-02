// SPDX-License-Identifier: Apache-2.0
"use strict";

// 更新安装器命令的离线用例（2026-11-20，第 9.1 条；2026-12-02 第 17 条重写）。
//
// 为什么单独一个文件：这段的命令构造从 updater.js 下沉到 lib/installer-command.js
// （updater.js 受 500 行预算），而它本身不 require("electron")，所以这里直接 require
// 就能断言，不需要 test-updater.js 那套 VM + electron 桩。
//
// 第 17 条之后钉住的是**新**契约（旧契约是"拼一条 powershell Wait-Process 脚本"）：
//   1. `file` **就是安装器本身**。曾经的 PowerShell 等待层是控制台子系统程序，
//      用户点完「立即更新」先看到的是它那个黑框。现在直接 spawn .exe（GUI 子系统，
//      没有控制台），"等应用退出"交给安装器 customInit 里的 RF_WAIT_APP_EXIT_SOFT。
//   2. `args` 必须是 `/S` + `--force-run`，一个都不能少：本项目是 assisted 安装器
//      （electron-builder.yml 的 `oneClick: false`），NSIS 模板只在
//      `${isForceRun} ${andIf} ${Silent}` 成立时才 doStartApp。只给 `/S` 的实测后果：
//      更新装完了，应用再也不出现——而确认框承诺过"会自动重新打开"。
//
// Run with: node --test scripts/test-installer-command.js

const assert = require("node:assert/strict");
const { test } = require("node:test");

const { installerWaitCommand } = require("../lib/installer-command");

test("installerWaitCommand：直接以安装器本体作为可执行文件（不再套 PowerShell）", () => {
  const installer = "C:/Users/me/AppData/Local/Temp/ResumeForge-Setup-0.19.0.exe";
  const { file } = installerWaitCommand(installer, 4242);
  assert.equal(file, installer, "spawn 的目标必须是校验过的安装器路径本身");
  assert.doesNotMatch(file, /powershell|cmd\.exe/i, "控制台程序会弹黑框，一个都不能出现在 file 里");
});

test("installerWaitCommand：/S 与 --force-run 都在 args 里，且不带任何 shell 开关", () => {
  const { args } = installerWaitCommand("C:/tmp/setup.exe", 1);
  assert.deepEqual(args, ["/S", "--force-run"], "assisted 安装器只有 /S + --force-run 才会装完自动启动");
  for (const arg of args) {
    assert.doesNotMatch(arg, /-Command|-EncodedCommand|-WindowStyle|Wait-Process|Start-Process/,
      `参数里不该再有 PowerShell 等待层：${arg}`);
  }
});

test("installerWaitCommand：路径原样透传（不经命令行解析，所以引号/&/空格/中文都不用转义）", () => {
  const nasty = "C:/Alice & Bob/100%/it's ready/简历通 安装.exe";
  assert.equal(installerWaitCommand(nasty, 7).file, nasty,
    "spawn(file) 不经过 shell，路径里的 ' 与 & 天然安全");
  assert.equal(installerWaitCommand(nasty, 7).args.join(" ").includes(nasty), false,
    "路径只能出现在 file 位置，混进 args 才会被命令行重新解析");
});

test("installerWaitCommand：pid 已不再参与命令构造（等待由安装器自己完成）", () => {
  // 旧实现在这里拼 Wait-Process -Id <pid>；现在无论传什么（甚至注入形态的字符串），
  // 返回值都必须只有一个安装器路径 + 两个固定开关。
  const injected = installerWaitCommand("C:/tmp/setup.exe", "42; Remove-Item C:/");
  assert.deepEqual(injected, { file: "C:/tmp/setup.exe", args: ["/S", "--force-run"] });
  assert.equal(JSON.stringify(injected).includes("Remove-Item"), false);
  assert.equal(JSON.stringify(injected).includes("NaN"), false, "没有 pid 参与，就不会有 NaN 冒出来");
});
