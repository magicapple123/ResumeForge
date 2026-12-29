// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** 全量备份 (S44): export/import entry points plus the last real backup from history. */
import { Alert } from "antd";
import { useI18n } from "../../../../i18n/i18nContext";
import type { BackupHistoryEntry } from "../../../core/model";
import { useBrowserPlatform } from "../../../platform/context";
import { errorText } from "../../../ui/errorText";
import { formatDateTime } from "../../../ui/format";
import { useAsyncData } from "../../ui/data";
import { Panel } from "../../ui/primitives";
import BackupActions from "./BackupActions";

export default function BackupTab() {
  const platform = useBrowserPlatform();
  const { t, locale } = useI18n();
  const history = useAsyncData<BackupHistoryEntry[]>(() => platform.backup.history(), [platform]);
  const last = history.data?.[0] ?? null;

  return (
    <Panel title={V3.s_656cd58f}>
      <div className="padded stack">
        <p>{V3.s_2d0ff8fe}</p>
        <BackupActions />
        {history.error ? <Alert type="error" showIcon title={errorText(t, history.error)} /> : null}
        <div className="rule">
          <b>{V3.s_ab6e1a41}</b>
          <small>
            {last
              ? `${last.status === "success" ? V3.s_51991a5d : V3.s_3e3c8068} · ${
                  last.method === "auto" ? V3.s_64c37620 : V3.s_73d043fc
                }${last.filename ? ` · ${last.filename}` : ""} · ${formatDateTime(last.createdAt, locale)}`
              : V3.s_b33a12ca}
          </small>
        </div>
      </div>
    </Panel>
  );
}
