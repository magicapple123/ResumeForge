// SPDX-License-Identifier: Apache-2.0
/**
 * 「更新装成了」的唯一一句话（S4-2）。
 *
 * 背景：2026-12-05 用户从 2.4.1 在应用内更新到 2.4.2——下载完成后窗口直接消失，没有任何
 * 可读提示，装完也没自动回来。安装器侧（`desktop/nsis/legacy-data-rescue.nsh` 的
 * `start-app` 收尾）负责把应用带回来；主进程侧（`desktop/updater.js` 的启动对账）负责
 * 把"装成了"落成 `phase: "updated"`；这里只负责让用户看见那句话。
 *
 * 三条设计约束，都不是"顺手"：
 *   * 非阻塞：更新成功是一件好事，不该用弹窗把它变成一次需要点掉的任务。用 antd 的
 *     `message`（轻提示），而不是 `Modal`——`DesktopUpdatePrompt` 已经有弹窗形态，
 *     这里再来一个会变成"装个更新弹两次"。
 *   * 幂等：主进程会重发快照（每次 report 都推一帧，渲染层重连也会回放最后一帧）。同一
 *     个版本只提示一次，用 ref 记住已提示的版本——否则用户会看到两条一样的提示。
 *   * 先主动读一次：推事件可能发生在组件挂载之前（`whenReady` 里先 `createWindow`、
 *     再 `scheduleUpdateCheck`，中间隔着后端启动），只听 `onUpdateState` 会漏掉那一帧。
 */
import { App } from "antd";
import { useEffect, useRef } from "react";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { getInAppUpdateBridge, type DesktopUpdateState } from "./desktopUpdateBridge";

export default function UpdateInstalledToast() {
  // `t()` 是模块级函数、读的是 localeStore 的快照，不会自己触发重渲染；语言在提示弹出
  // 之后才变的话，那句话要跟着换，所以这里必须订阅（`localeSubscription.test.ts` 也把
  // 这条差异钉成了红测试）。放进依赖数组是**真的**在用：换语言时重挂监听、重读一次
  // 状态，`announced` 里的版本号保证不会因此重复提示。
  const locale = useLocale();
  // 必须走 `App.useApp()`：antd 的静态 `message` 不读 ConfigProvider，深色主题下会弹出
  // 一个白底默认样式的提示（`theme/antdStaticGuard.test.ts` 把这条钉成了红测试）。
  const { message } = App.useApp();
  const bridge = getInAppUpdateBridge();
  /** 已经提示过的版本号；空串表示还没提示过任何东西。 */
  const announced = useRef("");

  useEffect(() => {
    if (!bridge) return undefined;
    let active = true;
    const announce = (state: DesktopUpdateState | null) => {
      if (!active || !state || state.phase !== "updated") return;
      // `latest` 由主进程写成"装到了哪个版本"；缺了它（不该发生）就退回当前版本，
      // 宁可提示一句带当前版本号的话，也不要弹一条没有版本文案的提示。
      const version = state.latest || state.current;
      if (announced.current === version) return;
      announced.current = version;
      void message.success(t("update.toast.installed", { version }));
    };
    const unsubscribe = bridge.onUpdateState(announce);
    // 挂载前发生的那一帧：主动读一次。读失败（主进程还没建会话）静默，提示本来就不是
    // 启动的关键路径。
    void bridge
      .getUpdateState()
      .then(announce)
      .catch(() => undefined);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [bridge, locale, message]);

  // 不占位：这条提示完全走 antd 的 command 层，组件本身没有 DOM。
  return null;
}
