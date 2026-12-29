// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** 本地存储 (S42): real storage estimate + persistence permission, plus the backup entry points. */
import { Alert, Button, Progress, Tag } from "antd";
import { useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import type { StorageStatus } from "../../../platform/contracts";
import { useBrowserPlatform } from "../../../platform/context";
import { errorText } from "../../../ui/errorText";
import { formatBytes, formatDateTime } from "../../../ui/format";
import { useV3 } from "../../ui/context";
import { useAsyncData } from "../../ui/data";
import { LinkBtn, Panel } from "../../ui/primitives";
import BackupActions from "./BackupActions";

const PERSIST_LABEL: Record<StorageStatus["permission"], string> = {
  granted: V3.s_eb58e327,
  denied: V3.s_85e094a6,
  prompt: V3.s_0037af6e,
  unsupported: V3.s_9f829ef1,
  error: V3.s_c6d61a95,
};

const PERSIST_COLOR: Record<StorageStatus["permission"], string> = {
  granted: "green",
  denied: "orange",
  prompt: "default",
  unsupported: "default",
  error: "red",
};

export default function StorageTab() {
  const platform = useBrowserPlatform();
  const { t, locale } = useI18n();
  const { message, go } = useV3();
  const status = useAsyncData<StorageStatus>(() => platform.storage.getStatus(), [platform]);
  const [busy, setBusy] = useState<"persist" | "estimate" | null>(null);
  const [actionError, setActionError] = useState<unknown>(null);
  const info = status.data;

  const used =
    info?.usageBytes !== undefined ? formatBytes(info.usageBytes, locale) : V3.s_d9c32a4c;
  const quota =
    info?.quotaBytes !== undefined
      ? V3.t_a641d9c9(formatBytes(info.quotaBytes, locale))
      : V3.s_713c7967;
  const percent = info?.usagePercent;
  const permission = info?.permission ?? null;

  const requestPersist = async () => {
    if (busy) return;
    setBusy("persist");
    setActionError(null);
    try {
      const next = await platform.storage.requestPersist();
      status.setData(next);
      if (next.permission === "granted") message.success(V3.s_09104158);
      else if (next.permission === "denied") message.warning(V3.s_45f91eda);
      else if (next.permission === "unsupported") message.info(V3.s_b20faa50);
      else message.error(V3.s_1fa202ad);
    } catch (error) {
      setActionError(error);
      message.error(errorText(t, error));
    } finally {
      setBusy(null);
    }
  };

  const refreshEstimate = async () => {
    if (busy) return;
    setBusy("estimate");
    setActionError(null);
    try {
      status.setData(await platform.storage.refreshEstimate());
    } catch (error) {
      setActionError(error);
      message.error(errorText(t, error));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <Panel title={V3.s_429e2e37}>
        <div className="padded stack">
          {status.error ? <Alert type="error" showIcon title={errorText(t, status.error)} /> : null}
          {actionError ? <Alert type="error" showIcon title={errorText(t, actionError)} /> : null}
          <div className="row between wrap">
            <b>
              {V3.s_d83c1f23}
              {used}
            </b>
            <span className="muted">
              {percent !== undefined ? `${Math.round(percent)}% · ${quota}` : quota}
            </span>
          </div>
          {percent !== undefined ? (
            <Progress percent={Math.min(100, percent)} showInfo={false} />
          ) : null}
          {info?.estimatedAt ? (
            <small className="muted">
              {V3.s_1c71a4db}
              {formatDateTime(info.estimatedAt, locale)}
            </small>
          ) : null}
          <p>{V3.s_def098cc}</p>
          <div className="rule row between wrap">
            <div>
              <div className="row wrap">
                <b>{V3.s_de2c6b3a}</b>
                <Tag color={PERSIST_COLOR[permission ?? "error"]} bordered={false}>
                  {permission ? PERSIST_LABEL[permission] : V3.s_d9c32a4c}
                </Tag>
              </div>
              <small>{V3.s_92feb3e7}</small>
            </div>
            <div className="row wrap">
              <LinkBtn onClick={() => void refreshEstimate()} disabled={busy !== null}>
                {V3.s_81ef9b65}
              </LinkBtn>
              <Button
                onClick={() => void requestPersist()}
                loading={busy === "persist"}
                disabled={!info?.persistenceSupported || permission === "granted"}
              >
                {V3.s_e1ae87e6}
              </Button>
            </div>
          </div>
        </div>
      </Panel>
      <Panel title={V3.s_64981fe0}>
        <div className="padded stack">
          <p>{V3.s_c25fe686}</p>
          <BackupActions>
            <LinkBtn onClick={() => go(`/settings?tab=${encodeURIComponent(V3.s_64c37620)}`)}>
              {V3.s_d2873bb5}
            </LinkBtn>
          </BackupActions>
        </div>
      </Panel>
    </>
  );
}
