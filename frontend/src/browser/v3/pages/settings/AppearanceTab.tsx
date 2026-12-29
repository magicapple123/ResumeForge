// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** 外观与语言: real theme mode, accent color and locale switching. */
import { Segmented } from "antd";
import { useEffect, useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import { selectLocale } from "../../../../i18n/localeStore";
import { useV3 } from "../../ui/context";
import type { ThemeMode } from "../../ui/context";
import { Panel, Pick } from "../../ui/primitives";

const LANGUAGES = [V3.s_93659150, "English"] as const;
const ACCENT_KEY = "rf.accent";
const ACCENTS: Record<string, string> = {
  blue: "#245bdb",
  teal: "#0f766e",
  purple: "#5b3fc4",
};

function applyAccent(key: string) {
  const color = ACCENTS[key] ?? ACCENTS.blue;
  document.documentElement.style.setProperty("--rf-brand", color);
}

export default function AppearanceTab() {
  const { mode, setMode } = useV3();
  const { locale } = useI18n();
  const language = locale === "en-US" ? "English" : V3.s_93659150;
  const [accent, setAccent] = useState(() => {
    try {
      return window.localStorage.getItem(ACCENT_KEY) ?? "blue";
    } catch {
      return "blue";
    }
  });

  useEffect(() => {
    applyAccent(accent);
  }, [accent]);

  const accentLabel: Record<string, string> = {
    blue: V3.lite_theme_blue,
    teal: V3.lite_theme_teal,
    purple: V3.lite_theme_purple,
  };

  const changeAccent = (next: string) => {
    const key =
      next === V3.lite_theme_teal ? "teal" : next === V3.lite_theme_purple ? "purple" : "blue";
    setAccent(key);
    try {
      window.localStorage.setItem(ACCENT_KEY, key);
    } catch {
      // storage unavailable: still applies for this session
    }
  };

  const changeLanguage = (next: string) => {
    const nextLocale = next === "English" ? "en-US" : "zh-CN";
    if (nextLocale === locale) return;
    selectLocale(nextLocale);
    const url = new URL(window.location.href);
    window.location.assign(url.toString());
  };

  return (
    <Panel title={V3.s_29b208b6}>
      <div className="padded stack">
        <div className="row between wrap">
          {V3.s_e1978f82}
          <Segmented
            options={[V3.s_80ec9e2b, V3.s_30b2c979, V3.s_f4bbd91f]}
            value={mode}
            onChange={(value) => setMode(value as ThemeMode)}
          />
        </div>
        <div className="row between wrap">
          {V3.lite_theme_color}
          <Pick
            label={V3.s_d5d8edd1}
            value={accentLabel[accent] ?? accentLabel.blue}
            list={[accentLabel.blue, accentLabel.teal, accentLabel.purple]}
            onChange={changeAccent}
          />
        </div>
        <div className="row between wrap">
          {V3.s_7ff2bb8e}
          <Pick label={V3.s_d5d8edd1} value={language} list={LANGUAGES} onChange={changeLanguage} />
        </div>
        <small className="muted">{V3.lite_theme_color_note}</small>
      </div>
    </Panel>
  );
}
