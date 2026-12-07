// SPDX-License-Identifier: Apache-2.0
/** Bind / reauthorize a mailbox (QQ/163 app password, custom IMAP, Gmail/Outlook OAuth). */
import { ClockCircleOutlined, LockOutlined, SafetyCertificateOutlined } from "@ant-design/icons";
import { Alert, Button, Checkbox, Input, InputNumber, Select } from "antd";
import { useState } from "react";
import { useApi } from "../../hooks/useApi";
import { useToast } from "../../hooks/useToast";
import { useLocale } from "../../i18n/i18nContext";
import { t } from "../../i18n";
import {
  createAccount,
  getOAuthAuthorizeUrl,
  getProviderCatalog,
  reauthAccount,
  testAccount,
} from "./api";
import { MAIL_PROVIDER_KEYS } from "./mailLabels";
import MailModal from "./MailModal";
import type {
  MailAccount,
  MailAccountSettings,
  MailProvider,
  MailProviderPreset,
  MailSecurity,
} from "./types";

const PROVIDERS: MailProvider[] = ["qq", "163", "imap", "gmail", "outlook"];
const OAUTH_PROVIDERS = new Set<MailProvider>(["gmail", "outlook"]);
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function securityOptions(): { value: MailSecurity; label: string }[] {
  return [
    { value: "ssl", label: t("mail.bind.securitySsl") },
    { value: "starttls", label: t("mail.bind.securityStarttls") },
    { value: "none", label: t("mail.bind.securityNone") },
  ];
}

interface Props {
  mode: "create" | "reauth";
  account: MailAccount | null;
  onClose: () => void;
  onSaved: (account: MailAccount, mode: "create" | "reauth") => void;
}

export default function MailBindAccountModal({ mode, account, onClose, onSaved }: Props) {
  useLocale();
  const toast = useToast();
  const catalog = useApi(() => getProviderCatalog(), []);
  const initialProvider = account?.provider ?? "qq";
  const [provider, setProvider] = useState<MailProvider>(initialProvider);
  const [email, setEmail] = useState(account?.email_address ?? "");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [imapHost, setImapHost] = useState(account?.settings.imap_host ?? "");
  const [imapPort, setImapPort] = useState<number | null>(account?.settings.imap_port ?? null);
  const [smtpHost, setSmtpHost] = useState(account?.settings.smtp_host ?? "");
  const [smtpPort, setSmtpPort] = useState<number | null>(account?.settings.smtp_port ?? null);
  const [imapSecurity, setImapSecurity] = useState<MailSecurity>(
    account?.settings.imap_security ?? "ssl",
  );
  const [smtpSecurity, setSmtpSecurity] = useState<MailSecurity>(
    account?.settings.smtp_security ?? "ssl",
  );
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [oauthLoading, setOauthLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const presets = catalog.data?.items ?? [];
  const preset: MailProviderPreset | undefined = presets.find((item) => item.provider === provider);
  const isOAuth = OAUTH_PROVIDERS.has(provider);
  const isCustom = provider === "imap";
  const busy = testing || saving || oauthLoading;

  const settings = (): MailAccountSettings =>
    isCustom
      ? {
          imap_host: imapHost.trim(),
          imap_port: imapPort ?? 0,
          imap_security: imapSecurity,
          smtp_host: smtpHost.trim(),
          smtp_port: smtpPort ?? 0,
          smtp_security: smtpSecurity,
        }
      : {};

  const validate = (): string => {
    if (!EMAIL_RE.test(email.trim())) return t("mail.bind.emailInvalid");
    if (!isOAuth && !password.trim()) return t("mail.bind.passwordRequired");
    return "";
  };

  const runTest = async () => {
    const problem = validate();
    setNotice("");
    if (problem) {
      setError(problem);
      return;
    }
    setError("");
    setTesting(true);
    try {
      const result = await testAccount({
        provider,
        email_address: email.trim(),
        password,
        settings: settings(),
        auth_type: isOAuth ? "oauth2" : "password",
      });
      if (result.ok) {
        setNotice(t("mail.bind.testOk", { count: result.folders.length }));
      } else {
        setError(t("mail.bind.testFail", { message: result.message }));
      }
    } catch (runError) {
      setError(t("mail.bind.testFail", { message: (runError as Error).message }));
    } finally {
      setTesting(false);
    }
  };

  const save = async () => {
    const problem = validate();
    setNotice("");
    if (problem) {
      setError(problem);
      return;
    }
    setError("");
    setSaving(true);
    try {
      if (mode === "reauth" && account) {
        const updated = await reauthAccount(account.id, { password, remember: remember || null });
        toast.success(t("mail.bind.created", { email: updated.email_address }));
        onSaved(updated, "reauth");
      } else {
        const created = await createAccount({
          provider,
          email_address: email.trim(),
          display_name: "",
          label: "",
          auth_type: isOAuth ? "oauth2" : "password",
          password,
          settings: settings(),
          remember,
          first_sync_days: catalog.data?.default_first_sync_days ?? 90,
        });
        toast.success(t("mail.bind.created", { email: created.email_address }));
        onSaved(created, "create");
      }
      onClose();
    } catch (saveError) {
      setError(t("mail.bind.failed", { message: (saveError as Error).message }));
    } finally {
      setSaving(false);
    }
  };

  const startOAuth = async () => {
    setError("");
    setNotice("");
    setOauthLoading(true);
    try {
      const result = await getOAuthAuthorizeUrl(
        provider as "gmail" | "outlook",
        account?.id ?? null,
      );
      const popup = window.open(result.authorize_url, "_blank", "noopener,noreferrer");
      if (!popup) setError(t("mail.bind.oauthBlocked"));
    } catch (oauthError) {
      setError(t("mail.bind.failed", { message: (oauthError as Error).message }));
    } finally {
      setOauthLoading(false);
    }
  };

  const providerOptions = PROVIDERS.map((item) => ({
    value: item,
    label: t(MAIL_PROVIDER_KEYS[item]),
  }));

  return (
    <MailModal
      title={mode === "reauth" ? t("mail.bind.titleReauth") : t("mail.bind.title")}
      width={820}
      closable={!busy}
      keyboard={!busy}
      onCancel={busy ? undefined : onClose}
      footer={[
        <Button
          key="test"
          onClick={runTest}
          loading={testing}
          disabled={isOAuth || busy ? true : undefined}
        >
          {testing ? t("mail.bind.testing") : t("mail.bind.test")}
        </Button>,
        isOAuth ? (
          <Button
            key="oauth"
            type="primary"
            onClick={startOAuth}
            loading={oauthLoading}
            disabled={saving || undefined}
          >
            {t("mail.bind.oauthGo", { provider: t(MAIL_PROVIDER_KEYS[provider]) })}
          </Button>
        ) : (
          <Button
            key="save"
            type="primary"
            onClick={save}
            loading={saving}
            disabled={testing || undefined}
          >
            {mode === "reauth" ? t("mail.bind.reauthSave") : t("mail.bind.save")}
          </Button>
        ),
      ]}
    >
      <div className="rf-mail-inline-alert is-info">
        <SafetyCertificateOutlined aria-hidden="true" />
        <span>{t("mail.bind.intro")}</span>
      </div>
      {catalog.error ? <Alert type="error" showIcon title={t("mail.bind.loadProviders")} /> : null}
      <div
        className="rf-mail-provider-grid"
        role="radiogroup"
        aria-label={t("mail.bind.providerAria")}
      >
        {providerOptions.map((option) => (
          <Button
            key={option.value}
            className={
              provider === option.value
                ? "rf-mail-provider-option is-active"
                : "rf-mail-provider-option"
            }
            disabled={mode === "reauth" || undefined}
            onClick={() => {
              setProvider(option.value);
              setError("");
              setNotice("");
            }}
          >
            {option.label}
          </Button>
        ))}
      </div>

      {isOAuth ? (
        <div className="rf-mail-inline-alert is-info">
          <LockOutlined aria-hidden="true" />
          <span>{t("mail.bind.oauthHint")}</span>
        </div>
      ) : (
        <div className="rf-mail-form">
          <div className="rf-mail-form-row">
            <label className="rf-mail-form-label" htmlFor="rf-mail-bind-email">
              {t("mail.bind.email")}
            </label>
            <Input
              id="rf-mail-bind-email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              disabled={mode === "reauth" || undefined}
              autoComplete="email"
            />
          </div>
          <div className="rf-mail-form-row">
            <label className="rf-mail-form-label" htmlFor="rf-mail-bind-password">
              {t("mail.bind.password")}
            </label>
            <div className="rf-mail-form-control">
              <Input.Password
                id="rf-mail-bind-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="new-password"
              />
              <p className="rf-mail-form-hint">{t("mail.bind.passwordHint")}</p>
            </div>
          </div>
          {isCustom ? (
            <>
              <div className="rf-mail-form-row">
                <span className="rf-mail-form-label">{t("mail.bind.imap")}</span>
                <div className="rf-mail-field-row">
                  <Input
                    value={imapHost}
                    placeholder={preset?.imap_host ?? t("mail.bind.imapHost")}
                    aria-label={t("mail.bind.imapHost")}
                    onChange={(event) => setImapHost(event.target.value)}
                  />
                  <InputNumber
                    value={imapPort}
                    min={0}
                    max={65535}
                    aria-label={t("mail.bind.imapPort")}
                    onChange={(value) => setImapPort(value)}
                  />
                  <Select
                    value={imapSecurity}
                    className="rf-mail-security-select"
                    aria-label={t("mail.bind.imapSecurity")}
                    options={securityOptions()}
                    onChange={(value) => setImapSecurity(value)}
                  />
                </div>
              </div>
              <div className="rf-mail-form-row">
                <span className="rf-mail-form-label">{t("mail.bind.smtp")}</span>
                <div className="rf-mail-field-row">
                  <Input
                    value={smtpHost}
                    placeholder={preset?.smtp_host ?? t("mail.bind.smtpHost")}
                    aria-label={t("mail.bind.smtpHost")}
                    onChange={(event) => setSmtpHost(event.target.value)}
                  />
                  <InputNumber
                    value={smtpPort}
                    min={0}
                    max={65535}
                    aria-label={t("mail.bind.smtpPort")}
                    onChange={(value) => setSmtpPort(value)}
                  />
                  <Select
                    value={smtpSecurity}
                    className="rf-mail-security-select"
                    aria-label={t("mail.bind.smtpSecurity")}
                    options={securityOptions()}
                    onChange={(value) => setSmtpSecurity(value)}
                  />
                </div>
              </div>
            </>
          ) : null}
        </div>
      )}

      <label className="rf-mail-check-row">
        <Checkbox checked={remember} onChange={(event) => setRemember(event.target.checked)} />
        <span className="rf-mail-check-copy">
          <span className="rf-mail-check-title">{t("mail.bind.remember")}</span>
          <span className="rf-mail-check-desc">{t("mail.bind.rememberHint")}</span>
        </span>
      </label>
      <div className="rf-mail-inline-alert">
        <ClockCircleOutlined aria-hidden="true" />
        <span>
          {t("mail.bind.firstSync", { days: catalog.data?.default_first_sync_days ?? 90 })}
        </span>
      </div>
      {notice ? <Alert type="success" showIcon title={notice} /> : null}
      {error ? <Alert type="error" showIcon title={error} /> : null}
    </MailModal>
  );
}
