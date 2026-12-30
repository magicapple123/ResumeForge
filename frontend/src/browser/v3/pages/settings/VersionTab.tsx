// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** 版本与更新 (S50): real build metadata, desktop release baseline and PWA install/update state. */
import { Alert, Button } from "antd";
import { useEffect, useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import type { BrowserVersionInfo, UpdateState } from "../../../platform/contracts";
import { useBrowserPlatform } from "../../../platform/context";
import { updateStatusKey } from "../../../features/pwa/updateStatus";
import { browserErrorKey, errorText } from "../../../ui/errorText";
import { formatDateTime } from "../../../ui/format";
import { useV3 } from "../../ui/context";
import { useAsyncData } from "../../ui/data";
import { Action, LinkBtn, Panel } from "../../ui/primitives";

export default function VersionTab() {
  const platform = useBrowserPlatform();
  const { t, locale } = useI18n();
  const { open, message } = useV3();
  const info = useAsyncData<BrowserVersionInfo>(() => platform.version.getInfo(), [platform]);
  const [canInstall, setCanInstall] = useState(platform.pwa.canInstall());
  const [update, setUpdate] = useState<UpdateState>(platform.pwa.getUpdateState());
  const [checking, setChecking] = useState(false);
  const version = info.data;

  useEffect(() => platform.pwa.subscribeInstall(setCanInstall), [platform]);
  useEffect(() => platform.pwa.subscribeUpdate(setUpdate), [platform]);

  const check = async () => {
    if (checking) return;
    setChecking(true);
    try {
      await platform.pwa.checkForUpdate();
      setUpdate(platform.pwa.getUpdateState());
    } catch (error) {
      message.error(errorText(t, error));
    } finally {
      setChecking(false);
    }
  };

  const updateLabel = t(updateStatusKey(update, platform.pwa.isOffline()));

  return (
    <Panel title={V3.s_96cfb158}>
      <div className="padded stack">
        {info.error ? <Alert type="error" showIcon title={errorText(t, info.error)} /> : null}
        {version ? (
          <>
            <div>
              <b>
                {version.browserPreviewLabel
                  ? V3.t_6a8469e8(version.browserPreviewLabel)
                  : V3.s_5c8daf00}
              </b>
              <p>
                {version.latestDesktopRelease
                  ? V3.t_559f0f03(version.latestDesktopRelease)
                  : V3.s_b525fc53}
              </p>
            </div>
            <small className="muted">
              {V3.t_fb36c27e(
                version.appVersion || V3.s_d9c32a4c,
                version.browserVersion || V3.s_d9c32a4c,
              )}
              {version.commit ? V3.t_1ed58e23(version.commit) : ""}
              {version.builtAt ? ` · ${formatDateTime(version.builtAt, locale)}` : ""}
            </small>
            <div className="row wrap">
              <Action onClick={() => open("version")}>{V3.s_0b778178}</Action>
              <Action onClick={() => open("install")}>{V3.s_5525dac5}</Action>
              <Action onClick={() => open("desktop")}>{V3.s_e38c47f2}</Action>
            </div>
          </>
        ) : null}
        {!version && info.loading ? <small className="muted">{V3.s_311e7d38}</small> : null}
        <div className="rule stack tight">
          <div className="row between wrap">
            <span className="muted">{V3.s_087db63a}</span>
            <span>{canInstall ? V3.s_758ad77a : V3.s_fa1a57fe}</span>
          </div>
          <div className="row between wrap">
            <span className="muted">{V3.s_d9db02d0}</span>
            <span>{updateLabel}</span>
          </div>
          {update.errorCode ? (
            <Alert type="warning" showIcon title={t(browserErrorKey(update.errorCode))} />
          ) : null}
          <div className="row wrap">
            <Button loading={checking} onClick={() => void check()}>
              {V3.s_5c095370}
            </Button>
            {update.updateAvailable ? (
              <LinkBtn onClick={() => open("version")}>{V3.s_dfc1ac74}</LinkBtn>
            ) : null}
          </div>
        </div>
      </div>
    </Panel>
  );
}
