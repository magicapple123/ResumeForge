// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** 数据集 (S43): real dataset list with switch / create / rename / delete and protection. */
import { PlusOutlined } from "@ant-design/icons";
import { Alert, App, Button, Input, Modal, Tag } from "antd";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import type { DatasetSummary } from "../../../core/model";
import { useBrowserPlatform } from "../../../platform/context";
import { dirtyTracker } from "../../../ui/dirtyTracker";
import { errorText } from "../../../ui/errorText";
import { formatBytes, formatDateTime } from "../../../ui/format";
import { useV3 } from "../../ui/context";
import { useAsyncData } from "../../ui/data";
import { LinkBtn, Panel } from "../../ui/primitives";

type Dialog =
  | { kind: "create"; name: string }
  | { kind: "rename"; id: string; name: string }
  | { kind: "delete"; id: string; name: string; assets: number }
  | null;

export default function DatasetsTab() {
  const platform = useBrowserPlatform();
  const { t, locale } = useI18n();
  const { message, refresh } = useV3();
  const { modal } = App.useApp();
  const data = useAsyncData<DatasetSummary[]>(() => platform.datasets.list(), [platform]);
  const datasets = data.data ?? [];
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [dialogBusy, setDialogBusy] = useState(false);
  const dialogRef = useRef<Dialog>(null);
  const dialogBusyRef = useRef(false);
  useEffect(() => {
    dialogRef.current = dialog;
  }, [dialog]);

  const submitDialog = async () => {
    const current = dialogRef.current;
    if (!current || dialogBusyRef.current) return;
    const name = current.kind === "delete" ? current.name : current.name.trim();
    if (current.kind !== "delete" && name === "") return;
    dialogBusyRef.current = true;
    setDialogBusy(true);
    setActionError(null);
    try {
      if (current.kind === "create") {
        const created = await platform.datasets.create(name);
        message.success(V3.t_d35a4a5e(created.name));
      } else if (current.kind === "rename") {
        const renamed = await platform.datasets.rename(current.id, name);
        message.success(V3.t_8ba540a9(renamed.name));
      } else {
        await platform.datasets.remove(current.id);
        message.success(V3.t_1c752360(current.name));
      }
      setDialog(null);
      refresh();
    } catch (error) {
      setActionError(error);
      message.error(errorText(t, error));
    } finally {
      dialogBusyRef.current = false;
      setDialogBusy(false);
    }
  };

  const activate = (item: DatasetSummary) => {
    if (busy) return;
    const proceed = async () => {
      setBusy(true);
      setActionError(null);
      try {
        await platform.datasets.activate(item.id);
        message.success(V3.t_16d451c7(item.name));
        refresh();
      } catch (error) {
        setActionError(error);
        message.error(errorText(t, error));
      } finally {
        setBusy(false);
      }
    };
    if (dirtyTracker.isDirty()) {
      modal.confirm({
        title: V3.s_e7eef1cf,
        content: V3.s_62caa73f,
        okText: V3.s_49c3c4c8,
        cancelText: V3.s_4d0b4688,
        onOk: () => proceed(),
      });
      return;
    }
    void proceed();
  };

  const onlyOne = datasets.length <= 1;

  return (
    <Panel title={V3.s_fc2b4735}>
      <div className="padded stack">
        {data.error ? <Alert type="error" showIcon title={errorText(t, data.error)} /> : null}
        {actionError ? <Alert type="error" showIcon title={errorText(t, actionError)} /> : null}
        {!data.error && !data.loading && datasets.length === 0 ? <p>{V3.s_7b711c7f}</p> : null}
        {datasets.map((item) => (
          <div className="row between wrap" key={item.id}>
            <div>
              <b>{item.name}</b>
              <small>
                {formatBytes(item.byteSize, locale)} · {item.assetCount} {V3.s_1e22bc11}{" "}
                {formatDateTime(item.updatedAt, locale)}
              </small>
            </div>
            <div className="row">
              {item.isActive ? (
                <Tag color="green" bordered={false}>
                  {V3.s_25d47f1e}
                </Tag>
              ) : (
                <Button loading={busy || undefined} onClick={() => activate(item)}>
                  {V3.s_36630180}
                </Button>
              )}
              <LinkBtn onClick={() => setDialog({ kind: "rename", id: item.id, name: item.name })}>
                {V3.s_9b3c8a3a}
              </LinkBtn>
              <LinkBtn
                danger
                disabled={onlyOne || busy || undefined}
                onClick={() =>
                  setDialog({
                    kind: "delete",
                    id: item.id,
                    name: item.name,
                    assets: item.assetCount,
                  })
                }
              >
                {V3.s_b0228f55}
              </LinkBtn>
            </div>
          </div>
        ))}
        {onlyOne ? <small className="muted">{V3.s_aa6299bf}</small> : null}
        <div className="rule">
          <Button icon={<PlusOutlined />} onClick={() => setDialog({ kind: "create", name: "" })}>
            {V3.s_2c5d2e09}
          </Button>
        </div>
        <small className="muted">{V3.s_afe94ae5}</small>
      </div>

      <Modal
        open={dialog !== null}
        title={
          dialog?.kind === "create"
            ? V3.s_e78bd5fa
            : dialog?.kind === "rename"
              ? V3.s_ff95749c
              : V3.s_87510d58
        }
        onCancel={() => {
          if (!dialogBusy) setDialog(null);
        }}
        closable={!dialogBusy}
        mask={{ closable: false }}
        destroyOnHidden
        footer={[
          <Button key="cancel" disabled={dialogBusy || undefined} onClick={() => setDialog(null)}>
            {V3.s_37be2581}
          </Button>,
          <Button
            key="submit"
            type="primary"
            danger={dialog?.kind === "delete"}
            loading={dialogBusy || undefined}
            disabled={
              (dialog?.kind !== "delete" && (dialog?.name.trim() ?? "") === "") || undefined
            }
            onClick={() => void submitDialog()}
          >
            {dialog?.kind === "delete"
              ? V3.s_87510d58
              : dialog?.kind === "rename"
                ? V3.s_056421f9
                : V3.s_fcbd0932}
          </Button>,
        ]}
      >
        {dialog?.kind === "delete" ? (
          <Alert
            type="warning"
            showIcon
            title={V3.t_a072e9ae(dialog.name)}
            description={V3.t_9d5a25a5(dialog.assets)}
          />
        ) : (
          <div className="stack tight">
            <label className="stack tight">
              {V3.s_c702a402}
              <Input
                aria-label={V3.s_5aa625bf}
                autoFocus
                value={dialog?.name ?? ""}
                maxLength={64}
                showCount
                placeholder={V3.s_95e37d61}
                onChange={(event) =>
                  setDialog((current) =>
                    current && current.kind !== "delete"
                      ? { ...current, name: event.target.value }
                      : current,
                  )
                }
                onPressEnter={() => void submitDialog()}
              />
            </label>
          </div>
        )}
      </Modal>
    </Panel>
  );
}
