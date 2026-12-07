// SPDX-License-Identifier: Apache-2.0
/**
 * Network entry for the "analyze this email" deep link.
 *
 * The assistant feature deliberately does not import the mail feature's API
 * module (a cross-feature import would drag the whole mail page graph into the
 * assistant chunk and couple two independently-owned folders). All endpoints
 * below are part of the shared mail/assistant contract, so they are called
 * through the shared request client with the same JSON shapes.
 */
import { request } from "../../api/client";
import { getAssistantDataScope, saveAssistantDataScope } from "../../api/settingsAssistantScope";
import type { MailAnalysisMessage, MailAnalysisPermission } from "./mailAnalysis";

interface MailAssistantScopeResponse {
  enabled?: boolean;
}

/** GET /api/mail/messages/{id} - narrow read: no attachment bytes are fetched. */
export function fetchMailAnalysisMessage(id: number): Promise<MailAnalysisMessage> {
  return request<MailAnalysisMessage>(`/mail/messages/${id}`);
}

/**
 * Both switches the backend uses to gate mail for the assistant:
 * assistant data scope "mail" (tool policy) and the mail page's
 * "let TouTou read mail" switch (scope.py).
 */
export async function fetchMailAnalysisPermission(): Promise<MailAnalysisPermission> {
  const [dataScope, mailScope] = await Promise.all([
    getAssistantDataScope(),
    request<MailAssistantScopeResponse>("/mail/assistant-scope"),
  ]);
  return {
    dataScopeEnabled: dataScope.scopes.includes("mail"),
    mailScopeEnabled: Boolean(mailScope?.enabled),
  };
}

/**
 * One-click enable step 1: allow "mail" in the assistant data scopes.
 *
 * The API takes the whole array, so the current scopes are read first and every
 * existing scope is kept; only "mail" is appended. Unknown keys are rejected by
 * the backend (422) - the raw error message is surfaced to the card.
 */
export async function enableAssistantMailDataScope(): Promise<void> {
  const current = await getAssistantDataScope();
  if (current.scopes.includes("mail")) return;
  await saveAssistantDataScope({ scopes: [...current.scopes, "mail"] });
}

/**
 * One-click enable step 2: turn on the mail page's "let TouTou read mail"
 * switch. The default range ("job") is kept for a fresh grant; it is exactly
 * what the mail settings modal would save on its own "enable" path.
 */
export async function enableMailAssistantScope(): Promise<void> {
  await request("/mail/assistant-scope", {
    method: "PUT",
    body: JSON.stringify({ enabled: true, scope: "job", account_ids: [], thread_id: null }),
  });
}
