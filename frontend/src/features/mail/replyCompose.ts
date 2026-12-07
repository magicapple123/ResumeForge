// SPDX-License-Identifier: Apache-2.0
/**
 * Reply/forward prefill formatting and seed building.
 *
 * The quote header + "> " paragraphs are plain text on purpose: the compose textarea
 * stays fully editable, while the modal renders the quoted block in a collapsible card.
 */
import { t } from "../../i18n";
import { formatMailDateTime } from "./mailLabels";
import type { MailComposeSeed } from "./mailOverlay";
import type { MailMessageDetail, MailReplyDraft } from "./types";

/** Prefix the original body with "> ", collapsing runs of blank lines to one gap. */
export function formatQuotedBody(text: string): string[] {
  const lines = (text || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const out: string[] = [];
  let pendingBlank = false;
  for (const raw of lines) {
    const line = raw.replace(/\s+$/g, "");
    if (!line.trim()) {
      if (out.length > 0) pendingBlank = true;
      continue;
    }
    if (pendingBlank && out.length > 0) out.push(">");
    pendingBlank = false;
    out.push(`> ${line}`);
  }
  return out;
}

/** Build the editable reply body: header line, blank line, quoted original. */
export function buildReplyBody(detail: MailMessageDetail): string {
  const header = t("mail.compose.quoteHeader", {
    time: formatMailDateTime(detail.sent_at || detail.received_at),
    address: detail.from_address,
  });
  const quoted = formatQuotedBody(detail.body_text);
  return [header, "", ...quoted].join("\n");
}

/** Compose seed for reply / reply-all / forward, shared by the toolbar and row menu. */
export function buildReplySeed(
  detail: MailMessageDetail,
  draft: MailReplyDraft,
  mode: "reply" | "reply_all" | "forward",
): MailComposeSeed {
  const subject = detail.subject || "";
  return {
    kind: mode === "forward" ? "forward" : mode === "reply_all" ? "reply_all" : "reply",
    accountId: draft.account_id,
    to: draft.to,
    cc: mode === "reply_all" ? draft.cc : [],
    bcc: [],
    subject:
      mode === "forward"
        ? subject.toLowerCase().startsWith("fwd:")
          ? subject
          : `Fwd: ${subject}`
        : draft.subject,
    body: mode === "forward" ? detail.body_text : buildReplyBody(detail),
    inReplyToMessageId: mode === "forward" ? null : draft.in_reply_to_message_id,
    threadId: draft.thread_id,
    replyDraft: draft,
    draftId: null,
  };
}
