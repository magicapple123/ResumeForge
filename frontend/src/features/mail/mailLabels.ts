// SPDX-License-Identifier: Apache-2.0
/**
 * Protocol value -> message key maps and small display formatters.
 *
 * Module scope never calls `t()`: these tables hold `MessageKey`s and the components
 * resolve them at render time, so switching the UI language re-renders correctly
 * (see the AGENTS.md bilingual-UI section).
 */

import type { MessageKey } from "../../i18n";
import { formatServerTime, parseServerTime } from "../../utils/serverTime";
import type {
  MailAttachmentSource,
  MailCategory,
  MailDraftKind,
  MailFolderRole,
  MailJobView,
  MailProvider,
  MailRecognitionSource,
  MailView,
} from "./types";

export const MAIL_VIEW_KEYS: Record<MailView, MessageKey> = {
  all: "mail.folder.all",
  job: "mail.folder.job",
  starred: "mail.folder.starred",
  unread: "mail.folder.unread",
  sent: "mail.folder.sent",
  drafts: "mail.folder.drafts",
  spam: "mail.folder.spam",
};

export const MAIL_VIEW_ORDER: readonly MailView[] = [
  "all",
  "job",
  "starred",
  "unread",
  "sent",
  "drafts",
  "spam",
];

export const MAIL_CATEGORY_KEYS: Record<MailCategory, MessageKey> = {
  interview: "mail.category.interview",
  assessment: "mail.category.assessment",
  offer: "mail.category.offer",
  rejection: "mail.category.rejection",
  application_receipt: "mail.category.application_receipt",
  hr_reply: "mail.category.hr_reply",
  job_related: "mail.category.job_related",
  other: "mail.category.other",
};

/** Semantic tag colors only (no decorative gradients / colored shadows). */
export const MAIL_CATEGORY_COLORS: Record<MailCategory, string> = {
  interview: "blue",
  assessment: "cyan",
  offer: "green",
  rejection: "red",
  application_receipt: "default",
  hr_reply: "geekblue",
  job_related: "blue",
  other: "default",
};

export const MAIL_FOLDER_ROLE_KEYS: Record<MailFolderRole, MessageKey> = {
  inbox: "mail.reader.folder.inbox",
  sent: "mail.reader.folder.sent",
  drafts: "mail.reader.folder.drafts",
  archive: "mail.reader.folder.archive",
  spam: "mail.reader.folder.spam",
  trash: "mail.reader.folder.trash",
  custom: "mail.reader.folder.custom",
};

export const MAIL_SOURCE_KEYS: Record<MailRecognitionSource, MessageKey> = {
  none: "mail.context.source.none",
  strong: "mail.context.source.strong",
  rule: "mail.context.source.rule",
  ai: "mail.context.source.ai",
  manual: "mail.context.source.manual",
};

export const MAIL_JOB_VIEW_KEYS: Record<MailJobView, MessageKey> = {
  auto: "mail.context.jobViewAuto",
  include: "mail.context.jobViewInclude",
  exclude: "mail.context.jobViewExclude",
};

export const MAIL_ATTACHMENT_SOURCE_KEYS: Record<MailAttachmentSource, MessageKey> = {
  remote: "mail.attachments.source.remote",
  internal_resume: "mail.attachments.source.internal_resume",
  external_resume: "mail.attachments.source.external_resume",
  device: "mail.attachments.source.device",
};

export const MAIL_PROVIDER_KEYS: Record<MailProvider, MessageKey> = {
  qq: "mail.provider.qq",
  "163": "mail.provider.163",
  imap: "mail.provider.imap",
  gmail: "mail.provider.gmail",
  outlook: "mail.provider.outlook",
};

export const MAIL_DRAFT_KIND_KEYS: Record<MailDraftKind, MessageKey> = {
  reply: "mail.compose.title.reply",
  reply_all: "mail.compose.title.replyAll",
  forward: "mail.compose.title.forward",
  compose: "mail.compose.title.compose",
};

/** List-row timestamp: time for today, month-day for this year, date otherwise. */
export function formatMailListTime(value: string): string {
  const date = parseServerTime(value);
  if (!date) return value;
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) return formatServerTime(value, { timeOnly: true });
  if (date.getFullYear() === now.getFullYear()) {
    return formatServerTime(value, { dateOnly: true }).slice(5);
  }
  return formatServerTime(value, { dateOnly: true });
}

/** Full timestamp for the reader/context panes. */
export function formatMailDateTime(value: string | null | undefined): string {
  if (!value) return "";
  return formatServerTime(value);
}

/** Human readable byte size ("428 KB", "1.8 MB"); units are tokens, not copy. */
export function formatMailSize(bytes: number | null | undefined): string {
  const size = Number(bytes ?? 0);
  if (!Number.isFinite(size) || size <= 0) return "0 KB";
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

/** Trailing label for an address list, used by the reader header. */
export function formatAddressLine(names: string[]): string {
  return names.filter((item) => item.trim()).join(", ");
}
