// SPDX-License-Identifier: Apache-2.0
"use strict";

// 桌面壳选端口 = 选 origin（条目 21，2026-12-08）。
//
// 浏览器按 scheme + host + port 隔离 localStorage。旧实现每次启动都用
// `listen(0)` 让操作系统挑一个随机端口，于是每次重开应用都是一个新的 origin，
// 也就等于一个全新的空存储：语言（rf.locale）、助手输入区的「允许联网」与
// 「模型档位」、侧栏折叠、每页条数、首访指南、当前数据集……全部读不回来。
// 用户感知就是"软件不记住任何设置"。
//
// 所以：优先固定端口 PREFERRED_PORT，origin 固定，存储才能跨重启保留。只有在
// 它被别的程序占用（开发服务器、上一次残留的监听）时才降级随机端口——宁可用户
// 这一次记不住偏好，也不能启动失败。降级必须写进启动日志：不然以后排查"这次
// 为什么没记住设置"只能靠猜。
//
// 不要试图用 `partition: "persist:xxx"` 绕开：partition 只隔离存储空间，不改变
// origin 判定，localStorage 仍按 URL 隔离。

const net = require("net");

const LOOPBACK_HOST = "127.0.0.1";

// 固定端口 → 固定 origin。改这个数字等于给所有用户换一次 origin（等价于让他们
// 丢一次本地偏好），没有迁移手段，所以别随手改。
const PREFERRED_PORT = 8756;

// 能不能 bind 这个端口：能 bind 就是空闲。任何错误（EADDRINUSE / EACCES /
// EADDRNOTAVAIL）一律按"不空闲"处理——这里只回答"能不能用"，不区分是谁占的；
// 失败的后果由 choosePort 决定（降级，而不是启动失败）。
function probePortFree(port, host = LOOPBACK_HOST) {
  return new Promise((resolve) => {
    const server = net.createServer();
    // unref：一次探测不该拖住进程退出（与旧 findFreePort 同一纪律）。
    server.unref();
    server.once("error", () => resolve(false));
    server.listen(port, host, () => {
      server.close(() => resolve(true));
    });
  });
}

// 随机空闲端口：listen(0) 由操作系统分配。只在首选端口被占用时使用，其错误照旧
// 上抛——到这一步已经没有退路，启动失败是诚实的。
function ephemeralPort(host = LOOPBACK_HOST) {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, host, () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

/**
 * 选择本次启动用的端口。
 *
 * probe / ephemeral 都可注入：离线用例没有真实端口冲突，只能靠注入验"占用则降级"。
 *
 * @param {function(number): Promise<boolean>} [probe] 空闲探测器。
 * @param {function(): Promise<number>} [ephemeral] 随机端口分配器。
 * @returns {Promise<{port: number, degraded: boolean}>} degraded=true 表示没拿到首选端口。
 */
async function choosePort(probe = probePortFree, ephemeral = ephemeralPort) {
  if (await probe(PREFERRED_PORT)) return { port: PREFERRED_PORT, degraded: false };
  return { port: await ephemeral(), degraded: true };
}

// 启动日志那一行：端口与"是否降级"必须同时出现。只写端口等于把排查线索丢掉一半
// （"这次为什么没记住偏好"的答案就在这两个字的括号里）。
function launchLogLine(iso, { port, degraded }) {
  const suffix = degraded ? `(degraded: preferred ${PREFERRED_PORT} busy)` : "(preferred)";
  return `desktop launch ${iso} port=${port} ${suffix}`;
}

// 降级时额外的一行可读告警（独立成行，不塞进上面那行的括号）：用户和支持人员
// 看日志时应该一眼明白这次启动的后果。
function degradedWarningLine() {
  return [
    `warning: preferred port ${PREFERRED_PORT} is busy, this launch uses a random port`,
    "so local preferences (language, datasets, assistant toggles) will NOT be restored next time",
  ].join(", ");
}

module.exports = {
  LOOPBACK_HOST,
  PREFERRED_PORT,
  choosePort,
  degradedWarningLine,
  ephemeralPort,
  launchLogLine,
  probePortFree,
};
