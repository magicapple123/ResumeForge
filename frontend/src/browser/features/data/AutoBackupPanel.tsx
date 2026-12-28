// SPDX-License-Identifier: Apache-2.0
import { Alert, App, Button, Card, Space, Tag } from "antd";
import { useCallback, useEffect, useState } from "react";
import { useI18n } from "../../../i18n/i18nContext";
import type { AutoBackupStatus } from "../../platform/contracts";
import { useBrowserPlatform } from "../../platform/context";
import { errorText, browserErrorKey } from "../../ui/errorText";
import { formatDateTime } from "../../ui/format";
import { notifyDataChanged } from "./dataEvents";

export default function AutoBackupPanel() {
  const platform = useBrowserPlatform();
  const { t, locale } = useI18n();
  const { message } = App.useApp();
  const [status, setStatus] = useState<AutoBackupStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async () => {
    try {
      setStatus(await platform.autoBackup.getStatus());
    } catch (cause) {
      setError(cause);
    }
  }, [platform]);
  useEffect(() => {
    void load();
    const off = platform.autoBackup.subscribe(setStatus);
    const offData = (() => {
      const handler = () => {
        void load();
      };
      window.addEventListener("rf-browser-data-changed", handler);
      return () => window.removeEventListener("rf-browser-data-changed", handler);
    })();
    return () => {
      off();
      offData();
    };
  }, [load, platform]);

  const run = async (action: "choose" | "reauthorize" | "disable" | "run") => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (action === "choose") {
        const next = await platform.autoBackup.chooseTarget();
        if (next.enabled && next.permission === "granted")
          message.success(t("browserData.autoBackup.chooseDone"));
        else if (next.enabled) message.warning(t("browserData.autoBackup.reauthorizeHint"));
      } else if (action === "reauthorize") {
        const next = await platform.autoBackup.reauthorize();
        if (next.permission === "granted") message.success(t("browserData.autoBackup.chooseDone"));
      } else if (action === "disable") {
        await platform.autoBackup.disable();
        message.success(t("browserData.autoBackup.disableDone"));
        notifyDataChanged();
      } else {
        const next = await platform.autoBackup.runAutoNow();
        if (next.lastErrorCode) message.error(t(browserErrorKey(next.lastErrorCode)));
      }
      await load();
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  };

  const permissionLabel = (value: AutoBackupStatus["permission"]): string => {
    const map: Record<AutoBackupStatus["permission"], string> = {
      granted: "browserData.autoBackup.permGranted",
      prompt: "browserData.autoBackup.permPrompt",
      denied: "browserData.autoBackup.permDenied",
      unsupported: "browserData.autoBackup.permUnsupported",
      error: "browserData.autoBackup.permError",
      none: "browserData.autoBackup.permNone",
    };
    return t(map[value] as "browserData.autoBackup.permNone");
  };
  const lastErrorText = status?.lastErrorCode ? t(browserErrorKey(status.lastErrorCode)) : "";
  const methodText =
    status?.lastBackupMethod === "auto"
      ? t("browserData.autoBackup.auto")
      : t("browserData.autoBackup.manual");

  return (
    <Card className="bp-card" id="auto-backup" data-testid="settings-auto-backup-card">
      <h2 className="bp-card-title">{t("browserData.autoBackup.title")}</h2>
      <p className="bp-muted">{t("browserData.autoBackup.desc")}</p>
      <Alert
        type="info"
        showIcon
        title={t("browserData.autoBackup.policyTitle")}
        description={t("browserData.autoBackup.policyBody")}
        style={{ marginBottom: 10 }}
        data-testid="auto-backup-policy"
      />
      {error ? (
        <Alert
          type="error"
          showIcon
          closable
          onClose={() => setError(null)}
          title={errorText(t, error)}
          style={{ marginBottom: 10 }}
          data-testid="auto-backup-error"
        />
      ) : null}
      {status ? (
        <Space direction="vertical" size={10} style={{ width: "100%" }}>
          {!status.supported ? (
            <Alert
              type="warning"
              showIcon
              title={t("browserData.autoBackup.unsupported")}
              data-testid="auto-backup-unsupported"
            />
          ) : (
            <Alert
              type="success"
              showIcon
              title={t("browserData.autoBackup.supported")}
              data-testid="auto-backup-supported"
            />
          )}
          <div className="bp-grid-2">
            <div>
              <div className="bp-muted">{t("browserData.autoBackup.target")}</div>
              <strong data-testid="auto-backup-target">
                {status.targetName || t("browserData.autoBackup.noTarget")}
              </strong>
            </div>
            <div>
              <div className="bp-muted">{t("browserData.autoBackup.permission")}</div>
              <strong data-testid="auto-backup-permission">
                {permissionLabel(status.permission)}
              </strong>
            </div>
            <div>
              <div className="bp-muted">{t("browserData.autoBackup.lastSuccess")}</div>
              <span data-testid="auto-backup-last-success">
                {status.lastSuccessAt
                  ? formatDateTime(status.lastSuccessAt, locale)
                  : t("browserData.autoBackup.never")}
              </span>
            </div>
            <div>
              <div className="bp-muted">{t("browserData.autoBackup.lastAttempt")}</div>
              <span>
                {status.lastAttemptAt ? formatDateTime(status.lastAttemptAt, locale) : "—"}
              </span>
            </div>
            <div>
              <div className="bp-muted">
                {t("browserData.autoBackup.lastBackup", {
                  time: status.lastBackupAt ? formatDateTime(status.lastBackupAt, locale) : "—",
                  method: methodText,
                })}
              </div>
            </div>
            <div>
              <Tag
                color={status.hasPendingChanges ? "orange" : "green"}
                data-testid="auto-backup-pending"
              >
                {status.hasPendingChanges
                  ? t("browserData.autoBackup.pending")
                  : t("browserData.autoBackup.noPending")}
              </Tag>
            </div>
          </div>
          {lastErrorText ? (
            <Alert
              type="error"
              showIcon
              title={t("browserData.autoBackup.lastError", { reason: lastErrorText })}
              data-testid="auto-backup-last-error"
            />
          ) : null}
          {status.enabled && status.permission !== "granted" ? (
            <Alert
              type="warning"
              showIcon
              title={t("browserData.autoBackup.reauthorizeHint")}
              data-testid="auto-backup-reauth-hint"
            />
          ) : null}
          <Space wrap>
            {status.supported && !status.enabled ? (
              <Button
                type="primary"
                loading={busy || undefined}
                onClick={() => void run("choose")}
                data-testid="auto-backup-choose"
              >
                {t("browserData.autoBackup.choose")}
              </Button>
            ) : null}
            {status.supported && status.enabled && status.permission !== "granted" ? (
              <Button
                type="primary"
                loading={busy || undefined}
                onClick={() => void run("reauthorize")}
                data-testid="auto-backup-reauthorize"
              >
                {t("browserData.autoBackup.reauthorize")}
              </Button>
            ) : null}
            {status.enabled && status.permission === "granted" ? (
              <Button
                loading={busy || undefined}
                onClick={() => void run("run")}
                data-testid="auto-backup-run"
              >
                {t("browserData.autoBackup.runNow")}
              </Button>
            ) : null}
            {status.enabled ? (
              <Button
                onClick={() => {
                  void run("disable");
                }}
                data-testid="auto-backup-disable"
              >
                {t("browserData.autoBackup.disable")}
              </Button>
            ) : null}
          </Space>
          <div className="bp-muted">{t("browserData.autoBackup.previousLink")}</div>
        </Space>
      ) : (
        <div className="bp-muted">{t("browserData.common.loading")}</div>
      )}
    </Card>
  );
}
