// SPDX-License-Identifier: Apache-2.0
import {
  FileTextOutlined,
  FunnelPlotOutlined,
  HomeOutlined,
  InboxOutlined,
  MenuOutlined,
  MessageOutlined,
  ProfileOutlined,
  SearchOutlined,
  SettingOutlined,
  SolutionOutlined,
} from "@ant-design/icons";
import { Alert, App, Button, Drawer, Input, Layout, Menu, Select, Space, Tag } from "antd";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import { APP_NAME_EN } from "../../config";
import { useI18n } from "../../i18n/i18nContext";
import { LOCALE_ENDONYM } from "../../i18n/localeTypes";
import { selectLocale } from "../../i18n/localeStore";
import type { DatasetSummary, SaveStatus } from "../core/model";
import {
  InstallButton,
  OfflineBanner,
  UpdatePrompt,
  VersionBadge,
  VersionDrawer,
} from "../features/pwa";
import { useBrowserPlatform } from "../platform/context";
import { dirtyTracker } from "./dirtyTracker";
import { errorText } from "./errorText";

const { Sider, Header, Content } = Layout;

const NAV: {
  key: string;
  icon: ReactNode;
  labelKey: Parameters<ReturnType<typeof useI18n>["t"]>[0];
}[] = [
  { key: "/", icon: <HomeOutlined />, labelKey: "browserCommon.nav.home" },
  { key: "/profile", icon: <ProfileOutlined />, labelKey: "browserCommon.nav.profile" },
  { key: "/jobs", icon: <SearchOutlined />, labelKey: "browserCommon.nav.jobs" },
  { key: "/resumes", icon: <FileTextOutlined />, labelKey: "browserCommon.nav.resumes" },
  { key: "/tracker", icon: <FunnelPlotOutlined />, labelKey: "browserCommon.nav.tracker" },
  { key: "/interview", icon: <SolutionOutlined />, labelKey: "browserCommon.nav.interview" },
  { key: "/ai", icon: <MessageOutlined />, labelKey: "browserCommon.nav.ai" },
  { key: "/materials", icon: <InboxOutlined />, labelKey: "browserCommon.nav.materials" },
  { key: "/search", icon: <SearchOutlined />, labelKey: "browserCommon.nav.search" },
  { key: "/settings", icon: <SettingOutlined />, labelKey: "browserCommon.nav.settings" },
];

function activeNavKey(pathname: string): string {
  if (pathname === "/") return "/";
  const match = [...NAV]
    .filter((item) => item.key !== "/")
    .sort((a, b) => b.key.length - a.key.length)
    .find((item) => pathname === item.key || pathname.startsWith(`${item.key}/`));
  return match?.key ?? "/";
}

function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(max-width: 899px)").matches,
  );
  useEffect(() => {
    const media = window.matchMedia("(max-width: 899px)");
    const update = () => setNarrow(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return narrow;
}

export default function BrowserShell() {
  const platform = useBrowserPlatform();
  const { t, locale } = useI18n();
  const { message } = App.useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const narrow = useNarrow();
  const [datasets, setDatasets] = useState<DatasetSummary[]>([]);
  const [activeId, setActiveId] = useState(platform.datasets.activeId());
  const [switching, setSwitching] = useState(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>(platform.db.getSaveStatus());
  const [hideSaveError, setHideSaveError] = useState(false);
  const [dirty, setDirty] = useState(dirtyTracker.isDirty());
  const [mobileOpen, setMobileOpen] = useState(false);
  const [versionOpen, setVersionOpen] = useState(false);
  const [query, setQuery] = useState("");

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
    setMobileOpen(false);
  }, [location.pathname, location.search]);
  useEffect(() => {
    const openVersion = () => setVersionOpen(true);
    window.addEventListener("rf-open-version", openVersion);
    return () => window.removeEventListener("rf-open-version", openVersion);
  }, []);
  useEffect(() => {
    if (!narrow) setMobileOpen(false);
  }, [narrow]);

  const navItems = useMemo(
    () => NAV.map((item) => ({ key: item.key, icon: item.icon, label: t(item.labelKey) })),
    [t],
  );
  const selectedKey = activeNavKey(location.pathname);
  const pageLabel = t(
    NAV.find((item) => item.key === selectedKey)?.labelKey ?? "browserCommon.nav.home",
  );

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

  const submitSearch = (value: string) => {
    const cleaned = value.trim();
    navigate(cleaned ? `/search?q=${encodeURIComponent(cleaned)}` : "/search");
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
    const next = locale === "zh-CN" ? "en-US" : "zh-CN";
    selectLocale(next);
  };
  const datasetSelect = (
    <Select
      aria-label={t("browserCommon.shell.datasetLabel")}
      data-testid="dataset-select"
      value={activeId}
      loading={switching}
      disabled={switching || undefined}
      onChange={(value) => void switchDataset(value)}
      options={datasets.map((item) => ({ value: item.id, label: item.name }))}
      style={{ width: "100%" }}
      popupMatchSelectWidth={false}
    />
  );
  const saveLabel = t(`browserCommon.save.${saveStatus.status}` as const);
  const saveColor =
    saveStatus.status === "error"
      ? "error"
      : saveStatus.status === "saved"
        ? "success"
        : saveStatus.status === "saving"
          ? "processing"
          : "default";

  const nav = (
    <Menu
      className="bp-nav-menu"
      mode="inline"
      selectedKeys={[selectedKey]}
      items={navItems}
      onClick={({ key }) => {
        navigate(key);
        setMobileOpen(false);
      }}
      aria-label={t("browserCommon.shell.navigation")}
    />
  );

  return (
    <Layout className="bp-layout">
      <a className="bp-skip-link" href="#bp-main">
        {t("browserCommon.shell.skipToContent")}
      </a>
      {!narrow ? (
        <Sider width={236} className="bp-sider" theme="light">
          <Link to="/" className="bp-brand" aria-label={t("browserCommon.shell.homeLink")}>
            <span className="bp-brand-mark" aria-hidden="true">
              {APP_NAME_EN.slice(0, 2)}
            </span>
            <span>{APP_NAME_EN}</span>
          </Link>
          <div className="bp-sider-nav">{nav}</div>
          <div className="bp-sider-foot">
            <span className="bp-muted bp-dataset-label">
              {t("browserCommon.shell.datasetLabel")}
            </span>
            <div>{datasetSelect}</div>
            <Button block onClick={() => setVersionOpen(true)} data-testid="version-open-button">
              {t("browserPwa.drawer.title")}
            </Button>
            <InstallButton pwa={platform.pwa} block />
            <span className="bp-muted bp-foot-note">{t("browserCommon.shell.localFoot")}</span>
          </div>
        </Sider>
      ) : null}
      <Layout>
        <Header className="bp-header">
          {narrow ? (
            <Button
              type="text"
              icon={<MenuOutlined />}
              aria-label={t("browserCommon.shell.openMenu")}
              onClick={() => setMobileOpen(true)}
              data-testid="menu-button"
              className="bp-touch-target"
            />
          ) : null}
          <Link
            to="/"
            className="bp-brand bp-brand-header"
            aria-label={t("browserCommon.shell.homeLink")}
          >
            <span className="bp-brand-mark" aria-hidden="true">
              {APP_NAME_EN.slice(0, 2)}
            </span>
            <span className="bp-hide-mobile">{APP_NAME_EN}</span>
          </Link>
          <span className="bp-hide-mobile bp-current-page">{pageLabel}</span>
          <div className="bp-header-spacer" />
          <Input.Search
            className="bp-header-search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onSearch={submitSearch}
            placeholder={t("browserCommon.shell.searchPlaceholder")}
            aria-label={t("browserCommon.shell.searchAria")}
            allowClear
            enterButton
            data-testid="global-search-input"
          />
          <VersionBadge version={platform.version} onOpen={() => setVersionOpen(true)} />
          <Tag
            color={saveColor}
            className="bp-save-pill"
            data-testid="save-status"
            data-status={saveStatus.status}
          >
            {saveLabel}
          </Tag>
          <Button
            type="text"
            onClick={toggleLocale}
            data-testid="language-toggle"
            aria-label={`${t("browserCommon.shell.language")}: ${LOCALE_ENDONYM[locale]}`}
          >
            {LOCALE_ENDONYM[locale]}
          </Button>
        </Header>
        <Content className="bp-content">
          <div className="bp-page">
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
            <main id="bp-main" tabIndex={-1} className="bp-main-outlet">
              <Outlet key={activeId} />
            </main>
          </div>
        </Content>
      </Layout>

      <Drawer
        open={mobileOpen}
        onClose={() => setMobileOpen(false)}
        title={t("browserCommon.shell.mobileTitle")}
        footer={null}
        size="default"
        data-testid="mobile-nav-drawer"
      >
        <Space direction="vertical" size={14} style={{ width: "100%" }}>
          {nav}
          <div>
            <div className="bp-muted bp-dataset-label">{t("browserCommon.shell.datasetLabel")}</div>
            {datasetSelect}
          </div>
          <Button
            block
            onClick={() => {
              setMobileOpen(false);
              setVersionOpen(true);
            }}
          >
            {t("browserPwa.drawer.title")}
          </Button>
          <InstallButton pwa={platform.pwa} block />
          <span className="bp-muted">{t("browserCommon.shell.localFoot")}</span>
        </Space>
      </Drawer>

      <VersionDrawer
        open={versionOpen}
        onClose={() => setVersionOpen(false)}
        version={platform.version}
        pwa={platform.pwa}
        hasUnsavedChanges={updateBlocked}
        onLaterUpdate={() => setVersionOpen(false)}
      />
    </Layout>
  );
}
