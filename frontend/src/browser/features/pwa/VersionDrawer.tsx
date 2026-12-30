// SPDX-License-Identifier: Apache-2.0
/** Read-mostly version & update drawer: browser build metadata, latest desktop release, diff summary and safe update controls. */
import { Alert, Button, Drawer, Typography } from "antd";
import EmptyState from "../../../components/common/EmptyState";
import LoadingBlock from "../../../components/common/LoadingBlock";
import { useI18n } from "../../../i18n/i18nContext";
import { BROWSER_RELEASES_URL, safeDesktopReleaseUrl } from "../../core/version";
import type { PwaPort, VersionPort } from "../../platform/contracts";
import { InstallButton } from "./InstallButton";
import { usePwaUi } from "./usePwaUi";
import { useUpdateActions } from "./useUpdateActions";
import { useVersionInfo } from "./useVersionInfo";
import { isWarningNotice, updateStatusKey } from "./updateStatus";
import type { UnsavedChangesInput } from "./updateGuard";
import "./pwa.css";

type StatusAlertType = "success" | "info" | "warning" | "error";

function statusAlertType(key: string): StatusAlertType {
  if (key === "browserPwa.update.status.latest") return "success";
  if (key === "browserPwa.update.status.offline") return "warning";
  if (key === "browserPwa.update.status.error" || key === "browserPwa.update.status.applyError") {
    return "error";
  }
  return "info";
}

function formatBuiltAt(iso: string, locale: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(
      date,
    );
  } catch {
    return date.toISOString();
  }
}

export interface VersionDrawerProps {
  open: boolean;
  onClose: () => void;
  version: VersionPort;
  pwa: PwaPort;
  hasUnsavedChanges?: UnsavedChangesInput;
  onSaveBeforeUpdate?: () => boolean | Promise<boolean>;
  otherTabUnsafe?: () => boolean | Promise<boolean>;
  /** Invoked by the Later button; defaults to closing the drawer. */
  onLaterUpdate?: () => void;
}

export function VersionDrawer({
  open,
  onClose,
  version,
  pwa,
  hasUnsavedChanges,
  onSaveBeforeUpdate,
  otherTabUnsafe,
  onLaterUpdate,
}: VersionDrawerProps) {
  const { t, locale } = useI18n();
  const { offline, update } = usePwaUi(pwa);
  const actions = useUpdateActions({
    pwa,
    hasUnsavedChanges,
    saveBeforeUpdate: onSaveBeforeUpdate,
    otherTabUnsafe,
  });
  const { info, loading, failed, reload } = useVersionInfo(version, open);
  const unknown = t("browserPwa.version.unknown");
  const statusKey = updateStatusKey(update, offline);
  const noticeType = isWarningNotice(actions.noticeKey) ? "warning" : "error";
  const releasesUrl = safeDesktopReleaseUrl(
    version.desktopReleasesUrl || info?.desktopReleaseUrl || BROWSER_RELEASES_URL,
  );
  const later = onLaterUpdate ?? onClose;
  const ready = Boolean(info) && !failed;
  const summaryItems = info?.summary.items ?? [];
  const builtAtText = info?.builtAt ? formatBuiltAt(info.builtAt, locale) : "";

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={t("browserPwa.drawer.title")}
      size="min(420px, 100vw)"
    >
      <div className="bp-pwa" data-testid="version-drawer">
        <Alert
          type="warning"
          showIcon
          title={t("browserPwa.previewBadge")}
          description={t("browserPwa.previewNotice")}
        />

        {loading ? <LoadingBlock minHeight={120} /> : null}
        {!loading && !ready ? (
          <Alert
            type="error"
            showIcon
            title={t("browserPwa.update.loadFailed")}
            action={
              <Button
                size="small"
                autoInsertSpace={false}
                data-testid="version-retry"
                onClick={reload}
              >
                {t("browserPwa.update.retry")}
              </Button>
            }
          />
        ) : null}

        {!loading && ready && info ? (
          <>
            <section className="bp-pwa-section" aria-label={t("browserPwa.section.build")}>
              <Typography.Title level={5} className="bp-pwa-section-title">
                {t("browserPwa.section.build")}
              </Typography.Title>
              <dl className="bp-pwa-kv">
                <div className="bp-pwa-kv-row">
                  <dt className="bp-pwa-kv-label">{t("browserPwa.version.browserVersion")}</dt>
                  <dd className="bp-pwa-kv-value">
                    <Typography.Text code data-testid="version-browser">
                      {info.browserVersion || unknown}
                    </Typography.Text>
                  </dd>
                </div>
                <div className="bp-pwa-kv-row">
                  <dt className="bp-pwa-kv-label">{t("browserPwa.version.appVersion")}</dt>
                  <dd className="bp-pwa-kv-value">{info.appVersion || unknown}</dd>
                </div>
                <div className="bp-pwa-kv-row">
                  <dt className="bp-pwa-kv-label">{t("browserPwa.version.commit")}</dt>
                  <dd className="bp-pwa-kv-value">
                    <Typography.Text code data-testid="version-commit">
                      {info.commit || unknown}
                    </Typography.Text>
                  </dd>
                </div>
                <div className="bp-pwa-kv-row">
                  <dt className="bp-pwa-kv-label">{t("browserPwa.version.builtAt")}</dt>
                  <dd className="bp-pwa-kv-value">
                    <time dateTime={info.builtAt || undefined}>{builtAtText || unknown}</time>
                  </dd>
                </div>
              </dl>
            </section>

            <section className="bp-pwa-section" aria-label={t("browserPwa.section.desktop")}>
              <Typography.Title level={5} className="bp-pwa-section-title">
                {t("browserPwa.section.desktop")}
              </Typography.Title>
              <dl className="bp-pwa-kv">
                <div className="bp-pwa-kv-row">
                  <dt className="bp-pwa-kv-label">{t("browserPwa.desktop.latest")}</dt>
                  <dd className="bp-pwa-kv-value" data-testid="version-release">
                    {info.latestDesktopRelease || t("browserPwa.desktop.none")}
                  </dd>
                </div>
              </dl>
              <div className="bp-pwa-actions">
                <Button
                  type="link"
                  href={releasesUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="version-release-link"
                >
                  {t("browserPwa.desktop.link")}
                </Button>
              </div>
            </section>

            <section className="bp-pwa-section" aria-label={t("browserPwa.section.summary")}>
              <Typography.Title level={5} className="bp-pwa-section-title">
                {t("browserPwa.section.summary")}
              </Typography.Title>
              {summaryItems.length === 0 ? (
                <div data-testid="version-differences-empty">
                  <EmptyState inline description={t("browserPwa.summary.empty")} />
                </div>
              ) : (
                <ul className="bp-pwa-list" role="list" data-testid="version-differences">
                  {summaryItems.map((item, index) => (
                    <li key={`${index}-${item}`}>{item}</li>
                  ))}
                </ul>
              )}
            </section>

            <section className="bp-pwa-section" aria-label={t("browserPwa.section.compat")}>
              <Typography.Title level={5} className="bp-pwa-section-title">
                {t("browserPwa.section.compat")}
              </Typography.Title>
              <dl className="bp-pwa-kv">
                <div className="bp-pwa-kv-row">
                  <dt className="bp-pwa-kv-label">{t("browserPwa.compat.minDataFormat")}</dt>
                  <dd className="bp-pwa-kv-value">{info.minDataFormat}</dd>
                </div>
                <div className="bp-pwa-kv-row">
                  <dt className="bp-pwa-kv-label">{t("browserPwa.compat.minDesktopVersion")}</dt>
                  <dd className="bp-pwa-kv-value">{info.minDesktopVersion || unknown}</dd>
                </div>
              </dl>
            </section>
          </>
        ) : null}

        <section className="bp-pwa-section" aria-label={t("browserPwa.section.update")}>
          <Typography.Title level={5} className="bp-pwa-section-title">
            {t("browserPwa.section.update")}
          </Typography.Title>
          <Alert
            className="bp-pwa-status"
            type={statusAlertType(statusKey)}
            showIcon
            title={t(statusKey)}
          />
          <div className="bp-pwa-actions">
            <Button
              onClick={() => void actions.check()}
              loading={actions.checking}
              disabled={update.activating || undefined}
              data-testid="version-check-update"
            >
              {t("browserPwa.update.check")}
            </Button>
            <InstallButton pwa={pwa} testId="version-install" />
          </div>
          {update.updateAvailable ? (
            <div className="bp-pwa-actions">
              <Button
                type="primary"
                onClick={() => void actions.apply()}
                loading={actions.applying || update.activating}
                disabled={update.activating || undefined}
                data-testid="version-update-now"
              >
                {t("browserPwa.update.apply")}
              </Button>
              <Button
                autoInsertSpace={false}
                data-testid="version-update-later"
                onClick={later}
                disabled={update.activating || undefined}
              >
                {t("browserPwa.update.later")}
              </Button>
            </div>
          ) : null}
          {actions.noticeKey ? (
            <Alert type={noticeType} showIcon title={t(actions.noticeKey)} />
          ) : null}
        </section>
      </div>
    </Drawer>
  );
}
