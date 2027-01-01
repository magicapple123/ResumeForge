// SPDX-License-Identifier: Apache-2.0
/** Lite overwrite restore: inspect, compare current vs backup, confirm, replace atomically. */
import { Alert, Button, Checkbox, Modal } from "antd";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import type { BackupExportResult, BackupPreview } from "../../../core/backup/types";
import type { LiteOverwriteResult } from "../../../core/importOverwrite";
import { BrowserError } from "../../../core/errors";
import { useBrowserPlatform } from "../../../platform/context";
import type { LibrarySummary } from "../../../platform/contracts";
import { downloadBlob } from "../../../ui/download";
import { errorText } from "../../../ui/errorText";
import { formatBytes, formatDateTime } from "../../../ui/format";
import { useV3 } from "../../ui/context";
import { LinkBtn } from "../../ui/primitives";

interface Props {
  open: boolean;
  onClose: () => void;
}

type Busy = "inspect" | "restore" | "export" | null;

function MetricRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "1px 0" }}>
      <span className="muted">{label}</span>
      <span>{value}</span>
    </div>
  );
}

function countText(value: number | null | undefined): string {
  return value === null || value === undefined ? V3.lite_restore_unknown : String(value);
}

function formatWhen(value: string | null | undefined, locale: string): string {
  if (!value) return V3.lite_restore_unknown;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? V3.lite_restore_unknown : formatDateTime(value, locale);
}

export default function LiteRestoreDrawer({ open, onClose }: Props) {
  const platform = useBrowserPlatform();
  const { t, locale } = useI18n();
  const { message, refresh } = useV3();
  const inputRef = useRef<HTMLInputElement>(null);
  const pickSeq = useRef(0);
  const [fileName, setFileName] = useState("");
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [preview, setPreview] = useState<BackupPreview | null>(null);
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<LiteOverwriteResult | null>(null);
  const [summary, setSummary] = useState<LibrarySummary | null>(null);

  const loadSummary = useCallback(async () => {
    if (!platform.backup.librarySummary) {
      setSummary(null);
      return;
    }
    try {
      // Read fresh durable state: another tab may have saved since this tab loaded.
      await platform.db.reload();
      setSummary(await platform.backup.librarySummary());
    } catch {
      setSummary(null);
    }
  }, [platform]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    const read = platform.backup.librarySummary;
    if (!read) return;
    read
      .call(platform.backup)
      .then((next) => (alive ? setSummary(next) : undefined))
      .catch(() => (alive ? setSummary(null) : undefined));
    return () => {
      alive = false;
    };
  }, [open, platform]);

  const reset = () => {
    pickSeq.current += 1;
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
    const seq = ++pickSeq.current;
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
      // A newer selection superseded this parse; never let a late response win.
      if (seq !== pickSeq.current) return;
      if (next.shape !== "single" || next.datasetCount !== 1) {
        setError(V3.lite_restore_single_only);
        return;
      }
      await loadSummary();
      if (seq !== pickSeq.current) return;
      setBytes(data);
      setPreview(next);
    } catch {
      if (seq !== pickSeq.current) return;
      setError(V3.lite_restore_invalid);
    } finally {
      if (seq === pickSeq.current) setBusy(null);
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
    const token = preview.restoreToken;
    if (!platform.backup.restoreOverwrite || !token) {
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
      const done = await platform.backup.restoreOverwrite(bytes, fileName, token);
      setResult(done);
      refresh();
      void loadSummary();
      message.success(V3.lite_restore_done);
    } catch (cause) {
      if (cause instanceof BrowserError && cause.code === "storage.concurrentWrite") {
        // The library changed after the preview started: stop, keep everything,
        // and force a fresh preview + explicit confirmation.
        pickSeq.current += 1;
        setPreview(null);
        setBytes(null);
        setAck(false);
        if (inputRef.current) inputRef.current.value = "";
        setError(V3.lite_restore_conflict);
        await loadSummary();
      } else {
        const detail = errorText(t, cause);
        setError(`${detail} ${V3.lite_restore_failed_keep}`);
      }
    } finally {
      setBusy(null);
    }
  };

  const dataset = preview?.datasets[0];
  const counts = dataset?.tableCounts ?? {};
  const edition = preview?.sourceEdition;
  const sourceProblem =
    preview && edition === "desktop"
      ? V3.lite_restore_source_desktop
      : preview && edition !== "lite"
        ? V3.lite_restore_source_unknown
        : null;
  const canRestore = Boolean(bytes && preview && !sourceProblem && preview.restoreToken);
  const unknown = V3.lite_restore_unknown;
  const currentAssets =
    summary === null ? unknown : `${summary.assets} · ${formatBytes(summary.assetBytes, locale)}`;
  const backupAssets = preview
    ? `${preview.totalAssets} · ${formatBytes(preview.totalAssetBytes, locale)}`
    : unknown;

  const footer = result ? (
    <Button type="primary" onClick={close}>
      {V3.lite_restore_close}
    </Button>
  ) : (
    <Button
      danger
      type="primary"
      loading={busy === "restore"}
      disabled={!canRestore || !ack || busy !== null}
      onClick={() => void restore()}
    >
      {V3.lite_restore_confirm}
    </Button>
  );

  return (
    <Modal
      open={open}
      title={V3.lite_restore_title}
      width={680}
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
        {sourceProblem && !error ? <Alert type="error" showIcon title={sourceProblem} /> : null}
        {!result ? (
          <>
            <Alert type="warning" title={V3.lite_restore_warning} />
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                gap: 12,
              }}
            >
              <div className="rule stack tight" style={{ margin: 0 }}>
                <b>{V3.lite_restore_current_title}</b>
                <MetricRow label={V3.lite_restore_metric_jobs} value={countText(summary?.jobs)} />
                <MetricRow
                  label={V3.lite_restore_metric_resumes}
                  value={countText(summary?.resumes)}
                />
                <MetricRow
                  label={V3.lite_restore_metric_profiles}
                  value={countText(summary?.profiles)}
                />
                <MetricRow
                  label={V3.lite_restore_metric_banks}
                  value={countText(summary?.questionBanks)}
                />
                <MetricRow
                  label={V3.lite_restore_metric_sessions}
                  value={countText(summary?.interviewSessions)}
                />
                <MetricRow label={V3.lite_restore_metric_assets} value={currentAssets} />
                <MetricRow
                  label={V3.lite_restore_metric_modified}
                  value={formatWhen(summary?.lastModified, locale)}
                />
              </div>
              <div className="rule stack tight" style={{ margin: 0 }}>
                <b>{V3.lite_restore_backup_title}</b>
                {preview && dataset ? (
                  <>
                    <MetricRow label={V3.lite_restore_backup_file} value={fileName || unknown} />
                    <MetricRow
                      label={V3.lite_restore_backup_time}
                      value={formatWhen(preview.createdAt, locale)}
                    />
                    <MetricRow
                      label={V3.lite_restore_source}
                      value={preview.sourceAppVersion || unknown}
                    />
                    <MetricRow label={V3.lite_restore_metric_jobs} value={countText(counts.job)} />
                    <MetricRow
                      label={V3.lite_restore_metric_resumes}
                      value={countText(counts.resume_record)}
                    />
                    <MetricRow
                      label={V3.lite_restore_metric_profiles}
                      value={countText(counts.user_profile)}
                    />
                    <MetricRow
                      label={V3.lite_restore_metric_banks}
                      value={countText(counts.question_bank_record)}
                    />
                    <MetricRow
                      label={V3.lite_restore_metric_sessions}
                      value={countText(counts.interview_session)}
                    />
                    <MetricRow label={V3.lite_restore_metric_assets} value={backupAssets} />
                    <small className="muted">
                      {dataset.name} · {V3.lite_restore_size}{" "}
                      {bytes ? formatBytes(bytes.byteLength, locale) : unknown}
                    </small>
                  </>
                ) : (
                  <small className="muted">{V3.lite_restore_unknown}</small>
                )}
              </div>
            </div>
            {preview && preview.warnings.length > 0 ? (
              <Alert type="warning" showIcon title={preview.warnings.join(V3.s_207da69d)} />
            ) : null}
            <Checkbox
              checked={ack}
              disabled={!canRestore}
              onChange={(event) => setAck(event.target.checked)}
            >
              {V3.lite_restore_ack}
            </Checkbox>
            <div className="row wrap">
              <LinkBtn loading={busy === "inspect"} onClick={() => inputRef.current?.click()}>
                {V3.lite_restore_pick}
              </LinkBtn>
              <LinkBtn loading={busy === "export"} onClick={() => void exportFirst()}>
                {V3.lite_restore_export_first}
              </LinkBtn>
              {fileName ? <small className="muted">{fileName}</small> : null}
            </div>
            {preview && !sourceProblem ? (
              <small className="muted">{V3.lite_only_lite_backup}</small>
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
