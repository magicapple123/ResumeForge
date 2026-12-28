// SPDX-License-Identifier: Apache-2.0
/** Browser edition shell: local data/PWA controls injected into the shared desktop shell. */
import { Alert, App, Button, Space } from "antd";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import AppShellScaffold from "../../features/shell/AppShellScaffold";
import { buildShellMenuItems } from "../../features/shell/shellNavigation";
import { useResponsiveShell } from "../../hooks/useResponsiveShell";
import { useSiderCollapse } from "../../hooks/useSiderCollapse";
import { useI18n } from "../../i18n/i18nContext";
import { selectLocale } from "../../i18n/localeStore";
import type { DatasetSummary, SaveStatus } from "../core/model";
import { OfflineBanner, UpdatePrompt, VersionDrawer } from "../features/pwa";
import { useBrowserPlatform } from "../platform/context";
import BrowserGuideModal from "./BrowserGuideModal";
import BrowserHeaderActions from "./BrowserHeaderActions";
import {
  BROWSER_NAVIGATION_ITEMS,
  browserPageLabelKey,
  browserSelectedNavKey,
} from "./browserNavigation";
import { dirtyTracker } from "./dirtyTracker";
import { errorText } from "./errorText";

export default function BrowserShell() {
  const platform = useBrowserPlatform();
  const { t, locale } = useI18n();
  const { message } = App.useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const responsive = useResponsiveShell();
  const sider = useSiderCollapse();
  const [datasets, setDatasets] = useState<DatasetSummary[]>([]);
  const [activeId, setActiveId] = useState(platform.datasets.activeId());
  const [switching, setSwitching] = useState(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>(platform.db.getSaveStatus());
  const [hideSaveError, setHideSaveError] = useState(false);
  const [dirty, setDirty] = useState(dirtyTracker.isDirty());
  const [mobileOpen, setMobileOpen] = useState(false);
  const [versionOpen, setVersionOpen] = useState(false);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const [ack, setAck] = useState<boolean | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [checked, setChecked] = useState(false);
  const [accepting, setAccepting] = useState(false);

  const siderCollapsed = responsive.collapsed || sider.collapsed;
  const canToggleSider = !responsive.collapsed;

  const reloadDatasets = useCallback(async () => {
    try {
      const list = await platform.datasets.list();
      setDatasets(list);
      setActiveId(platform.datasets.activeId());
    } catch (error) {
      message.error(errorText(t, error));
    }
  }, [platform, message, t]);

  useEffect(() => {
    dirtyTracker.install();
    void reloadDatasets();
    const offDatasets = platform.datasets.subscribe(() => {
      void reloadDatasets();
    });
    const offSave = platform.db.subscribeSave((status) => {
      setSaveStatus(status);
      if (status.status === "saved") {
        setHideSaveError(false);
        dirtyTracker.clear();
      }
      if (status.status === "saving") setHideSaveError(false);
    });
    const offDirty = dirtyTracker.subscribe(setDirty);
    return () => {
      offDatasets();
      offSave();
      offDirty();
    };
  }, [platform, reloadDatasets]);

  useEffect(() => {
    let active = true;
    void platform.prefs
      .get<string | null>("onboardingAcknowledgedAt", null)
      .then((value) => {
        if (active) setAck(Boolean(value));
      })
      .catch(() => {
        if (active) setAck(false);
      });
    return () => {
      active = false;
    };
  }, [platform]);

  // Route changes reset the single scroll pane and close transient navigation state.
  useEffect(() => {
    setMobileOpen(false);
    setShowScrollTop(false);
    document.querySelector('[data-testid="scroll-container"]')?.scrollTo({ top: 0 });
  }, [location.pathname, location.search]);

  useEffect(() => {
    const container = document.querySelector('[data-testid="scroll-container"]');
    if (!container) return;
    const onScroll = () => setShowScrollTop(container.scrollTop > 240);
    onScroll();
    container.addEventListener("scroll", onScroll, { passive: true });
    return () => container.removeEventListener("scroll", onScroll);
  }, [location.pathname, location.search]);

  useEffect(() => {
    const openVersion = () => setVersionOpen(true);
    const openGuide = () => {
      setGuideOpen(true);
    };
    window.addEventListener("rf-open-version", openVersion);
    window.addEventListener("rf-open-browser-guide", openGuide);
    return () => {
      window.removeEventListener("rf-open-version", openVersion);
      window.removeEventListener("rf-open-browser-guide", openGuide);
    };
  }, []);

  const scrollToTop = () => {
    document.querySelector('[data-testid="scroll-container"]')?.scrollTo({ top: 0 });
  };

  const menuItems = useMemo(() => {
    void locale;
    return buildShellMenuItems(BROWSER_NAVIGATION_ITEMS, {
      desktopOnlyLabel: t("browserCommon.shell.desktopOnly"),
    });
  }, [locale, t]);

  const selectedKey = browserSelectedNavKey(location.pathname);
  const pageLabelKey = browserPageLabelKey(location.pathname);

  // The browser sidebar carries the full desktop model (21 entries at phone widths / 44px
  // rows), so keep the selected entry visible after deep links and programmatic navigation.
  useEffect(() => {
    const nav = document.querySelector<HTMLElement>(".app-shell-browser .app-nav-menu");
    const selected = nav?.querySelector<HTMLElement>(".ant-menu-item-selected");
    if (!nav || !selected) return;
    const navRect = nav.getBoundingClientRect();
    const itemRect = selected.getBoundingClientRect();
    if (itemRect.top < navRect.top + 4) {
      nav.scrollTop -= navRect.top + 4 - itemRect.top;
    } else if (itemRect.bottom > navRect.bottom - 4) {
      nav.scrollTop += itemRect.bottom - (navRect.bottom - 4);
    }
  }, [selectedKey]);

  const navigateFromNav = (key: string) => {
    navigate(key);
    if (location.pathname === key) scrollToTop();
  };

  const switchDataset = async (id: string) => {
    if (id === activeId || switching) return;
    setSwitching(true);
    try {
      await platform.datasets.activate(id);
      const list = await platform.datasets.list();
      setDatasets(list);
      setActiveId(platform.datasets.activeId());
      setMobileOpen(false);
    } catch (error) {
      message.error(errorText(t, error));
    } finally {
      setSwitching(false);
    }
  };

  const updateBlocked = dirty || saveStatus.status === "saving" || saveStatus.status === "error";
  const reloadSaved = async () => {
    try {
      await platform.db.reload();
      dirtyTracker.clear();
      setHideSaveError(true);
      setSaveStatus(platform.db.getSaveStatus());
    } catch (error) {
      message.error(errorText(t, error));
    }
  };

  const toggleLocale = () => {
    selectLocale(locale === "zh-CN" ? "en-US" : "zh-CN");
  };

  const acceptNotice = async () => {
    if (accepting) return;
    setAccepting(true);
    try {
      await platform.prefs.set("onboardingAcknowledgedAt", new Date().toISOString());
      setAck(true);
      setGuideOpen(false);
      setChecked(false);
    } catch (error) {
      message.error(errorText(t, error));
    } finally {
      setAccepting(false);
    }
  };

  return (
    <>
      <AppShellScaffold
        menuItems={menuItems}
        selectedKey={selectedKey}
        pageLabelKey={pageLabelKey}
        onNavigate={navigateFromNav}
        onBrandClick={scrollToTop}
        brandTestId="brand-home-link"
        siderCollapsed={siderCollapsed}
        canToggleSider={canToggleSider}
        onToggleSider={sider.toggle}
        mobileNavigationOpen={mobileOpen}
        onOpenMobileNavigation={() => setMobileOpen(true)}
        onCloseMobileNavigation={() => setMobileOpen(false)}
        onOpenGuide={() => setGuideOpen(true)}
        guideTestId="browser-guide-button"
        menuButtonTestId="menu-button"
        mobileDrawerTestId="mobile-nav-drawer"
        contentTestId="scroll-container"
        shellClassName="app-shell-browser"
        headerActions={
          <BrowserHeaderActions
            datasets={datasets}
            activeId={activeId}
            switching={switching}
            onSwitchDataset={(id) => void switchDataset(id)}
            saveStatus={saveStatus}
            version={platform.version}
            locale={locale}
            onToggleLocale={toggleLocale}
            pwa={platform.pwa}
            desktopReleasesUrl={platform.version.desktopReleasesUrl}
            showScrollTop={showScrollTop}
            onScrollTop={scrollToTop}
            onOpenVersion={() => setVersionOpen(true)}
          />
        }
        contentPrefix={
          <div className="bp-shell-notices">
            <OfflineBanner pwa={platform.pwa} />
            <UpdatePrompt
              pwa={platform.pwa}
              hasUnsavedChanges={updateBlocked}
              onOpenVersion={() => setVersionOpen(true)}
            />
            {saveStatus.status === "error" && !hideSaveError ? (
              <Alert
                type="error"
                showIcon
                title={t("browserCommon.save.error")}
                description={t("browserCommon.save.errorHelp")}
                data-testid="save-error-banner"
                action={
                  <Space wrap>
                    <Button onClick={() => void reloadSaved()} data-testid="save-error-reload">
                      {t("browserCommon.save.reload")}
                    </Button>
                    <Button onClick={() => setHideSaveError(true)}>
                      {t("browserCommon.save.dismiss")}
                    </Button>
                  </Space>
                }
              />
            ) : null}
          </div>
        }
      >
        <Outlet key={activeId} />
      </AppShellScaffold>
      <VersionDrawer
        open={versionOpen}
        onClose={() => setVersionOpen(false)}
        version={platform.version}
        pwa={platform.pwa}
        hasUnsavedChanges={updateBlocked}
        onLaterUpdate={() => setVersionOpen(false)}
      />
      <BrowserGuideModal
        open={guideOpen || ack === false}
        firstRun={ack === false}
        checked={checked}
        accepting={accepting}
        desktopReleasesUrl={platform.version.desktopReleasesUrl}
        onCheckedChange={setChecked}
        onAccept={() => void acceptNotice()}
        onClose={() => setGuideOpen(false)}
      />
    </>
  );
}
