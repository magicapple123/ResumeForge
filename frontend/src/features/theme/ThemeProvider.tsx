// SPDX-License-Identifier: Apache-2.0
/**
 * 主题装配：把 antd 的 ThemeConfig 切换与 `<html data-theme>` 绑在一处。
 *
 * 为什么单独一个组件而不是写在 `main.tsx` 里：切主题必须触发重渲染，而 `main.tsx`
 * 只在启动时跑一次。`ConfigProvider` 的 `theme` 一变，antd 的整套 token 会重算；
 * 自定义 CSS 走 `[data-theme="dark"]`，两条线都由这里统一驱动。
 *
 * 浅色 / 深色是**两套独立的 ThemeConfig**（`appTheme` / `darkTheme`），不是
 * "一套 token + 算法开关"：antd 的 token 覆盖发生在算法之后，浅色 token 盖到
 * `darkAlgorithm` 上会得到深底 + 深字（2026-10 用户截图里的不可读界面）。
 *
 * **antd 的组件文案语言与界面语言同源**：antd 自带的分页「上一页」、日期选择器的月份名、
 * `Modal` 的按钮都来自它自己的语言包，与 `src/i18n` 的语言包是两套数据。所以这里不再
 * 直接 import `antd/locale/zh_CN`，而是取 `useLocale()` 再经 `antdLocale()` 映射——
 * 映射只留一处，切到 `en-US` 时分页与日期控件也会一起切换。
 */
import type { ThemeConfig } from "antd";
import { App as AntdApp, ConfigProvider } from "antd";
import { useEffect } from "react";
import type { ReactNode } from "react";
import { antdLocale } from "../../i18n/antdLocale";
import { useLocale } from "../../i18n/i18nContext";
import { appTheme } from "../../theme/appTheme";
import { darkTheme } from "../../theme/darkTheme";
import { MESSAGE_CONFIG } from "../../theme/feedbackConfig";
import { applyTheme, hydrateThemeFromServer, useResolvedTheme, useThemeMode } from "./themeStore";

export default function ThemeProvider({
  children,
  hydrateFromServer = true,
  themeOverride,
}: {
  children: ReactNode;
  /** Browser preview has no settings API; desktop keeps hydrating from the server. */
  hydrateFromServer?: boolean;
  /** Browser edition only: adjusts antd tokens/components to the reviewed prototype without touching desktop. */
  themeOverride?: (base: ThemeConfig, dark: boolean) => ThemeConfig;
}) {
  const mode = useThemeMode();
  // antd 的组件文案跟随当前界面语言。
  const locale = useLocale();

  useEffect(() => {
    // 首屏先从服务端取一次（跨数据集/换浏览器）；服务端无值时保留本地选择。
    if (hydrateFromServer) void hydrateThemeFromServer();
  }, [hydrateFromServer]);

  useEffect(() => {
    // 首屏与每次切换都把 data-theme 落到 <html>：避免"主题存了深色、页面却是浅色"。
    applyTheme(mode);
  }, [mode]);

  // 跟随系统时也要在系统切换的那一刻重画：useResolvedTheme 内部订阅了 matchMedia。
  const dark = useResolvedTheme() === "dark";

  const baseTheme = dark ? darkTheme : appTheme;
  const theme = themeOverride ? themeOverride(baseTheme, dark) : baseTheme;

  return (
    <ConfigProvider
      locale={antdLocale(locale)}
      theme={theme}
      getPopupContainer={() => document.body}
      /* #35A 全站提示降噪：antd 默认 0.1s，鼠标扫过就弹，203 处 Tooltip 一起变成噪声。
         0.6s 意味着「划过去」不出现，只有真的停下来看才显示；离开仍然 0.1s，避免挡住下一步操作。
         这里是唯一入口——不要在调用点各自写 mouseEnterDelay。 */
      tooltip={{ mouseEnterDelay: 0.6, mouseLeaveDelay: 0.1 }}
    >
      <AntdApp message={MESSAGE_CONFIG}>{children}</AntdApp>
    </ConfigProvider>
  );
}
