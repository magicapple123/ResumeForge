// SPDX-License-Identifier: Apache-2.0
import { Alert, App, Button, Card, Checkbox, Input, Modal, Radio, Space, Tag } from "antd";
import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "../../../i18n/i18nContext";
import { BrowserError } from "../../core/errors";
import type {
  BackupImportOptions,
  BackupImportResult,
  BackupPreview,
} from "../../core/backup/types";
import { useBrowserPlatform } from "../../platform/context";
import { downloadBlob } from "../../ui/download";
import { errorText } from "../../ui/errorText";
import { formatDateTime } from "../../ui/format";
import { notifyDataChanged } from "./dataEvents";

const MAX_UPLOAD_BYTES = 512 * 1024 * 1024;

export default function BackupPanel() {
  const platform = useBrowserPlatform();
  const { t, locale } = useI18n();
  const { message } = App.useApp();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [exporting, setExporting] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [preview, setPreview] = useState<BackupPreview | null>(null);
  const [pending, setPending] = useState<{ bytes: Uint8Array; name: string } | null>(null);
  const [mode, setMode] = useState<"new" | "replace">("new");
  const [newName, setNewName] = useState("");
  const [replaceAck, setReplaceAck] = useState(false);
  const [result, setResult] = useState<BackupImportResult | null>(null);
  const [activeName, setActiveName] = useState(platform.datasets.active().name);
  // Modal footer buttons can hold the first-render closure; read the latest import state via a ref.
  const latestRef = useRef({ pending, preview, mode, newName, replaceAck, importing });
  useEffect(() => {
    latestRef.current = { pending, preview, mode, newName, replaceAck, importing };
  }, [pending, preview, mode, newName, replaceAck, importing]);

  const refreshActive = useCallback(() => {
    try {
      setActiveName(platform.datasets.active().name);
    } catch {
      /* ignore */
    }
  }, [platform]);
  useEffect(() => {
    refreshActive();
  }, [refreshActive]);

  const exportAll = async () => {
    setExporting(true);
    setError(null);
    try {
      const exported = await platform.backup.exportAll();
      downloadBlob(exported.blob, exported.filename);
      if (exported.incomplete) message.warning(t("browserData.backup.exportIncomplete"));
      else message.success(t("browserData.backup.exportDone", { name: exported.filename }));
      notifyDataChanged();
    } catch (cause) {
      setError(cause);
    } finally {
      setExporting(false);
    }
  };

  const pickFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setResult(null);
    setPreview(null);
    setPending(null);
    if (file.size > MAX_UPLOAD_BYTES) {
      setError(new BrowserError("file.tooLarge"));
      return;
    }
    setInspecting(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const inspected = await platform.backup.inspect(bytes);
      setPreview(inspected);
      setPending({ bytes, name: file.name });
      setMode("new");
      setReplaceAck(false);
      setNewName("");
    } catch (cause) {
      setError(cause);
    } finally {
      setInspecting(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const confirmImport = async () => {
    const { pending, preview, mode, newName, replaceAck, importing } = latestRef.current;
    if (!pending || !preview || importing) return;
    if (mode === "replace" && !replaceAck) return;
    latestRef.current.importing = true;
    setImporting(true);
    setError(null);
    try {
      const options: BackupImportOptions = {
        mode,
        fileName: pending.name,
        sourceLabel: pending.name,
        ...(mode === "replace" ? { replaceDatasetId: platform.datasets.activeId() } : {}),
        ...(mode === "new" && newName.trim() ? { name: newName.trim() } : {}),
      };
      const imported = await platform.backup.import(pending.bytes, options);
      setResult(imported);
      setPreview(null);
      setPending(null);
      setReplaceAck(false);
      message.success(t("browserData.backup.importDone", { count: imported.imported.length }));
      refreshActive();
      notifyDataChanged();
    } catch (cause) {
      setError(cause);
    } finally {
      setImporting(false);
    }
  };

  const closePreview = () => {
    if (!importing) {
      setPreview(null);
      setPending(null);
      setError(null);
    }
  };
  const switchTo = async (id: string) => {
    try {
      await platform.datasets.activate(id);
    } catch (cause) {
      setError(cause);
    }
  };
  const warningText = (code: string) => {
    const key = `browserData.backup.warning.${code}`;
    const translated = t(key as "browserData.backup.warning.unknown", { code });
    return translated === key ? t("browserData.backup.warning.unknown", { code }) : translated;
  };
  const activeAssetCount = platform.datasets.active().assetCount;
  const canReplace = preview?.datasetCount === 1;

  return (
    <Card className="bp-card" id="backup" data-testid="settings-backup-card">
      <h2 className="bp-card-title">{t("browserData.backup.title")}</h2>
      <p className="bp-muted">{t("browserData.backup.desc")}</p>
      <Space wrap style={{ marginBottom: 10 }}>
        <Button
          type="primary"
          loading={exporting || undefined}
          onClick={() => void exportAll()}
          data-testid="backup-export-button"
        >
          {exporting ? t("browserData.backup.exporting") : t("browserData.backup.export")}
        </Button>
        <Button
          loading={inspecting || undefined}
          onClick={() => fileRef.current?.click()}
          data-testid="backup-import-button"
        >
          {inspecting ? t("browserData.backup.importingFile") : t("browserData.backup.import")}
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept=".zip,application/zip"
          style={{ display: "none" }}
          onChange={(event) => void pickFile(event.target.files?.[0])}
          data-testid="backup-import-input"
        />
      </Space>
      <p className="bp-muted">{t("browserData.backup.fileHint")}</p>
      {error ? (
        <Alert
          type="error"
          showIcon
          closable
          onClose={() => setError(null)}
          title={errorText(t, error)}
          style={{ marginBottom: 10 }}
          data-testid="backup-error"
        />
      ) : null}
      {result ? (
        <Alert
          type="success"
          showIcon
          style={{ marginBottom: 10 }}
          title={t("browserData.backup.importResultTitle")}
          description={
            <Space
              direction="vertical"
              size={8}
              style={{ width: "100%" }}
              data-testid="backup-import-result"
            >
              <span>
                {result.mode === "replace"
                  ? t("browserData.backup.importResultReplace")
                  : t("browserData.backup.importResultNew")}
              </span>
              <ul className="bp-data-list">
                {result.imported.map((item) => (
                  <li key={item.id} className="bp-data-row">
                    <span>
                      <strong>{item.name}</strong> · {item.rowCount} ·{" "}
                      {t("browserData.datasets.assets", { count: item.assetCount })}
                    </span>
                    {item.id === platform.datasets.activeId() ? (
                      <Tag color="green">{t("browserData.backup.importedActive")}</Tag>
                    ) : (
                      <Button
                        size="small"
                        onClick={() => void switchTo(item.id)}
                        data-testid={`backup-switch-${item.id}`}
                      >
                        {t("browserData.backup.switchToImported")}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
              {result.recoveryPointId ? (
                <span className="bp-muted">{t("browserData.backup.importResultReplace")}</span>
              ) : null}
            </Space>
          }
        />
      ) : null}
      <Alert
        type="info"
        showIcon
        title={t("browserData.backup.preservedTitle")}
        description={t("browserData.backup.preservedBody")}
        data-testid="backup-preserved-note"
      />

      <Modal
        open={preview !== null}
        title={t("browserData.backup.previewTitle")}
        onCancel={closePreview}
        closable={!importing}
        mask={{ closable: false }}
        width={680}
        footer={
          preview
            ? [
                <Button key="cancel" onClick={closePreview} disabled={importing || undefined}>
                  {t("browserData.backup.cancel")}
                </Button>,
                <Button
                  key="import"
                  type="primary"
                  danger={mode === "replace"}
                  loading={importing || undefined}
                  disabled={(mode === "replace" && (!replaceAck || !canReplace)) || undefined}
                  onClick={() => void confirmImport()}
                  data-testid="backup-import-confirm"
                >
                  {t("browserData.backup.confirm")}
                </Button>,
              ]
            : null
        }
        data-testid="backup-preview-modal"
      >
        {preview && pending ? (
          <Space direction="vertical" size={12} style={{ width: "100%" }}>
            {error ? (
              <Alert
                type="error"
                showIcon
                title={t("browserData.backup.inspectError")}
                description={errorText(t, error)}
                data-testid="backup-preview-error"
              />
            ) : null}
            {error ? (
              <span className="bp-muted">{t("browserData.backup.preservedBody")}</span>
            ) : null}
            <div className="bp-grid-2">
              <div>
                <div className="bp-muted">{t("browserData.backup.previewFormat")}</div>
                <strong data-testid="backup-preview-format">{preview.formatVersion}</strong>
              </div>
              <div>
                <div className="bp-muted">{t("browserData.backup.previewShape")}</div>
                <strong data-testid="backup-preview-shape">
                  {preview.shape === "collection"
                    ? t("browserData.backup.previewShapeCollection")
                    : t("browserData.backup.previewShapeSingle")}
                </strong>
              </div>
              <div>
                <div className="bp-muted">{t("browserData.backup.previewSourceVersion")}</div>
                <strong>{preview.sourceAppVersion || "—"}</strong>
              </div>
              <div>
                <div className="bp-muted">{t("browserData.backup.previewMinDesktop")}</div>
                <strong>{preview.minDesktopVersion}</strong>
              </div>
              <div>
                <div className="bp-muted">{t("browserData.backup.previewMinFormat")}</div>
                <strong>{preview.formatVersion}</strong>
              </div>
              <div>
                <div className="bp-muted">{t("browserData.datasets.title")}</div>
                <strong>{preview.datasetCount}</strong>
              </div>
            </div>
            <div>
              <strong>{t("browserData.backup.previewDatasets")}</strong>
              <ul className="bp-data-list">
                {preview.datasets.map((item) => (
                  <li key={item.sourceId} data-testid={`backup-preview-dataset-${item.sourceId}`}>
                    {t("browserData.backup.previewDatasetRow", {
                      name: item.name,
                      rows: item.rowCount,
                      assets: item.assetCount,
                    })}
                  </li>
                ))}
              </ul>
            </div>
            <div className="bp-muted">
              {t("browserData.backup.previewGlobals", {
                llm: preview.globalSummary.llmProfiles,
                services: preview.globalSummary.servicesSections,
                fonts: preview.globalSummary.fonts,
              })}
            </div>
            <Alert
              type={preview.apiKeyIncludedInSource ? "warning" : "info"}
              showIcon
              title={
                preview.apiKeyIncludedInSource
                  ? t("browserData.backup.previewApiKeys")
                  : t("browserData.backup.previewNoApiKeys")
              }
            />
            {preview.credentialStripping.mailCredentialsRemoved +
              preview.credentialStripping.databaseSecretsStripped +
              preview.credentialStripping.globalSecretsStripped >
            0 ? (
              <div className="bp-muted" data-testid="backup-preview-credentials">
                {t("browserData.backup.previewCredentials", {
                  dbSecrets: preview.credentialStripping.databaseSecretsStripped,
                  globalSecrets: preview.credentialStripping.globalSecretsStripped,
                  mailCredentials: preview.credentialStripping.mailCredentialsRemoved,
                })}
              </div>
            ) : null}
            {preview.warnings.length > 0 ? (
              <div>
                <strong>{t("browserData.backup.previewWarnings")}</strong>
                <ul className="bp-data-list">
                  {preview.warnings.map((code) => (
                    <li key={code}>{warningText(code)}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            <div>
              <strong>{t("browserData.backup.previewModeTitle")}</strong>
              <Radio.Group
                value={mode}
                onChange={(event) => setMode(event.target.value as "new" | "replace")}
                style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 8 }}
                data-testid="backup-import-mode"
              >
                <Radio value="new" data-testid="backup-mode-new">
                  <strong>{t("browserData.backup.modeNew")}</strong>
                </Radio>
                <div className="bp-muted" style={{ marginLeft: 24 }}>
                  {t("browserData.backup.modeNewDesc")}
                </div>
                <Radio
                  value="replace"
                  disabled={!canReplace || undefined}
                  data-testid="backup-mode-replace"
                >
                  <strong>{t("browserData.backup.modeReplace")}</strong>
                </Radio>
                <div className="bp-muted" style={{ marginLeft: 24 }}>
                  {canReplace
                    ? t("browserData.backup.modeReplaceDesc")
                    : t("browserData.backup.modeReplaceDisabled")}
                </div>
              </Radio.Group>
            </div>
            {mode === "new" && preview.datasetCount === 1 ? (
              <div>
                <label htmlFor="bp-import-name">{t("browserData.backup.nameLabel")}</label>
                <Input
                  id="bp-import-name"
                  value={newName}
                  onChange={(event) => setNewName(event.target.value)}
                  maxLength={64}
                  placeholder={t("browserData.backup.namePlaceholder")}
                  data-testid="backup-import-name"
                />
              </div>
            ) : null}
            {mode === "replace" && canReplace ? (
              <Space direction="vertical" size={8} style={{ width: "100%" }}>
                <Alert
                  type="warning"
                  showIcon
                  title={t("browserData.backup.replaceScope", {
                    name: activeName,
                    assets: activeAssetCount,
                  })}
                  data-testid="backup-replace-scope"
                />
                <Checkbox
                  checked={replaceAck}
                  onChange={(event) => setReplaceAck(event.target.checked)}
                  data-testid="backup-replace-ack"
                >
                  {t("browserData.backup.replaceAck")}
                </Checkbox>
              </Space>
            ) : null}
            <div className="bp-muted">
              {pending.name} · {formatDateTime(new Date().toISOString(), locale)}
            </div>
          </Space>
        ) : null}
      </Modal>
    </Card>
  );
}
