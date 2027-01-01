// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Full-backup entry points shared by 本地存储 › 备份与迁移 and 全量备份 (S44/S45). */
import { DownloadOutlined, UploadOutlined } from "@ant-design/icons";
import { Alert, Button, Drawer } from "antd";
import { useState, type ReactNode } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import type { BackupExportResult } from "../../../core/backup/types";
import { useBrowserPlatform } from "../../../platform/context";
import { downloadBlob } from "../../../ui/download";
import { errorText } from "../../../ui/errorText";
import { formatBytes, formatDateTime } from "../../../ui/format";
import { useV3 } from "../../ui/context";
import LiteRestoreModal from "./LiteRestoreModal";

export default function BackupActions({ children }: { children?: ReactNode }) {
  const platform = useBrowserPlatform();
  const { t, locale } = useI18n();
  const { message, refresh, small } = useV3();
  const [exporting, setExporting] = useState(false);
  const [exported, setExported] = useState<BackupExportResult | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const exportAll = async () => {
    if (exporting) return;
    setExporting(true);
    setError(null);
    try {
      const result = await platform.backup.exportAll();
      downloadBlob(result.blob, result.filename);
      setExported(result);
      if (result.incomplete) message.warning(V3.s_2190e79a);
      else message.success(V3.t_182a9b05(result.filename));
      refresh();
    } catch (cause) {
      setError(cause);
      message.error(errorText(t, cause));
    } finally {
      setExporting(false);
    }
  };

  const stripped = exported
    ? exported.credentialStripping.databaseSecretsStripped +
      exported.credentialStripping.globalSecretsStripped +
      exported.credentialStripping.mailCredentialsRemoved
    : 0;

  return (
    <>
      <div className="row wrap">
        <Button
          type="primary"
          icon={<DownloadOutlined />}
          loading={exporting}
          onClick={() => void exportAll()}
        >
          {V3.s_80dff109}
        </Button>
        <Button icon={<UploadOutlined />} onClick={() => setImportOpen(true)}>
          {V3.lite_select_backup}
        </Button>
        {children}
      </div>
      {error ? (
        <Alert
          type="error"
          showIcon
          closable
          onClose={() => setError(null)}
          title={errorText(t, error)}
        />
      ) : null}
      <Drawer
        open={exported !== null}
        title={V3.s_13cac706}
        onClose={() => setExported(null)}
        size={small ? "100%" : 490}
        footer={
          <div className="row end">
            <Button onClick={() => setExported(null)}>{V3.s_6c14bd7f}</Button>
          </div>
        }
      >
        {exported ? (
          <div className="stack">
            <Alert
              type={exported.incomplete ? "warning" : "success"}
              showIcon
              title={exported.incomplete ? V3.s_0113431e : V3.s_bcb700b1}
              description={V3.s_0f952688}
            />
            <div className="rule">
              <b>{exported.filename}</b>
              <small>
                {formatBytes(exported.sizeBytes, locale)} {V3.s_af5fda94}
                {exported.formatVersion} · {exported.datasets.length} {V3.s_976df2f5}
                {" · "}
                {formatDateTime(exported.createdAt, locale)}
              </small>
              <small>
                {V3.s_sha256} {exported.sha256.slice(0, 16)}…
              </small>
            </div>
            <div className="stack tight">
              {exported.datasets.map((item) => (
                <small key={item.id}>
                  {item.name} · {item.rowCount} {V3.s_9ef7db7b}
                  {item.assetCount} {V3.s_30986886}
                </small>
              ))}
            </div>
            {stripped > 0 ? (
              <small className="muted">
                {V3.s_11b844c9}
                {stripped} {V3.s_30499ab9}
                {exported.credentialStripping.databaseSecretsStripped} {V3.s_b609b594}{" "}
                {exported.credentialStripping.globalSecretsStripped} {V3.s_ee090802}{" "}
                {exported.credentialStripping.mailCredentialsRemoved}
                {V3.s_c43ac1fe}
              </small>
            ) : null}
            {exported.warnings.length > 0 ? (
              <Alert
                type="warning"
                showIcon
                title={V3.t_11a0aa91(exported.warnings.length)}
                description={exported.warnings.join(V3.s_207da69d)}
              />
            ) : null}
            <div className="self">
              <Button
                icon={<DownloadOutlined />}
                onClick={() => downloadBlob(exported.blob, exported.filename)}
              >
                {V3.s_be6831a3}
              </Button>
            </div>
          </div>
        ) : null}
      </Drawer>
      <LiteRestoreModal open={importOpen} onClose={() => setImportOpen(false)} />
    </>
  );
}
