// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** 恢复点 (S48): real recovery points (restore as a new dataset / download / delete) and backup history. */
import { Alert, Button, Input, Modal } from "antd";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import type { BackupHistoryEntry } from "../../../core/model";
import { useBrowserPlatform } from "../../../platform/context";
import { downloadBlob } from "../../../ui/download";
import { browserErrorKey, errorText } from "../../../ui/errorText";
import { formatBytes, formatDateTime } from "../../../ui/format";
import { useV3 } from "../../ui/context";
import { useAsyncData } from "../../ui/data";
import { Blank, LinkBtn, Panel } from "../../ui/primitives";

interface PointRow {
  id: string;
  reason: string;
  label: string;
  createdAt: string;
  kind: "snapshot" | "backup-file";
  datasetName?: string;
  sizeBytes: number;
}

const REASON_LABEL: Record<string, string> = {
  "data-migration": V3.s_6a3fe839,
  "import-replace": V3.s_eb244494,
  "dataset-delete": V3.s_1ccca1e9,
  "auto-backup-previous": V3.s_fb0ad377,
  manual: V3.s_a597476d,
};

type Dialog =
  { kind: "restore"; point: PointRow; name: string } | { kind: "delete"; point: PointRow } | null;

export default function RecoveryTab() {
  const platform = useBrowserPlatform();
  const { t, locale } = useI18n();
  const { message, refresh } = useV3();
  const points = useAsyncData<PointRow[]>(() => platform.recovery.list(), [platform]);
  const history = useAsyncData<BackupHistoryEntry[]>(() => platform.backup.history(), [platform]);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);
  const dialogRef = useRef<Dialog>(null);
  const busyRef = useRef(false);
  useEffect(() => {
    dialogRef.current = dialog;
  }, [dialog]);
  const rows = points.data ?? [];
  const entries = history.data ?? [];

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
        message.success(V3.t_3bbdbcb2(created.name));
      } else {
        await platform.recovery.remove(current.point.id);
        message.success(V3.s_6f7608f3);
      }
      setDialog(null);
      refresh();
    } catch (error) {
      setActionError(error);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const download = async (point: PointRow) => {
    setActionError(null);
    try {
      const file = await platform.recovery.downloadBackupFile(point.id);
      downloadBlob(file.blob, file.filename);
      message.success(V3.t_b63ce553(file.filename));
    } catch (error) {
      setActionError(error);
      message.error(errorText(t, error));
    }
  };

  return (
    <>
      <Panel title={V3.s_a0520754}>
        <div className="padded stack">
          <p>{V3.s_9ff4c7f3}</p>
          {points.error ? <Alert type="error" showIcon title={errorText(t, points.error)} /> : null}
          {actionError ? <Alert type="error" showIcon title={errorText(t, actionError)} /> : null}
          {!points.error && !points.loading && rows.length === 0 ? (
            <Blank title={V3.s_d5c599d2} inline />
          ) : null}
          {rows.map((point) => (
            <div className="row between wrap rule" key={point.id}>
              <div>
                <b>{point.label}</b>
                <small>
                  {REASON_LABEL[point.reason] ?? point.reason} ·{" "}
                  {point.kind === "backup-file" ? V3.s_9bf7c6a5 : V3.s_fc13fe84}
                  {point.datasetName ? ` · ${point.datasetName}` : ""}
                </small>
                <small>
                  {formatDateTime(point.createdAt, locale)} · {formatBytes(point.sizeBytes, locale)}
                </small>
              </div>
              <div className="row wrap">
                <Button
                  onClick={() =>
                    setDialog({
                      kind: "restore",
                      point,
                      name: V3.t_479c6832(
                        point.datasetName ?? point.label,
                        point.createdAt.slice(0, 10),
                      ),
                    })
                  }
                >
                  {V3.s_b765fbf7}
                </Button>
                {point.kind === "backup-file" ? (
                  <Button onClick={() => void download(point)}>{V3.s_2b9d0131}</Button>
                ) : null}
                <LinkBtn danger onClick={() => setDialog({ kind: "delete", point })}>
                  {V3.s_b0228f55}
                </LinkBtn>
              </div>
            </div>
          ))}
        </div>
      </Panel>
      <Panel title={V3.s_6767dab9}>
        <div className="padded stack">
          {history.error ? (
            <Alert type="error" showIcon title={errorText(t, history.error)} />
          ) : null}
          {!history.error && !history.loading && entries.length === 0 ? (
            <Blank title={V3.s_9638dc2c} inline />
          ) : null}
          {entries.length > 0 ? (
            <div className="lines">
              {entries.map((entry) => (
                <div className="line" key={entry.id}>
                  <div className="grow">
                    <b>
                      {entry.filename || (entry.method === "auto" ? V3.s_64c37620 : V3.s_73d043fc)}
                    </b>
                    <small>
                      {entry.method === "auto" ? V3.s_64c37620 : V3.s_73d043fc} ·{" "}
                      {entry.status === "success" ? V3.s_51991a5d : V3.s_3e3c8068}
                      {entry.errorCode
                        ? V3.t_25ad74ea(t(browserErrorKey(entry.errorCode)))
                        : ""} · {formatDateTime(entry.createdAt, locale)}
                    </small>
                  </div>
                  <span className="muted">
                    {entry.sizeBytes !== undefined ? formatBytes(entry.sizeBytes, locale) : "—"}
                  </span>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </Panel>

      <Modal
        open={dialog !== null}
        title={dialog?.kind === "restore" ? V3.s_6419ebe4 : V3.s_97ba3341}
        onCancel={() => {
          if (!busy) setDialog(null);
        }}
        closable={!busy}
        mask={{ closable: false }}
        destroyOnHidden
        footer={[
          <Button key="cancel" disabled={busy || undefined} onClick={() => setDialog(null)}>
            {V3.s_37be2581}
          </Button>,
          <Button
            key="submit"
            type="primary"
            danger={dialog?.kind === "delete"}
            loading={busy || undefined}
            onClick={() => void submit()}
          >
            {dialog?.kind === "restore" ? V3.s_79748ca1 : V3.s_a7fadbe1}
          </Button>,
        ]}
      >
        {dialog?.kind === "restore" ? (
          <div className="stack tight">
            <small className="muted">
              {V3.s_4fa4990c}
              {dialog.point.label}
            </small>
            <label className="stack tight">
              {V3.s_1a8e2d24}
              <Input
                aria-label={V3.s_d6cb7f6f}
                autoFocus
                maxLength={64}
                value={dialog.name}
                onChange={(event) =>
                  setDialog((current) =>
                    current?.kind === "restore"
                      ? { ...current, name: event.target.value }
                      : current,
                  )
                }
                onPressEnter={() => void submit()}
              />
            </label>
          </div>
        ) : dialog?.kind === "delete" ? (
          <Alert
            type="warning"
            showIcon
            title={V3.t_7b8c4848(dialog.point.label)}
            description={V3.t_526ab634(formatBytes(dialog.point.sizeBytes, locale))}
          />
        ) : null}
      </Modal>
    </>
  );
}
