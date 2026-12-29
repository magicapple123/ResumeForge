// SPDX-License-Identifier: Apache-2.0
/** Browser-only antd adjustments so the shared theme matches the reviewed prototype. */
import type { ThemeConfig } from "antd";

export function browserThemeOverride(base: ThemeConfig, dark: boolean): ThemeConfig {
  return {
    ...base,
    token: {
      ...base.token,
      fontFamily: '"Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif',
      motion: false,
      controlHeight: 36,
      fontSize: 14,
    },
    components: {
      ...base.components,
      Slider: dark
        ? { trackBg: "#7eaff1", handleColor: "#96c1ff", railBg: "#485467" }
        : (base.components?.Slider ?? {}),
      Button: {
        ...base.components?.Button,
        primaryShadow: "none",
        defaultShadow: "none",
      },
    },
  };
}
