// SPDX-License-Identifier: Apache-2.0
import { Alert, App, Button, Checkbox, Input, Modal, Space, Statistic, Tag } from "antd";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import EmptyState from "../../../components/common/EmptyState";
import ErrorState from "../../../components/common/ErrorState";
import LoadingBlock from "../../../components/common/LoadingBlock";
import { useI18n } from "../../../i18n/i18nContext";
import type { AutoBackupStatus, BrowserVersionInfo, StorageStatus } from "../../platform/contracts";
import { useBrowserPlatform } from "../../platform/context";
import PageHeader from "../../ui/PageHeader";
import { downloadBlob } from "../../ui/download";
import { errorText } from "../../ui/errorText";

interface Overview {
  profile: number;
  jobs: number;
  resumes: number;
  tracks: number;
  reminders: number;
  attachments: number;
  upcoming: { id: number; title: string; remind_at: string }[];
}

function parseSqlUtc(value: string): Date {
  const text = (value ?? "").trim();
  if (!text) return new Date(NaN);
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(text)) return new Date(text);
  return new Date(`${text.replace(" ", "T")}Z`);
}

function formatTime(value: string | undefined, locale: string): string {
  if (!value) return "—";
  const date = parseSqlUtc(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function formatBytes(value: number | undefined, locale: string): string {
  if (value === undefined || !Number.isFinite(value)) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let amount = value;
  let unit = 0;
  while (amount >= 1024 && unit < units.length - 1) {
    amount /= 1024;
    unit += 1;
  }
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: unit === 0 ? 0 : 1 }).format(amount)} ${units[unit]}`;
}

function reminderBadge(remindAt: string, now: Date): "overdue" | "today" | "upcoming" {
  const date = parseSqlUtc(remindAt);
  if (Number.isNaN(date.getTime())) return "upcoming";
  if (date.getTime() < now.getTime()) return "overdue";
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  return sameDay ? "today" : "upcoming";
}

export default function HomePage() {
  const platform = useBrowserPlatform();
  const { t, locale } = useI18n();
  const { message } = App.useApp();
  const navigate = useNavigate();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [ack, setAck] = useState<boolean | null>(null);
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [checked, setChecked] = useState(false);
  const [backupStatus, setBackupStatus] = useState<AutoBackupStatus | null>(null);
  const [storageStatus, setStorageStatus] = useState<StorageStatus | null>(null);
  const [version, setVersion] = useState<BrowserVersionInfo | null>(null);
  const [exporting, setExporting] = useState(false);
  const [search, setSearch] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [profile, jobs, resumes, tracks, reminders, attachments, upcoming] = await Promise.all([
        platform.db.get<{ count: number }>(
          "SELECT COUNT(*) AS count FROM profile_entry WHERE deleted_at IS NULL",
        ),
        platform.db.get<{ count: number }>(
          "SELECT COUNT(*) AS count FROM job WHERE deleted_at IS NULL",
        ),
        platform.db.get<{ count: number }>(
          "SELECT COUNT(*) AS count FROM resume_record WHERE deleted_at IS NULL",
        ),
        platform.db.get<{ count: number }>(
          "SELECT COUNT(*) AS count FROM application_track WHERE deleted_at IS NULL",
        ),
        platform.db.get<{ count: number }>(
          "SELECT COUNT(*) AS count FROM reminder WHERE deleted_at IS NULL AND status = 'active'",
        ),
        platform.db.get<{ count: number }>("SELECT COUNT(*) AS count FROM user_file"),
        platform.db.all<{ id: number; title: string; remind_at: string }>(
          "SELECT id, title, remind_at FROM reminder WHERE deleted_at IS NULL AND status = 'active' ORDER BY remind_at ASC LIMIT 5",
        ),
      ]);
      setOverview({
        profile: Number(profile?.count ?? 0),
        jobs: Number(jobs?.count ?? 0),
        resumes: Number(resumes?.count ?? 0),
        tracks: Number(tracks?.count ?? 0),
        reminders: Number(reminders?.count ?? 0),
        attachments: Number(attachments?.count ?? 0),
        upcoming: upcoming ?? [],
      });
    } catch (cause) {
      setError(cause);
    } finally {
      setLoading(false);
    }
  }, [platform]);

  const refreshChrome = useCallback(async () => {
    try {
      const [pref, backup, storage] = await Promise.all([
        platform.prefs.get<string | null>("onboardingAcknowledgedAt", null),
        platform.autoBackup.getStatus(),
        platform.storage.getStatus(),
      ]);
      setAck(Boolean(pref));
      setBackupStatus(backup);
      setStorageStatus(storage);
    } catch {
      setAck(false);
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

  const acceptNotice = async () => {
    try {
      await platform.prefs.set("onboardingAcknowledgedAt", new Date().toISOString());
      setAck(true);
      setNoticeOpen(false);
      setChecked(false);
    } catch (cause) {
      message.error(errorText(t, cause));
    }
  };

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

  const now = new Date();
  const pending = backupStatus?.hasPendingChanges ?? false;
  const hasBackup = Boolean(backupStatus?.lastBackupAt);
  const storageKey =
    storageStatus?.permission === "granted"
      ? "browserHome.storagePersistGranted"
      : storageStatus?.permission === "denied"
        ? "browserHome.storagePersistDenied"
        : storageStatus?.permission === "unsupported"
          ? "browserHome.storagePersistUnsupported"
          : "browserHome.storagePersistPrompt";
  const noticeBody = (
    <Space
      direction="vertical"
      size={10}
      style={{ width: "100%" }}
      data-testid="onboarding-content"
    >
      <p style={{ margin: 0 }}>{t("browserHome.onboardingIntro")}</p>
      <ul className="bp-onboarding-list">
        {[1, 2, 3, 4, 5, 6].map((index) => (
          <li key={index}>
            {t(`browserHome.onboardingPoint${index}` as "browserHome.onboardingPoint1")}
          </li>
        ))}
      </ul>
      {ack === false ? (
        <Checkbox
          checked={checked}
          onChange={(event) => setChecked(event.target.checked)}
          data-testid="onboarding-accept-checkbox"
        >
          {t("browserHome.onboardingCheck")}
        </Checkbox>
      ) : null}
    </Space>
  );

  return (
    <div className="bp-page" data-testid="home-page">
      <PageHeader
        title={t("browserHome.title")}
        description={t("browserHome.description")}
        extra={
          <Input.Search
            className="bp-home-search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onSearch={(value) =>
              navigate(value.trim() ? `/search?q=${encodeURIComponent(value.trim())}` : "/search")
            }
            placeholder={t("browserHome.searchPlaceholder")}
            aria-label={t("browserHome.searchAria")}
            enterButton
            data-testid="home-search-input"
          />
        }
      />
      <Alert
        type="info"
        showIcon
        title={t("browserHome.localOnlyTitle")}
        description={t("browserHome.localOnlyBody")}
        action={
          <Button size="small" onClick={() => setNoticeOpen(true)} data-testid="home-open-notice">
            {t("browserHome.reviewRisks")}
          </Button>
        }
        data-testid="home-local-notice"
      />
      {loading && !overview ? <LoadingBlock tip={t("browserHome.loading")} /> : null}
      {error ? (
        <ErrorState
          description={t("browserHome.loadError")}
          onRetry={() => void load()}
          retryLabel={t("browserHome.retry")}
        />
      ) : null}
      {overview ? (
        <>
          <section aria-labelledby="bp-home-quick" className="bp-card">
            <h2 id="bp-home-quick" className="bp-card-title">
              {t("browserHome.quickTitle")}
            </h2>
            <div className="bp-grid">
              {(
                [
                  { key: "ai", to: "/ai" },
                  { key: "jobs", to: "/jobs" },
                  { key: "resumes", to: "/resumes" },
                  { key: "profile", to: "/profile" },
                ] as const
              ).map((item) => (
                <Link
                  key={item.key}
                  to={item.to}
                  className="bp-quick-link"
                  data-testid={`home-quick-${item.key}`}
                >
                  <strong>{t(`browserCommon.home.quick.${item.key}`)}</strong>
                  <span className="bp-muted">{t(`browserCommon.home.quick.${item.key}Desc`)}</span>
                </Link>
              ))}
            </div>
          </section>
          <section aria-labelledby="bp-home-stats" className="bp-card">
            <h2 id="bp-home-stats" className="bp-card-title">
              {t("browserHome.statsTitle")}
            </h2>
            <div className="bp-stats-grid">
              {(["profile", "jobs", "resumes", "tracks", "reminders", "attachments"] as const).map(
                (key) => (
                  <div key={key} className="bp-stat" data-testid={`home-stat-${key}`}>
                    <Statistic
                      title={t(`browserHome.stats.${key}`)}
                      value={overview[key]}
                      suffix={t("browserHome.stats.unit") || undefined}
                    />
                  </div>
                ),
              )}
            </div>
          </section>
          <div className="bp-grid-2">
            <section aria-labelledby="bp-home-reminders" className="bp-card">
              <h2 id="bp-home-reminders" className="bp-card-title">
                {t("browserHome.remindersTitle")}
                <Link to="/tracker" data-testid="home-open-tracker">
                  {t("browserHome.remindersOpen")}
                </Link>
              </h2>
              {overview.upcoming.length === 0 ? (
                <EmptyState
                  description={t("browserHome.remindersEmpty")}
                  actionLabel={t("browserHome.remindersOpen")}
                  onAction={() => navigate("/tracker")}
                />
              ) : (
                <ul className="bp-reminder-list">
                  {overview.upcoming.map((item) => {
                    const badge = reminderBadge(item.remind_at, now);
                    return (
                      <li key={item.id} data-testid={`home-reminder-${item.id}`}>
                        <span>{item.title}</span>
                        <Space size={6}>
                          <span className="bp-muted">{formatTime(item.remind_at, locale)}</span>
                          <Tag
                            color={
                              badge === "overdue" ? "red" : badge === "today" ? "orange" : "blue"
                            }
                          >
                            {t(
                              `browserHome.reminder${badge === "overdue" ? "Overdue" : badge === "today" ? "Today" : "Upcoming"}`,
                            )}
                          </Tag>
                        </Space>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
            <section aria-labelledby="bp-home-backup" className="bp-card">
              <h2 id="bp-home-backup" className="bp-card-title">
                {t("browserHome.backupTitle")}
              </h2>
              <Space direction="vertical" size={8} style={{ width: "100%" }}>
                {hasBackup ? (
                  <span className="bp-muted" data-testid="home-last-backup">
                    {t("browserHome.backupLast", {
                      time: formatTime(backupStatus?.lastBackupAt, locale),
                      method: t(
                        backupStatus?.lastBackupMethod === "auto"
                          ? "browserHome.backupMethodAuto"
                          : "browserHome.backupMethodManual",
                      ),
                    })}
                  </span>
                ) : null}
                <Alert
                  type={pending || !hasBackup ? "warning" : "success"}
                  showIcon
                  title={
                    !hasBackup
                      ? t("browserHome.backupNever")
                      : pending
                        ? t("browserHome.backupPending")
                        : t("browserHome.backupUpToDate")
                  }
                  data-testid="home-backup-state"
                />
                <p className="bp-muted" style={{ margin: 0 }}>
                  {t("browserHome.backupLocalNote")}
                </p>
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
                </Space>
              </Space>
            </section>
          </div>
          <div className="bp-grid-2">
            <section aria-labelledby="bp-home-storage" className="bp-card">
              <h2 id="bp-home-storage" className="bp-card-title">
                {t("browserHome.storageTitle")}
              </h2>
              <Space direction="vertical" size={6}>
                <span data-testid="home-storage-usage">
                  {storageStatus?.usageBytes !== undefined &&
                  storageStatus?.quotaBytes !== undefined
                    ? t("browserHome.storageUsage", {
                        used: formatBytes(storageStatus.usageBytes, locale),
                        quota: formatBytes(storageStatus.quotaBytes, locale),
                      })
                    : t("browserHome.storageEstimateUnknown")}
                </span>
                <span className="bp-muted" data-testid="home-storage-persist">
                  {t(storageKey)}
                </span>
                <div>
                  <Button onClick={() => navigate("/settings")} data-testid="home-manage-data">
                    {t("browserHome.storageManage")}
                  </Button>
                </div>
              </Space>
            </section>
            <section
              aria-labelledby="bp-home-version"
              className="bp-card"
              data-testid="home-version-card"
            >
              <h2 id="bp-home-version" className="bp-card-title">
                {t("browserHome.versionTitle")}{" "}
                <Tag color="blue">{t("browserCommon.previewBadge")}</Tag>
              </h2>
              <Space direction="vertical" size={6}>
                <span>
                  {t("browserHome.versionLine", {
                    version: version?.browserVersion ?? "—",
                    commit: version?.commit ?? "—",
                  })}
                </span>
                <span className="bp-muted">
                  {version?.latestDesktopRelease
                    ? t("browserHome.versionRelease", { release: version.latestDesktopRelease })
                    : t("browserHome.versionReleaseUnknown")}
                </span>
                <div>
                  <Button
                    onClick={() => window.dispatchEvent(new Event("rf-open-version"))}
                    data-testid="home-open-version"
                  >
                    {t("browserHome.versionOpen")}
                  </Button>
                </div>
              </Space>
            </section>
          </div>
        </>
      ) : null}

      <Modal
        open={ack === false || noticeOpen}
        title={t("browserHome.onboardingTitle")}
        onCancel={() => {
          if (ack === true) setNoticeOpen(false);
        }}
        closable={ack === true}
        mask={{ closable: ack === true }}
        footer={
          ack === false
            ? [
                <Button
                  key="accept"
                  type="primary"
                  disabled={!checked || undefined}
                  onClick={() => void acceptNotice()}
                  data-testid="onboarding-accept-button"
                >
                  {t("browserHome.onboardingAccept")}
                </Button>,
              ]
            : null
        }
        width={640}
        data-testid="onboarding-modal"
      >
        {noticeBody}
      </Modal>
    </div>
  );
}
