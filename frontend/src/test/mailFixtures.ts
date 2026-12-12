// SPDX-License-Identifier: Apache-2.0
/** Shared fixtures for the mail-center tests (English data only). */
import type {
  MailAccount,
  MailAiStatus,
  MailAttachmentSources,
  MailDraft,
  MailFolder,
  MailMessageDetail,
  MailMessageListItem,
  MailMessageList,
  MailSettings,
  MailSyncStatus,
} from "../features/mail/types";

export function makeFolder(overrides: Partial<MailFolder> = {}): MailFolder {
  return {
    id: 1,
    account_id: 1,
    remote_name: "INBOX",
    display_name: "Inbox",
    role: "inbox",
    uidvalidity: 1,
    last_uid: 10,
    message_count: 2,
    unread_count: 1,
    last_sync_at: "2026-12-07T02:00:00",
    last_error: "",
    ...overrides,
  };
}

export function makeAccount(overrides: Partial<MailAccount> = {}): MailAccount {
  return {
    id: 1,
    provider: "qq",
    email_address: "jobseeker@qq.example.com",
    display_name: "",
    label: "QQ mailbox",
    auth_type: "password",
    status: "active",
    status_reason: "",
    settings: {},
    capabilities: {},
    sync_options: {},
    storage: "dpapi",
    has_secret: true,
    last_sync_at: "2026-12-07T02:00:00",
    last_sync_error: "",
    unread_count: 1,
    message_count: 2,
    created_at: "2026-12-01T00:00:00",
    folders: [makeFolder()],
    ...overrides,
  };
}

export function makeMessage(overrides: Partial<MailMessageListItem> = {}): MailMessageListItem {
  return {
    id: 11,
    thread_id: 5,
    account: {
      id: 1,
      provider: "qq",
      email_address: "jobseeker@qq.example.com",
      display_name: "",
      label: "QQ mailbox",
    },
    folder_role: "inbox",
    subject: "Interview invitation",
    snippet: "Please join the interview",
    from_name: "Recruiter",
    from_address: "campus@example.com",
    received_at: "2026-12-07T02:32:00",
    is_read: false,
    is_starred: true,
    is_sent: false,
    is_draft: false,
    has_attachment: false,
    job_related: true,
    needs_reply: true,
    category: "interview",
    remote_deleted: false,
    ...overrides,
  };
}

export function makeList(items: MailMessageListItem[] = [makeMessage()]): MailMessageList {
  return { items, total: items.length, next_cursor: null, view: "all" };
}

export function makeDetail(overrides: Partial<MailMessageDetail> = {}): MailMessageDetail {
  return {
    ...makeMessage(),
    to: [{ name: "Me", address: "jobseeker@qq.example.com" }],
    cc: [],
    bcc: [],
    reply_to: [],
    sent_at: "2026-12-07T02:32:00",
    body_text: "Please join the interview on Friday.",
    body_html: "<p>Please join the interview on Friday.</p>",
    attachments: [],
    recognition: {
      category: "interview",
      source: "strong",
      reasons: [{ code: "linked_job", label: "Linked job", evidence: "Application receipt" }],
      evidence: "Interview invitation",
      suggested_status: "interview",
      suggested_status_label: "Interview",
      track_id: 3,
      ai_used: false,
      manual_override: false,
      confirmed_at: null,
    },
    thread: {
      id: 5,
      subject: "Interview invitation",
      message_count: 2,
      unread_count: 1,
      last_message_at: "2026-12-07T02:32:00",
      needs_reply: true,
      starred: true,
      category: "interview",
      job_related: true,
    },
    context: {
      job: { id: 7, title: "Frontend intern", company: "Example Tech" },
      track: {
        id: 3,
        company: "Example Tech",
        title: "Frontend intern",
        status: "screening",
        status_label: "Screening",
        stage_note: "",
        updated_at: "2026-12-01T00:00:00",
        source_mail_deleted: false,
      },
      resume: null,
      delivery: null,
      reminders: [],
      timeline: [
        {
          at: "2026-12-01T00:00:00",
          kind: "received",
          title: "Application receipt",
          detail: "",
        },
      ],
      source_mail_deleted: false,
    },
    can_reply_all: false,
    reply_to_recipients: ["campus@example.com"],
    cc_recipients: [],
    origin: "remote",
    ...overrides,
  };
}

export function makeSyncStatus(overrides: Partial<MailSyncStatus> = {}): MailSyncStatus {
  return {
    running: false,
    run_ids: [],
    last_run: null,
    interval_minutes: 5,
    auto_sync_enabled: true,
    last_sync_at: "2026-12-07T02:00:00",
    auto_sync_paused: false,
    paused_accounts: [],
    ...overrides,
  };
}

export function makeSettings(overrides: Partial<MailSettings> = {}): MailSettings {
  return {
    sync_interval_minutes: 5,
    auto_sync_enabled: true,
    first_sync_days: 90,
    ai_classify_enabled: false,
    ai_configured: false,
    draft_preferences: { tone: "", length: "", language: "", instruction: "" },
    updated_at: null,
    ...overrides,
  };
}

export function makeAiStatus(overrides: Partial<MailAiStatus> = {}): MailAiStatus {
  return {
    configured: true,
    model: "deepseek-flash",
    key_source: "env:DEEPSEEK_API_KEY",
    reason: "",
    classify_enabled: false,
    ...overrides,
  };
}

export function makeAttachmentSources(): MailAttachmentSources {
  return {
    internal_resumes: [
      { resume_id: 21, title: "Frontend resume", updated_at: null, version_count: 2 },
    ],
    external_resumes: [
      {
        external_resume_id: 31,
        name: "portfolio.pdf",
        mime: "application/pdf",
        size_bytes: 2048,
        updated_at: null,
      },
    ],
    device_files: [
      {
        user_file_id: 41,
        filename: "notes.txt",
        mime: "text/plain",
        size_bytes: 512,
        created_at: null,
      },
    ],
  };
}

export function makeLocalDraft(overrides: Partial<MailDraft> = {}): MailDraft {
  return {
    id: 61,
    account_id: 1,
    kind: "compose",
    status: "local",
    thread_id: null,
    in_reply_to_message_id: null,
    payload: { to: ["campus@example.com"], subject: "Draft subject", body_text: "Draft body" },
    ai_context: {},
    error: "",
    created_at: "2026-12-01T00:00:00",
    updated_at: "2026-12-01T00:00:00",
    ...overrides,
  };
}

export const makeDraft = makeLocalDraft;
