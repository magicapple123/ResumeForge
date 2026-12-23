// SPDX-License-Identifier: Apache-2.0
/**
 * Mail center API client (`/api/mail`, see the shared contract section 6).
 *
 * Every endpoint goes through `api/client.request` so budgets, cancellation,
 * localized errors and the dataset-scope header stay identical to the rest of the
 * app. Response shapes live in `./types`; nothing here converts protocol values.
 */

import {
  buildQuery,
  getFilenameFromDisposition,
  request,
  requestRaw,
  uploadWithProgress,
} from "../../api/client";
import type {
  MailAccount,
  MailSort,
  MailAccountCreate,
  MailAccountList,
  MailAccountTestIn,
  MailAccountTestOut,
  MailAccountUpdate,
  MailAiDraftIn,
  MailAiDraftOut,
  MailAiPreferences,
  MailAiStatus,
  MailAssistantScope,
  MailAttachmentSources,
  MailDeviceUpload,
  MailDraft,
  MailDraftSaveIn,
  MailFlags,
  MailFolder,
  MailJobViewIn,
  MailJobViewResult,
  MailMessageDetail,
  MailMessageList,
  MailOAuthStart,
  MailProviderCatalog,
  MailRecognitionConfirmIn,
  MailRecognitionConfirmOut,
  MailReplyDraft,
  MailSendIn,
  MailSendOut,
  MailSettings,
  MailSettingsUpdate,
  MailSyncRun,
  MailSyncStatus,
  MailThreadMessages,
  MailView,
} from "./types";

export interface MailMessageQuery {
  view: MailView;
  accountId: number | null;
  keyword: string;
  hasAttachment: boolean;
  /** "Hide sent" toggle: keep only mail from the other side. Backend ignores it for `view=sent`. */
  excludeSent?: boolean;
  /** Only the latest incoming message in threads that still need a reply. */
  needsReplyOnly?: boolean;
  sort?: MailSort;
  cursor?: string;
  limit?: number;
}

export function listAccounts(): Promise<MailAccountList> {
  return request("/mail/accounts");
}

export function createAccount(payload: MailAccountCreate): Promise<MailAccount> {
  return request("/mail/accounts", { method: "POST", body: JSON.stringify(payload) });
}

export function updateAccount(id: number, payload: MailAccountUpdate): Promise<MailAccount> {
  return request(`/mail/accounts/${id}`, { method: "PATCH", body: JSON.stringify(payload) });
}

export function deleteAccount(id: number): Promise<void> {
  return request(`/mail/accounts/${id}`, { method: "DELETE" });
}

export function testAccount(payload: MailAccountTestIn): Promise<MailAccountTestOut> {
  return request("/mail/accounts/test", { method: "POST", body: JSON.stringify(payload) });
}

export function reauthAccount(
  id: number,
  payload: { password: string; remember: boolean | null },
): Promise<MailAccount> {
  return request(`/mail/accounts/${id}/reauth`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function getOAuthAuthorizeUrl(
  provider: "gmail" | "outlook",
  accountId: number | null,
): Promise<MailOAuthStart> {
  return request(
    `/mail/oauth/${provider}/authorize-url${buildQuery({ account_id: accountId ?? undefined })}`,
  );
}

export function getProviderCatalog(): Promise<MailProviderCatalog> {
  return request("/mail/providers");
}

export function getMailSettings(): Promise<MailSettings> {
  return request("/mail/settings");
}

export function updateMailSettings(payload: MailSettingsUpdate): Promise<MailSettings> {
  return request("/mail/settings", { method: "PUT", body: JSON.stringify(payload) });
}

export function getAssistantScope(): Promise<MailAssistantScope> {
  return request("/mail/assistant-scope");
}

export function updateAssistantScope(payload: MailAssistantScope): Promise<MailAssistantScope> {
  return request("/mail/assistant-scope", { method: "PUT", body: JSON.stringify(payload) });
}

export function startSync(payload: {
  account_ids?: number[] | null;
  full?: boolean;
}): Promise<{ run_ids: number[]; started_at: string }> {
  return request("/mail/sync", { method: "POST", body: JSON.stringify(payload) });
}

export function getSyncStatus(): Promise<MailSyncStatus> {
  return request("/mail/sync/status");
}

export function getSyncRun(id: number): Promise<MailSyncRun> {
  return request(`/mail/sync/runs/${id}`);
}

export function listFolders(accountId: number | null = null): Promise<MailFolder[]> {
  return request(`/mail/folders${buildQuery({ account_id: accountId ?? undefined })}`);
}

export function listMessages(params: MailMessageQuery): Promise<MailMessageList> {
  return request(
    `/mail/messages${buildQuery({
      view: params.view,
      account_id: params.accountId ?? undefined,
      keyword: params.keyword,
      has_attachment: params.hasAttachment ? true : undefined,
      exclude_sent: params.excludeSent ? true : undefined,
      needs_reply_only: params.needsReplyOnly ? true : undefined,
      sort: params.sort && params.sort !== "newest" ? params.sort : undefined,
      cursor: params.cursor,
      limit: params.limit,
    })}`,
  );
}

export function getMessage(id: number): Promise<MailMessageDetail> {
  return request(`/mail/messages/${id}`);
}

export function getThread(id: number): Promise<MailThreadMessages> {
  return request(`/mail/threads/${id}`);
}

export function updateFlags(
  id: number,
  flags: { is_read?: boolean; is_starred?: boolean },
): Promise<MailFlags> {
  return request(`/mail/messages/${id}/flags`, {
    method: "POST",
    body: JSON.stringify(flags),
  });
}

/** 把误判进垃圾邮件夹的邮件移回收件箱（写回远端；成功返回 204）。 */
export function markMailNotSpam(id: number): Promise<void> {
  return request(`/mail/messages/${id}/not-spam`, { method: "POST" });
}

export function updateJobView(id: number, payload: MailJobViewIn): Promise<MailJobViewResult> {
  return request(`/mail/messages/${id}/job-view`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function confirmRecognition(
  id: number,
  payload: MailRecognitionConfirmIn,
): Promise<MailRecognitionConfirmOut> {
  return request(`/mail/messages/${id}/recognition/confirm`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function getReplyDraft(id: number): Promise<MailReplyDraft> {
  return request(`/mail/messages/${id}/reply-draft`);
}

export function saveDraft(payload: MailDraftSaveIn): Promise<MailDraft> {
  return request("/mail/drafts", { method: "POST", body: JSON.stringify(payload) });
}

export function updateDraft(id: number, payload: MailDraftSaveIn): Promise<MailDraft> {
  return request(`/mail/drafts/${id}`, { method: "PUT", body: JSON.stringify(payload) });
}

export function deleteDraft(id: number): Promise<void> {
  return request(`/mail/drafts/${id}`, { method: "DELETE" });
}

export function listDrafts(accountId: number | null = null): Promise<MailDraft[]> {
  return request(`/mail/drafts${buildQuery({ account_id: accountId ?? undefined })}`);
}

export function sendMail(payload: MailSendIn): Promise<MailSendOut> {
  return request("/mail/send", { method: "POST", body: JSON.stringify(payload) });
}

export function getAttachmentSources(): Promise<MailAttachmentSources> {
  return request("/mail/attachment-sources");
}

/** Device file upload (multipart). Progress is reported by the shared XHR helper. */
export function uploadAttachment(
  file: File,
  onProgress?: (percent: number) => void,
): Promise<MailDeviceUpload> {
  const form = new FormData();
  form.append("file", file);
  return uploadWithProgress<MailDeviceUpload>("/mail/attachments/upload", form, {
    budget: "upload",
    onProgress,
  });
}

export async function downloadAttachment(id: number): Promise<void> {
  const response = await requestRaw(`/mail/attachments/${id}/download`, { budget: "export" });
  const blob = await response.blob();
  const filename =
    getFilenameFromDisposition(response.headers.get("content-disposition")) ?? "attachment";
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

/** Read the attachment bytes as text (used for calendar invites; keeps the request budget). */
export async function fetchAttachmentText(id: number): Promise<string> {
  const response = await requestRaw(`/mail/attachments/${id}/preview`, { budget: "export" });
  return response.text();
}

/** Read the attachment bytes as a Blob (used to render inline `cid:` images in the body). */
export async function fetchAttachmentBlob(id: number): Promise<Blob> {
  const response = await requestRaw(`/mail/attachments/${id}/preview`, { budget: "export" });
  return response.blob();
}

/** Attachment id -> a download URL the browser can open directly (preview/new tab). */
export function attachmentUrl(id: number): string {
  return `/api/mail/attachments/${id}/preview`;
}

export function getAiStatus(): Promise<MailAiStatus> {
  return request("/mail/ai/status");
}

export function generateAiDraft(payload: MailAiDraftIn): Promise<MailAiDraftOut> {
  return request("/mail/ai/draft", { method: "POST", body: JSON.stringify(payload) });
}

export function getAiPreferences(): Promise<MailAiPreferences> {
  return request("/mail/ai/preferences");
}

export function updateAiPreferences(
  payload: MailAiPreferences & { clear?: boolean },
): Promise<MailAiPreferences> {
  return request("/mail/ai/preferences", { method: "PUT", body: JSON.stringify(payload) });
}
