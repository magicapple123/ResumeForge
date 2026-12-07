// SPDX-License-Identifier: Apache-2.0
/**
 * Pure helpers for the "analyze this email in TouTou" deep link.
 *
 * The mail page navigates to
 * /assistant?new=1&mail_message_id=<id>&ask=<request>&autosend=1
 * (see the mail feature's "hand to TouTou" action). Everything that can be
 * computed without React lives here so the hook and its tests stay small:
 *
 * - parsing the two deep-link values is the page's job (positive ids only);
 * - the mail excerpt is capped before it ever meets the composer;
 * - the block appended to the outgoing message is a normal i18n template, so the
 *   model sees the same wording the user can inspect in the bubble.
 *
 * Privacy: only subject / sender / date / body excerpt are used. Attachments,
 * credentials and other mail accounts are never read here.
 */
import { t, type MessageKey } from "../../i18n";
import { formatDateTime } from "../../utils/format";

/** Characters of the mail body sent along with the question. */
export const MAIL_EXCERPT_CHARS = 800;
/** Same cap as the composer draft storage (useAssistantDraftContent). */
export const MAIL_ASK_LIMIT = 4000;

/** Minimal mail projection needed by this flow (no attachments, no credentials). */
export interface MailAnalysisMessage {
  id: number;
  subject: string;
  from_name: string;
  from_address: string;
  received_at: string;
  body_text: string;
}

/** The two independent switches that together let TouTou read mail. */
export interface MailAnalysisPermission {
  /** Assistant data scope "mail" is enabled. */
  dataScopeEnabled: boolean;
  /** Mail page "let TouTou read mail" scope is enabled. */
  mailScopeEnabled: boolean;
}

/** Why the mail flow cannot read the message right now. */
export type MailAnalysisPermissionGap = "none" | "data" | "mail" | "both" | "error";

/** Truncate the body for the model-facing context block. */
export function mailExcerpt(bodyText: string): string {
  const text = (bodyText ?? "").replace(/\r\n/g, "\n").trim();
  if (!text) return "";
  const condensed = text.replace(/\n{3,}/g, "\n\n");
  return condensed.length <= MAIL_EXCERPT_CHARS
    ? condensed
    : `${condensed.slice(0, MAIL_EXCERPT_CHARS).trimEnd()}…`;
}

/** Stable, human-readable sender for the chip / context block. */
export function mailSenderLabel(
  message: Pick<MailAnalysisMessage, "from_name" | "from_address">,
): string {
  const name = (message.from_name ?? "").trim();
  const address = (message.from_address ?? "").trim();
  if (name && address) return `${name} <${address}>`;
  return name || address;
}

/** Chip label shown in the composer context row. */
export function mailContextChipLabel(message: MailAnalysisMessage): string {
  const subject = (message.subject ?? "").trim() || t("assistantComposer.mailContext.noSubject");
  return t("assistantComposer.mailContext.chip", { subject });
}

/** The material block appended to the outgoing question (one round of context). */
export function buildMailAnalysisBlock(message: MailAnalysisMessage): string {
  const subject = (message.subject ?? "").trim() || t("assistantComposer.mailContext.noSubject");
  const body = mailExcerpt(message.body_text) || t("assistantComposer.mailContext.emptyBody");
  return [
    t("assistantComposer.mailContext.header"),
    t("assistantComposer.mailContext.from", { value: mailSenderLabel(message) }),
    t("assistantComposer.mailContext.time", { value: formatDateTime(message.received_at) }),
    t("assistantComposer.mailContext.subject", { value: subject }),
    t("assistantComposer.mailContext.body"),
    body,
  ].join("\n");
}

/** Classify the two permission switches into the guide card's wording/action. */
export function mailPermissionGap(
  permission: MailAnalysisPermission | null,
): MailAnalysisPermissionGap {
  if (!permission) return "error";
  if (!permission.mailScopeEnabled && !permission.dataScopeEnabled) return "both";
  if (!permission.mailScopeEnabled) return "mail";
  if (!permission.dataScopeEnabled) return "data";
  return "none";
}

/** i18n body key for a permission gap (the card title stays the same). */
export function mailPermissionBodyKey(gap: MailAnalysisPermissionGap): MessageKey {
  switch (gap) {
    case "data":
      return "assistantComposer.mailContext.permissionBodyData";
    case "mail":
      return "assistantComposer.mailContext.permissionBodyMail";
    case "error":
      return "assistantComposer.mailContext.permissionError";
    default:
      return "assistantComposer.mailContext.permissionBody";
  }
}
