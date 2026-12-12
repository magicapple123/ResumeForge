// SPDX-License-Identifier: Apache-2.0
/** Message/thread/recognition/job-context shapes (`schemas/mail_content.py`). */

import type { MailFolderRole, MailProvider, MailView } from "./typesAccount";

export type MailCategory =
  | "interview"
  | "assessment"
  | "offer"
  | "rejection"
  | "application_receipt"
  | "hr_reply"
  | "job_related"
  | "other";
export type MailRecognitionSource = "none" | "strong" | "rule" | "ai" | "manual";
export type MailJobView = "auto" | "include" | "exclude";
export type MailAttachmentSource = "remote" | "internal_resume" | "external_resume" | "device";
export type MailAttachmentStatus = "pending" | "cached" | "missing";
export type MailMessageOrigin = "remote" | "local";

export interface MailAccountBrief {
  id: number;
  provider: MailProvider;
  email_address: string;
  display_name: string;
  label: string;
}

export interface MailAddress {
  name: string;
  address: string;
}

export interface MailAttachment {
  id: number;
  filename: string;
  content_type: string;
  size_bytes: number;
  source: MailAttachmentSource;
  status: MailAttachmentStatus;
  is_inline: boolean;
  content_id: string;
  resume_id: number | null;
  external_resume_id: number | null;
  user_file_id: number | null;
  can_download: boolean;
}

export interface MailRecognitionReason {
  code: string;
  label: string;
  evidence: string;
}

export interface MailRecognition {
  category: MailCategory;
  source: MailRecognitionSource;
  reasons: MailRecognitionReason[];
  evidence: string;
  suggested_status: string;
  suggested_status_label: string;
  track_id: number | null;
  ai_used: boolean;
  manual_override: boolean;
  confirmed_at: string | null;
}

export interface MailThreadBrief {
  id: number;
  subject: string;
  message_count: number;
  unread_count: number;
  last_message_at: string | null;
  needs_reply: boolean;
  starred: boolean;
  category: MailCategory;
  job_related: boolean;
}

export interface MailMessageListItem {
  id: number;
  thread_id: number | null;
  account: MailAccountBrief;
  folder_role: MailFolderRole;
  subject: string;
  snippet: string;
  from_name: string;
  from_address: string;
  received_at: string;
  is_read: boolean;
  is_starred: boolean;
  is_sent: boolean;
  is_draft: boolean;
  has_attachment: boolean;
  job_related: boolean;
  needs_reply: boolean;
  category: MailCategory;
  remote_deleted: boolean;
}

export interface MailMessageList {
  items: MailMessageListItem[];
  total: number;
  next_cursor: string | null;
  view: MailView;
}

export interface MailJobRef {
  id: number;
  title: string;
  company: string;
}

export interface MailTrackRef {
  id: number;
  company: string;
  title: string;
  status: string;
  status_label: string;
  stage_note: string;
  updated_at: string | null;
  source_mail_deleted: boolean;
}

export interface MailResumeRef {
  kind: "internal" | "external";
  id: number;
  title: string;
}

export interface MailDeliveryRef {
  id: number;
  source: string;
  created_at: string;
  job_title: string;
  company: string;
  filename: string;
  source_mail_deleted: boolean;
}

export interface MailReminderRef {
  id: number;
  title: string;
  remind_at: string | null;
  kind: string;
  status: string;
  source_mail_deleted: boolean;
}

export interface MailTimelineItem {
  at: string;
  kind: string;
  title: string;
  detail: string;
}

export interface MailContext {
  job: MailJobRef | null;
  track: MailTrackRef | null;
  resume: MailResumeRef | null;
  delivery: MailDeliveryRef | null;
  reminders: MailReminderRef[];
  timeline: MailTimelineItem[];
  source_mail_deleted: boolean;
}

export interface MailMessageDetail extends MailMessageListItem {
  to: MailAddress[];
  cc: MailAddress[];
  bcc: MailAddress[];
  reply_to: MailAddress[];
  sent_at: string | null;
  body_text: string;
  body_html: string;
  attachments: MailAttachment[];
  recognition: MailRecognition;
  thread: MailThreadBrief | null;
  context: MailContext;
  can_reply_all: boolean;
  reply_to_recipients: string[];
  cc_recipients: string[];
  origin: MailMessageOrigin;
}

export interface MailThreadMessages {
  thread: MailThreadBrief;
  messages: MailMessageListItem[];
  context: MailContext;
  recognition: MailRecognition;
  job_view: MailJobView;
  linked_job_id: number | null;
  linked_track_id: number | null;
  link_source: MailRecognitionSource;
}

export interface MailFlags {
  message_id: number;
  is_read: boolean;
  is_starred: boolean;
}

export interface MailJobViewIn {
  action: "include" | "exclude" | "reset";
  job_id?: number | null;
  track_id?: number | null;
  create_job?: boolean;
}

export interface MailJobViewResult {
  message_id: number;
  job_related: boolean;
  job_view: MailJobView;
  source: MailRecognitionSource;
  linked_job_id: number | null;
  linked_track_id: number | null;
  job: MailJobRef | null;
  created_job_id: number | null;
  message: string;
}

export interface MailReminderDraft {
  title: string;
  remind_at: string | null;
  kind: string;
  note: string;
}

export interface MailRecognitionConfirmIn {
  apply_track: boolean;
  create_reminder: boolean;
  track_id: number | null;
  job_id: number | null;
  note: string;
  reminder: MailReminderDraft | null;
}

export interface MailRecognitionConfirmOut {
  applied: string[];
  track: MailTrackRef | null;
  reminder: MailReminderRef | null;
  message: string;
}

export interface MailReplyDraft {
  account_id: number;
  in_reply_to_message_id: number;
  thread_id: number | null;
  to: string[];
  cc: string[];
  subject: string;
  /** Q-15：只有用户要写的话；引用不在这里（含 `>` 行的老接口除外）。 */
  body_text: string;
  /** Q-15：只读的原文引用块（含 "在 … 写道：" 头），发送时拼回正文一次。 */
  quoted_text?: string;
  can_reply_all: boolean;
  can_reply: boolean;
  reply_all_reason: string;
}
