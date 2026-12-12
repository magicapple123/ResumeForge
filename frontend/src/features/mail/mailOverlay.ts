// SPDX-License-Identifier: Apache-2.0
/**
 * The single overlay state machine of the mail page.
 *
 * Only one of these can be active at a time, so there is never more than one
 * Modal/Drawer in the tree. Compose switches panes internally (edit / attachments /
 * send confirmation / outbound preview) instead of stacking another container.
 */
import type { MailAccount, MailDraftKind, MailReplyDraft } from "./types";

export interface MailComposeSeed {
  kind: MailDraftKind;
  /** Original receiving account for replies; null lets the user pick. */
  accountId: number | null;
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  body: string;
  /** Q-15：只读原文引用；不在编辑区里，发送那一刻拼回 `body_text` 一次。 */
  quotedText?: string;
  inReplyToMessageId: number | null;
  threadId: number | null;
  replyDraft: MailReplyDraft | null;
  /** Existing local draft to update instead of creating a new one. */
  draftId: number | null;
}

export type MailOverlay =
  | { kind: "accounts" }
  | { kind: "bind"; mode: "create" | "reauth"; account: MailAccount | null }
  | { kind: "compose"; seed: MailComposeSeed }
  | { kind: "recognition" }
  | { kind: "linkJob" }
  | { kind: "assistantScope"; threadId: number | null }
  | { kind: "classifier" }
  | null;

export function emptyComposeSeed(accountId: number | null): MailComposeSeed {
  return {
    kind: "compose",
    accountId,
    to: [],
    cc: [],
    bcc: [],
    subject: "",
    body: "",
    inReplyToMessageId: null,
    threadId: null,
    replyDraft: null,
    draftId: null,
  };
}
