// SPDX-License-Identifier: Apache-2.0
/** 邮件筛选深链参数的合法值（第 1 项：路线图入口落到真实页签）。 */
import type { MailView } from "./types";

export const CONTEXT_DRAWER_SIZE = 380;

export const MAIL_VIEWS: readonly MailView[] = [
  "all",
  "job",
  "starred",
  "unread",
  "sent",
  "drafts",
  "spam",
];

export function isMailView(value: string | null): value is MailView {
  return value !== null && (MAIL_VIEWS as readonly string[]).includes(value);
}
