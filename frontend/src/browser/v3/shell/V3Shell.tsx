// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../i18n/messages/browser/v3/browserV3";
/** Lite shell: desktop AppShellScaffold + seven-module navigation, first-run notice and overlays. */
import { ArrowRightOutlined } from "@ant-design/icons";
import { Alert, App, Button, Space } from "antd";
import type { MenuProps } from "antd";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import AppShellScaffold from "../../../features/shell/AppShellScaffold";
import { navigationPageLabelKey } from "../../../features/shell/navigationConfig";
import { useI18n } from "../../../i18n/i18nContext";
import { useThemeMode, setThemeMode } from "../../../features/theme/themeStore";
import { useMediaQuery } from "../ui/data";
import type { SaveStatus } from "../../core/model";
import {
  OfflineBanner,
  UpdatePrompt,
  createUpdateTabCoordinator,
  interviewUpdateHold,
  type UpdateTabCoordinator,
} from "../../features/pwa";
import { useBrowserPlatform } from "../../platform/context";
import { browserPageLabelKey } from "../../ui/browserNavigation";
import { dirtyTracker } from "../../ui/dirtyTracker";
import { errorText } from "../../ui/errorText";
import { V3Context, type GlobalOverlay, type ThemeMode, type V3ContextValue } from "../ui/context";
import { NAV, nameOf } from "./nav";
import { sheetKey } from "./sheetKey";
import V3Header from "./V3Header";
import V3Overlays from "./V3Overlays";

const MODE_TO_STORE: Record<string, "light" | "dark" | "system"> = {
  [V3.s_80ec9e2b]: "light",
  [V3.s_30b2c979]: "dark",
  [V3.s_f4bbd91f]: "system",
};
const STORE_TO_MODE: Record<string, ThemeMode> = {
  light: V3.s_80ec9e2b,
  dark: V3.s_30b2c979,
  system: V3.s_f4bbd91f,
};

function selectedKeyFor(path: string): string {
  const direct = NAV.find((n) => n.key === path);
  if (direct) return direct.key;
  if (path.startsWith("/resumes/")) return "/resumes";
  return "/";
}

export default function V3Shell() {
  const platform = useBrowserPlatform();
  const { message } = App.useApp();
  const { t } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();
  const small = useMediaQuery("(max-width: 767px)");
  const narrow = useMediaQuery("(max-width: 1092px)");
  const storeMode = useThemeMode();
  const mode = STORE_TO_MODE[storeMode] ?? V3.s_80ec9e2b;
  const [fold, setFold] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [overlay, setOverlay] = useState<GlobalOverlay | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>(platform.db.getSaveStatus());
  const [interviewActive, setInterviewActive] = useState(() => interviewUpdateHold.isActive());
  const tabsRef = useRef<UpdateTabCoordinator | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [ack, setAck] = useState<boolean | null>(null);
  const [systemDark, setSystemDark] = useState(
    () =>
      typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches,
  );

  const path = location.pathname;

  useEffect(() => {
    // Keep the document title aligned with the Lite module (and removed routes point to Lite home).
    const route = NAV.some((item) => item.key === path) ? path : "/";
    document.title = `${nameOf(route)} · ${V3.lite_document_suffix}`;
  }, [path]);
  const search = location.search;
  const tab = new URLSearchParams(search).get("tab");

  const refresh = useCallback(() => setRefreshKey((n) => n + 1), []);
  const go = useCallback(
    (to: string) => {
      setOverlay(null);
      setMobileOpen(false);
      navigate(to);
      document.getElementById("main-content")?.scrollTo(0, 0);
    },
    [navigate],
  );
  const open = useCallback((id: string, item?: unknown) => {
    if (id === "guide") setOverlay({ id: "version" });
    else setOverlay({ id, item });
  }, []);
  const close = useCallback(() => setOverlay(null), []);

  useEffect(() => {
    dirtyTracker.install();
    const offSave = platform.db.subscribeSave((status) => setSaveStatus(status));
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onMedia = () => setSystemDark(media.matches);
    media.addEventListener("change", onMedia);
    return () => {
      offSave();
      media.removeEventListener("change", onMedia);
    };
  }, [platform]);

  // First-run local data notice must be acknowledged before any route is used (RF-16).
  useEffect(() => {
    let alive = true;
    void platform.prefs
      .get<string | null>("onboardingAcknowledgedAt", null)
      .then((value) => {
        if (!alive) return;
        setAck(Boolean(value));
        if (!value) setOverlay({ id: "start" });
      })
      .catch(() => {
        if (alive) setAck(false);
      });
    return () => {
      alive = false;
    };
  }, [platform]);

  const publishTabHold = useCallback(() => {
    tabsRef.current?.setLocalHold({
      dirty: dirtyTracker.isDirty(),
      saving: platform.db.getSaveStatus().status === "saving",
      interviewing: interviewUpdateHold.isActive(),
    });
  }, [platform]);

  useEffect(() => {
    const tabs = createUpdateTabCoordinator();
    tabsRef.current = tabs;
    tabs.start();
    publishTabHold();
    const offDirty = dirtyTracker.subscribe(publishTabHold);
    const offInterview = interviewUpdateHold.subscribe((active) => {
      setInterviewActive(active);
      publishTabHold();
    });
    const onPageHide = () => tabs.close();
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      offDirty();
      offInterview();
      tabs.close();
      if (tabsRef.current === tabs) tabsRef.current = null;
    };
  }, [publishTabHold]);

  useEffect(() => {
    publishTabHold();
  }, [publishTabHold, saveStatus.status, interviewActive]);

  const otherTabUnsafe = useCallback(async () => {
    const tabs = tabsRef.current;
    if (!tabs) return false;
    const peers = await tabs.probePeers();
    return peers.length > 0;
  }, []);

  useEffect(() => {
    // Route change: close transient navigation; the first-run notice stays until acknowledged.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMobileOpen(false);
    setOverlay((cur) => (cur?.id === "start" ? cur : null));
    document.getElementById("main-content")?.scrollTo(0, 0);
  }, [path, search]);

  useEffect(() => {
    const main = document.getElementById("main-content");
    if (!main) return;
    const check = () => main.classList.toggle("has-scrolled", main.scrollTop > 140);
    check();
    main.addEventListener("scroll", check, { passive: true });
    return () => main.removeEventListener("scroll", check);
  }, [path, search]);

  useEffect(() => {
    if (!small) setMobileOpen(false);
  }, [small]);

  const changeMode = useCallback((next: ThemeMode) => {
    setThemeMode(MODE_TO_STORE[next] ?? "system");
  }, []);

  const dark = storeMode === "dark" || (storeMode === "system" && systemDark);
  const toggleTheme = useCallback(() => setThemeMode(dark ? "light" : "dark"), [dark]);

  const menuItems: MenuProps["items"] = useMemo(() => {
    const toItem = (n: (typeof NAV)[number]) => ({
      key: n.key,
      icon: n.icon,
      label: <span className="navitem">{n.name}</span>,
      "aria-label": n.name,
    });
    const items: NonNullable<MenuProps["items"]> = NAV.filter((n) => n.group === "primary").map(
      toItem,
    );
    items.push({ type: "divider", key: "line" });
    items.push(...NAV.filter((n) => n.group === "space").map(toItem));
    return items;
  }, []);

  const navigateFromNav = useCallback(
    (key: string) => {
      setMobileOpen(false);
      navigate(key);
      document.getElementById("main-content")?.scrollTo(0, 0);
    },
    [navigate],
  );

  const scrollTop = useCallback(() => {
    document.getElementById("main-content")?.scrollTo({ top: 0 });
  }, []);

  const contextValue: V3ContextValue = useMemo(
    () => ({
      path,
      tab,
      go,
      open,
      close,
      overlay,
      small,
      narrow,
      mode,
      setMode: changeMode,
      refreshKey,
      refresh,
      message,
    }),
    [
      path,
      tab,
      go,
      open,
      close,
      overlay,
      small,
      narrow,
      mode,
      changeMode,
      refreshKey,
      refresh,
      message,
    ],
  );

  const siderCollapsed = (narrow && !small) || (fold && !small);
  const canToggleSider = !narrow;
  const pageTitle = small && path === "/" ? V3.s_5c8daf00 : undefined;
  const key = selectedKeyFor(path);
  const labelKey = key === path ? browserPageLabelKey(path) : navigationPageLabelKey(key);

  const updateBlocked =
    dirtyTracker.isDirty() ||
    saveStatus.status === "saving" ||
    saveStatus.status === "error" ||
    interviewActive;
  const reloadSaved = async () => {
    try {
      await platform.db.reload();
      dirtyTracker.clear();
      setSaveStatus(platform.db.getSaveStatus());
      setRefreshKey((n) => n + 1);
    } catch (error) {
      message.error(errorText(t, error));
    }
  };

  return (
    <V3Context.Provider value={contextValue}>
      <AppShellScaffold
        menuItems={menuItems}
        selectedKey={key}
        pageLabelKey={labelKey}
        pageTitle={pageTitle}
        shellTitle={V3.lite_shell_title}
        brandCaption={V3.lite_brand_caption}
        headerActions={
          <V3Header
            saveStatus={saveStatus}
            mode={mode}
            onModeChange={changeMode}
            onOpen={open}
            dark={dark}
            onToggleTheme={toggleTheme}
          />
        }
        onNavigate={navigateFromNav}
        onBrandClick={scrollTop}
        brandTestId="brand-home-link"
        siderCollapsed={siderCollapsed}
        canToggleSider={canToggleSider}
        onToggleSider={() => setFold((v) => !v)}
        mobileNavigationOpen={mobileOpen}
        onOpenMobileNavigation={() => setMobileOpen(true)}
        onCloseMobileNavigation={() => setMobileOpen(false)}
        onOpenGuide={() => setOverlay({ id: "version" })}
        guideTestId="browser-guide-button"
        menuButtonTestId="menu-button"
        mobileDrawerTestId="mobile-nav-drawer"
        contentTestId="scroll-container"
        shellClassName={`prototype${path === "/" ? " at-home" : ""}`}
        contentPrefix={
          <div className="bp-shell-notices">
            <OfflineBanner pwa={platform.pwa} />
            <UpdatePrompt
              pwa={platform.pwa}
              hasUnsavedChanges={updateBlocked}
              otherTabUnsafe={otherTabUnsafe}
              onOpenVersion={() => setOverlay({ id: "version" })}
            />
            {saveStatus.status === "error" ? (
              <Alert
                type="error"
                showIcon
                title={V3.s_e2ff0a5f}
                action={
                  <Space wrap>
                    <Button size="small" onClick={() => void reloadSaved()}>
                      {V3.s_670ee0de}
                    </Button>
                  </Space>
                }
                data-testid="save-error-banner"
              />
            ) : null}
          </div>
        }
      >
        <div className="sheet" key={sheetKey(path, search)}>
          <Outlet />
        </div>
        {small ? (
          <Button
            type="text"
            className="backTop"
            aria-label={V3.s_e03cc0f2}
            icon={<ArrowRightOutlined rotate={-90} />}
            onClick={scrollTop}
          />
        ) : null}
      </AppShellScaffold>
      {ack !== null ? <V3Overlays /> : null}
    </V3Context.Provider>
  );
}
