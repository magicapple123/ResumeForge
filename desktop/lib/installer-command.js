// SPDX-License-Identifier: Apache-2.0
"use strict";

// 「直接把安装器拉起来」的命令构造（纯函数，可离线断言）。
//
// 2026-11-20 从 updater.js 下沉到这里：updater.js 贴着 500 行预算
// （backend/tests/test_file_size_budget.py 的 desktop 扫描没有豁免），而这段的注释
// 比代码还长——它记的是一条**严重**缺陷的根因，不能压缩。
//
// 2026-12-02（第 17 条）：**删掉 PowerShell 等待层**。
// 此前这里拼的是一条 `Wait-Process -Id <pid>; Start-Process ...` 脚本，交给一个
// 脱离的 powershell 进程；后来还套了一层 `cmd.exe /c powershell -EncodedCommand`，
// 让那句"等到主进程退出再装"能在 DETACHED_PROCESS 下跑起来。整条链的每一环都是
// 控制台子系统程序：用户点完「立即更新」，屏幕上先弹一个黑框，再等几秒才见到安装
// ——"点完什么都没发生（还黑了一下）"就是它。
//
// 现在的契约：**直接 spawn 安装器自己**（GUI 子系统，没有控制台），
// 等应用退出这件事交给 NSIS；`--force-run` 同时让 update-wait-banner.nsh 在主窗口
// 退出后显示原生等待小窗，避免静默安装期间毫无反馈。安装器在 `.onInit` 的 customInit
// 里先跑一次 RF_WAIT_APP_EXIT_SOFT（nsis/legacy-data-rescue.nsh），确认 ResumeForge.exe
// 退干净才动任何文件：
//   * 已退出   → 照常安装；
//   * 超时     → 放弃等待、安装继续（SOFT 档不中止，与硬超时的 RF_WaitForAppExit 不同）。
// 所以"必须等主进程退出"这条约束没有消失，只是执行者从 PowerShell 换成了安装器自己。
//
// 唯一不能丢的参数是 `--force-run`（第 9.1 条，严重）。本项目是 assisted 安装器
// （electron-builder.yml 的 `oneClick: false`），而 NSIS 模板只在
//
//   ${if} ${isForceRun}
//   ${andIf} ${Silent}
//     !insertmacro doStartApp
//   ${endIf}
//
// 成立时才在安装结束后启动应用（app-builder-lib/templates/nsis/installSection.nsh
// 第 104-109 行；`--force-run` 这个 flag 由 NsisTarget.js 声明）。只传 `/S` 的
// 实测后果：更新"装完了"，但应用再也不出现——而确认框承诺过"会自动重新打开"。
//
// ⚠️ 这条修复只对**装了含此修复的版本之后**的更新生效：正在用旧版本的人升级到这一版
// 时，跑的仍是旧版本里的 updater（旧版本那条链还带着 PowerShell，黑框还在）。
// 发布说明里必须写"安装完成后请手动重新打开简历通"。

/**
 * @param {string} installerPath 已通过 sha256 校验的安装器路径
 * @param {number} [_mainPid] 只为兼容旧调用点保留（quit-lifecycle 仍传 process.pid）；
 *   它不再参与命令构造——等待已经交给安装器自己的 customInit。
 * @returns {{file: string, args: string[]}} spawn 的参数：安装器本体 + 静默/自动启动开关
 */
function installerWaitCommand(installerPath, _mainPid) {
  return { file: String(installerPath), args: ["/S", "--force-run"] };
}

module.exports = { installerWaitCommand };
