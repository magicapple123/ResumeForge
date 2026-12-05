// SPDX-License-Identifier: Apache-2.0
/**
 * 「已更新到 x.y.z」这条提示的三条硬约束（S4-2）。
 *
 * 为什么值得单独一个用例：这条提示是 2026-12-05 那次「下载完窗口就没了、装完也没回来」
 * 在渲染层唯一的可见产物。主进程的相位与会话的粘性由 `desktop/scripts/
 * test-desktop-update-session.js` 钉住，这里只钉渲染层这一半：
 *   * 收到 `phase:"updated"` 要真的说一句；
 *   * 主进程会重发快照（每次 report 推一帧、重连还回放最后一帧），同一版本只许说一次；
 *   * 非桌面环境（没有 bridge）必须安静地什么都不做，绝不能在浏览器版里报错。
 *
 * 口径是 `message.success` 的调用次数，不是 body 上的 DOM：antd 的 notice 由它自己的
 * 定时器卸载，jsdom 里跨用例残留，数 DOM 会把上一条用例的提示算进来。
 *
 * 断言里的文案一律走 `t()`，不写字面中文：`cjkRatchet` 的 tests 口径按行统计
 * `getByText("…")` 里的中文，新增测试文件没有基线，写一个字面中文就会变红。
 */
import { cleanup, render, waitFor } from "@testing-library/react";
import { App } from "antd";
import { afterEach, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import type { DesktopUpdateState, InAppUpdateBridge } from "./desktopUpdateBridge";
import UpdateInstalledToast from "./UpdateInstalledToast";

const idle: DesktopUpdateState = {
  phase: "idle",
  current: "2.4.2",
  latest: "",
  published: "",
  notes: "",
  size: null,
  received: 0,
  total: null,
  manual: false,
  request: 0,
  sequence: 0,
  error: "",
  errorDetail: "",
};

/** 这条提示唯一该说的话；组件与断言都用它，文案本身由 i18n 语言包负责。 */
const SAID = t("update.toast.installed", { version: "2.4.2" });

/**
 * 装一个 bridge 并渲染组件，返回"推一帧"的入口。
 *
 * `onUpdateState` 的订阅者由这个替身保管：`send` 就是主进程 `publish` 的那一帧。
 */
function mount(initial: DesktopUpdateState = idle) {
  let state = initial;
  const listeners = new Set<(next: DesktopUpdateState) => void>();
  const send = (fields: Partial<DesktopUpdateState>) => {
    state = { ...state, ...fields, sequence: state.sequence + 1 };
    listeners.forEach((listener) => listener(state));
  };
  const bridge: InAppUpdateBridge = {
    getUpdateState: async () => state,
    onUpdateState: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    checkUpdate: vi.fn(async () => ({ ok: true })),
    startUpdate: vi.fn(async () => true),
  };
  vi.stubGlobal("rfDesktop", bridge);
  render(<UpdateInstalledToast />);
  return { send, bridge };
}

/**
 * 组件走 `App.useApp()` 的 `message`（静态方法被 `theme/antdStaticGuard.test.ts` 禁掉），
 * 所以这里把 `App.useApp` 换成一个可断言的实例——断言口径仍是"说了几次、说了什么"，
 * 不数 DOM：antd 的 notice 有自己的卸载定时器，跨用例会残留。
 */
const successSpy = vi.fn();
const success = () => {
  vi.spyOn(App, "useApp").mockReturnValue({ message: { success: successSpy } } as never);
  return successSpy;
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  successSpy.mockClear();
});

it("says it once when the shell reports the update landed", async () => {
  const spy = success();
  const { send } = mount();
  send({ phase: "updated", latest: "2.4.2" });
  await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
  expect(spy).toHaveBeenCalledWith(SAID);
});

it("never repeats itself for the same version, however many snapshots arrive", async () => {
  const spy = success();
  const { send } = mount();
  send({ phase: "updated", latest: "2.4.2" });
  await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
  // 主进程每 report 一次就推一帧：同一条结论会来很多次（重连回放、窗口重建都会重发）。
  send({ phase: "updated", latest: "2.4.2" });
  send({ phase: "updated", latest: "2.4.2", sequence: 99 });
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(spy).toHaveBeenCalledTimes(1);
});

it("reads the state once on mount so a push that arrived early is not lost", async () => {
  // 主进程的顺序是 createWindow → 后端启动 → scheduleUpdateCheck：那一帧完全可能早于
  // 这个组件挂载，只听事件就会漏掉整条提示。
  const spy = success();
  mount({ ...idle, phase: "updated", latest: "2.4.2", sequence: 7 });
  await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
  expect(spy).toHaveBeenCalledWith(SAID);
});

it("ignores every other phase", async () => {
  const spy = success();
  const { send } = mount();
  send({ phase: "available", latest: "2.4.3" });
  send({ phase: "installing" });
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(spy).not.toHaveBeenCalled();
});

it("stays silent and does not throw without a desktop bridge", async () => {
  // 浏览器版没有 window.rfDesktop：既不能报错，也不能弹一条没人能解释的提示。
  const spy = success();
  const { container } = render(<UpdateInstalledToast />);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(container.innerHTML).toBe("");
  expect(spy).not.toHaveBeenCalled();
});
