// SPDX-License-Identifier: Apache-2.0
import { V3, V3_ZH } from "../../../../i18n/messages/browser/v3/browserV3";
import { V3_EN } from "../../../../i18n/messages/browser/v3/browserV3En";
/** 外观与语言 (S49): real theme mode and locale switching. */
import { Segmented } from "antd";
import { useI18n } from "../../../../i18n/i18nContext";
import { selectLocale } from "../../../../i18n/localeStore";
import { useV3 } from "../../ui/context";
import type { ThemeMode } from "../../ui/context";
import { Panel, Pick } from "../../ui/primitives";

const LANGUAGES = [V3.s_93659150, "English"] as const;

export default function AppearanceTab() {
  const { mode, setMode } = useV3();
  const { locale } = useI18n();
  const language = locale === "en-US" ? "English" : V3.s_93659150;

  const changeLanguage = (next: string) => {
    const nextLocale = next === "English" ? "en-US" : "zh-CN";
    if (nextLocale === locale) return;
    selectLocale(nextLocale);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", nextLocale === "en-US" ? V3_EN.s_29b208b6 : V3_ZH.s_29b208b6);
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
          {V3.s_7ff2bb8e}
          <Pick label={V3.s_d5d8edd1} value={language} list={LANGUAGES} onChange={changeLanguage} />
        </div>
      </div>
    </Panel>
  );
}
