// SPDX-License-Identifier: Apache-2.0
import { Alert, App, Button, Card, Input, Modal, Space, Tag } from "antd";
import { useCallback, useEffect, useRef, useState } from "react";
import EmptyState from "../../../components/common/EmptyState";
import ErrorState from "../../../components/common/ErrorState";
import { useI18n } from "../../../i18n/i18nContext";
import type { BackupHistoryEntry } from "../../core/model";
import { useBrowserPlatform } from "../../platform/context";
import { downloadBlob } from "../../ui/download";
import { browserErrorKey, errorText } from "../../ui/errorText";
import { formatBytes, formatDateTime } from "../../ui/format";
import { notifyDataChanged } from "./dataEvents";

type RecoverySummary = Awaited<
  ReturnType<ReturnType<typeof useBrowserPlatform>["recovery"]["list"]>
>[number];
type Dialog =
  | { kind: "restore"; point: RecoverySummary; name: string }
  | { kind: "delete"; point: RecoverySummary }
  | null;

const REASON_KEYS: Record<string, string> = {
  "data-migration": "browserData.recovery.reason.data-migration",
  "import-replace": "browserData.recovery.reason.import-replace",
  "dataset-delete": "browserData.recovery.reason.dataset-delete",
  "auto-backup-previous": "browserData.recovery.reason.auto-backup-previous",
  manual: "browserData.recovery.reason.manual",
};

export default function RecoveryHistoryPanel() {
  const platform = useBrowserPlatform();
  const { t, locale } = useI18n();
  const { message } = App.useApp();
  const [points, setPoints] = useState<RecoverySummary[]>([]);
  const [history, setHistory] = useState<BackupHistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [actionError, setActionError] = useState<unknown>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);
  // Modal footer buttons can hold the first-render closure; read the latest dialog/busy via refs.
  const dialogRef = useRef<Dialog>(null);
  const busyRef = useRef(false);
  useEffect(() => {
    dialogRef.current = dialog;
  }, [dialog]);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [pointList, historyList] = await Promise.all([
        platform.recovery.list(),
        platform.backup.history(),
      ]);
      setPoints(pointList);
      setHistory(historyList);
    } catch (cause) {
      setError(cause);
    } finally {
      setLoading(false);
    }
  }, [platform]);
  useEffect(() => {
    void load();
    const onData = () => {
      void load();
    };
    window.addEventListener("rf-browser-data-changed", onData);
    const off = platform.autoBackup.subscribe(() => {
      void load();
    });
    return () => {
      window.removeEventListener("rf-browser-data-changed", onData);
      off();
    };
  }, [load, platform]);

  const closeDialog = () => {
    if (!busy) setDialog(null);
  };
  const submit = async () => {
    const current = dialogRef.current;
    if (!current || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setActionError(null);
    try {
      if (current.kind === "restore") {
        const created = await platform.recovery.restoreAsNewDataset(
          current.point.id,
          current.name.trim() || undefined,
        );
        message.success(t("browserData.recovery.restoreDone", { name: created.name }));
      } else {
        const label = current.point.label;
        await platform.recovery.remove(current.point.id);
        message.success(t("browserData.recovery.deleted", { label }));
      }
      setDialog(null);
      notifyDataChanged();
      await load();
    } catch (cause) {
      setActionError(cause);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const download = async (point: RecoverySummary) => {
    setActionError(null);
    try {
      const file = await platform.recovery.downloadBackupFile(point.id);
      downloadBlob(file.blob, file.filename);
      message.success(t("browserData.recovery.downloadDone", { name: file.filename }));
    } catch (cause) {
      setActionError(cause);
    }
  };

  return (
    <Card className="bp-card" id="recovery" data-testid="settings-recovery-card">
      <h2 className="bp-card-title">{t("browserData.recovery.title")}</h2>
      <p className="bp-muted">{t("browserData.recovery.desc")}</p>
      {actionError ? (
        <Alert
          type="error"
          showIcon
          closable
          onClose={() => setActionError(null)}
          title={errorText(t, actionError)}
          style={{ marginBottom: 10 }}
          data-testid="recovery-action-error"
        />
      ) : null}
      {error ? (
        <ErrorState
          description={t("browserData.recovery.loadError")}
          onRetry={() => void load()}
          retryLabel={t("browserData.common.retry")}
        />
      ) : null}
      {!loading && !error && points.length === 0 ? (
        <EmptyState inline description={t("browserData.recovery.empty")} />
      ) : null}
      {points.length > 0 ? (
        <ul className="bp-data-list">
          {points.map((point) => (
            <li key={point.id} className="bp-data-row" data-testid={`recovery-row-${point.id}`}>
              <div className="bp-data-main">
                <Space wrap size={6}>
                  <Tag color={point.kind === "backup-file" ? "purple" : "blue"}>
                    {t(
                      (REASON_KEYS[point.reason] ??
                        "browserData.recovery.reason.manual") as "browserData.recovery.reason.manual",
                    )}
                  </Tag>
                  <strong>{point.label}</strong>
                  <span className="bp-muted">
                    {point.kind === "backup-file"
                      ? t("browserData.recovery.kindBackupFile")
                      : t("browserData.recovery.kindSnapshot")}
                  </span>
                </Space>
                <div className="bp-muted">
                  {t("browserData.recovery.createdAt", {
                    time: formatDateTime(point.createdAt, locale),
                  })}{" "}
                  · {formatBytes(point.sizeBytes, locale)}
                </div>
                <div className="bp-muted">
                  {point.kind === "backup-file"
                    ? t("browserData.recovery.backupFileNote")
                    : t("browserData.recovery.snapshotNote", {
                        name: point.datasetName ?? point.label,
                      })}
                </div>
                {point.id === "auto-backup-previous" ? (
                  <div className="bp-muted">{t("browserData.recovery.autoBackupNote")}</div>
                ) : null}
              </div>
              <Space wrap>
                {point.kind === "backup-file" ? (
                  <Button
                    onClick={() => void download(point)}
                    data-testid={`recovery-download-${point.id}`}
                  >
                    {t("browserData.recovery.download")}
                  </Button>
                ) : (
                  <Button
                    onClick={() => {
                      setActionError(null);
                      setDialog({
                        kind: "restore",
                        point,
                        name: t("browserData.recovery.restoreNameDefault", {
                          name: point.datasetName ?? point.label,
                          date: point.createdAt.slice(0, 10),
                        }),
                      });
                    }}
                    data-testid={`recovery-restore-${point.id}`}
                  >
                    {t("browserData.recovery.restore")}
                  </Button>
                )}
                <Button
                  danger
                  onClick={() => {
                    setActionError(null);
                    setDialog({ kind: "delete", point });
                  }}
                  data-testid={`recovery-delete-${point.id}`}
                >
                  {t("browserData.recovery.delete")}
                </Button>
              </Space>
            </li>
          ))}
        </ul>
      ) : null}

      <h2 className="bp-card-title" style={{ marginTop: 18 }}>
        {t("browserData.history.title")}
      </h2>
      <p className="bp-muted">{t("browserData.history.desc")}</p>
      {history.length === 0 ? (
        <EmptyState inline description={t("browserData.history.empty")} />
      ) : (
        <div className="bp-scroll-x">
          <table className="bp-table" data-testid="backup-history-table">
            <thead>
              <tr>
                <th>{t("browserData.history.time")}</th>
                <th>{t("browserData.history.method")}</th>
                <th>{t("browserData.history.details")}</th>
                <th>{t("browserData.history.size")}</th>
              </tr>
            </thead>
            <tbody>
              {history.map((entry) => (
                <tr key={entry.id} data-testid={`backup-history-row-${entry.id}`}>
                  <td>{formatDateTime(entry.createdAt, locale)}</td>
                  <td>
                    {entry.method === "auto"
                      ? t("browserData.history.auto")
                      : t("browserData.history.manual")}
                  </td>
                  <td>
                    <Space wrap size={6}>
                      <Tag color={entry.status === "success" ? "green" : "red"}>
                        {entry.status === "success"
                          ? t("browserData.history.success")
                          : t("browserData.history.failed")}
                      </Tag>
                      {entry.filename ? <span>{entry.filename}</span> : null}
                      {entry.formatVersion ? (
                        <span className="bp-muted">{entry.formatVersion}</span>
                      ) : null}
                      {entry.datasetCount !== undefined ? (
                        <span className="bp-muted">
                          {t("browserData.history.datasets")}: {entry.datasetCount}
                        </span>
                      ) : null}
                      {entry.errorCode ? <span>{t(browserErrorKey(entry.errorCode))}</span> : null}
                    </Space>
                  </td>
                  <td>
                    {entry.sizeBytes !== undefined ? formatBytes(entry.sizeBytes, locale) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={dialog !== null}
        title={
          dialog?.kind === "restore"
            ? t("browserData.recovery.restoreTitle")
            : t("browserData.recovery.deleteTitle")
        }
        onCancel={closeDialog}
        closable={!busy}
        mask={{ closable: false }}
        footer={
          dialog?.kind === "restore"
            ? [
                <Button key="cancel" onClick={closeDialog} disabled={busy || undefined}>
                  {t("browserData.common.cancel")}
                </Button>,
                <Button
                  key="restore"
                  type="primary"
                  loading={busy || undefined}
                  onClick={() => void submit()}
                  data-testid="recovery-restore-confirm"
                >
                  {t("browserData.recovery.restoreConfirm")}
                </Button>,
              ]
            : [
                <Button key="cancel" onClick={closeDialog} disabled={busy || undefined}>
                  {t("browserData.common.cancel")}
                </Button>,
                <Button
                  key="delete"
                  type="primary"
                  danger
                  loading={busy || undefined}
                  onClick={() => void submit()}
                  data-testid="recovery-delete-confirm"
                >
                  {t("browserData.recovery.deleteConfirm")}
                </Button>,
              ]
        }
      >
        {dialog?.kind === "restore" ? (
          <Space direction="vertical" size={8} style={{ width: "100%" }}>
            <span className="bp-muted">
              {t("browserData.recovery.snapshotNote", {
                name: dialog.point.datasetName ?? dialog.point.label,
              })}
            </span>
            <label htmlFor="bp-restore-name">{t("browserData.recovery.restoreNameLabel")}</label>
            <Input
              id="bp-restore-name"
              value={dialog.name}
              maxLength={64}
              onChange={(event) =>
                setDialog((current) =>
                  current?.kind === "restore" ? { ...current, name: event.target.value } : current,
                )
              }
              data-testid="recovery-restore-name"
            />
          </Space>
        ) : dialog?.kind === "delete" ? (
          <Alert
            type="warning"
            showIcon
            title={t("browserData.recovery.deleteScope", {
              label: dialog.point.label,
              size: formatBytes(dialog.point.sizeBytes, locale),
            })}
            data-testid="recovery-delete-scope"
          />
        ) : null}
      </Modal>
    </Card>
  );
}
