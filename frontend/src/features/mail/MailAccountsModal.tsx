// SPDX-License-Identifier: Apache-2.0
/** Mailbox switcher: unified inbox, per-account state, reauthorize and remove. */
import { LockOutlined, MailOutlined, PlusOutlined } from "@ant-design/icons";
import { Button, Dropdown } from "antd";
import type { MenuProps } from "antd";
import { useState } from "react";
import { useLocale } from "../../i18n/i18nContext";
import { t } from "../../i18n";
import { MAIL_PROVIDER_KEYS, formatMailDateTime } from "./mailLabels";
import MailModal from "./MailModal";
import type { MailAccount } from "./types";

interface Props {
  accounts: MailAccount[];
  selectedAccountId: number | "all";
  loading: boolean;
  error: string;
  removing: boolean;
  onClose: () => void;
  onSelect: (id: number | "all") => void;
  onBind: () => void;
  onReauth: (account: MailAccount) => void;
  onRemove: (account: MailAccount) => void;
}

function needsReauth(account: MailAccount): boolean {
  return account.status === "reauth_required";
}

function rowClass(active: boolean): string {
  return active ? "rf-mail-account-row is-active" : "rf-mail-account-row";
}

export default function MailAccountsModal({
  accounts,
  selectedAccountId,
  loading,
  error,
  removing,
  onClose,
  onSelect,
  onBind,
  onReauth,
  onRemove,
}: Props) {
  useLocale();
  const [menuOpenId, setMenuOpenId] = useState<number | null>(null);
  const [pendingRemove, setPendingRemove] = useState<MailAccount | null>(null);
  const unifiedUnread = accounts.reduce((sum, account) => sum + account.unread_count, 0);
  return (
    <MailModal
      title={t("mail.accounts.title")}
      width={680}
      onCancel={onClose}
      footer={[
        <Button
          key="bind"
          type="primary"
          icon={
            <span aria-hidden="true">
              <PlusOutlined />
            </span>
          }
          onClick={onBind}
        >
          {t("mail.accounts.bind")}
        </Button>,
      ]}
    >
      <div className="rf-mail-account-list" role="listbox" aria-label={t("mail.accounts.title")}>
        <button
          type="button"
          className={rowClass(selectedAccountId === "all")}
          onClick={() => onSelect("all")}
        >
          <span className="rf-mail-provider-mark" aria-hidden="true">
            <MailOutlined />
          </span>
          <span className="rf-mail-account-copy">
            <span className="rf-mail-account-email">{t("mail.accounts.all")}</span>
            <span className="rf-mail-account-meta">{t("mail.toolbar.accountAllHint")}</span>
          </span>
          {unifiedUnread > 0 ? (
            <span className="rf-mail-account-unread">
              {t("mail.accounts.unread", { count: unifiedUnread })}
            </span>
          ) : null}
        </button>

        {accounts.map((account) => {
          const menuItems: MenuProps["items"] = [
            ...(account.status === "reauth_required"
              ? [{ key: "reauth", label: t("mail.accounts.reauth") }]
              : []),
            { key: "remove", label: t("mail.accounts.remove"), danger: true },
          ];
          return (
            <Dropdown
              key={account.id}
              trigger={["contextMenu"]}
              menu={{
                items: menuItems,
                onClick: ({ key }) => {
                  setMenuOpenId(null);
                  if (key === "reauth") onReauth(account);
                  else setPendingRemove(account);
                },
              }}
              open={menuOpenId === account.id}
              onOpenChange={(next) => setMenuOpenId(next ? account.id : null)}
            >
              <div
                className="rf-mail-account-item"
                onKeyDown={(event) => {
                  if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) {
                    return;
                  }
                  event.preventDefault();
                  setMenuOpenId(account.id);
                }}
              >
                <button
                  type="button"
                  className={rowClass(selectedAccountId === account.id)}
                  onClick={() => onSelect(account.id)}
                >
                  <span className="rf-mail-provider-mark" aria-hidden="true">
                    {t(MAIL_PROVIDER_KEYS[account.provider]).slice(0, 1)}
                  </span>
                  <span className="rf-mail-account-copy">
                    <span className="rf-mail-account-email">
                      {account.label || account.display_name || account.email_address}
                    </span>
                    <span className="rf-mail-account-meta">
                      {t(MAIL_PROVIDER_KEYS[account.provider])} · {account.email_address}
                      {account.last_sync_at
                        ? ` · ${t("mail.accounts.lastSync", { time: formatMailDateTime(account.last_sync_at) })}`
                        : ` · ${t("mail.accounts.neverSynced")}`}
                    </span>
                  </span>
                  <span className="rf-mail-account-side">
                    {needsReauth(account) ? (
                      <span className="rf-mail-account-status">{t("mail.accounts.reauth")}</span>
                    ) : null}
                    {account.unread_count > 0 ? (
                      <span className="rf-mail-account-unread">
                        {t("mail.accounts.unread", { count: account.unread_count })}
                      </span>
                    ) : null}
                  </span>
                </button>
              </div>
            </Dropdown>
          );
        })}
        {pendingRemove ? (
          <div className="rf-mail-account-confirm">
            <span>{t("mail.accounts.removeConfirm")}</span>
            <div className="rf-mail-account-confirm-actions">
              <Button size="small" onClick={() => setPendingRemove(null)}>
                {t("mail.accounts.removeKeep")}
              </Button>
              <Button
                size="small"
                danger
                type="primary"
                loading={removing}
                onClick={() => {
                  const target = pendingRemove;
                  setPendingRemove(null);
                  onRemove(target);
                }}
              >
                {t("mail.accounts.remove")}
              </Button>
            </div>
          </div>
        ) : null}
      </div>
      {error ? <p className="rf-mail-form-hint">{error}</p> : null}
      {loading ? <p className="rf-mail-form-hint">{t("mail.loading.mail")}</p> : null}
      <div className="rf-mail-inline-alert">
        <LockOutlined aria-hidden="true" />
        <span>{t("mail.accounts.reauthNote")}</span>
      </div>
    </MailModal>
  );
}
