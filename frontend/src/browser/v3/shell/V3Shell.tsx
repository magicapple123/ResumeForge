// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../i18n/messages/browser/v3/browserV3";
/** Browser v3 shell: desktop AppShellScaffold + prototype header/nav/overlays and real local state. */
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
import type { DatasetSummary, SaveStatus } from "../../core/model";
import { OfflineBanner, UpdatePrompt } from "../../features/pwa";
import { useBrowserPlatform } from "../../platform/context";
import { browserPageLabelKey } from "../../ui/browserNavigation";
import { dirtyTracker } from "../../ui/dirtyTracker";
import { errorText } from "../../ui/errorText";
import { V3Context, type GlobalOverlay, type ThemeMode, type V3ContextValue } from "../ui/context";
import { DESKTOP_ONLY, NAV } from "./nav";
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
  if (path.startsWith("/claims/")) return "/claims";
  return "/";
}

function navLabel(item: { key: string; name: string }) {
  return (
    <span className="navitem">
      <span>{item.name}</span>
      {DESKTOP_ONLY[item.key] ? <span className="edition">{V3.s_875cda85}</span> : null}
    </span>
  );
}

export default function V3Shell() {
  const platform = useBrowserPlatform();
  const { message, modal } = App.useApp();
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
  const [datasets, setDatasets] = useState<DatasetSummary[]>([]);
  const [activeId, setActiveId] = useState(platform.datasets.activeId());
  const [switching, setSwitching] = useState(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>(platform.db.getSaveStatus());
  const [refreshKey, setRefreshKey] = useState(0);
  const [ack, setAck] = useState<boolean | null>(null);
  const ackShown = useRef(false);

  const path = location.pathname;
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
    if (id === "guide" || id === "start") setOverlay({ id });
    else setOverlay({ id, item });
  }, []);
  const close = useCallback(() => setOverlay(null), []);

  // Datasets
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
    const offDatasets = platform.datasets.subscribe(() => void reloadDatasets());
    const offSave = platform.db.subscribeSave((status) => setSaveStatus(status));
    return () => {
      offDatasets();
      offSave();
    };
  }, [platform, reloadDatasets]);

  // Onboarding acknowledgement
  useEffect(() => {
    let alive = true;
    void platform.prefs
      .get<string | null>("onboardingAcknowledgedAt", null)
      .then((value) => {
        if (!alive) return;
        setAck(Boolean(value));
        if (!value && !ackShown.current) {
          ackShown.current = true;
          setOverlay({ id: "start" });
        }
      })
      .catch(() => {
        if (alive) setAck(false);
      });
    return () => {
      alive = false;
    };
  }, [platform]);

  // Route changes: close transient UI, reset scroll.
  useEffect(() => {
    setMobileOpen(false);
    setOverlay(null);
    document.getElementById("main-content")?.scrollTo(0, 0);
  }, [path, search]);

  // has-scrolled marker for the mobile back-to-top button
  useEffect(() => {
    const main = document.getElementById("main-content");
    if (!main) return;
    const check = () => main.classList.toggle("has-scrolled", main.scrollTop > 140);
    check();
    main.addEventListener("scroll", check, { passive: true });
    return () => main.removeEventListener("scroll", check);
  }, [path, search]);

  // Global search shortcut
  useEffect(() => {
    const fn = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        if (document.querySelector(".resume-zoom-workbench-wrap")) return;
        event.preventDefault();
        go("/search");
      }
    };
    window.addEventListener("keydown", fn);
    return () => window.removeEventListener("keydown", fn);
  }, [go]);

  useEffect(() => {
    if (!small) setMobileOpen(false);
  }, [small]);

  const switchDataset = useCallback(
    async (id: string) => {
      if (id === activeId || switching) return;
      const proceed = async () => {
        setSwitching(true);
        try {
          await platform.datasets.activate(id);
          await reloadDatasets();
          setActiveId(platform.datasets.activeId());
          dirtyTracker.clear();
          setRefreshKey((n) => n + 1);
          setMobileOpen(false);
          message.success(V3.s_0ffb6eb5);
        } catch (error) {
          message.error(errorText(t, error));
        } finally {
          setSwitching(false);
        }
      };
      if (dirtyTracker.isDirty()) {
        modal.confirm({
          title: V3.s_e7eef1cf,
          content: V3.s_62caa73f,
          okText: V3.s_49c3c4c8,
          cancelText: V3.s_4d0b4688,
          onOk: () => proceed(),
        });
        return;
      }
      await proceed();
    },
    [activeId, switching, platform, reloadDatasets, dirtyTracker, message, modal, t],
  );

  const changeMode = useCallback((next: ThemeMode) => {
    setThemeMode(MODE_TO_STORE[next]);
  }, []);

  const menuItems: MenuProps["items"] = useMemo(() => {
    const primary = NAV.filter((n) => n.group === "primary" && n.key !== "/ai");
    const toItem = (n: (typeof NAV)[number]) => ({
      key: n.key,
      icon: n.icon,
      label: navLabel(n),
      "aria-label": n.name + (DESKTOP_ONLY[n.key] ? V3.s_dd284db2 : ""),
    });
    const items: NonNullable<MenuProps["items"]> = primary.map(toItem);
    const ai = NAV.find((n) => n.key === "/ai");
    if (ai) {
      items.push({ type: "divider", key: "line" });
      items.push(toItem(ai));
    }
    if (small) {
      const searchItem = NAV.find((n) => n.key === "/search");
      if (searchItem) items.push(toItem(searchItem));
      items.push({
        type: "group",
        label: V3.s_cd6fd5dd,
        key: "more",
        children: NAV.filter((n) => n.group === "space" && n.key !== "/search").map(toItem),
      });
    }
    return items;
  }, [small]);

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
  const labelKey = key === path ? browserPageLabelKey(path) : navigationPageLabelKey(path);

  const updateBlocked =
    dirtyTracker.isDirty() || saveStatus.status === "saving" || saveStatus.status === "error";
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
        headerActions={
          <V3Header
            datasets={datasets}
            activeId={activeId}
            switching={switching}
            onSwitchDataset={(id) => void switchDataset(id)}
            saveStatus={saveStatus}
            mode={mode}
            onModeChange={changeMode}
            onOpen={open}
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
        onOpenGuide={() => setOverlay({ id: "guide" })}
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
        <div className="sheet" key={`${path}${search}${activeId}`}>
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
