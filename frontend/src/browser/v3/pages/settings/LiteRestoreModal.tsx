// SPDX-License-Identifier: Apache-2.0
/** Lite overwrite restore: inspect, confirm, replace the single library in place. */
import { Alert, Button, Checkbox, Modal } from "antd";
import { useRef, useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import type { BackupExportResult, BackupPreview } from "../../../core/backup/types";
import type { LiteOverwriteResult } from "../../../core/importOverwrite";
import { useBrowserPlatform } from "../../../platform/context";
import { downloadBlob } from "../../../ui/download";
import { errorText } from "../../../ui/errorText";
import { formatBytes, formatDateTime } from "../../../ui/format";
import { useV3 } from "../../ui/context";

interface Props {
  open: boolean;
  onClose: () => void;
}

export default function LiteRestoreDrawer({ open, onClose }: Props) {
  const platform = useBrowserPlatform();
  const { t, locale } = useI18n();
  const { message, refresh } = useV3();
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [preview, setPreview] = useState<BackupPreview | null>(null);
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState<"inspect" | "restore" | "export" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<LiteOverwriteResult | null>(null);

  const reset = () => {
    setFileName("");
    setBytes(null);
    setPreview(null);
    setAck(false);
    setError(null);
    setResult(null);
    if (inputRef.current) inputRef.current.value = "";
  };

  const close = () => {
    if (busy === "restore") return;
    reset();
    onClose();
  };

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setResult(null);
    setPreview(null);
    setAck(false);
    setBytes(null);
    setFileName(file.name);
    setBusy("inspect");
    try {
      const data = new Uint8Array(await file.arrayBuffer());
      const next = await platform.backup.inspect(data);
      if (next.shape !== "single" || next.datasetCount !== 1) {
        setError(V3.lite_restore_single_only);
        return;
      }
      setBytes(data);
      setPreview(next);
    } catch {
      setError(V3.lite_restore_invalid);
    } finally {
      setBusy(null);
    }
  };

  const exportFirst = async () => {
    if (busy) return;
    setBusy("export");
    try {
      const exported: BackupExportResult = await platform.backup.exportAll();
      downloadBlob(exported.blob, exported.filename);
      message.success(V3.t_182a9b05(exported.filename));
    } catch (cause) {
      setError(errorText(t, cause));
    } finally {
      setBusy(null);
    }
  };

  const restore = async () => {
    if (!bytes || !preview || busy) return;
    if (!platform.backup.restoreOverwrite) {
      setError(V3.lite_restore_invalid);
      return;
    }
    setBusy("restore");
    setError(null);
    try {
      const status = await platform.storage.getStatus();
      if (
        status.usageBytes !== undefined &&
        status.quotaBytes !== undefined &&
        bytes.byteLength > Math.max(0, status.quotaBytes - status.usageBytes)
      ) {
        setError(V3.lite_restore_no_space);
        return;
      }
      const done = await platform.backup.restoreOverwrite(bytes, fileName);
      setResult(done);
      refresh();
      message.success(V3.lite_restore_done);
    } catch (cause) {
      const detail = errorText(t, cause);
      setError(`${detail} ${V3.lite_restore_failed_keep}`);
    } finally {
      setBusy(null);
    }
  };

  const dataset = preview?.datasets[0];
  const footer = result
    ? [
        <Button key="done" type="primary" onClick={close}>
          {V3.lite_restore_close}
        </Button>,
      ]
    : [
        <Button key="cancel" onClick={close} disabled={busy === "restore"}>
          {V3.lite_restore_close}
        </Button>,
        <Button
          key="restore"
          danger
          type="primary"
          loading={busy === "restore"}
          disabled={!bytes || !preview || !ack || busy !== null}
          onClick={() => void restore()}
        >
          {V3.lite_restore_confirm}
        </Button>,
      ];

  return (
    <Modal
      open={open}
      title={V3.lite_restore_title}
      onCancel={close}
      mask={{ closable: false }}
      footer={footer}
      destroyOnHidden
    >
      <input
        ref={inputRef}
        type="file"
        accept=".zip,application/zip"
        style={{ display: "none" }}
        onChange={(event) => void pick(event.target.files?.[0])}
      />
      <div className="stack">
        {result ? <Alert type="success" showIcon title={V3.lite_restore_done} /> : null}
        {error ? <Alert type="error" showIcon title={error} /> : null}
        {!result ? (
          <>
            <div className="row between wrap">
              <span className="muted">{V3.lite_restore_preview}</span>
              <Button loading={busy === "inspect"} onClick={() => inputRef.current?.click()}>
                {V3.lite_restore_pick}
              </Button>
            </div>
            {fileName ? <small className="muted">{fileName}</small> : null}
            {preview && dataset ? (
              <>
                <div className="rule stack tight">
                  <b>{dataset.name}</b>
                  <small>
                    {dataset.rowCount} {V3.lite_restore_rows}
                    {" · "}
                    {dataset.assetCount} {V3.lite_restore_assets}
                  </small>
                  <small className="muted">
                    {V3.lite_restore_size} {bytes ? formatBytes(bytes.byteLength, locale) : ""}
                  </small>
                  <small className="muted">
                    {V3.lite_restore_source} {preview.sourceAppVersion || V3.s_d9c32a4c}
                    {" · "}
                    {formatDateTime(new Date().toISOString(), locale)}
                  </small>
                </div>
                {preview.warnings.length > 0 ? (
                  <Alert type="warning" showIcon title={preview.warnings.join(V3.s_207da69d)} />
                ) : null}
                <Checkbox checked={ack} onChange={(event) => setAck(event.target.checked)}>
                  {V3.lite_restore_ack}
                </Checkbox>
                <div className="row wrap">
                  <Button loading={busy === "export"} onClick={() => void exportFirst()}>
                    {V3.lite_restore_export_first}
                  </Button>
                </div>
                <small className="muted">{V3.lite_only_lite_backup}</small>
              </>
            ) : null}
          </>
        ) : (
          <small className="muted">
            {result.rowCount} {V3.lite_restore_rows} · {result.assetCount} {V3.lite_restore_assets}
          </small>
        )}
      </div>
    </Modal>
  );
}
