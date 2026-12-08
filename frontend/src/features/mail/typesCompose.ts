// SPDX-License-Identifier: Apache-2.0
/** Compose/send/draft/attachment-source/AI shapes (`schemas/mail.py`, `mail_ai.py`). */

import type { MailDraftPreferences, MailProvider, MailSecurity } from "./typesAccount";
import type { MailAiPreferences } from "./typesComposeShared";
import type { MailAttachmentSource } from "./typesContent";

export type MailDraftKind = "reply" | "reply_all" | "forward" | "compose";
export type MailDraftStatus = "local" | "sending" | "sent" | "failed";

export interface MailAttachmentPick {
  source: "internal_resume" | "external_resume" | "device";
  resume_id?: number | null;
  version_id?: number | null;
  export_format?: "pdf" | "docx";
  external_resume_id?: number | null;
  user_file_id?: number | null;
  filename?: string;
}

export interface MailSendIn {
  account_id: number;
  kind: MailDraftKind;
  in_reply_to_message_id: number | null;
  thread_id: number | null;
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  body_text: string;
  attachments: MailAttachmentPick[];
  job_id: number | null;
  draft_id: number | null;
}

export interface MailSendOut {
  ok: boolean;
  message_id: string;
  thread_id: number | null;
  sent_at: string;
  local_message_id: number | null;
  delivery_record_id: number | null;
  remote_saved: boolean;
  warning: string;
}

export interface MailDraftSaveIn {
  account_id: number | null;
  kind: MailDraftKind;
  thread_id: number | null;
  in_reply_to_message_id: number | null;
  payload: Record<string, unknown>;
  ai_context: Record<string, unknown>;
}

export interface MailDraft {
  id: number;
  account_id: number | null;
  kind: MailDraftKind;
  status: MailDraftStatus;
  thread_id: number | null;
  in_reply_to_message_id: number | null;
  payload: Record<string, unknown>;
  ai_context: Record<string, unknown>;
  error: string;
  created_at: string;
  updated_at: string;
}

export interface MailInternalResumeOption {
  resume_id: number;
  title: string;
  updated_at: string | null;
  version_count: number;
}

export interface MailExternalResumeOption {
  external_resume_id: number;
  name: string;
  mime: string;
  size_bytes: number;
  updated_at: string | null;
}

export interface MailDeviceFileOption {
  user_file_id: number;
  filename: string;
  mime: string;
  size_bytes: number;
  created_at: string | null;
}

export interface MailAttachmentSources {
  internal_resumes: MailInternalResumeOption[];
  external_resumes: MailExternalResumeOption[];
  device_files: MailDeviceFileOption[];
}

export interface MailDeviceUpload {
  user_file_id: number;
  filename: string;
  mime: string;
  size_bytes: number;
  pick: MailAttachmentPick;
}

export interface MailAiStatus {
  configured: boolean;
  model: string;
  key_source: string;
  reason: string;
  classify_enabled: boolean;
}

export interface MailAiRequirementsIn {
  instruction: string;
  tone: string;
  length: string;
  language: string;
}

export interface MailAiDraftIn {
  mode: MailDraftKind;
  message_id: number | null;
  thread_id: number | null;
  account_id: number | null;
  to: string[];
  subject: string;
  body_text: string;
  requirements: MailAiRequirementsIn;
  save_defaults: boolean;
}

export interface MailAiDraftOut {
  subject: string;
  body_text: string;
  model: string;
  outbound_preview: Record<string, unknown>;
  context_used: string[];
  degraded: boolean;
  error: string;
  generated_at: string | null;
}

/** A composer attachment row (client-side view over a `MailAttachmentPick`). */
export interface MailComposeAttachment {
  /** Dedupe key: source + referenced id (or uploaded file id). */
  key: string;
  pick: MailAttachmentPick;
  filename: string;
  source: MailAttachmentSource;
  size_bytes: number;
  uploading: boolean;
  progress: number;
  error: string;
}

/** Re-export so callers can keep importing everything from `./types`. */
export type { MailAiPreferences, MailDraftPreferences, MailProvider, MailSecurity };
