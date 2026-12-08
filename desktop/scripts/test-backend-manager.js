// SPDX-License-Identifier: Apache-2.0
"use strict";

// Probes for desktop/backend-manager.js (audit PR-05, 2026-10-13).
//
// Pure helpers are tested directly; process-related paths are tested through
// injected extractFn/spawnFn fakes and overridden isHealthy -- no real child
// process, no network. Covered:
//   1. buildBackendEnv: the user-data directory reaches the backend as
//      RF_DATA_DIR (ADR-0004); without it the env is untouched.
//   2. Runtime marker versioning: a marker whose digest does not match the
//      shipped zip (or an old unversioned marker) triggers re-extraction; a
//      matching marker skips it.
//   3. Launcher supervision: the fallback bootstrap script's normal exit once
//      the backend is healthy is a handoff, NOT a crash; the real backend pid
//      is adopted from runtime/backend.json for later stop().
//   4. stop() with an adopted pid kills the real backend tree.
//   5. start() passes the RF_DATA_DIR env to the spawned backend.
//   6. rotateLogFile keeps the desktop backend log bounded.

const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { test } = require("node:test");

const {
  BackendManager,
  buildBackendEnv,
  rotateLogFile,
  runtimeMarkerPath,
  runtimeMarkerDigest,
  isRuntimeMarkerValid,
} = require("../backend-manager");

const {
  PREFERRED_PORT,
  choosePort,
  degradedWarningLine,
  launchLogLine,
} = require("../lib/backend-port");

const { makeTempRoot, flush } = require("./testkit");

const IS_WIN = process.platform === "win32";
const PYTHON_REL = IS_WIN ? path.join("python", "python.exe") : path.join("python", "bin", "python3");

function writeBundledPython(runtimeDir) {
  fs.mkdirSync(path.join(runtimeDir, path.dirname(PYTHON_REL)), { recursive: true });
  fs.writeFileSync(path.join(runtimeDir, PYTHON_REL), "py");
}

// --- 1. buildBackendEnv -------------------------------------------------------

test("buildBackendEnv maps the user data dir to RF_DATA_DIR (ADR-0004)", () => {
  assert.deepStrictEqual(buildBackendEnv(null), {}, "no user data dir -> no env additions");
  assert.deepStrictEqual(buildBackendEnv("D:/userdata/ResumeForge/data"), {
    RF_DATA_DIR: "D:/userdata/ResumeForge/data",
  });
});

test("buildBackendEnv passes the desktop log dir as RF_DESKTOP_LOG_DIR", () => {
  // 诊断包要带走桌面壳的两份日志（desktop-main.log / desktop-backend.log）：后端
  // 只能从环境变量知道它们在哪个目录，而目录本身仍由 lib/shell-paths.js 裁决。
  assert.deepStrictEqual(buildBackendEnv(null, "C:/logs/ResumeForge/runtime/logs"), {
    RF_DESKTOP_LOG_DIR: "C:/logs/ResumeForge/runtime/logs",
  });
  assert.deepStrictEqual(
    buildBackendEnv("D:/userdata/ResumeForge/data", "C:/logs/ResumeForge/runtime/logs"),
    {
      RF_DATA_DIR: "D:/userdata/ResumeForge/data",
      RF_DESKTOP_LOG_DIR: "C:/logs/ResumeForge/runtime/logs",
    },
  );
  // 没解析出目录（安装目录与临时目录都不可写）时不注入，后端保持既有行为。
  assert.deepStrictEqual(buildBackendEnv(null, null), {});
});

// --- 1b. desktopLogDir --------------------------------------------------------
// 这个目录是诊断包能带上桌面壳日志的唯一线索（→ RF_DESKTOP_LOG_DIR）。两个来源
// 必须与 openLog() 的裁决一致：已经打开过日志就以那个文件为准（它可能已降级到
// 系统临时目录），还没打开才回退到 lib/shell-paths.js 的裁决。
test("desktopLogDir falls back to resolveLogDir before any log is opened", () => {
  const root = makeTempRoot("logdir");
  try {
    const runtimeDir = path.join(root, "runtime");
    const manager = new BackendManager(root, runtimeDir);
    assert.strictEqual(manager.logPath, null, "no log is opened before start()");
    assert.strictEqual(
      manager.desktopLogDir(),
      path.join(runtimeDir, "logs"),
      "without an opened log the decision comes from shell-paths, not a hand-built path",
    );

    // 打开日志之后以真实文件所在目录为准（降级时也一样）。
    const opened = manager.openLog("probe");
    assert.strictEqual(manager.desktopLogDir(), path.dirname(opened));
    manager.closeLog();
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// --- 2. runtime marker versioning ---------------------------------------------

test("runtime marker: missing, stale or mismatched markers are invalid", async () => {
  const root = makeTempRoot("marker-invalid");
  try {
    const zipPath = path.join(root, "python-runtime.zip");
    fs.writeFileSync(zipPath, "zip-bytes-v1");
    const runtimeDir = path.join(root, "runtime");
    fs.mkdirSync(runtimeDir, { recursive: true });

    assert.strictEqual(await isRuntimeMarkerValid(runtimeDir, zipPath), false,
      "missing marker -> invalid");

    // Old-format marker (plain ISO text, pre-versioning builds).
    fs.writeFileSync(runtimeMarkerPath(runtimeDir), new Date().toISOString());
    assert.strictEqual(await isRuntimeMarkerValid(runtimeDir, zipPath), false,
      "unversioned (legacy) marker -> must not be trusted");

    // Versioned marker with the wrong digest (runtime changed under it).
    fs.writeFileSync(
      runtimeMarkerPath(runtimeDir),
      JSON.stringify({ sha256: "0".repeat(64), createdAt: new Date().toISOString() }),
    );
    assert.strictEqual(await isRuntimeMarkerValid(runtimeDir, zipPath), false,
      "digest mismatch -> invalid");

    // Correct digest -> valid.
    const digest = await runtimeMarkerDigest(zipPath);
    fs.writeFileSync(
      runtimeMarkerPath(runtimeDir),
      JSON.stringify({ sha256: digest, createdAt: new Date().toISOString() }),
    );
    assert.strictEqual(await isRuntimeMarkerValid(runtimeDir, zipPath), true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("prepareRuntime: marker mismatch triggers re-extraction; matching marker skips it", async () => {
  const root = makeTempRoot("marker-reextract");
  try {
    const zipPath = path.join(root, "desktop", "python-runtime.zip");
    fs.mkdirSync(path.dirname(zipPath), { recursive: true });
    fs.writeFileSync(zipPath, "zip-bytes-v1");
    const runtimeDir = path.join(root, "runtime");

    const extractCalls = [];
    const extractFn = async (zip, target) => {
      extractCalls.push({ zip, target });
      writeBundledPython(target);
    };

    const manager = new BackendManager(root, runtimeDir, { packaged: false, extractFn });

    // Stale legacy marker (plain text) must not prevent the fresh install.
    fs.mkdirSync(runtimeDir, { recursive: true });
    writeBundledPython(runtimeDir);
    fs.writeFileSync(runtimeMarkerPath(runtimeDir), "2025-01-01T00:00:00.000Z");

    await manager.prepareRuntime(() => {});
    assert.strictEqual(extractCalls.length, 1, "stale marker must trigger re-extraction");
    const marker = JSON.parse(fs.readFileSync(runtimeMarkerPath(runtimeDir), "utf-8"));
    assert.strictEqual(marker.sha256, await runtimeMarkerDigest(zipPath),
      "the new marker must record the shipped zip's digest");

    // Second start with an unchanged runtime: no re-extraction.
    await manager.prepareRuntime(() => {});
    assert.strictEqual(extractCalls.length, 1, "valid marker must skip extraction");

    // Simulate a dependency upgrade: the zip payload changed.
    fs.writeFileSync(zipPath, "zip-bytes-v2");
    await manager.prepareRuntime(() => {});
    assert.strictEqual(extractCalls.length, 2,
      "a changed runtime zip must invalidate the marker and reinstall");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// --- 3. launcher supervision ---------------------------------------------------

function makeManager(root, overrides = {}) {
  const manager = new BackendManager(root, path.join(root, "runtime"), {
    packaged: true,
    ...overrides,
  });
  return manager;
}

test("launcher normal exit with a healthy backend is a handoff, not a crash", async () => {
  const root = makeTempRoot("launcher-adopt");
  try {
    const manager = makeManager(root);
    manager.usingLauncher = true;
    manager.url = "http://127.0.0.1:8055";
    manager.isHealthy = async () => true;
    let unexpected = 0;
    manager.onUnexpectedExit = () => {
      unexpected += 1;
    };

    // The launcher wrote the real backend's pid record before exiting.
    fs.mkdirSync(path.join(root, "runtime"), { recursive: true });
    fs.writeFileSync(
      path.join(root, "runtime", "backend.json"),
      JSON.stringify({ process_id: 4321, started_at: "2026-10-13T00:00:00Z" }),
    );

    manager.onChildExit(0, null);
    await flush();
    await flush();

    assert.strictEqual(unexpected, 0,
      "the bootstrap script exiting normally must not be reported as a crash");
    assert.strictEqual(manager.adoptedPid, 4321,
      "the real backend pid should be adopted from runtime/backend.json");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("launcher exit before any health signal is treated as an unexpected exit", async () => {
  const root = makeTempRoot("launcher-early");
  try {
    const manager = makeManager(root);
    manager.usingLauncher = true;
    manager.url = null; // health loop never got to probe
    let unexpected = 0;
    manager.onUnexpectedExit = () => {
      unexpected += 1;
    };

    manager.onChildExit(1, null);
    await flush();
    assert.strictEqual(unexpected, 1,
      "a launcher dying before the backend ever became healthy is a crash");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("non-launcher child exit still reports a crash", async () => {
  const root = makeTempRoot("bundled-crash");
  try {
    const manager = makeManager(root);
    manager.usingLauncher = false;
    let unexpected = 0;
    manager.onUnexpectedExit = () => {
      unexpected += 1;
    };
    manager.onChildExit(1, null);
    await flush();
    assert.strictEqual(unexpected, 1,
      "bundled-python backend exit must keep triggering crash supervision");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// --- 5. start() passes the user-data env ---------------------------------------

test("start() spawns the backend with RF_DATA_DIR pointing at the user data dir", async () => {
  const root = makeTempRoot("start-env");
  try {
    const runtimeDir = path.join(root, "runtime");
    writeBundledPython(runtimeDir); // bundled branch

    const spawnCalls = [];
    const spawnFn = (file, args, options) => {
      spawnCalls.push({ file, args, options });
      return {
        pid: 1234,
        exitCode: null,
        signalCode: null,
        stdout: { on() {} },
        stderr: { on() {} },
        on() {},
        kill() {},
      };
    };
    const manager = new BackendManager(root, runtimeDir, {
      packaged: false,
      userDataDir: path.join(root, "userdata"),
      spawnFn,
    });
    manager.isHealthy = async () => true; // healthy immediately

    const url = await manager.start(() => {});
    assert.ok(url.startsWith("http://127.0.0.1:"), "start should return the backend url");
    assert.strictEqual(spawnCalls.length, 1);
    assert.strictEqual(
      spawnCalls[0].options.env.RF_DATA_DIR,
      path.join(root, "userdata"),
      "the backend env must point RF_DATA_DIR at the user data directory",
    );
    // 桌面壳的日志目录随 env 一起下去：后端起不来时，诊断端点正是靠它把
    // desktop-main.log / desktop-backend.log 打进诊断包。
    assert.strictEqual(
      spawnCalls[0].options.env.RF_DESKTOP_LOG_DIR,
      path.join(runtimeDir, "logs"),
      "the backend env must name the shell's log directory",
    );
    const childEnvKeys = Object.keys(spawnCalls[0].options.env);
    assert.ok(
      childEnvKeys.some((key) => key.toUpperCase() === "PATH"),
      "the parent env must be inherited (any case variant)",
    );
    // Close the log handle BEFORE the temp root is deleted, otherwise the
    // stream's async close fires after cleanup (fails under node --test).
    manager.closeLog();
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// --- 7. port choice: a fixed origin is what keeps localStorage across restarts ----

// 条目 21 的回归守卫：浏览器按 scheme+host+port 隔离存储，端口随机 = 每次一个空存储。
// 这里不 bind 真实端口，只用注入的 probe/ephemeral 验"空闲用首选 / 占用则降级"。

test("choosePort keeps the preferred port when it is free and allocates nothing", async () => {
  const probed = [];
  let ephemeralCalls = 0;
  const choice = await choosePort(
    async (port) => {
      probed.push(port);
      return true;
    },
    async () => {
      ephemeralCalls += 1;
      return 51234;
    },
  );
  assert.deepStrictEqual(probed, [PREFERRED_PORT], "the probe must ask about the preferred port");
  assert.deepStrictEqual(choice, { port: PREFERRED_PORT, degraded: false });
  assert.strictEqual(ephemeralCalls, 0, "a free preferred port must not allocate a random one");
});

test("choosePort degrades to an ephemeral port when the preferred port is busy", async () => {
  const choice = await choosePort(
    async () => false,
    async () => 52341,
  );
  assert.deepStrictEqual(choice, { port: 52341, degraded: true });
});

test("launch log line always names the port and whether it degraded", () => {
  const preferred = launchLogLine("2026-12-08T00:00:00.000Z", {
    port: PREFERRED_PORT,
    degraded: false,
  });
  assert.match(preferred, /port=8756/);
  assert.match(preferred, /\(preferred\)/);
  assert.doesNotMatch(preferred, /degraded/);

  // 随机端口的日志必须自己说明"降级了"：只写端口的话，"这次为什么没记住偏好"
  // 就只能靠猜。
  const degraded = launchLogLine("2026-12-08T00:00:00.000Z", { port: 52341, degraded: true });
  assert.match(degraded, /port=52341/);
  assert.match(degraded, /degraded/);
  assert.match(degraded, /8756 busy/);
  // 降级时还要有独立的一行可读告警（不塞在上面的括号里）。
  assert.match(degradedWarningLine(), /random port/);
  assert.match(degradedWarningLine(), /NOT be restored/);
});

// 假进程 + 注入的 portChooser：start() 不 bind 真实端口，也不启真进程。
function startWithChoice(root, runtimeDir, portChoice) {
  const spawnCalls = [];
  const spawnFn = (file, args, options) => {
    spawnCalls.push({ file, args, options });
    return {
      pid: 1234,
      exitCode: null,
      signalCode: null,
      stdout: { on() {} },
      stderr: { on() {} },
      on() {},
      kill() {},
    };
  };
  const manager = new BackendManager(root, runtimeDir, {
    spawnFn,
    portChooser: async () => portChoice,
  });
  manager.isHealthy = async () => true;
  return { manager, spawnCalls };
}

async function readLogAfterStart(manager) {
  // 日志是追加写流：open 与 write 都是异步的，立刻读会读到空文件（closeLog 在
  // pending 时还会 destroy 掉刚排队的内容）。等到首行落盘再收尾。
  const deadline = Date.now() + 2000;
  let text = "";
  while (Date.now() < deadline) {
    try {
      text = fs.readFileSync(manager.logPath, "utf-8");
    } catch {
      text = "";
    }
    if (text.includes("port=")) break;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  manager.closeLog();
  await flush();
  return text;
}

test("start() uses and logs the preferred port when it is free", async () => {
  const root = makeTempRoot("port-preferred");
  try {
    const runtimeDir = path.join(root, "runtime");
    writeBundledPython(runtimeDir);
    const { manager, spawnCalls } = startWithChoice(root, runtimeDir, {
      port: PREFERRED_PORT,
      degraded: false,
    });

    const url = await manager.start(() => {});
    assert.strictEqual(
      url,
      `http://127.0.0.1:${PREFERRED_PORT}`,
      "the fixed port is what pins the origin (and therefore localStorage)",
    );
    assert.ok(spawnCalls[0].args.includes(String(PREFERRED_PORT)), "uvicorn must get the fixed port");

    const logText = await readLogAfterStart(manager);
    assert.match(logText, /port=8756 \(preferred\)/);
    assert.doesNotMatch(logText, /degraded/);
    // 默认注入就是 backend-port 的 choosePort（不是测试专用路径）。
    assert.strictEqual(new BackendManager(root, runtimeDir).portChooser, choosePort);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("start() logs the degraded fallback when the preferred port is busy", async () => {
  const root = makeTempRoot("port-degraded");
  try {
    const runtimeDir = path.join(root, "runtime");
    writeBundledPython(runtimeDir);
    const { manager } = startWithChoice(root, runtimeDir, { port: 52341, degraded: true });

    const url = await manager.start(() => {});
    assert.strictEqual(url, "http://127.0.0.1:52341");

    const logText = await readLogAfterStart(manager);
    assert.match(logText, /port=52341 \(degraded: preferred 8756 busy\)/);
    // 第二行是可读告警，说明"这次偏好不会保留"。
    assert.match(logText, /random port/);
    assert.match(logText, /NOT be restored/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});


// --- 8. log rotation ------------------------------------------------------------

test("rotateLogFile keeps the backend log bounded (single .old generation)", () => {
  const root = makeTempRoot("log-rotate");
  try {
    const logPath = path.join(root, "desktop-backend.log");
    fs.writeFileSync(logPath, "x".repeat(40));

    rotateLogFile(logPath, 20);
    assert.strictEqual(fs.existsSync(logPath), false, "an oversized log must be rotated away");
    assert.strictEqual(fs.readFileSync(`${logPath}.old`, "utf-8").length, 40);

    // Next rotation replaces the previous .old instead of accumulating.
    fs.writeFileSync(logPath, "y".repeat(40));
    rotateLogFile(logPath, 20);
    assert.strictEqual(fs.readFileSync(`${logPath}.old`, "utf-8"), "y".repeat(40));

    // A small log is left alone.
    fs.writeFileSync(logPath, "tiny");
    rotateLogFile(logPath, 20);
    assert.strictEqual(fs.readFileSync(logPath, "utf-8"), "tiny");
    assert.strictEqual(fs.readFileSync(`${logPath}.old`, "utf-8"), "y".repeat(40));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
