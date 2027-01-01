// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** 自动备份 (S47): real File System Access status, grants, one-off write and disable. */
import { FolderOpenOutlined } from "@ant-design/icons";
import { Alert, App, Button, Switch } from "antd";
import { useEffect, useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import type { AutoBackupStatus } from "../../../platform/contracts";
import { useBrowserPlatform } from "../../../platform/context";
import { browserErrorKey, errorText } from "../../../ui/errorText";
import { formatDateTime } from "../../../ui/format";
import { useV3 } from "../../ui/context";
import { useAsyncData } from "../../ui/data";
import { Panel } from "../../ui/primitives";

const PERMISSION: Record<AutoBackupStatus["permission"], string> = {
  granted: V3.s_284cc0ba,
  prompt: V3.s_a708baea,
  denied: V3.s_4c7c52c7,
  unsupported: V3.s_ef8274b9,
  error: V3.s_d9f607a2,
  none: V3.s_2269af42,
};

type Action = "choose" | "reauthorize" | "run" | "disable";

export default function AutoBackupTab() {
  const platform = useBrowserPlatform();
  const { t, locale } = useI18n();
  const { message, refresh } = useV3();
  const { modal } = App.useApp();
  const data = useAsyncData<AutoBackupStatus>(() => platform.autoBackup.getStatus(), [platform]);
  const setData = data.setData;
  const [busy, setBusy] = useState<Action | null>(null);
  const [actionError, setActionError] = useState<unknown>(null);
  const status = data.data;

  useEffect(() => platform.autoBackup.subscribe(setData), [platform, setData]);

  const act = async (action: Action) => {
    if (busy !== null) return;
    setBusy(action);
    setActionError(null);
    try {
      if (action === "choose") {
        const next = await platform.autoBackup.chooseTarget();
        setData(next);
        if (next.enabled && next.permission === "granted") message.success(V3.s_910e236f);
        else message.info(V3.s_27057f6b);
      } else if (action === "reauthorize") {
        const next = await platform.autoBackup.reauthorize();
        setData(next);
        if (next.permission === "granted") message.success(V3.s_fbf8afb4);
        else message.warning(V3.s_79199ebb);
      } else if (action === "disable") {
        await platform.autoBackup.disable();
        setData(await platform.autoBackup.getStatus());
        message.success(V3.s_8c1dfdb8);
        refresh();
      } else {
        const next = await platform.autoBackup.runAutoNow();
        setData(next);
        if (next.lastErrorCode) message.error(t(browserErrorKey(next.lastErrorCode)));
        else message.success(V3.s_0d5e1124);
        refresh();
      }
    } catch (error) {
      setActionError(error);
      message.error(errorText(t, error));
    } finally {
      setBusy(null);
    }
  };

  const toggle = (checked: boolean) => {
    if (busy !== null || !status) return;
    if (checked) {
      void act("choose");
      return;
    }
    modal.confirm({
      title: V3.s_45570752,
      content: V3.s_3506fa51,
      okText: V3.s_d989e551,
      okButtonProps: { danger: true },
      cancelText: V3.s_4d0b4688,
      onOk: () => act("disable"),
    });
  };

  return (
    <Panel title={V3.s_64c37620}>
      <div className="padded stack">
        {data.error ? <Alert type="error" showIcon title={errorText(t, data.error)} /> : null}
        {actionError ? <Alert type="error" showIcon title={errorText(t, actionError)} /> : null}
        <div className="row between wrap">
          <b>{V3.s_ff10a4bb}</b>
          <Switch
            aria-label={V3.s_ff10a4bb}
            checked={Boolean(status?.enabled)}
            loading={busy === "choose"}
            disabled={!status?.supported || busy !== null}
            onChange={toggle}
          />
        </div>
        <p>{V3.s_f2897c01}</p>
        {!status ? <small className="muted">{V3.s_d1713789}</small> : null}
        {status && !status.supported ? (
          <Alert type="warning" showIcon title={V3.s_07906742} description={V3.s_51c2cb9a} />
        ) : null}
        {status && status.supported ? (
          <>
            <div className="rule stack tight">
              <div className="row between wrap">
                <span className="muted">{V3.s_2329a871}</span>
                <span>{status.targetName || V3.s_22c7d7d7}</span>
              </div>
              <div className="row between wrap">
                <span className="muted">{V3.s_ac3cc79f}</span>
                <span>{PERMISSION[status.permission]}</span>
              </div>
              <div className="row between wrap">
                <span className="muted">{V3.s_99cb56c5}</span>
                <span>
                  {status.lastSuccessAt
                    ? formatDateTime(status.lastSuccessAt, locale)
                    : V3.s_b8c1b79e}
                </span>
              </div>
              <div className="row between wrap">
                <span className="muted">{V3.s_cb1033cb}</span>
                <span>
                  {status.lastAttemptAt ? formatDateTime(status.lastAttemptAt, locale) : "—"}
                </span>
              </div>
              <div className="row between wrap">
                <span className="muted">{V3.s_53f20b86}</span>
                <span>{status.hasPendingChanges ? V3.s_fbd5b750 : V3.s_72077749}</span>
              </div>
            </div>
            {status.lastErrorCode ? (
              <Alert
                type="error"
                showIcon
                title={V3.t_1e1a2f6f(t(browserErrorKey(status.lastErrorCode)))}
              />
            ) : null}
            {status.enabled && status.permission !== "granted" ? (
              <Alert type="warning" showIcon title={V3.s_4e30b9a4} />
            ) : null}
            <div className="row wrap">
              {!status.enabled ? (
                <Button
                  type="primary"
                  icon={<FolderOpenOutlined />}
                  loading={busy === "choose"}
                  onClick={() => void act("choose")}
                >
                  {V3.s_6b4f44f4}
                </Button>
              ) : null}
              {status.enabled && status.permission !== "granted" ? (
                <Button
                  type="primary"
                  loading={busy === "reauthorize"}
                  onClick={() => void act("reauthorize")}
                >
                  {V3.s_7f4034fc}
                </Button>
              ) : null}
              {status.enabled && status.permission === "granted" ? (
                <Button loading={busy === "run"} onClick={() => void act("run")}>
                  {V3.s_3b381590}
                </Button>
              ) : null}
              {status.enabled ? (
                <Button loading={busy === "disable"} onClick={() => toggle(false)}>
                  {V3.s_ef99beda}
                </Button>
              ) : null}
            </div>
            <small className="muted">{V3.s_29969493}</small>
          </>
        ) : null}
      </div>
    </Panel>
  );
}
