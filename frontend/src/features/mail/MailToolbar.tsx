// SPDX-License-Identifier: Apache-2.0
/**
 * Mailbox toolbar (prototype `.mail-toolbar`): one 44px account card on the left and
 * the three primary actions right-aligned. Folders/search live one level down in
 * `MailFilterBar` inside the mail panel, matching the prototype's panel structure.
 */
import {
  DownOutlined,
  EditOutlined,
  MailOutlined,
  PlusOutlined,
  SyncOutlined,
} from "@ant-design/icons";
import { Button } from "antd";
import { useLocale } from "../../i18n/i18nContext";
import { t } from "../../i18n";
import { formatMailDateTime } from "./mailLabels";
import type { MailAccount } from "./types";

interface Props {
  accounts: MailAccount[];
  accountId: number | "all";
  syncing: boolean;
  onOpenAccounts: () => void;
  onSync: () => void;
  onBind: () => void;
  onCompose: () => void;
}

function accountTitle(account: MailAccount): string {
  return account.label || account.display_name || account.email_address;
}

export default function MailToolbar({
  accounts,
  accountId,
  syncing,
  onOpenAccounts,
  onSync,
  onBind,
  onCompose,
}: Props) {
  useLocale();
  const selected = accounts.find((account) => account.id === accountId) ?? null;
  const unified = accountId === "all" || selected === null;
  const accountName = unified
    ? t("mail.toolbar.accountAll", { count: accounts.length })
    : accountTitle(selected);
  const accountMeta =
    !unified && selected?.status === "reauth_required"
      ? t("mail.toolbar.accountReauth")
      : selected?.last_sync_at && !unified
        ? t("mail.toolbar.accountSyncAt", { time: formatMailDateTime(selected.last_sync_at) })
        : t("mail.toolbar.accountAllHint");

  return (
    <div className="rf-mail-toolbar" role="region" aria-label={t("mail.a11y.toolbar")}>
      <Button
        className="rf-mail-account-button"
        onClick={onOpenAccounts}
        aria-label={t("mail.toolbar.accountsAria", { account: accountName })}
        aria-haspopup="dialog"
      >
        <span className="rf-mail-provider-mark" aria-hidden="true">
          <MailOutlined />
        </span>
        <span className="rf-mail-account-copy">
          <span className="rf-mail-account-name">{accountName}</span>
          <span className="rf-mail-account-meta">{accountMeta}</span>
        </span>
        <DownOutlined className="rf-mail-account-caret" aria-hidden="true" />
      </Button>
      <div className="rf-mail-toolbar-actions">
        <Button
          className="rf-mail-action-button"
          icon={<SyncOutlined />}
          loading={syncing}
          onClick={onSync}
        >
          {t("mail.toolbar.sync")}
        </Button>
        <Button className="rf-mail-action-button" icon={<PlusOutlined />} onClick={onBind}>
          {t("mail.toolbar.bind")}
        </Button>
        <Button
          className="rf-mail-action-button"
          type="primary"
          icon={<EditOutlined />}
          onClick={onCompose}
        >
          {t("mail.toolbar.compose")}
        </Button>
      </div>
    </div>
  );
}
