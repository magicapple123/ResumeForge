// SPDX-License-Identifier: Apache-2.0
/** Settings sections that replace removed desktop-only tabs in ResumeForge Lite. */
import { Alert, Button, Tag } from "antd";
import { DownloadOutlined } from "@ant-design/icons";
import { useEffect, useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import type { AiConfig, AiTestResult } from "../../../core/ai/types";
import type { BackupHistoryEntry, UpdateState } from "../../../platform/contracts";
import { useBrowserPlatform } from "../../../platform/context";
import { updateStatusKey } from "../../../features/pwa/updateStatus";
import { downloadBlob } from "../../../ui/download";
import { browserErrorKey, errorText } from "../../../ui/errorText";
import { formatBytes, formatDateTime } from "../../../ui/format";
import { useV3 } from "../../ui/context";
import { useAsyncData } from "../../ui/data";
import { LinkBtn, Panel, Pick } from "../../ui/primitives";
import LiteRestoreModal from "./LiteRestoreModal";

export function AiSection() {
  const platform = useBrowserPlatform();
  const { t } = useI18n();
  const { open, message } = useV3();
  const config = useAsyncData<AiConfig>(() => platform.ai.getConfig(), [platform]);
  const keys = useAsyncData(() => platform.ai.getKeyStatus(), [platform]);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<AiTestResult | null>(null);

  const test = async () => {
    if (testing) return;
    setTesting(true);
    setResult(null);
    try {
      const next = await platform.ai.testConnection();
      setResult(next);
      if (next.ok) message.success(V3.lite_ai_test_ok);
      else
        message.error(
          next.errorCode
            ? t(browserErrorKey(next.errorCode))
            : errorText(t, new Error(resultText(next))),
        );
    } catch (error) {
      message.error(errorText(t, error));
    } finally {
      setTesting(false);
    }
  };

  const c = config.data;
  return (
    <Panel title={V3.lite_set_ai}>
      <div className="padded stack">
        <div className="row between wrap">
          <span className="muted">{V3.lite_ai_model_label}</span>
          <b>{c ? `${c.protocol} · ${c.model}` : V3.lite_ai_not_saved}</b>
        </div>
        <div className="row between wrap">
          <span className="muted">{V3.lite_ai_baseurl}</span>
          <span>{c?.baseUrl || "—"}</span>
        </div>
        <div className="row between wrap">
          <span className="muted">{V3.lite_ai_key_label}</span>
          <Tag bordered={false} color={keys.data?.remembered ? "green" : "default"}>
            {keys.data?.remembered ? V3.lite_ai_key_saved : V3.lite_ai_key_none}
          </Tag>
        </div>
        <small className="muted">{V3.lite_ai_scope_note}</small>
        {result && !result.ok ? (
          <Alert
            type="warning"
            showIcon
            title={errorText(t, new Error(result.detail || V3.lite_ai_test_fail))}
          />
        ) : null}
        <div className="row wrap">
          <Button type="primary" onClick={() => open("model")}>
            {V3.lite_ai_save}
          </Button>
          <Button loading={testing} onClick={() => void test()}>
            {V3.lite_ai_test}
          </Button>
        </div>
      </div>
    </Panel>
  );
}

function resultText(result: AiTestResult): string {
  return result.detail || result.errorCode || V3.lite_ai_test_fail;
}

export function DataSection() {
  const platform = useBrowserPlatform();
  const { t, locale } = useI18n();
  const { message, refresh, open } = useV3();
  const [exporting, setExporting] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const history = useAsyncData<BackupHistoryEntry[]>(() => platform.backup.history(), [platform]);
  const last = history.data?.[0];
  const exportAll = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const exported = await platform.backup.exportAll();
      downloadBlob(exported.blob, exported.filename);
      message.success(V3.t_182a9b05(exported.filename));
      history.setData(await platform.backup.history());
      refresh();
    } catch (error) {
      message.error(errorText(t, error));
    } finally {
      setExporting(false);
    }
  };
  return (
    <>
      <Panel title={V3.lite_set_data}>
        <div className="lp stack">
          <Alert type="warning" showIcon title={V3.lite_data_warning} />
          <div className="lr">
            <div className="grow">
              <strong>{V3.s_656cd58f}</strong>
              <small>{last ? formatDateTime(last.createdAt, locale) : V3.lite_backup_never}</small>
            </div>
            <Button loading={exporting} onClick={() => void exportAll()}>
              {V3.lite_backup_all}
            </Button>
          </div>
          <div className="lr">
            <div className="grow">
              <strong>{V3.lite_restore_title}</strong>
              <small>{V3.lite_only_lite_backup}</small>
            </div>
            <Button onClick={() => setRestoreOpen(true)}>{V3.lite_select_backup}</Button>
          </div>
          <div className="lr">
            <div className="grow">
              <strong>{V3.lite_migrate_desktop}</strong>
              <small>{V3.lite_migrate_hint}</small>
            </div>
            <LinkBtn onClick={() => open("version")}>{V3.lite_learn_more}</LinkBtn>
          </div>
        </div>
      </Panel>
      <LiteRestoreModal open={restoreOpen} onClose={() => setRestoreOpen(false)} />
    </>
  );
}

const REMINDER_VALUES = ["weekly", "biweekly", "monthly", "off"] as const;
type ReminderValue = (typeof REMINDER_VALUES)[number];

export function ReminderSection() {
  const platform = useBrowserPlatform();
  const { t, locale } = useI18n();
  const { message, refresh } = useV3();
  const [cycle, setCycle] = useState<ReminderValue>("weekly");
  const [busy, setBusy] = useState(false);
  const history = useAsyncData<BackupHistoryEntry[]>(() => platform.backup.history(), [platform]);

  useEffect(() => {
    let alive = true;
    // i18n-ok: 偏好协议值
    void platform.prefs.get<string>("lite.backupReminder", "weekly").then((value) => {
      if (alive && (REMINDER_VALUES as readonly string[]).includes(value)) {
        setCycle(value as ReminderValue);
      }
    });
    return () => {
      alive = false;
    };
  }, [platform]);

  const labels: Record<ReminderValue, string> = {
    weekly: V3.lite_weekly,
    biweekly: V3.lite_biweekly,
    monthly: V3.lite_monthly,
    off: V3.lite_off,
  };
  const change = async (next: string) => {
    const value: ReminderValue = REMINDER_VALUES.find((item) => labels[item] === next) ?? "weekly"; // i18n-ok: 偏好协议值
    setCycle(value);
    await platform.prefs.set("lite.backupReminder", value);
  };

  const last = history.data?.[0];
  const backupNow = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const exported = await platform.backup.exportAll();
      downloadBlob(exported.blob, exported.filename);
      message.success(V3.t_182a9b05(exported.filename));
      history.setData(await platform.backup.history());
      refresh();
    } catch (error) {
      message.error(errorText(t, error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel title={V3.lite_set_reminder}>
      <div className="padded stack">
        <div className="row between wrap">
          {V3.lite_reminder_cycle}
          <Pick
            label={V3.s_d5d8edd1}
            value={labels[cycle]}
            list={REMINDER_VALUES.map((item) => labels[item])}
            onChange={(value) => void change(value)}
          />
        </div>
        <p>
          {V3.lite_last_export} ·{" "}
          {last ? formatDateTime(last.createdAt, locale) : V3.lite_backup_never}
          {last?.sizeBytes ? ` · ${formatBytes(last.sizeBytes, locale)}` : ""}
        </p>
        <p>{V3.lite_reminder_note}</p>
        <div className="row wrap">
          <Button type="primary" loading={busy} onClick={() => void backupNow()}>
            {V3.lite_backup_now}
          </Button>
        </div>
      </div>
    </Panel>
  );
}

export function AppSection() {
  const platform = useBrowserPlatform();
  const { t } = useI18n();
  const { open, message } = useV3();
  const { locale } = useI18n();
  const [update, setUpdate] = useState<UpdateState>(platform.pwa.getUpdateState());
  const [canInstall, setCanInstall] = useState(platform.pwa.canInstall());
  const [checking, setChecking] = useState(false);
  useEffect(() => platform.pwa.subscribeUpdate(setUpdate), [platform]);
  useEffect(() => platform.pwa.subscribeInstall(setCanInstall), [platform]);
  const check = async () => {
    if (checking) return;
    setChecking(true);
    try {
      await platform.pwa.checkForUpdate();
      const next = platform.pwa.getUpdateState();
      setUpdate(next);
      if (next.errorCode) message.error(t(browserErrorKey(next.errorCode)));
      else message.success(V3.lite_update_checked);
    } catch (error) {
      message.error(errorText(t, error));
    } finally {
      setChecking(false);
    }
  };
  const install = () => {
    if (canInstall) void platform.pwa.promptInstall();
    else open("install");
  };
  return (
    <Panel title={V3.lite_set_app}>
      <div className="padded stack">
        <div className="row between wrap">
          <b>{V3.lite_app_install}</b>
          <Button onClick={install}>
            {canInstall ? V3.lite_ver_install_prompt : V3.lite_view}
          </Button>
        </div>
        <div className="row between wrap">
          <b>{V3.lite_check_update}</b>
          <Button loading={checking} onClick={() => void check()}>
            {V3.lite_check_update}
          </Button>
        </div>
        <div className="row between wrap">
          <b>{V3.lite_offline_resources}</b>
          <Tag color={update.updateAvailable ? "blue" : "default"} bordered={false}>
            {t(updateStatusKey(update, platform.pwa.isOffline()))}
          </Tag>
        </div>
        <small className="muted">
          {update.lastCheckedAt
            ? `${V3.lite_ver_last_checked} ${formatDateTime(update.lastCheckedAt, locale)}`
            : V3.lite_offline_note}
        </small>
      </div>
    </Panel>
  );
}

function AboutCard() {
  const download = () => {
    window.open(
      "https://github.com/magicapple123/ResumeForge/releases/latest",
      "_blank",
      "noopener,noreferrer",
    );
  };
  return (
    <div className="stack compact">
      <strong>{V3.lite_about_preview_title}</strong>
      <span className="muted">{V3.lite_about_reference}</span>
      <p>{V3.lite_about_intro}</p>
      <b>{V3.lite_about_desktop_only}</b>
      <p>{V3.lite_about_desktop_desc}</p>
      <Button type="primary" icon={<DownloadOutlined />} onClick={download}>
        {V3.lite_desktop_download}
      </Button>
      <div className="row">
        <LinkBtn
          onClick={() =>
            window.open(
              "https://github.com/magicapple123/ResumeForge",
              "_blank",
              "noopener,noreferrer",
            )
          }
        >
          {V3.lite_github}
        </LinkBtn>
        <LinkBtn
          onClick={() =>
            window.open(
              "https://github.com/magicapple123/ResumeForge/issues",
              "_blank",
              "noopener,noreferrer",
            )
          }
        >
          {V3.lite_feedback}
        </LinkBtn>
      </div>
    </div>
  );
}

export function AboutSection() {
  return (
    <Panel title={V3.lite_set_about}>
      <div className="lp stack">
        <AboutCard />
      </div>
    </Panel>
  );
}

export function DesktopSection() {
  return (
    <Panel title={V3.lite_set_desktop}>
      <div className="lp stack">
        <AboutCard />
      </div>
    </Panel>
  );
}
