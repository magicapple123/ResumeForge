// SPDX-License-Identifier: Apache-2.0
/** Account, folder, sync, settings and assistant-scope shapes (`schemas/mail.py`). */

export type MailProvider = "qq" | "163" | "imap" | "gmail" | "outlook";
export type MailAuthType = "password" | "oauth2";
export type MailAccountStatus = "active" | "reauth_required" | "disabled";
export type MailFolderRole = "inbox" | "sent" | "drafts" | "archive" | "spam" | "trash" | "custom";
export type MailSecurity = "ssl" | "starttls" | "none";
export type MailSyncTrigger = "startup" | "manual" | "scheduled";
export type MailSyncMode = "full" | "incremental";
export type MailSyncRunStatus = "running" | "succeeded" | "partial" | "failed";
export type MailView = "all" | "job" | "starred" | "unread" | "sent" | "drafts" | "spam";
export type MailSort = "newest" | "oldest" | "unread" | "sender" | "category_priority";
export type MailAssistantScopeMode = "job" | "current_thread" | "accounts" | "all";

export interface MailAccountSettings {
  imap_host?: string;
  imap_port?: number;
  imap_security?: MailSecurity;
  smtp_host?: string;
  smtp_port?: number;
  smtp_security?: MailSecurity;
}

export interface MailFolder {
  id: number;
  account_id: number;
  remote_name: string;
  display_name: string;
  role: MailFolderRole;
  uidvalidity: number;
  last_uid: number;
  message_count: number;
  unread_count: number;
  last_sync_at: string | null;
  last_error: string;
}

export interface MailAccount {
  id: number;
  provider: MailProvider;
  email_address: string;
  display_name: string;
  label: string;
  auth_type: MailAuthType;
  status: MailAccountStatus;
  status_reason: string;
  settings: MailAccountSettings;
  capabilities: Record<string, unknown>;
  sync_options: Record<string, unknown>;
  storage: string;
  has_secret: boolean;
  last_sync_at: string | null;
  last_sync_error: string;
  unread_count: number;
  message_count: number;
  created_at: string;
  folders: MailFolder[];
}

export interface MailAccountList {
  items: MailAccount[];
  total: number;
}

export interface MailAccountCreate {
  provider: MailProvider;
  email_address: string;
  display_name: string;
  label: string;
  auth_type: MailAuthType;
  password: string;
  settings: MailAccountSettings;
  remember: boolean;
  first_sync_days: number;
}

export interface MailAccountUpdate {
  label?: string;
  display_name?: string;
  first_sync_days?: number;
  status?: "active" | "disabled";
}

export interface MailAccountTestIn {
  provider: MailProvider;
  email_address: string;
  password: string;
  settings: MailAccountSettings;
  auth_type: MailAuthType;
}

export interface MailAccountTestOut {
  ok: boolean;
  code: string;
  message: string;
  folders: string[];
  capabilities: Record<string, unknown>;
}

export interface MailProviderPreset {
  provider: MailProvider;
  auth_types: MailAuthType[];
  imap_host: string;
  imap_port: number;
  imap_security: MailSecurity;
  smtp_host: string;
  smtp_port: number;
  smtp_security: MailSecurity;
  supports_oauth: boolean;
}

export interface MailProviderCatalog {
  items: MailProviderPreset[];
  sync_interval_choices: number[];
  default_sync_interval_minutes: number;
  default_first_sync_days: number;
  secure_storage: Record<string, unknown>;
}

export interface MailOAuthStart {
  authorize_url: string;
  state: string;
  provider: string;
}

export interface MailDraftPreferences {
  tone: string;
  length: string;
  language: string;
  instruction: string;
}

export interface MailSettings {
  sync_interval_minutes: number;
  auto_sync_enabled: boolean;
  first_sync_days: number;
  ai_classify_enabled: boolean;
  ai_configured: boolean;
  draft_preferences: MailDraftPreferences;
  updated_at: string | null;
}

export interface MailSettingsUpdate {
  sync_interval_minutes?: number;
  auto_sync_enabled?: boolean;
  first_sync_days?: number;
  ai_classify_enabled?: boolean;
  draft_preferences?: MailDraftPreferences;
}

export interface MailAssistantScope {
  enabled: boolean;
  scope: MailAssistantScopeMode;
  account_ids: number[];
  thread_id: number | null;
}

export interface MailSyncRun {
  id: number;
  account_id: number;
  trigger: MailSyncTrigger;
  mode: MailSyncMode;
  status: MailSyncRunStatus;
  trusted: boolean;
  started_at: string;
  finished_at: string | null;
  fetched_count: number;
  updated_count: number;
  deleted_count: number;
  folder_results: Record<string, unknown>[];
  error: string;
}

export interface MailPausedAccount {
  id: number;
  email_address: string;
  reason: string;
}

export interface MailSyncStatus {
  running: boolean;
  run_ids: number[];
  last_run: MailSyncRun | null;
  interval_minutes: number;
  auto_sync_enabled: boolean;
  last_sync_at: string | null;
  auto_sync_paused: boolean;
  paused_accounts: MailPausedAccount[];
}
