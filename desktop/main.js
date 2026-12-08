// SPDX-License-Identifier: Apache-2.0
"use strict";

// ResumeForge desktop shell - main process.
//
// Phase 2 scope: phase 1 window/splash/backend hosting plus tray residency,
// crash supervision with exponential backoff, and bundled-runtime unpacking
// (delegated to BackendManager). No console window ever appears; everything
// lands in the user-profile <runtimeDir>/logs/ (the payload is read-only).
//
// Quit lifecycle (audit PR-05): every exit path (tray exit, window close,
// update install, window-all-closed) funnels through app.quit() ->
// before-quit, which is the ONE place that stops the backend. The stop is
// awaited (with a hard cap) and only then is quit allowed to proceed; the
// update installer is spawned after the stop completes, never before.
//
// Window close is not an exit by itself: lib/close-behavior.js asks
// "minimize to tray / quit" (and can remember the answer), then either hides
// the window or sets quitting before app.quit(). Window chrome (self-drawn
// 32px title bar + WCO buttons) lives in lib/titlebar.js + lib/tray-menu.js.

const { app, BrowserWindow, Menu, Notification, Tray, clipboard, dialog, ipcMain, nativeTheme, screen, session, shell, systemPreferences } = require("electron");
const path = require("path");
const { BackendManager } = require("./backend-manager");
const { createShellLogging, announceDegradedOnReady } = require("./lib/preflight");
const { linuxRuntimeDir, resolveLogDir } = require("./lib/shell-paths");
const { clampToWorkArea, createWindowStateStore, initialBounds } = require("./lib/window-state");
const { createQuitLifecycle } = require("./lib/quit-lifecycle");
// 桌面自绘标题栏 / 托盘 / 关闭行为 / 启动失败出口（§18 §19）：决策都在 lib/ 下，
// 本文件只保留装配与 Electron 事件注册，500 行预算不会被这些分支吃光。
const { createPreferenceStore } = require("./lib/close-behavior");
const { createClosePrompt } = require("./lib/close-dialog");
const { createWindowShell } = require("./lib/window-shell");
const { createTitleBarController, installTitleBarFallbackOnLoad } = require("./lib/titlebar");
const { installWindowBehaviors } = require("./lib/window-behaviors");
const { createStageSender } = require("./lib/splash-events");
const { createSplashClock } = require("./lib/splash-timing");
const { createShellTheme } = require("./lib/shell-theme");

const { registerDesktopShellIpc } = require("./lib/desktop-shell-ipc");
const { createShellDialogs } = require("./lib/shell-dialogs");
const { createShellLocaleRuntime } = require("./lib/shell-locale-runtime");
const { createStartupFailureReporter } = require("./lib/startup-failure");
const { buildInAppUpdater, installerWaitCommand, runManualUpdateCheck, scheduleUpdateCheck, wantsManualUpdateCheck } = require("./updater");

// Lifecycle diagnostics use the controlled runtime log; module imports must not write user profiles.

let mainWindow = null;
let backend = null;
// True once a quit is actually in progress (vs. a mere window close that
// hides to tray). Only before-quit sets it.
let quitting = false;
let restartAttempts = 0;
let restartTimer = null;

const MAX_RESTART_ATTEMPTS = 3;

// 1.5s, 4.5s, 13.5s -- enough to survive a transient port/file hiccup without
// hammering a genuinely broken backend.
const RESTART_BACKOFF_MS = 1500;
// Crash budget (audit PR-05): more than MAX_RESTART_ATTEMPTS unexpected
// exits inside this window give up on restarting and surface the error.
const RESTART_WINDOW_MS = 5 * 60_000;

const restartTimestamps = [];

function projectRoot() {
  // Packaged: the release pipeline assembles resources/payload (backend,
  // frontend/dist, scripts, branding) next to the shell.
  return app.isPackaged
    ? path.join(process.resourcesPath, "payload")
    : path.join(__dirname, "..");
}

function runtimeDir() {
  // Windows: %LOCALAPPDATA%\ResumeForge\runtime（安装版与便携版共用）。
  // macOS: userData 已按 productName 分好目录，再拼一次会让桌面壳与
  // scripts/macos/start.sh 各写一套 pid 记录（退出后端口仍被占）。Linux 同理：
  // userData 是 ~/.config（配置语义），启动器却把日志/pid/venv 放在 $XDG_DATA_HOME/ResumeForge。
  if (process.platform === "linux") return linuxRuntimeDir();
  const base = process.env.LOCALAPPDATA || app.getPath("userData");
  return process.platform === "darwin"
    ? path.join(base, "runtime")
    : path.join(base, "ResumeForge", "runtime");
}

// ADR-0004: the database, attachments, exports and backups must live under
// the user profile, never inside the (possibly read-only) install payload.
// Electron's userData is %APPDATA%/<productName> on Windows.
function userDataDir() {
  return path.join(app.getPath("userData"), "data");
}

// 「打开数据目录」菜单项：打包态是 ADR-0004 的用户目录；dev 形态后端用的是仓库里的
// backend/data（真实数据），指到 userData 只会打开一个不存在的空目录。
function effectiveDataDir() {
  return app.isPackaged ? userDataDir() : path.join(projectRoot(), "backend", "data");
}

// 诊断日志只写用户目录（安装 payload 只读，写它只会 ENOENT/EPERM，见 P0）。
const shellLogging = createShellLogging({
  resolveRuntimeDir: runtimeDir,
  degradedHint: () => (backend && backend.logHint ? backend.logHint() : null),
});
const logLine = shellLogging.log;

const shellTheme = createShellTheme({ app, nativeTheme, dirname: __dirname, logLine });

// 壳层语言（应用内语言）：渲染进程挂载后推送，之前用系统语言兜底。切换后由 runtime
// 重建托盘菜单 / tooltip 与窗口标题兜底（逻辑与用例都在 lib/shell-locale-runtime.js）。
const shellLocaleRuntime = createShellLocaleRuntime({
  getWindow: () => mainWindow,
  getTrayManager: () => trayManager,
  logLine,
});

// 壳层当前语言（应用内语言）。更新器的原生对话框也走它（9.3）：updater.js 只能被注入。
const getShellLocale = () => shellLocaleRuntime.getLocale();

// 原生对话框的文案装配（数据迁移确认 / 迁移不一致恢复 / 崩溃预算耗尽）。
// 文案表在 lib/shell-locale.js；这里只注入 dialog 与"当前语言"。
const shellDialogs = createShellDialogs({
  dialog,
  getLocale: () => shellLocaleRuntime.getLocale(),
});

// Resolves to { userDataDir, aborted }: null userDataDir keeps the legacy
// (payload) location for this launch (declined / failed migration); aborted
// means the shell must quit instead of starting the backend (RR-06).
async function resolveUserDataDir() {
  const { maybeMigrateUserData, clearMarker } = require("./lib/data-migration");
  const result = await maybeMigrateUserData({
    oldDataDir: path.join(projectRoot(), "backend", "data"),
    newDataDir: userDataDir(),
    showConfirm: shellDialogs.confirmDataMigration,
    showError: (title, message) => dialog.showErrorBox(title, message),
    getLocale: () => shellLocaleRuntime.getLocale(),
    log: logLine,
  });
  if (result.outcome === "inconsistent") {
    logLine("data dir inconsistent: marker without database; asking the user");
    const startFresh = await shellDialogs.confirmFreshStart(result.message);
    if (!startFresh) return { userDataDir: null, aborted: true };
    clearMarker(userDataDir());
    logLine("data dir inconsistent: user chose to start with a fresh database");
    return { userDataDir: userDataDir(), aborted: false };
  }
  return { userDataDir: result.userDataDir, aborted: false };
}

/** 启动页阶段事件（判断与实现见 lib/splash-events.js）。 */
const sendStage = createStageSender({ getWindow: () => mainWindow });

/** 窗口尺寸 / 位置 / 缩放的读写（纯函数在 lib/window-state.js，有离线用例）。 */
const windowState = createWindowStateStore({ app, getWindow: () => mainWindow });
/** 启动页最短可见 1.0s（用户 2026-11-19 拍板，逻辑与用例在 lib/splash-timing.js）。 */
const splashClock = createSplashClock();

// 窗口壳（§18 §19 + Q11）：托盘 / 关闭卡片 / 标题栏覆盖层全部在 lib/ 下，决策可离线断言。
const titleBar = createTitleBarController({ getWindow: () => mainWindow, logLine, Menu });
// Q11：关闭提示改成**自绘无边框窗口**（原生 MessageBox 的外观没有任何可调参数）。
// 决策逻辑仍在 lib/close-behavior.js：这里只把"怎么弹"注入进去。
const promptClose = createClosePrompt({
  BrowserWindow, ipcMain,
  getWindow: () => mainWindow,
  dirname: __dirname,
  getShellLocale: () => shellLocaleRuntime.getLocale(),
  logLine,
});
let desktopShellIpc = null;
const { closeBehavior, trayManager } = createWindowShell({
  app, Tray, Notification, BrowserWindow, ipcMain, screen, dirname: __dirname,
  clipboard, promptClose,
  getWindow: () => mainWindow,
  isQuitting: () => quitting,
  setQuitting: (value) => { quitting = value; },
  store: createPreferenceStore({ app }),
  getMenu: () => desktopShellIpc,
  getLocale: () => shellLocaleRuntime.getLocale(),
  logLine,
});

function createWindow() {
  const remembered = windowState.read();
  const workAreaSize = screen.getPrimaryDisplay().workAreaSize;
  const primaryWorkArea = screen.getPrimaryDisplay().workArea;
  // 有记忆就夹回可见区（拔掉副屏会落到屏幕外），没有就按工作区比例算（方案 §2.3.1）。
  const targetBounds =
    clampToWorkArea(remembered, screen.getAllDisplays()) ??
    initialBounds({
      x: primaryWorkArea.x,
      y: primaryWorkArea.y,
      width: workAreaSize.width,
      height: workAreaSize.height,
    });

  mainWindow = new BrowserWindow({
    ...targetBounds,
    // 1120：比 D 档下沿（1092）高，窗口再小也不会掉进 E 档；同时 1366×768 的笔记本
    // 仍能拖动窗口（minWidth 不是"支持下限"，方案附录 D4）。
    minWidth: 1120,
    minHeight: 700,
    show: false,
    autoHideMenuBar: true,
    // §19：系统画三颗按钮（titleBarOverlay），自绘 32px 标题栏由 React 渲染。
    ...titleBar.windowOptions(),
    backgroundColor: "#f5f7fa",
    icon: shellTheme.windowIconPath(),
    // 静态兜底标题：页面加载前任务栏/Alt-Tab 显示它。运行时双语由渲染层
    // RouteAccessibility 接管（document.title 随页面与语言变化），主进程不重复实现。
    title: "ResumeForge",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      additionalArguments: updateDeps.inApp ? ["--rf-in-app-update"] : [],
      contextIsolation: true,
      nodeIntegration: false,
      plugins: true, // 精确预览：内置 PDFium 渲染 blob PDF；默认 false 会让预览区空白
      backgroundThrottling: false, // CR-23：隐藏窗口的定时器默认被压到 1 分钟会让轮询失聪；本机单用户应用可接受
    },
  });
  mainWindow.setMenuBarVisibility(false);
  // 媒体权限（麦克风/摄像头）：策略在 lib/media-permissions.js，这里只装配。
  const mediaPermissions = require("./lib/media-permissions");
  mediaPermissions.installMediaPermissionHandler(session.defaultSession); // 语音输入要麦克风
  // macOS：首窗加载前问一次系统麦克风权限（I-08），失败只记日志，不拦启动。
  void mediaPermissions.requestMacMicrophoneAccess({ systemPreferences, log: logLine });
  if (remembered && remembered.maximized) mainWindow.maximize();

  // 尺寸/位置：400ms 防抖后落盘（拖动时每一帧都写盘没有意义）。
  let saveTimer = null;
  const scheduleSave = () => {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(windowState.save, 400);
  };
  mainWindow.on("resize", scheduleSave);
  mainWindow.on("move", scheduleSave);

  // 缩放：`Ctrl+±` 由 Chromium 处理，这里只负责"记住"。写盘同样节流，且落盘时再夹一次
  // [0.8, 1.5]（`buildStatePayload`），超出范围说明用户已把自己放进未验收的档位。
  let zoomTimer = null;
  mainWindow.webContents.on("zoom-changed", () => {
    if (zoomTimer) clearTimeout(zoomTimer);
    zoomTimer = setTimeout(windowState.save, 500);
  });
  // 缩放系数必须在**导航完成之后**设置：对 about:blank 设置会被 loadURL 重置。
  const rememberedZoom = remembered?.zoomFactor;
  if (typeof rememberedZoom === "number" && rememberedZoom !== 1) {
    mainWindow.webContents.on("did-finish-load", () => {
      mainWindow.webContents.setZoomFactor(rememberedZoom);
    });
  }

  // splash 首帧只能看系统主题（渲染进程还没上报），明暗两套 SVG 结构一致只是配色。
  mainWindow.loadFile(path.join(__dirname, "splash.html"), {
    query: { theme: shellTheme.splashTheme() },
  });
  // 计时基准：窗口真的可见那一刻（splash 动画也正是在这之后才被用户看到）。
  mainWindow.once("ready-to-show", () => { splashClock.markShown(); mainWindow.show(); });

  // × 的关闭行为（§18）：quitting 时放行默认关闭（before-quit 的退出流程）；
  // 其余情况由 lib/close-behavior.js 决定——弹「最小化到托盘 / 退出应用」并支持
  // 记住选择。只有真实退出才写窗口状态：隐藏到托盘时窗口还在，值可能是最大化前的。
  mainWindow.on("close", (event) => {
    if (closeBehavior.handleClose(event)) windowState.save();
  });
  // 自绘标题栏（§19）：最大化/还原/全屏变化时通知渲染层（菜单文案切换、全屏隐藏标题栏）。
  for (const eventName of ["maximize", "unmaximize", "enter-full-screen", "leave-full-screen"]) {
    mainWindow.on(eventName, () => titleBar.sendWindowState());
  }
}

function handleUnexpectedExit(info) {
  if (quitting) return;
  // Rolling crash budget: count unexpected exits inside the window.
  const now = Date.now();
  while (restartTimestamps.length && now - restartTimestamps[0] >= RESTART_WINDOW_MS) {
    restartTimestamps.shift();
  }
  restartTimestamps.push(now);
  if (restartTimestamps.length > MAX_RESTART_ATTEMPTS) {
    logLine(
      `backend crash budget exhausted (${restartTimestamps.length} exits in ` +
        `${RESTART_WINDOW_MS / 60000} min), giving up`,
    );
    shellDialogs.reportCrashBudgetExhausted({
      count: restartTimestamps.length,
      minutes: RESTART_WINDOW_MS / 60000,
      logHint: shellLogging.hint(),
    });
    return;
  }

  restartAttempts += 1;
  logLine(`backend exited unexpectedly code=${info.code} attempt=${restartAttempts}`);
  sendStage("backend-restarting", String(restartAttempts));
  const delay = RESTART_BACKOFF_MS * Math.pow(3, restartAttempts - 1);
  restartTimer = setTimeout(() => {
    if (quitting) return;
    startBackend()
      .then(() => {
        restartAttempts = 0;
      })
      .catch((err) => {
        logLine(`restart failed: ${err}`);
        handleUnexpectedExit({ code: "restart-failed" });
      });
  }, delay);
}

async function startBackend() {
  const url = await backend.start((stage) => sendStage(stage));
  // 切界面前补足启动页最短可见时长：服务就绪得再快，也不能把开场动画切成闪一下。
  await splashClock.hold();
  // P1-1 方案 3（主进程兜底）：加载完成后确认 React 真的渲染出了 32px 标题栏；缺了就补
  // 一条 body padding 并写 warning（决策与常量在 lib/titlebar.js）。必须挂在 loadURL
  // **之前**，否则事件可能已经过去了。
  installTitleBarFallbackOnLoad({ webContents: mainWindow.webContents, logLine });
  installWindowBehaviors({ webContents: mainWindow.webContents, backendUrl: url, shell, logLine });
  await mainWindow.loadURL(url);
  return url;
}

async function startBackendAndSwap() {
  // ADR-0004: packaged installs keep user data under the profile; dev runs
  // keep the repo-local backend/data behavior unchanged. The migration runs
  // BEFORE the backend spawns (a declined or failed migration yields null ->
  // the backend falls back to the legacy location, everything as before).
  const resolved = app.isPackaged ? await resolveUserDataDir() : { userDataDir: null };
  if (resolved.aborted) {
    // The user chose to fix the data directory first: never start a backend
    // that would create an empty database next to missing data (RR-06).
    logLine("startup aborted: data directory needs recovery");
    app.quit();
    return;
  }
  const effectiveUserDataDir = resolved.userDataDir;
  backend = new BackendManager(projectRoot(), runtimeDir(), {
    packaged: app.isPackaged,
    userDataDir: effectiveUserDataDir,
  });
  backend.onUnexpectedExit = handleUnexpectedExit;
  try {
    await startBackend();
    restartAttempts = 0;
  } catch (err) {
    logLine(`backend start failed: ${err}`);
    // 双保险：启动图先显示原因（用户至少看得见"哪一步坏了"），再把错误抛给
    // whenReady 的 catch 去弹可操作的对话框。**绝不能在这里吞掉**——只 logLine +
    // sendStage 的话外层永远收不到，用户就停在启动图的红框上，而关窗只是
    // hide() 到托盘（createWindow 的 close handler），应用既起不来也退不掉。
    sendStage("error", String(err && err.message ? err.message : err));
    throw err;
  }
}

// 启动失败时给用户的那条"打开日志目录"。日志目录的裁决只有一个出处
// （lib/shell-paths.js::resolveLogDir），这里只是把 runtimeDir 递进去，绝不另拼
// 一套路径；不可写时返回 null，由对话框如实说明"本次没写下日志"。
function startupLogDir() {
  return resolveLogDir({ runtimeDir: runtimeDir() }).dir;
}

// 启动失败的可操作出口：失败链的失败路径（对话框弹不出来 / openPath 报错）都在
// lib/startup-failure.js 里，那里不 require("electron")，离线用例可直接注入假 dialog。
const reportStartupFailure = createStartupFailureReporter({
  dialog,
  shell,
  logLine,
  sendStage,
  getLogDir: startupLogDir,
  getLocale: () => shellLocaleRuntime.getLocale(),
  setQuitting: (value) => {
    quitting = value;
  },
  app,
});

// Quit lifecycle (audit PR-05) now lives in ./lib/quit-lifecycle: the update
// install entry (requestInstallAndQuit), the backend stop (stopBackendSafely),
// the detached installer spawn and the whole before-quit body. Only the
// registration point below stays here, plus the `quitting` flag -- the window
// close handler (createWindow) and handleUnexpectedExit read that flag directly,
// and the lifecycle flips it through setQuitting, so the timing of the write
// (after preventDefault, before the stop starts) is unchanged.
//
// app/dialog are injected because the module must not require("electron"); the
// timer functions and a lazy child_process accessor are handed down so the VM
// lifecycle probes still see the shell's own timer venue and stubbed spawn.
const quitLifecycle = createQuitLifecycle({
  app,
  dialog,
  logLine,
  getBackend: () => backend,
  getWindow: () => mainWindow,
  getRestartTimer: () => restartTimer,
  getLocale: () => shellLocaleRuntime.getLocale(),
  setQuitting: (value) => {
    quitting = value;
  },
  installerWaitCommand,
  requireChildProcess: () => require("child_process"),
  setTimeout,
  clearTimeout,
});

const updateDeps = { installAndQuit: quitLifecycle.requestInstallAndQuit, getLocale: getShellLocale, getLogDir: startupLogDir };
if (app.isPackaged && process.platform === "win32") updateDeps.inApp = buildInAppUpdater(() => mainWindow, updateDeps, logLine);

// Single instance: a second launch focuses the existing window instead of
// spawning a competing backend on another port.
if (!app.requestSingleInstanceLock()) {
  logLine("single-instance lock denied; another ResumeForge instance owns the shell");
  app.quit();
} else {
  app.on("second-instance", (_event, argv) => {
    if (mainWindow) {
      mainWindow.show();
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
    // 应用已经在运行时双击更新入口：不启动第二个实例，直接走一次手动检查。
    if (wantsManualUpdateCheck(argv)) runManualUpdateCheck(mainWindow, logLine, updateDeps);
  });

  app.whenReady().then(async () => {
    try {
      // 先体检再启动：安装目录只读是正常形态，降级只提示，绝不阻断启动。
      // 应用内语言还没到：先用系统语言兜底（app.getLocale 在 Windows 上要等 ready 之后）。
      shellLocaleRuntime.initializeFromApp(app);
      logLine(`shell locale fallback: ${shellLocaleRuntime.getLocale()}`);
      const preflightInfo = shellLogging.preflight();
      logLine("whenReady reached");
      createWindow();
      trayManager.create();
      announceDegradedOnReady({
        window: mainWindow,
        dialog,
        shell,
        info: preflightInfo,
        getLocale: () => shellLocaleRuntime.getLocale(),
      });
      await startBackendAndSwap();
      scheduleUpdateCheck(mainWindow, logLine, updateDeps);
      if (wantsManualUpdateCheck()) runManualUpdateCheck(mainWindow, logLine, updateDeps);
    } catch (err) {
      // 一条可操作的出口：打开日志目录 / 退出（见 reportStartupFailure）。
      // 这里不再用 showErrorBox —— 它没有按钮，用户只能看着启动图。
      reportStartupFailure(err);
    }
  });

  // The single place that stops the backend (audit PR-05). The body lives in
  // ./lib/quit-lifecycle; the registration stays here so the ordering against
  // window-all-closed and the ipcMain quit bridge is visible in one file.
  app.on("before-quit", quitLifecycle.handleBeforeQuit);

  app.on("window-all-closed", () => {
    // With tray residency this only fires from an explicit destroy; treat
    // it as a quit request (before-quit stops the backend).
    app.quit();
  });
}
ipcMain.handle("splash:get-version", () => app.getVersion());
// R1：Chromium 打印。A08：把主窗口的取值函数交给打印桥——它只接受来自这个窗口顶层
// frame 的请求（iframe / webview / 被注入的页面一律拒绝），这里传 getter 而不是当前
// 实例，因为本行在 createWindow() 之前执行。
require("./print").registerPrintHandler({ getMainWindow: () => mainWindow });

// 桌面前端的「退出」按钮（preload 暴露的 window.splash.quitApp()）：只发
// app.quit()，让 before-quit 这个唯一停止点完成"停后端 → 必要时 spawn 安装器"
// 的既有顺序——绝不从这里另开退出路径。
ipcMain.on("app:quit-request", () => app.quit());

// 自绘标题栏的 IPC（§19）：动作表在 lib/desktop-menu.js，注册与发送方校验在
// lib/desktop-shell-ipc.js，动作只认固定 id；「关闭窗口」走 mainWindow.close()（触发
// 第 18 条 close handler），绝不 destroy()。返回值是 `{ menu, channels }` 返回壳：
// 托盘用的是 `desktopShellIpc.menu.run`。
desktopShellIpc = registerDesktopShellIpc({
  ipcMain,
  app,
  getWindow: () => mainWindow,
  shell, screen,
  getDataDir: effectiveDataDir,
  getLogDir: startupLogDir,
  runUpdateCheck: () => runManualUpdateCheck(mainWindow, logLine, updateDeps),
  updateSession: updateDeps.inApp,
  getBackendUrl: () => backend?.url,
  titleBar,
  getShellLocale: () => shellLocaleRuntime.getLocale(),
  // 语言切换后的重建入口：托盘菜单 + tooltip + 窗口标题兜底（见 lib/shell-locale-runtime.js）。
  onShellLocaleChanged: (locale) => shellLocaleRuntime.apply(locale),
  // 主题（WF-20）：渲染进程上报的生效主题 → 托盘图标；开关由设置卡推过来（同一个对象）。
  getShellTheme: () => shellTheme,
  logLine,
});

// Test hooks for the VM-based lifecycle probes (desktop/scripts/test-lifecycle.js).
// The packaged app runs main.js as its entry and never imports it as a module, so this is inert.
// `trayManager` 给用例读 `getMenuModel() / choose(id)`（与用户点托盘菜单同一条路径）。
module.exports = { requestInstallAndQuit: quitLifecycle.requestInstallAndQuit, trayManager };
