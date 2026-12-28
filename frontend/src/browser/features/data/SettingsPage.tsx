// SPDX-License-Identifier: Apache-2.0
/** Browser settings: local storage, datasets, backup, recovery and version in the desktop settings layout. */
import {
  CloudDownloadOutlined,
  DatabaseOutlined,
  HddOutlined,
  HistoryOutlined,
  InfoCircleOutlined,
  SyncOutlined,
} from "@ant-design/icons";
import { Alert, App, Button, Card, Select, Space, Tag } from "antd";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useI18n } from "../../../i18n/i18nContext";
import type { MessageKey } from "../../../i18n";
import type { BrowserVersionInfo, StorageStatus } from "../../platform/contracts";
import { useBrowserPlatform } from "../../platform/context";
import PageHeader from "../../ui/PageHeader";
import { errorText } from "../../ui/errorText";
import { formatBytes, formatDateTime } from "../../ui/format";
import AutoBackupPanel from "./AutoBackupPanel";
import BackupPanel from "./BackupPanel";
import DatasetsPanel from "./DatasetsPanel";
import RecoveryHistoryPanel from "./RecoveryHistoryPanel";
import "./settings.css";

interface SettingsNavEntry {
  id: string;
  labelKey: MessageKey;
  icon: ReactNode;
}

const GROUPS: { labelKey: MessageKey; entries: SettingsNavEntry[] }[] = [
  {
    labelKey: "browserData.nav.group.data",
    entries: [
      { id: "storage", labelKey: "browserData.nav.storage", icon: <HddOutlined /> },
      { id: "datasets", labelKey: "browserData.nav.datasets", icon: <DatabaseOutlined /> },
      { id: "backup", labelKey: "browserData.nav.backup", icon: <CloudDownloadOutlined /> },
      { id: "auto-backup", labelKey: "browserData.nav.autoBackup", icon: <SyncOutlined /> },
      { id: "recovery", labelKey: "browserData.nav.recovery", icon: <HistoryOutlined /> },
    ],
  },
  {
    labelKey: "browserData.nav.group.browser",
    entries: [{ id: "version", labelKey: "browserData.nav.version", icon: <InfoCircleOutlined /> }],
  },
];
const NAV_IDS = GROUPS.flatMap((group) => group.entries.map((entry) => entry.id));

export default function SettingsPage() {
  const platform = useBrowserPlatform();
  const { t, locale } = useI18n();
  const { message } = App.useApp();
  const navigate = useNavigate();
  const [storage, setStorage] = useState<StorageStatus | null>(null);
  const [requesting, setRequesting] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [version, setVersion] = useState<BrowserVersionInfo | null>(null);
  const [canInstall, setCanInstall] = useState(platform.pwa.canInstall());
  const [activeSection, setActiveSection] = useState("storage");

  const loadStorage = useCallback(async () => {
    try {
      setStorage(await platform.storage.getStatus());
    } catch (cause) {
      setError(cause);
    }
  }, [platform]);

  useEffect(() => {
    void loadStorage();
    let cancelled = false;
    void platform.version.getInfo().then((info) => {
      if (!cancelled) setVersion(info);
    });
    const off = platform.pwa.subscribeInstall(setCanInstall);
    return () => {
      cancelled = true;
      off();
    };
  }, [platform, loadStorage]);

  useEffect(() => {
    const container = document.querySelector('[data-testid="scroll-container"]');
    if (!container) return;
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const top = container.getBoundingClientRect().top + 48;
        let current = NAV_IDS[0];
        for (const id of NAV_IDS) {
          const target = document.getElementById(id);
          if (target && target.getBoundingClientRect().top <= top) current = id;
        }
        setActiveSection(current);
      });
    };
    container.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      container.removeEventListener("scroll", onScroll);
    };
  }, []);

  const jumpTo = (id: string) => {
    setActiveSection(id);
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const requestPersist = async () => {
    setRequesting(true);
    setError(null);
    try {
      const next = await platform.storage.requestPersist();
      setStorage(next);
      if (next.permission === "granted") message.success(t("browserData.storage.requestedGranted"));
      else if (next.permission === "denied")
        message.warning(t("browserData.storage.requestedDenied"));
      else if (next.permission === "unsupported")
        message.info(t("browserData.storage.requestedUnsupported"));
      else message.error(t("browserData.storage.requestedError"));
    } catch (cause) {
      setError(cause);
    } finally {
      setRequesting(false);
    }
  };

  const refreshStorage = async () => {
    try {
      setStorage(await platform.storage.refreshEstimate());
    } catch (cause) {
      setError(cause);
    }
  };

  const storageKey =
    storage?.permission === "granted"
      ? "browserData.storage.granted"
      : storage?.permission === "denied"
        ? "browserData.storage.denied"
        : storage?.permission === "unsupported"
          ? "browserData.storage.unsupported"
          : storage?.permission === "error"
            ? "browserData.storage.error"
            : "browserData.storage.prompt";
  const releaseTag = version?.latestDesktopRelease || "";
  const releaseUrl = version?.desktopReleaseUrl || platform.version.desktopReleasesUrl;

  return (
    <div className="settings-page bp-settings-page" data-testid="settings-page">
      <PageHeader
        title={t("browserData.title")}
        description={t("browserData.description")}
        extra={
          <Button onClick={() => navigate("/ai")} data-testid="settings-open-ai">
            {t("browserData.openAi")}
          </Button>
        }
      />
      <Alert
        type="info"
        showIcon
        title={t("browserData.localTitle")}
        description={t("browserData.localBody")}
        data-testid="settings-local-notice"
      />
      {error ? (
        <Alert
          type="error"
          showIcon
          closable
          onClose={() => setError(null)}
          title={errorText(t, error)}
          data-testid="settings-error"
        />
      ) : null}

      <div className="settings-shell">
        <aside className="settings-sidebar">
          <nav className="settings-nav" aria-label={t("browserData.nav.aria")}>
            {GROUPS.map((group) => (
              <div className="settings-nav-group" key={group.labelKey}>
                <div className="settings-nav-group-title">{t(group.labelKey)}</div>
                {group.entries.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className="settings-nav-item"
                    data-section={entry.id}
                    aria-current={activeSection === entry.id ? "page" : undefined}
                    onClick={() => jumpTo(entry.id)}
                    data-testid={`settings-nav-${entry.id}`}
                  >
                    <span className="settings-nav-icon" aria-hidden="true">
                      {entry.icon}
                    </span>
                    {t(entry.labelKey)}
                  </button>
                ))}
              </div>
            ))}
          </nav>
          <div className="settings-nav-mobile">
            <Select
              className="settings-nav-mobile-select"
              value={activeSection}
              onChange={(value: string) => jumpTo(value)}
              aria-label={t("browserData.nav.aria")}
              options={GROUPS.map((group) => ({
                label: t(group.labelKey),
                options: group.entries.map((entry) => ({
                  value: entry.id,
                  label: t(entry.labelKey),
                })),
              }))}
            />
          </div>
        </aside>

        <div className="settings-body bp-settings-body">
          <Card className="bp-card" id="storage" data-testid="settings-storage-card">
            <h2 className="bp-card-title">{t("browserData.storage.title")}</h2>
            <p className="bp-muted">{t("browserData.storage.desc")}</p>
            <Space direction="vertical" size={8} style={{ width: "100%" }}>
              <span data-testid="storage-usage">
                {storage?.usageBytes !== undefined && storage?.quotaBytes !== undefined
                  ? t("browserData.storage.usage", {
                      used: formatBytes(storage.usageBytes, locale),
                      quota: formatBytes(storage.quotaBytes, locale),
                      percent: Math.round(storage.usagePercent ?? 0),
                    })
                  : t("browserData.storage.usageUnknown")}
              </span>
              {storage?.estimatedAt ? (
                <span className="bp-muted">
                  {t("browserData.storage.estimatedAt", {
                    time: formatDateTime(storage.estimatedAt, locale),
                  })}
                </span>
              ) : null}
              <div>
                <Tag
                  color={
                    storage?.permission === "granted"
                      ? "green"
                      : storage?.permission === "denied"
                        ? "orange"
                        : "default"
                  }
                  data-testid="storage-persist-status"
                >
                  {t(storageKey as "browserData.storage.granted")}
                </Tag>
              </div>
              <Space wrap>
                <Button
                  type="primary"
                  loading={requesting || undefined}
                  disabled={
                    !storage?.persistenceSupported || storage?.permission === "granted" || undefined
                  }
                  onClick={() => void requestPersist()}
                  data-testid="storage-persist-button"
                >
                  {requesting
                    ? t("browserData.storage.requesting")
                    : t("browserData.storage.request")}
                </Button>
                <Button onClick={() => void refreshStorage()} data-testid="storage-refresh-button">
                  {t("browserData.storage.refresh")}
                </Button>
              </Space>
            </Space>
          </Card>

          <DatasetsPanel />
          <BackupPanel />
          <AutoBackupPanel />
          <RecoveryHistoryPanel />

          <Card className="bp-card" id="version" data-testid="settings-version-card">
            <h2 className="bp-card-title">
              {t("browserData.version.title")}{" "}
              <Tag color="blue" bordered={false}>
                {t("browserCommon.previewBadge")}
              </Tag>
            </h2>
            <p className="bp-muted">{t("browserData.version.desc")}</p>
            <Space direction="vertical" size={8} style={{ width: "100%" }}>
              <span>
                {t("browserHome.versionLine", {
                  version: version?.browserVersion ?? "—",
                  commit: version?.commit ?? "—",
                })}
              </span>
              <span className="bp-muted">
                {releaseTag
                  ? t("browserData.version.release", { release: releaseTag })
                  : t("browserData.version.releaseUnknown")}
              </span>
              <span className="bp-muted">
                {t("browserData.version.minFormat", { format: version?.minDataFormat ?? 7 })} ·{" "}
                {t("browserData.version.minDesktop", {
                  version: version?.minDesktopVersion ?? "2.6.6",
                })}
              </span>
              <Space wrap>
                <Button
                  type="primary"
                  onClick={() => window.dispatchEvent(new Event("rf-open-version"))}
                  data-testid="settings-open-version"
                >
                  {t("browserData.version.open")}
                </Button>
                {canInstall ? (
                  <Button
                    onClick={() => void platform.pwa.promptInstall()}
                    data-testid="settings-install-button"
                  >
                    {t("browserData.version.install")}
                  </Button>
                ) : null}
                <Button
                  href={releaseUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="settings-desktop-releases"
                >
                  {t("browserData.version.desktopLink")}
                </Button>
              </Space>
            </Space>
          </Card>
        </div>
      </div>
    </div>
  );
}
