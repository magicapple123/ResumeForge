// SPDX-License-Identifier: Apache-2.0
/**
 * 简历通主窗口的矩形（清单 #22 浏览器贴靠）。
 *
 * 只走桌面壳的 `desktopShell.getWindowBounds()`（主进程用 `mainWindow.getBounds()` 给
 * **含标题栏**的矩形，并带上主窗口所在那块显示器的工作区——多显示器时才对得上）。
 * 浏览器形态没有这条桥，也不该把一个网页标签当成"要贴靠的窗口"，直接返回 null：
 * 后端拿不到 bounds 就回落到固定 `120,120`，行为与贴靠上线前一致。
 *
 * 不在这里用 `window.screenX / outerWidth` 兜底：Electron 渲染层的这些值在窗口最大化
 * 与缩放时和主进程的 DIP 矩形有偏差，事后要对齐两个界面就会差几像素。
 */
import type { BrowserWindowBounds } from "../types/apply/config";

/** 桌面壳桥（`desktop/preload.js` 暴露；其它字段前端各处理各自的域）。 */
interface DesktopBoundsBridge {
  getWindowBounds?: () => Promise<BrowserWindowBounds | null>;
}

/** 读主窗口矩形；非桌面形态、桥报错、返回值不完整一律 null（调用方据此不贴靠）。 */
export async function readMainWindowBounds(): Promise<BrowserWindowBounds | null> {
  const bridge = (window as Window & { desktopShell?: DesktopBoundsBridge }).desktopShell;
  if (!bridge || typeof bridge.getWindowBounds !== "function") return null;
  try {
    const bounds = await bridge.getWindowBounds();
    if (!bounds || typeof bounds.width !== "number" || typeof bounds.height !== "number") {
      return null;
    }
    return bounds;
  } catch {
    // 桥异常不阻断"打开浏览器"本身：退回固定落点，比让整个动作失败好。
    return null;
  }
}
