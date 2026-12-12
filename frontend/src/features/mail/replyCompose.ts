// SPDX-License-Identifier: Apache-2.0
/**
 * Reply/forward prefill formatting and seed building.
 *
 * Q-15（对齐 Gmail）：回复的编辑区只放用户要写的话，原文引用不进编辑区——
 * 后端把引用放在 `quoted_text` 里，界面只读折叠展示，**发送那一刻才拼回一次**
 * （`appendQuotedText`）。引用必须真的发出去：`in_reply_to_message_id` 只做线程关联，
 * 服务端不会替你注入原文。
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

/** Build the quote block from the message itself (fallback when the draft has no `quoted_text`). */
export function buildReplyBody(detail: MailMessageDetail): string {
  const header = t("mail.compose.quoteHeader", {
    time: formatMailDateTime(detail.sent_at || detail.received_at),
    address: detail.from_address,
  });
  const quoted = formatQuotedBody(detail.body_text);
  return [header, "", ...quoted].join("\n");
}

/**
 * Q-15：发送前把引用拼到正文末尾，**只拼一次**（草稿里两者分开存）。
 * 用户在编辑区删不掉它——它本来就不在编辑区里，所以不会出现"删了引用、收件人看不到原文"。
 */
export function appendQuotedText(body: string, quotedText: string | undefined): string {
  const typed = (body || "").replace(/\s+$/g, "");
  const quote = (quotedText || "").trim();
  if (!quote) return body;
  return typed ? `${typed}\n\n${quote}` : quote;
}

/** Compose seed for reply / reply-all / forward, shared by the toolbar and row menu. */
export function buildReplySeed(
  detail: MailMessageDetail,
  draft: MailReplyDraft,
  mode: "reply" | "reply_all" | "forward",
): MailComposeSeed {
  const subject = detail.subject || "";
  const isForward = mode === "forward";
  return {
    kind: isForward ? "forward" : mode === "reply_all" ? "reply_all" : "reply",
    accountId: draft.account_id,
    to: draft.to,
    cc: mode === "reply_all" ? draft.cc : [],
    bcc: [],
    subject: isForward
      ? subject.toLowerCase().startsWith("fwd:")
        ? subject
        : `Fwd: ${subject}`
      : draft.subject,
    // 转发是把原文当正文编辑（用户可能改写）；回复是"你写的话"+只读引用。
    body: isForward ? detail.body_text : "",
    quotedText: isForward ? "" : draft.quoted_text || buildReplyBody(detail),
    inReplyToMessageId: isForward ? null : draft.in_reply_to_message_id,
    threadId: draft.thread_id,
    replyDraft: draft,
    draftId: null,
  };
}
