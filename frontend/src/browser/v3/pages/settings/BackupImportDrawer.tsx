// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** 导入备份 (S46): pick a ZIP, inspect the real archive, choose new/replace, then import. */
import { FolderOpenOutlined } from "@ant-design/icons";
import { Alert, Button, Checkbox, Drawer, Input, Radio, Steps, Tag } from "antd";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import type {
  BackupImportOptions,
  BackupImportResult,
  BackupPreview,
} from "../../../core/backup/types";
import { useBrowserPlatform } from "../../../platform/context";
import { errorText } from "../../../ui/errorText";
import { formatBytes } from "../../../ui/format";
import { useV3 } from "../../ui/context";
import { LinkBtn } from "../../ui/primitives";

const MAX_UPLOAD_BYTES = 512 * 1024 * 1024;

type Stage = "pick" | "preview" | "done";

export default function BackupImportDrawer({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const platform = useBrowserPlatform();
  const { t } = useI18n();
  const { message, refresh, small } = useV3();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const busyRef = useRef(false);
  const [stage, setStage] = useState<Stage>("pick");
  const [preview, setPreview] = useState<BackupPreview | null>(null);
  const [pending, setPending] = useState<{ bytes: Uint8Array; name: string } | null>(null);
  const [mode, setMode] = useState<"new" | "replace">("new");
  const [newName, setNewName] = useState("");
  const [replaceAck, setReplaceAck] = useState(false);
  const [result, setResult] = useState<BackupImportResult | null>(null);
  const [activeName, setActiveName] = useState("");
  const [fileError, setFileError] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [switchingId, setSwitchingId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setStage("pick");
    setPreview(null);
    setPending(null);
    setMode("new");
    setNewName("");
    setReplaceAck(false);
    setResult(null);
    setFileError(null);
    setError(null);
    setBusy(false);
    busyRef.current = false;
    try {
      setActiveName(platform.datasets.active().name);
    } catch {
      setActiveName("");
    }
  }, [open, platform]);

  const resetPicked = () => {
    setStage("pick");
    setPreview(null);
    setPending(null);
    setReplaceAck(false);
    setNewName("");
    setFileError(null);
    setError(null);
  };

  const pickFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setFileError(null);
    if (file.size > MAX_UPLOAD_BYTES) {
      setFileError(V3.t_87af8e6f(formatBytes(file.size, "zh-CN")));
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    setBusy(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const inspected = await platform.backup.inspect(bytes);
      setPreview(inspected);
      setPending({ bytes, name: file.name });
      setMode("new");
      setReplaceAck(false);
      setNewName("");
      setStage("preview");
    } catch (cause) {
      setError(cause);
      setStage("pick");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const confirmImport = async () => {
    if (!pending || !preview || busyRef.current) return;
    if (mode === "replace" && !replaceAck) return;
    busyRef.current = true;
    setBusy(true);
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
      setStage("done");
      setPreview(null);
      setPending(null);
      setReplaceAck(false);
      message.success(imported.mode === "replace" ? V3.s_3a5c24eb : V3.s_7f136cc7);
      refresh();
    } catch (cause) {
      setError(cause);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const switchTo = async (id: string) => {
    if (switchingId !== null) return;
    setSwitchingId(id);
    try {
      await platform.datasets.activate(id);
      message.success(V3.s_84748c4a);
      refresh();
      onClose();
    } catch (cause) {
      setError(cause);
    } finally {
      setSwitchingId(null);
    }
  };

  const stripped = preview
    ? preview.credentialStripping.databaseSecretsStripped +
      preview.credentialStripping.globalSecretsStripped +
      preview.credentialStripping.mailCredentialsRemoved
    : 0;
  const canReplace = preview?.datasetCount === 1;
  const stageIndex = stage === "pick" ? 0 : stage === "preview" ? 1 : 2;

  const footer =
    stage === "preview" ? (
      <div className="row end">
        <Button onClick={onClose} disabled={busy || undefined}>
          {V3.s_37be2581}
        </Button>
        <Button
          type="primary"
          danger={mode === "replace"}
          loading={busy}
          disabled={(mode === "replace" && !replaceAck) || undefined}
          onClick={() => void confirmImport()}
        >
          {mode === "replace" ? V3.s_1751c5fa : V3.s_de6433b7}
        </Button>
      </div>
    ) : (
      <div className="row end">
        <Button onClick={onClose}>{V3.s_6c14bd7f}</Button>
      </div>
    );

  return (
    <Drawer
      open={open}
      title={V3.s_a26f1abe}
      onClose={onClose}
      size={small ? "100%" : 490}
      footer={footer}
      mask={{ closable: false }}
    >
      <div className="stack">
        <p>{V3.s_34bedb2e}</p>
        <Steps
          size="small"
          current={stageIndex}
          items={[{ title: V3.s_21a6f5a8 }, { title: V3.s_de61aa8e }, { title: V3.s_33246f6a }]}
        />
        {error ? <Alert type="error" showIcon title={errorText(t, error)} /> : null}
        <input
          ref={fileRef}
          type="file"
          accept=".zip,application/zip"
          style={{ display: "none" }}
          onChange={(event) => void pickFile(event.target.files?.[0])}
          aria-label={V3.s_630ccaab}
        />

        {stage === "pick" ? (
          <>
            <div className="self">
              <Button
                icon={<FolderOpenOutlined />}
                loading={busy}
                onClick={() => fileRef.current?.click()}
              >
                {V3.s_15ae6a0c}
              </Button>
            </div>
            {fileError ? <Alert type="error" showIcon title={fileError} /> : null}
          </>
        ) : null}

        {stage === "preview" && preview && pending ? (
          <>
            <div>
              <b>{pending.name}</b>
              <small>
                {formatBytes(pending.bytes.length, "zh-CN")} {V3.s_af5fda94}
                {preview.formatVersion} ·{" "}
                {preview.shape === "collection" ? V3.s_99aaa44b : V3.s_038148b3} ·{" "}
                {preview.datasetCount} {V3.s_e7721f0b} {preview.totalAssets} {V3.s_7960bd09}
                {formatBytes(preview.totalAssetBytes, "zh-CN")}
                {V3.s_fdee610d}
              </small>
            </div>
            <div className="stack tight">
              {preview.datasets.map((item) => (
                <small key={item.sourceId}>
                  {item.name} · {item.rowCount} {V3.s_9ef7db7b}
                  {item.assetCount} {V3.s_30986886}
                </small>
              ))}
            </div>
            <small className="muted">
              {V3.s_72ce2973}
              {preview.sourceAppVersion || V3.s_d9c32a4c}
              {V3.s_f1e98006}
              {preview.minDesktopVersion}
              {V3.s_fdee610d}
            </small>
            {stripped > 0 ? (
              <small className="muted">
                {V3.s_e9f80ee0}
                {stripped} {V3.s_30499ab9}
                {preview.credentialStripping.databaseSecretsStripped} {V3.s_b609b594}{" "}
                {preview.credentialStripping.globalSecretsStripped} {V3.s_ee090802}{" "}
                {preview.credentialStripping.mailCredentialsRemoved}
                {V3.s_c43ac1fe}
              </small>
            ) : null}
            <Alert
              type={preview.apiKeyIncludedInSource ? "warning" : "info"}
              showIcon
              title={preview.apiKeyIncludedInSource ? V3.s_e3040c7e : V3.s_4ec2e655}
            />
            {preview.warnings.length > 0 ? (
              <Alert
                type="warning"
                showIcon
                title={V3.t_3c1f811b(preview.warnings.length)}
                description={preview.warnings.join(V3.s_207da69d)}
              />
            ) : null}
            <div className="stack tight">
              <b>{V3.s_0eac17d6}</b>
              <Radio.Group
                value={mode}
                onChange={(event) => {
                  setMode(event.target.value as "new" | "replace");
                  setReplaceAck(false);
                }}
              >
                <div className="stack tight">
                  <Radio value="new">{V3.s_5f696032}</Radio>
                  <Radio value="replace" disabled={!canReplace}>
                    {V3.s_2bd5ba70}
                    {activeName || V3.s_ddc98972}
                    {V3.s_afaa5ac5}
                  </Radio>
                </div>
              </Radio.Group>
              {!canReplace ? <small>{V3.s_e6021cc9}</small> : null}
            </div>
            {mode === "new" && canReplace ? (
              <label className="stack tight">
                {V3.s_1a8e2d24}
                <Input
                  aria-label={V3.s_d6cb7f6f}
                  value={newName}
                  maxLength={64}
                  placeholder={V3.s_367dca3a}
                  onChange={(event) => setNewName(event.target.value)}
                />
              </label>
            ) : null}
            {mode === "replace" && canReplace ? (
              <>
                <Alert
                  type="warning"
                  showIcon
                  title={V3.s_b800465b}
                  description={V3.t_af81a25a(activeName || V3.s_ddc98972)}
                />
                <Checkbox
                  checked={replaceAck}
                  onChange={(event) => setReplaceAck(event.target.checked)}
                >
                  {V3.s_4603b182}
                </Checkbox>
              </>
            ) : null}
            <div className="self">
              <LinkBtn onClick={resetPicked}>{V3.s_580450a0}</LinkBtn>
            </div>
          </>
        ) : null}

        {stage === "done" && result ? (
          <>
            <Alert
              type="success"
              showIcon
              title={result.mode === "replace" ? V3.s_3a5c24eb : V3.s_7f136cc7}
              description={result.mode === "replace" ? V3.s_32b76c35 : V3.s_ecf258c4}
            />
            <div className="stack tight">
              {result.imported.map((item) => (
                <div className="row between wrap" key={item.id}>
                  <div>
                    <b>{item.name}</b>
                    <small>
                      {item.rowCount} {V3.s_9ef7db7b}
                      {item.assetCount} {V3.s_30986886}
                    </small>
                  </div>
                  {item.id === platform.datasets.activeId() ? (
                    <Tag color="green" bordered={false}>
                      {V3.s_25d47f1e}
                    </Tag>
                  ) : (
                    <Button
                      loading={switchingId === item.id}
                      onClick={() => void switchTo(item.id)}
                    >
                      {V3.s_ae2dbe51}
                    </Button>
                  )}
                </div>
              ))}
            </div>
            {result.recoveryPointId ? <small className="muted">{V3.s_7982d090}</small> : null}
          </>
        ) : null}
      </div>
    </Drawer>
  );
}
