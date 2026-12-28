// SPDX-License-Identifier: Apache-2.0
/** Browser home: local repository adapter feeding the shared desktop home sections. */
import { BellOutlined, DatabaseOutlined, UserOutlined } from "@ant-design/icons";
import { Alert, App, Button, Card, Col, Row, Space, Typography } from "antd";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import ErrorState from "../../../components/common/ErrorState";
import { FirstDeliveryPanel } from "../../../features/activation/FirstDeliveryPanel";
import { useI18n } from "../../../i18n/i18nContext";
import { HomeTodoCard } from "../../../pages/home/HomeTodoCard";
import { LatestCards } from "../../../pages/home/LatestCards";
import { RemindersCard } from "../../../pages/home/RemindersCard";
import { SearchCard } from "../../../pages/home/SearchCard";
import { ShortcutsCard } from "../../../pages/home/ShortcutsCard";
import { StatsCards } from "../../../pages/home/StatsCards";
import type { AutoBackupStatus, BrowserVersionInfo, StorageStatus } from "../../platform/contracts";
import { useBrowserPlatform } from "../../platform/context";
import { BROWSER_NAVIGATION_ITEMS } from "../../ui/browserNavigation";
import { downloadBlob } from "../../ui/download";
import { errorText } from "../../ui/errorText";
import { formatBytes, formatDateTime } from "../../ui/format";
import CalendarMonth from "../../../features/tracker/CalendarMonth";
import {
  buildBrowserActivationStages,
  buildBrowserTodos,
  loadBrowserHomeSnapshot,
  searchBrowserHome,
  type BrowserHomeSnapshot,
} from "./homeData";

const BROWSER_DEFAULT_SHORTCUTS = [
  "/jobs",
  "/resumes",
  "/tracker",
  "/interview",
  "/ai",
  "/search",
  "/settings",
];

export default function HomePage() {
  const platform = useBrowserPlatform();
  const { t, locale } = useI18n();
  const { message } = App.useApp();
  const navigate = useNavigate();
  const [snapshot, setSnapshot] = useState<BrowserHomeSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [backupStatus, setBackupStatus] = useState<AutoBackupStatus | null>(null);
  const [storageStatus, setStorageStatus] = useState<StorageStatus | null>(null);
  const [version, setVersion] = useState<BrowserVersionInfo | null>(null);
  const [exporting, setExporting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setSnapshot(await loadBrowserHomeSnapshot(platform));
    } catch (cause) {
      setError(cause);
    } finally {
      setLoading(false);
    }
  }, [platform]);

  const refreshChrome = useCallback(async () => {
    try {
      const [backup, storage] = await Promise.all([
        platform.autoBackup.getStatus(),
        platform.storage.getStatus(),
      ]);
      setBackupStatus(backup);
      setStorageStatus(storage);
    } catch {
      // Chrome details are auxiliary; home data errors have their own retry card.
    }
  }, [platform]);

  useEffect(() => {
    void load();
    void refreshChrome();
  }, [load, refreshChrome]);

  useEffect(() => {
    let cancelled = false;
    void platform.version.getInfo().then((info) => {
      if (!cancelled) setVersion(info);
    });
    const offSave = platform.db.subscribeSave((status) => {
      if (status.status === "saved" || status.status === "error") {
        void refreshChrome();
        void load();
      }
    });
    const offBackup = platform.autoBackup.subscribe(setBackupStatus);
    return () => {
      cancelled = true;
      offSave();
      offBackup();
    };
  }, [platform, refreshChrome, load]);

  const exportNow = async () => {
    setExporting(true);
    try {
      const result = await platform.backup.exportAll();
      downloadBlob(result.blob, result.filename);
      message.success(t("browserHome.backupExported", { name: result.filename }));
      await refreshChrome();
    } catch (cause) {
      message.error(errorText(t, cause));
    } finally {
      setExporting(false);
    }
  };

  const localSearch = useCallback(
    (keyword: string) => searchBrowserHome(platform, keyword),
    [platform],
  );

  const hasBackup = Boolean(backupStatus?.lastBackupAt);
  const pending = backupStatus?.hasPendingChanges ?? false;
  const activation = useMemo(
    () => (snapshot ? buildBrowserActivationStages(snapshot, hasBackup, t) : null),
    [snapshot, hasBackup, locale, t],
  );
  const todos = useMemo(
    () =>
      snapshot
        ? buildBrowserTodos(snapshot, t).map((item) => ({
            ...item,
            icon: item.key === "profile" ? <UserOutlined /> : <BellOutlined />,
          }))
        : [],
    [snapshot, locale, t],
  );

  const storageKey =
    storageStatus?.permission === "granted"
      ? "browserHome.storagePersistGranted"
      : storageStatus?.permission === "denied"
        ? "browserHome.storagePersistDenied"
        : storageStatus?.permission === "unsupported"
          ? "browserHome.storagePersistUnsupported"
          : "browserHome.storagePersistPrompt";
  const backupState = !hasBackup
    ? t("browserHome.backupNever")
    : pending
      ? t("browserHome.backupPending")
      : t("browserHome.backupUpToDate");

  return (
    <div className="bp-page browser-home-page" data-testid="home-page">
      {error && snapshot ? (
        <Alert
          type="error"
          showIcon
          title={t("browserHome.loadError")}
          action={
            <Button size="small" onClick={() => void load()}>
              {t("common.retry")}
            </Button>
          }
        />
      ) : null}
      {error && !snapshot && !loading ? (
        <ErrorState
          description={t("browserHome.loadError")}
          onRetry={() => void load()}
          retryLabel={t("browserHome.retry")}
        />
      ) : null}
      {snapshot || loading ? (
        <>
          {activation?.showFirstDelivery ? <FirstDeliveryPanel stages={activation.stages} /> : null}
          <StatsCards stats={snapshot?.stats} loading={loading && !snapshot} />
          <RemindersCard
            reminders={snapshot?.reminders}
            remindersLoading={loading && !snapshot}
            onOpenPopup={() => navigate("/tracker?tab=reminders")}
            renderCalendar={() => (
              <CalendarMonth reminders={snapshot?.reminderRows ?? []} compact />
            )}
          />
          <HomeTodoCard
            loading={loading && !snapshot}
            todos={todos}
            emptyText={t("browserHome.todosEmpty")}
          />
          <ShortcutsCard items={BROWSER_NAVIGATION_ITEMS} defaultKeys={BROWSER_DEFAULT_SHORTCUTS} />
          <SearchCard
            search={localSearch}
            placeholder={t("browserCommon.shell.searchPlaceholder")}
          />
          <LatestCards
            stats={snapshot?.latest}
            applicationHref={(item) => `/tracker?track=${item.id}`}
          />
          <Card
            style={{ marginTop: 16 }}
            title={
              <Space size={8}>
                <DatabaseOutlined />
                <span>{t("browserHome.aux.title")}</span>
              </Space>
            }
            data-testid="home-browser-local-card"
          >
            <Row gutter={[24, 16]}>
              <Col xs={24} lg={12}>
                <Space direction="vertical" size={8} style={{ width: "100%" }}>
                  <Typography.Text strong>{t("browserHome.aux.backupTitle")}</Typography.Text>
                  <Alert
                    type={pending || !hasBackup ? "warning" : "success"}
                    showIcon
                    title={backupState}
                    data-testid="home-backup-state"
                  />
                  {hasBackup ? (
                    <Typography.Text type="secondary" data-testid="home-last-backup">
                      {t("browserHome.backupLast", {
                        time: formatDateTime(backupStatus?.lastBackupAt, locale),
                        method: t(
                          backupStatus?.lastBackupMethod === "auto"
                            ? "browserHome.backupMethodAuto"
                            : "browserHome.backupMethodManual",
                        ),
                      })}
                    </Typography.Text>
                  ) : null}
                  <Typography.Text
                    type="secondary"
                    style={{ fontSize: 12 }}
                    data-testid="home-local-notice"
                  >
                    {t("browserHome.aux.note")}
                  </Typography.Text>
                  <Space wrap>
                    <Button
                      type="primary"
                      loading={exporting}
                      onClick={() => void exportNow()}
                      data-testid="home-export-backup"
                    >
                      {t("browserHome.backupNow")}
                    </Button>
                    <Button onClick={() => navigate("/settings")} data-testid="home-open-settings">
                      {t("browserHome.backupOpen")}
                    </Button>
                    <Button
                      onClick={() => window.dispatchEvent(new Event("rf-open-browser-guide"))}
                      data-testid="home-open-notice"
                    >
                      {t("browserHome.aux.viewGuide")}
                    </Button>
                  </Space>
                </Space>
              </Col>
              <Col xs={24} lg={12}>
                <Space direction="vertical" size={8} style={{ width: "100%" }}>
                  <Typography.Text strong>{t("browserHome.aux.storageTitle")}</Typography.Text>
                  <span data-testid="home-storage-usage">
                    {storageStatus?.usageBytes !== undefined &&
                    storageStatus?.quotaBytes !== undefined
                      ? t("browserHome.storageUsage", {
                          used: formatBytes(storageStatus.usageBytes, locale),
                          quota: formatBytes(storageStatus.quotaBytes, locale),
                        })
                      : t("browserHome.storageEstimateUnknown")}
                  </span>
                  <span data-testid="home-storage-persist">{t(storageKey)}</span>
                  <span data-testid="home-version-card">
                    {t("browserHome.versionLine", {
                      version: version?.browserVersion ?? "—",
                      commit: version?.commit ?? "—",
                    })}
                    {" · "}
                    {version?.latestDesktopRelease
                      ? t("browserHome.versionRelease", {
                          release: version.latestDesktopRelease,
                        })
                      : t("browserHome.versionReleaseUnknown")}
                  </span>
                  <Space wrap>
                    <Button
                      onClick={() => window.dispatchEvent(new Event("rf-open-version"))}
                      data-testid="home-open-version"
                    >
                      {t("browserHome.versionOpen")}
                    </Button>
                    <Button onClick={() => navigate("/settings")} data-testid="home-manage-data">
                      {t("browserHome.storageManage")}
                    </Button>
                  </Space>
                </Space>
              </Col>
            </Row>
          </Card>
        </>
      ) : null}
    </div>
  );
}
