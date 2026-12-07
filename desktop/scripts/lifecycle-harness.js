// SPDX-License-Identifier: Apache-2.0
"use strict";

// Shared VM harness for desktop/main.js lifecycle probes.
//
// Named without the ``test-`` prefix on purpose: ``node --test "scripts/test-*.js"``
// must not pick this file up as a suite of its own. main.js is loaded inside a
// Node VM with stubbed electron / BackendManager / updater modules -- no real
// process, window, tray or network is involved. The stubs capture calls so the
// tests can assert the *ordering* between backend.stop(), app.quit() and the
// update-installer spawn.

const fs = require("fs");
const os = require("os");
const path = require("path");
const assert = require("assert");
const vm = require("vm");
const { EventEmitter } = require("node:events");

const REPO_DESKTOP = path.join(__dirname, "..");
const { createNotificationStub, installNotificationAppStubs, installNotificationWindowBehavior } = require("./notification-harness");

// A deferred promise the tests resolve manually to control when "the backend
// finished stopping" happens.
function makeDeferred() {
  let resolve;
  const promise = new Promise((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function flush() {
  // Let the VM's async whenReady handler and promise chains settle.
  return new Promise((resolve) => setImmediate(() => setImmediate(resolve)));
}

function loadMain(options = {}) {
  // 壳层语言兜底来自 app.getLocale()（Windows 上 ready 之后才可靠）。默认钉成中文：
  // 既有用例断言的托盘/对话框文案就是中文，不能让用例结果随开发机系统语言变化。
  const appLocale = options.appLocale ?? "zh-CN";
  const events = {
    quitCalls: [],
    stopCalls: [],
    order: [],
    preventCalls: [],
    errorBoxes: [],
    // showMessageBoxSync 的每次调用（启动失败的可操作对话框就是这个出口）。
    messageBoxes: [],
    openPathCalls: [],
    stages: [],
    spawnCalls: [],
    installerChildren: [],
    timers: [],
    // 自绘标题栏 / 关闭行为（§18 §19）的观测点。
    sent: [],
    messageBoxPrompts: [],
    // Q11：自绘关闭卡片被弹出了几次（取代 messageBoxPrompts，作为弹没弹的观测面）。
    closeDialogPrompts: [],
    ipcHandlers: {},
    // app.on 注册的**全部**处理器（按事件名分组）：只记 before-quit 会让 will-quit 兜底消失。
    handlers: {},
    themeCalls: [],
    // 壳层语言（T5）：托盘 tooltip、窗口标题、关闭卡片的 loadURL（含 ?locale=）。
    trayToolTips: [],
    windowTitles: [],
    loadedURLs: [],
    // 媒体权限处理器（语音输入要麦克风）：main.js 在 createWindow 里装它。
    permissionHandler: null,
    aumidCalls: [], badgeCalls: [], notifications: [],
  };

  const mainTmp = fs.mkdtempSync(path.join(os.tmpdir(), "rf-main-vm-"));
  // 桌面壳的日志目录来自 LOCALAPPDATA（见 main.js::runtimeDir）。把它指到本次
  // 用例的临时目录，加载 main.js 时就不会往真实用户 profile 里写 desktop-main.log
  // （C-10：桌面测试不许污染用户目录）。用例结束时由 cleanup() 复原并删目录。
  const realLocalAppData = process.env.LOCALAPPDATA;
  process.env.LOCALAPPDATA = mainTmp;
  const restoreEnv = () => {
    if (realLocalAppData === undefined) delete process.env.LOCALAPPDATA;
    else process.env.LOCALAPPDATA = realLocalAppData;
  };

  const appStub = {
    isPackaged: false,
    quit() {
      events.quitCalls.push("quit");
      events.order.push("quit");
    },
    requestSingleInstanceLock() {
      return true;
    },
    whenReady() {
      return Promise.resolve();
    },
    on(name, handler) {
      (events.handlers[name] = events.handlers[name] || []).push(handler);
      if (name === "before-quit") events.beforeQuitHandler = handler;
    },
    getPath(name) {
      return mainTmp;
    },
    getVersion() {
      return "0.18.0";
    },
    getLocale() {
      return appLocale;
    },
  };
  // CR-24：AUMID / 角标两个方法（没有它们时通知通道会跳过，老版本 Electron 同样）。
  installNotificationAppStubs(appStub, events);

  const browserWindowInstances = [];
  class BrowserWindowStub {
    constructor(options) {
      // Q11：自绘关闭卡片是**无边框子窗口**（frame:false + parent）。用例不真的跑
      // 那个 HTML，而是在 loadURL 之后按 state 里预设的选择替用户点一下。
      this.options = options ?? {};
      // 关闭卡片：无边框 + 带父窗口的模态子窗。托盘右键菜单也是 frame:false，
      // 但它没有 parent（且是透明置顶窗），所以这里必须一起判 parent。
      this.isCloseDialog = this.options.frame === false && Boolean(this.options.parent);
      if (this.isCloseDialog) events.closeDialogPrompts.push({ parent: this.options.parent });
      this.webContents = {
        send: (channel, payload) => {
          events.sent.push({ channel, payload });
          // 启动图阶段沿用旧观测面（既有用例只看 splash:stage 的 payload）。
          if (channel === "splash:stage") events.stages.push(payload);
          // 标题栏窗口状态推送（§19）：渲染层靠它切换"最大化/还原"与全屏隐藏。
          if (channel === "desktop:window-state") this.windowState = payload;
        },
        // 2026-10-23：main.js 现在会读缩放系数（Ctrl+± 持久化）并监听 zoom-changed，
        // 桩必须覆盖这两个方法，否则 createWindow 直接抛，整条生命周期链都测不到。
        on: (name, handler) => {
          this.webContentsHandlers = this.webContentsHandlers ?? {};
          this.webContentsHandlers[name] = handler;
        },
        getZoomFactor: () => 1,
        setZoomFactor: () => undefined,
        // 编辑菜单（§19）改走这些方法；记录调用即可，不需要真编辑器。
        undo: () => events.sent.push({ channel: "webContents.undo" }),
        redo: () => events.sent.push({ channel: "webContents.redo" }),
        cut: () => events.sent.push({ channel: "webContents.cut" }),
        copy: () => events.sent.push({ channel: "webContents.copy" }),
        paste: () => events.sent.push({ channel: "webContents.paste" }),
        selectAll: () => events.sent.push({ channel: "webContents.selectAll" }),
      };
      this.destroyed = false;
      this.maximized = false;
      this.fullScreen = false;
      // 关闭流程的观测：Electron 的 win.close() 会触发 close handler；用例据此断言
      // 菜单「关闭窗口」走的是第 18 条的 handler，而不是 destroy()。
      this.closeCalls = 0;
      this.destroyCalls = 0;
      // 记录注册过的窗口事件（close / ready-to-show）：用例要断言"启动失败后
      // 关窗不会被 preventDefault 拦成隐藏到托盘"。
      this.handlers = {};
      browserWindowInstances.push(this);
    }
    setMenuBarVisibility() {}
    loadFile() {
      return Promise.resolve();
    }
    loadURL(url) {
      this.loadedURL = url;
      events.loadedURLs.push(url);
      if (this.isCloseDialog && typeof events.closeDialogResolve === "function") {
        // 模拟"用户在卡片上点了按钮"：把结果从 IPC 送回主进程（与真实链路同一条通道）。
        const payload = {
          action: state.closeDialogResponse === 1 ? "quit" : "hide",
          remember: Boolean(state.closeDialogCheckbox),
        };
        setImmediate(() => events.closeDialogResolve({ sender: this.webContents }, payload));
      }
      return Promise.resolve();
    }
    removeListener() {}
    once(name, handler) {
      this.handlers[name] = handler;
    }
    on(name, handler) {
      this.handlers[name] = handler;
    }
    isDestroyed() {
      return this.destroyed;
    }
    isMaximized() {
      return this.maximized;
    }
    maximize() {
      this.maximized = true;
      this.handlers.maximize?.();
    }
    unmaximize() {
      this.maximized = false;
      this.handlers.unmaximize?.();
    }
    minimize() {
      this.minimizedCalls = (this.minimizedCalls ?? 0) + 1;
    }
    isFullScreen() {
      return this.fullScreen;
    }
    setFullScreen(value) {
      this.fullScreen = Boolean(value);
      this.handlers[value ? "enter-full-screen" : "leave-full-screen"]?.();
    }
    setTitleBarOverlay(options) {
      this.overlay = options;
      events.themeCalls.push(options);
    }
    setTitle(title) {
      this.title = title;
      events.windowTitles.push(title);
    }
    close() {
      this.closeCalls += 1;
      const event = {
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
      };
      this.handlers.close?.(event);
      if (!event.defaultPrevented) this.destroyed = true;
    }
    destroy() {
      this.destroyCalls += 1;
      this.destroyed = true;
    }
    getBounds() {
      return { x: 0, y: 0, width: 1440, height: 900 };
    }
    getNormalBounds() {
      return this.getBounds();
    }
  }
  // CR-24：show/hide/focus/isVisible/isFocused/isMinimized/restore 的真实语义。
  installNotificationWindowBehavior(BrowserWindowStub);

  // 托盘：右键菜单自绘后没有原生模板可读，菜单内容改由 trayManager.getMenuModel() 观测。
  class TrayStub {
    setToolTip(tooltip) {
      this.toolTip = tooltip;
      events.trayToolTips.push(tooltip);
    }
    on(name, handler) {
      events.trayHandlers = this.handlers = Object.assign(this.handlers || {}, { [name]: handler });
    }
    getBounds() { return { x: 1880, y: 1020, width: 24, height: 24 }; }
    destroy() { events.trayDestroyed = true; }
  }
  // 自绘菜单不再用原生 Menu：误用 buildFromTemplate 直接抛，别静默回到旧实现。
  // Q18：主进程会调用 `Menu.setApplicationMenu(null)`；保留 buildFromTemplate 的旧桩，
  // 同时补上置空入口，否则真实 main.js 启动路径会在这里因缺方法分叉。
  const MenuStub = {
    buildFromTemplate: () => {
      throw new Error("native tray menu is gone");
    },
    setApplicationMenu: () => {},
  };

  // 「启动失败」的用例把 state.startBackend 设成一个抛错的函数，start() 就失败——
  // 这是唯一不需要真的起后端就能走到 whenReady catch 的办法。
  //
  // 另外三个开关专供边界用例：对话框被系统策略挡掉（抛异常）、系统缺少
  // showMessageBoxSync（连方法都没有）、以及 shell.openPath 用"返回错误字符串"或
  // "reject" 报告打不开目录——这些都必须只影响"日志有没有被打开"，不能影响"退出"。
  const state = {
    stopBackend: () => Promise.resolve({ ok: true, reason: "" }),
    startBackend: () => Promise.resolve("http://127.0.0.1:8010"),
    messageBoxThrows: false,
    openPathError: "",
    openPathRejects: null,
    // 关闭对话框（async showMessageBox）：response / checkbox / 二次确认的响应。
    closeDialogResponse: 0,
    closeDialogCheckbox: false,
    rememberQuitResponse: 1,
    messageBoxRejects: false,
    notificationSupported: true,
  };
  const NotificationStub = createNotificationStub({ events, state });

  const dialogStub = {
    showErrorBox: (title, message) => {
      events.errorBoxes.push(message);
    },
    // 启动失败的可操作对话框：记录选项并返回用例预设的按钮序号（默认「退出」）。
    showMessageBoxSync(options) {
      events.messageBoxes.push(options);
      if (state.messageBoxThrows) throw new Error("dialog blocked by system policy");
      return state.messageBoxResponse ?? 1;
    },
    // 关闭行为（§18）的异步模态框：第一个参数是父窗口（必须带，见 §18.5 风险）。
    // Q11 起关闭卡片是自绘窗口（lib/close-dialog.js），主进程不再走 showMessageBox；
    // 这个桩只为"仍可能调用它的旧路径"保留，用例改用 state.closeDialogResponse 驱动。
    showMessageBox(...args) {
      const parent = args.length > 1 ? args[0] : null;
      const options = args.length > 1 ? args[1] : args[0];
      events.messageBoxPrompts.push({ parent, options });
      if (state.messageBoxRejects) return Promise.reject(new Error("dialog rejected"));
      return Promise.resolve({
        response: state.closeDialogResponse,
        checkboxChecked: Boolean(state.closeDialogCheckbox),
      });
    },
  };

  const shellStub = {
    openPath(target) {
      events.openPathCalls.push(target);
      if (state.openPathRejects) return Promise.reject(new Error(state.openPathRejects));
      return Promise.resolve(state.openPathError || "");
    },
  };

  // 会话层：main.js 在 createWindow 里装媒体权限处理器（语音输入要麦克风）。桩必须
  // 提供 defaultSession.setPermissionRequestHandler，否则装配会在这一步抛错，
  // 窗口与托盘都建不出来——所有依赖 waitForShellReady 的用例会一起红。
  const sessionStub = {
    permissionHandler: null,
    setPermissionRequestHandler(handler) {
      sessionStub.permissionHandler = handler;
      events.permissionHandler = handler;
    },
  };
  sessionStub.defaultSession = sessionStub;

  const ipcMainStub = {
    // 自绘标题栏（§19）的 invoke 通道：用例直接调用捕获到的 handler 断言行为。
    handle(name, handler) {
      events.ipcHandlers[name] = handler;
    },
    // main.js registers app:quit-request (the preload quitApp bridge) and the
    // title bar theme channel; capture both so tests can drive them.
    on(name, handler) {
      if (name === "app:quit-request") events.quitRequestHandler = handler;
      if (name === "desktop:set-theme") events.setThemeHandler = handler;
      // T5：应用内语言推送（渲染层 React 挂载后 send 上来）。
      if (name === "desktop:set-locale") events.setLocaleHandler = handler;
      // Q11：自绘关闭卡片的回执通道（渲染层点完按钮后 send 上来）。
      if (name === "close-dialog:resolve") events.closeDialogResolve = handler;
    },
  };

  const backendInstances = [];
  class BackendManagerStub {
    constructor() {
      backendInstances.push(this);
      this.onUnexpectedExit = null;
      this.url = "http://127.0.0.1:8010";
    }
    start() {
      return state.startBackend();
    }
    stop() {
      events.stopCalls.push("stop");
      events.order.push("stop-start");
      return state.stopBackend().then((outcome) => {
        events.order.push("stop-complete");
        return outcome === undefined ? { ok: true, reason: "" } : outcome;
      });
    }
  }

  const updaterStub = {
    scheduleUpdateCheck() {},
    // R11: the install-root --check-update entry. The harness only needs the
    // surface main.js calls; the real behaviour lives in test-manual-update-entry.js.
    wantsManualUpdateCheck() {
      return false;
    },
    runManualUpdateCheck() {},
    // Deterministic stand-in for the real installerWaitCommand(): the real one
    // is a pure function unit-tested against the module in
    // test-installer-command.js; here we only need main.js's spawn wiring to be
    // observable. The contract since item 17: `file` is the installer itself
    // (no console helper), `args` are the two NSIS switches.
    installerWaitCommand(installerPath) {
      return { file: installerPath, args: ["/S", "--force-run"] };
    },
  };

  const childProcessStub = {
    spawn(file, args, options) {
      events.spawnCalls.push({ file, args, options });
      events.order.push("installer-spawn");
      const child = new EventEmitter();
      child.unref = () => {};
      events.installerChildren.push(child);
      return child;
    },
  };

  const sandbox = {
    console,
    process,
    Buffer,
    Promise,
    Date,
    JSON,
    Object,
    Array,
    String,
    Number,
    Error,
    Math,
    setTimeout(fn, ms) {
      // Captured fake timer: crash-restart backoffs must never actually fire
      // during the test; tests may invoke the recorded callback manually.
      const handle = { _fn: fn, _ms: ms, unref() {} };
      events.timers.push(handle);
      return handle;
    },
    clearTimeout() {},
    setImmediate,
    require(spec) {
      if (spec === "electron") {
        return {
          app: appStub,
          BrowserWindow: BrowserWindowStub,
          Notification: NotificationStub,
          Tray: TrayStub,
          Menu: MenuStub,
          dialog: dialogStub,
          ipcMain: ipcMainStub,
          // WF-20：壳主题要读 shouldUseDarkColors（桩给浅色，且可订阅）。
          nativeTheme: { shouldUseDarkColors: false, on() {}, off() {}, removeListener() {} },
          session: sessionStub,
          // 屏幕信息：默认尺寸按工作区算（方案 §2.3.1），桩给一块 1920x1040 的主屏。
          screen: {
            getPrimaryDisplay: () => ({
              workArea: { x: 0, y: 0, width: 1920, height: 1040 },
              workAreaSize: { width: 1920, height: 1040 },
            }),
            getDisplayMatching: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }),
            getAllDisplays: () => [{ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }],
          },
          shell: shellStub,
        };
      }
      if (spec === "./backend-manager") {
        return { BackendManager: BackendManagerStub };
      }
      if (spec === "./print") {
        // R1：打印通道与生命周期无关，只保证主进程能加载。
        return { registerPrintHandler() {} };
      }
      if (spec === "./updater") {
        return updaterStub;
      }
      if (spec === "child_process") {
        return childProcessStub;
      }
      // main.js 的其余相对依赖（如 ./lib/preflight）指向 desktop/ 下的真实模块：
      // 沙箱里的 require 是 harness 自己的，不按 main.js 的位置解析相对路径。
      if (spec.startsWith(".")) return require(path.join(REPO_DESKTOP, spec));
      return require(spec);
    },
    module: { exports: {} },
    __filename: path.join(REPO_DESKTOP, "main.js"),
    __dirname: REPO_DESKTOP,
  };

  const source = fs.readFileSync(path.join(REPO_DESKTOP, "main.js"), "utf-8");
  vm.runInNewContext(source, sandbox, { filename: "desktop/main.js" });

  return {
    events,
    appStub,
    backendInstances,
    trayManager: sandbox.module.exports.trayManager, // 菜单模型 / 点击都从它走
    // 启动失败的可操作对话框用例要读窗口上的 close 处理器。
    windowInstances: browserWindowInstances,
    exports: sandbox.module.exports,
    state,
    // 关闭行为 / 托盘用例要自己写/删 close-behavior.json，所以把临时 userData 交出去。
    userDataDir: mainTmp,
    // 「系统里没有这个方法」的边界用例要能把它们删掉（模拟旧版 Electron /
    // 平台不支持），所以把 stub 本体也交出去。
    dialogStub,
    shellStub,
    cleanup: () => {
      restoreEnv();
      fs.rmSync(mainTmp, { recursive: true, force: true });
    },
  };
}

async function waitForShellReady(loaded) {
  // The whenReady handler is async: window + tray + backend start.
  await flush();
  await flush();
  assert.ok(loaded.events.trayToolTips.length >= 1, "tray should have been created");
  assert.ok(loaded.backendInstances.length >= 1, "backend should have been created");
}

module.exports = { flush, loadMain, makeDeferred, waitForShellReady };
