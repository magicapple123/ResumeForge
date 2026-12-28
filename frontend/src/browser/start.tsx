// SPDX-License-Identifier: Apache-2.0
/** Browser-mode entry point; loaded only when VITE_BROWSER_MODE=1. */
import { App as AntdApp, ConfigProvider } from "antd";
import React from "react";
import ReactDOM from "react-dom/client";
import { Alert, Button } from "antd";
import "../theme/design-tokens.css";
import "../styles/base.css";
import "../styles/modules.css";
import "./ui/browser.css";
import "./ui/browser-components.css";
import { appTheme } from "../theme/appTheme";
import { antdLocale } from "../i18n/antdLocale";
import I18nProvider from "../i18n/I18nProvider";
import { useI18n } from "../i18n/i18nContext";
import BrowserApp from "./BrowserApp";
import { createAiService } from "./core/ai";
import { openBrowserIdb } from "./core/idb";
import { initSqlEngine } from "./core/sqlite";
import { createBrowserPlatform } from "./platform/impl";
import { BrowserPlatformProvider } from "./platform/context";
import { dirtyTracker } from "./ui/dirtyTracker";
import { errorText } from "./ui/errorText";

function BrowserProviders() {
  const { locale } = useI18n();
  return (
    <ConfigProvider locale={antdLocale(locale)} theme={appTheme}>
      <AntdApp>
        <BrowserRoot />
      </AntdApp>
    </ConfigProvider>
  );
}

let platformReady: Awaited<ReturnType<typeof createBrowserPlatform>> | null = null;

function BrowserRoot() {
  if (!platformReady) return null;
  return (
    <BrowserPlatformProvider platform={platformReady.platform}>
      <BrowserApp />
    </BrowserPlatformProvider>
  );
}

function BootError({ error }: { error: unknown }) {
  const { t } = useI18n();
  return (
    <div className="bp-boot-error" role="alert">
      <Alert
        type="error"
        showIcon
        title={t("browserCommon.previewTitle")}
        description={errorText(t, error)}
        action={
          <Button type="primary" onClick={() => window.location.reload()}>
            {t("browserCommon.common.retry")}
          </Button>
        }
        data-testid="boot-error"
      />
    </div>
  );
}

async function boot() {
  dirtyTracker.install();
  const base = import.meta.env.BASE_URL || "/";
  const [engine, idb, templateResponse] = await Promise.all([
    initSqlEngine(),
    openBrowserIdb(),
    fetch(`${base}browser/empty-v7.db`, { cache: "no-store" }),
  ]);
  if (!templateResponse.ok) throw new Error("browser.boot.templateUnavailable");
  const templateBytes = new Uint8Array(await templateResponse.arrayBuffer());
  const created = await createBrowserPlatform({
    idb,
    engine,
    templateBytes,
    createAi: ({ store, db, prefs }) => createAiService({ store, db, prefs }),
  });
  platformReady = created;
  try {
    await created.pwa.init();
  } catch {
    /* PWA is an enhancement; boot remains usable */
  }
}

export async function startBrowserApp(): Promise<void> {
  const root = ReactDOM.createRoot(document.getElementById("root")!);
  const renderError = (error: unknown) => {
    root.render(
      <React.StrictMode>
        <I18nProvider>
          <BootError error={error} />
        </I18nProvider>
      </React.StrictMode>,
    );
  };
  try {
    await boot();
    root.render(
      <React.StrictMode>
        <I18nProvider>
          <BrowserProviders />
        </I18nProvider>
      </React.StrictMode>,
    );
  } catch (error) {
    renderError(error);
  }
}
