// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../i18n/messages/browser/v3/browserV3";
/** Minimal context for full-screen routes (resume workbench / preview) that live outside the shell. */
import { App } from "antd";
import type { ReactNode } from "react";
import { useMemo } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useThemeMode, setThemeMode } from "../../../features/theme/themeStore";
import { useMediaQuery } from "../ui/data";
import { V3Context, type ThemeMode, type V3ContextValue } from "../ui/context";

const TO_MODE: Record<string, ThemeMode> = {
  light: V3.s_80ec9e2b,
  dark: V3.s_30b2c979,
  system: V3.s_f4bbd91f,
};
const TO_STORE: Record<ThemeMode, "light" | "dark" | "system"> = {
  [V3.s_80ec9e2b]: "light",
  [V3.s_30b2c979]: "dark",
  [V3.s_f4bbd91f]: "system",
};

export default function V3Standalone({ children }: { children: ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { message } = App.useApp();
  const small = useMediaQuery("(max-width: 767px)");
  const narrow = useMediaQuery("(max-width: 1092px)");
  const storeMode = useThemeMode();
  const value = useMemo<V3ContextValue>(
    () => ({
      path: location.pathname,
      tab: new URLSearchParams(location.search).get("tab"),
      go: (to: string) => navigate(to),
      open: () => undefined,
      close: () => undefined,
      overlay: null,
      small,
      narrow,
      mode: TO_MODE[storeMode] ?? V3.s_80ec9e2b,
      setMode: (mode: ThemeMode) => setThemeMode(TO_STORE[mode]),
      refreshKey: 0,
      refresh: () => undefined,
      message,
    }),
    [location.pathname, location.search, navigate, small, narrow, storeMode, message],
  );
  return <V3Context.Provider value={value}>{children}</V3Context.Provider>;
}
