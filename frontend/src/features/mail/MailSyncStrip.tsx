// SPDX-License-Identifier: Apache-2.0
/** Sync status strip: last run, failure reason, paused reauth state and auto-sync interval. */
import { Badge, Button, Select, Tooltip } from "antd";
import { useLocale } from "../../i18n/i18nContext";
import { t } from "../../i18n";
import { formatMailDateTime } from "./mailLabels";
import type { MailPausedAccount, MailSyncStatus, MailView } from "./types";

const INTERVAL_CHOICES = [0, 1, 5, 15];

interface Props {
  status: MailSyncStatus | undefined;
  loading: boolean;
  error: string;
  syncing: boolean;
  view: MailView;
  onIntervalChange: (minutes: number) => void;
  onOpenClassifier: () => void;
  onReauth: (account: MailPausedAccount) => void;
}

// Manual sync lives in the toolbar only (prototype parity): the strip reports state and
// owns the auto-sync interval, so the same action is not offered twice on one screen.
export default function MailSyncStrip({
  status,
  loading,
  error,
  syncing,
  view,
  onIntervalChange,
  onOpenClassifier,
  onReauth,
}: Props) {
  useLocale();
  const interval = status?.interval_minutes ?? 5;
  const autoOn = Boolean(status?.auto_sync_enabled) && interval > 0;
  const pausedAccounts = status?.paused_accounts ?? [];
  const pausedCount = pausedAccounts.length;
  const paused = pausedCount > 0;
  const firstPaused = pausedAccounts[0];
  const failed = status?.last_run && status.last_run.status === "failed";
  const running = syncing || Boolean(status?.running);
  const badgeStatus = running ? "processing" : paused ? "error" : failed ? "warning" : "success";

  return (
    <div className="rf-mail-sync-strip" role="status">
      <Badge status={badgeStatus} />
      <span className="rf-mail-sync-text">
        {running
          ? t("mail.sync.running")
          : paused
            ? t("mail.sync.paused", { count: pausedCount })
            : failed && status?.last_run?.error
              ? t("mail.sync.failed", { reason: status.last_run.error })
              : status?.last_sync_at
                ? t("mail.sync.lastAt", { time: formatMailDateTime(status.last_sync_at) })
                : t("mail.sync.never")}
      </span>
      {paused && firstPaused?.reason ? (
        <Tooltip title={firstPaused.reason}>
          <span className="rf-mail-sync-note">{firstPaused.reason}</span>
        </Tooltip>
      ) : null}
      {failed && !paused ? <span className="rf-mail-sync-note">{t("mail.sync.kept")}</span> : null}
      {error ? <span className="rf-mail-sync-note">{error}</span> : null}
      <span className="rf-mail-sync-spacer" />
      {view === "job" ? (
        <span className="rf-mail-sync-smart">
          {t("mail.list.smartView")}
          <Button size="small" type="link" onClick={onOpenClassifier}>
            {t("mail.context.ruleInfo")}
          </Button>
        </span>
      ) : null}
      {paused ? (
        <Button
          size="small"
          type="primary"
          onClick={() => {
            if (firstPaused) onReauth(firstPaused);
          }}
        >
          {t("mail.accounts.reauth")}
        </Button>
      ) : (
        <span className="rf-mail-sync-auto">
          {autoOn ? t("mail.sync.autoEvery", { minutes: interval }) : t("mail.sync.autoOff")}
        </span>
      )}
      <Tooltip title={t("mail.sync.intervalAria")}>
        <Select
          size="small"
          value={interval}
          loading={loading}
          aria-label={t("mail.sync.intervalAria")}
          className="rf-mail-sync-select"
          options={INTERVAL_CHOICES.map((minutes) => ({
            value: minutes,
            label: minutes === 0 ? t("mail.sync.off") : t("mail.sync.minutes", { minutes }),
          }))}
          onChange={(value) => onIntervalChange(value)}
        />
      </Tooltip>
    </div>
  );
}
