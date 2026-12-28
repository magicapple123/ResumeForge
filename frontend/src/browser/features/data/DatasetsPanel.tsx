// SPDX-License-Identifier: Apache-2.0
import { Alert, App, Button, Card, Input, Modal, Space, Tag } from "antd";
import { useCallback, useEffect, useRef, useState } from "react";
import EmptyState from "../../../components/common/EmptyState";
import ErrorState from "../../../components/common/ErrorState";
import LoadingBlock from "../../../components/common/LoadingBlock";
import { useI18n } from "../../../i18n/i18nContext";
import type { DatasetSummary } from "../../core/model";
import { useBrowserPlatform } from "../../platform/context";
import { errorText } from "../../ui/errorText";
import { formatBytes, formatDateTime } from "../../ui/format";
import { notifyDataChanged } from "./dataEvents";

type Dialog =
  | { kind: "create"; name: string }
  | { kind: "rename"; id: string; name: string }
  | { kind: "delete"; id: string; name: string; assets: number }
  | null;

export default function DatasetsPanel() {
  const platform = useBrowserPlatform();
  const { t, locale } = useI18n();
  const { message } = App.useApp();
  const [datasets, setDatasets] = useState<DatasetSummary[]>([]);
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
    setLoading(true);
    setError(null);
    try {
      setDatasets(await platform.datasets.list());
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
    const off = platform.datasets.subscribe(() => {
      void load();
    });
    return () => {
      window.removeEventListener("rf-browser-data-changed", onData);
      off();
    };
  }, [load, platform]);

  const submit = async () => {
    const current = dialogRef.current;
    if (!current || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setActionError(null);
    try {
      if (current.kind === "create") {
        const created = await platform.datasets.create(current.name);
        message.success(t("browserData.datasets.created", { name: created.name }));
      } else if (current.kind === "rename") {
        const renamed = await platform.datasets.rename(current.id, current.name);
        message.success(t("browserData.datasets.renamed", { name: renamed.name }));
      } else {
        const name = current.name;
        await platform.datasets.remove(current.id);
        message.success(t("browserData.datasets.deleted", { name }));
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

  const activate = async (item: DatasetSummary) => {
    setBusy(true);
    setActionError(null);
    try {
      await platform.datasets.activate(item.id);
      message.success(t("browserData.datasets.activated", { name: item.name }));
    } catch (cause) {
      setActionError(cause);
      setBusy(false);
    }
  };

  return (
    <Card className="bp-card" id="datasets" data-testid="settings-datasets-card">
      <h2 className="bp-card-title">
        {t("browserData.datasets.title")}{" "}
        <Button
          type="primary"
          onClick={() => setDialog({ kind: "create", name: "" })}
          data-testid="dataset-create-button"
        >
          {t("browserData.datasets.create")}
        </Button>
      </h2>
      <p className="bp-muted">{t("browserData.datasets.desc")}</p>
      {actionError ? (
        <Alert
          type="error"
          showIcon
          closable
          onClose={() => setActionError(null)}
          title={errorText(t, actionError)}
          style={{ marginBottom: 10 }}
          data-testid="datasets-action-error"
        />
      ) : null}
      {loading && datasets.length === 0 ? <LoadingBlock /> : null}
      {error ? (
        <ErrorState
          description={t("browserData.datasets.loadError")}
          onRetry={() => void load()}
          retryLabel={t("browserData.common.retry")}
        />
      ) : null}
      {!loading && !error && datasets.length === 0 ? (
        <EmptyState description={t("browserData.datasets.empty")} />
      ) : null}
      {datasets.length > 0 ? (
        <ul className="bp-data-list">
          {datasets.map((item) => (
            <li key={item.id} className="bp-data-row" data-testid={`dataset-row-${item.id}`}>
              <div className="bp-data-main">
                <strong>{item.name}</strong>{" "}
                {item.isActive ? (
                  <Tag color="green" data-testid={`dataset-active-${item.id}`}>
                    {t("browserData.datasets.active")}
                  </Tag>
                ) : null}
                <div className="bp-muted">
                  {formatBytes(item.byteSize, locale)} ·{" "}
                  {t("browserData.datasets.assets", { count: item.assetCount })} ·{" "}
                  {t("browserData.datasets.updated", {
                    time: formatDateTime(item.updatedAt, locale),
                  })}
                </div>
                <div className="bp-muted">
                  <code>{item.id}</code>
                </div>
              </div>
              <Space wrap>
                {!item.isActive ? (
                  <Button
                    loading={busy || undefined}
                    onClick={() => void activate(item)}
                    data-testid={`dataset-activate-${item.id}`}
                  >
                    {t("browserData.datasets.activate")}
                  </Button>
                ) : null}
                <Button
                  onClick={() => {
                    setActionError(null);
                    setDialog({ kind: "rename", id: item.id, name: item.name });
                  }}
                  data-testid={`dataset-rename-${item.id}`}
                >
                  {t("browserData.datasets.rename")}
                </Button>
                <Button
                  danger
                  disabled={datasets.length <= 1 || busy || undefined}
                  onClick={() => {
                    setActionError(null);
                    setDialog({
                      kind: "delete",
                      id: item.id,
                      name: item.name,
                      assets: item.assetCount,
                    });
                  }}
                  data-testid={`dataset-delete-${item.id}`}
                >
                  {t("browserData.datasets.delete")}
                </Button>
              </Space>
            </li>
          ))}
        </ul>
      ) : null}
      {datasets.length <= 1 ? (
        <p className="bp-muted">{t("browserData.datasets.lastHint")}</p>
      ) : null}
      <p className="bp-muted">{t("browserData.datasets.hint")}</p>
      <Modal
        open={dialog !== null}
        title={
          dialog?.kind === "create"
            ? t("browserData.datasets.createTitle")
            : dialog?.kind === "rename"
              ? t("browserData.datasets.renameTitle")
              : t("browserData.datasets.deleteTitle")
        }
        onCancel={() => {
          if (!busy) setDialog(null);
        }}
        closable={!busy}
        mask={{ closable: false }}
        destroyOnHidden
        footer={
          dialog?.kind === "delete"
            ? [
                <Button key="cancel" onClick={() => setDialog(null)} disabled={busy || undefined}>
                  {t("browserData.common.cancel")}
                </Button>,
                <Button
                  key="delete"
                  danger
                  type="primary"
                  loading={busy || undefined}
                  onClick={() => void submit()}
                  data-testid="dataset-delete-confirm"
                >
                  {t("browserData.datasets.deleteConfirm")}
                </Button>,
              ]
            : [
                <Button key="cancel" onClick={() => setDialog(null)} disabled={busy || undefined}>
                  {t("browserData.common.cancel")}
                </Button>,
                <Button
                  key="submit"
                  type="primary"
                  loading={busy || undefined}
                  onClick={() => void submit()}
                  data-testid="dataset-dialog-submit"
                >
                  {dialog?.kind === "rename"
                    ? t("browserData.datasets.renameSubmit")
                    : t("browserData.datasets.createSubmit")}
                </Button>,
              ]
        }
        data-testid="dataset-dialog"
      >
        {dialog?.kind === "delete" ? (
          <Alert
            type="warning"
            showIcon
            title={t("browserData.datasets.deleteBody", { name: dialog.name })}
            data-testid="dataset-delete-scope"
          />
        ) : (
          <Space direction="vertical" size={8} style={{ width: "100%" }}>
            <label htmlFor="bp-dataset-name">{t("browserData.datasets.nameLabel")}</label>
            <Input
              id="bp-dataset-name"
              value={dialog?.name ?? ""}
              maxLength={64}
              showCount
              placeholder={t("browserData.datasets.namePlaceholder")}
              onChange={(event) =>
                setDialog((current) =>
                  current && current.kind !== "delete"
                    ? { ...current, name: event.target.value }
                    : current,
                )
              }
              data-testid="dataset-name-input"
              onPressEnter={() => void submit()}
            />
          </Space>
        )}
      </Modal>
    </Card>
  );
}
