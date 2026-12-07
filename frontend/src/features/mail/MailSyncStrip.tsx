// SPDX-License-Identifier: Apache-2.0
/** Sync status strip: last run, failure reason, manual sync and auto-sync interval. */
import { Badge, Button, Select, Tooltip } from "antd";
import { useLocale } from "../../i18n/i18nContext";
import { t } from "../../i18n";
import { formatMailDateTime } from "./mailLabels";
import type { MailSyncStatus, MailView } from "./types";

const INTERVAL_CHOICES = [0, 1, 5, 15];

interface Props {
  status: MailSyncStatus | undefined;
  loading: boolean;
  error: string;
  syncing: boolean;
  view: MailView;
  onIntervalChange: (minutes: number) => void;
  onOpenClassifier: () => void;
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
}: Props) {
  useLocale();
  const interval = status?.interval_minutes ?? 5;
  const failed = status?.last_run && status.last_run.status === "failed";
  const running = syncing || Boolean(status?.running);

  return (
    <div className="rf-mail-sync-strip" role="status">
      <Badge status={running ? "processing" : failed ? "warning" : "success"} />
      <span className="rf-mail-sync-text">
        {running
          ? t("mail.sync.running")
          : failed && status?.last_run?.error
            ? t("mail.sync.failed", { reason: status.last_run.error })
            : status?.last_sync_at
              ? t("mail.sync.lastAt", { time: formatMailDateTime(status.last_sync_at) })
              : t("mail.sync.never")}
      </span>
      {failed ? <span className="rf-mail-sync-note">{t("mail.sync.kept")}</span> : null}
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
      <span className="rf-mail-sync-auto">
        {interval === 0 ? t("mail.sync.autoOff") : t("mail.sync.autoEvery", { minutes: interval })}
      </span>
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
