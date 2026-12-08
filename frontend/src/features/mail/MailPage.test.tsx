// SPDX-License-Identifier: Apache-2.0
import { App as AntdApp } from "antd";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import type { MailMessageList } from "./types";
import MailPage from "./MailPage";
import {
  makeAccount,
  makeAiStatus,
  makeDetail,
  makeList,
  makeMessage,
  makeSettings,
  makeSyncStatus,
} from "../../test/mailFixtures";

const api = vi.hoisted(() => ({
  listAccounts: vi.fn(),
  createAccount: vi.fn(),
  updateAccount: vi.fn(),
  deleteAccount: vi.fn(),
  testAccount: vi.fn(),
  reauthAccount: vi.fn(),
  getOAuthAuthorizeUrl: vi.fn(),
  getProviderCatalog: vi.fn(),
  getMailSettings: vi.fn(),
  updateMailSettings: vi.fn(),
  getAssistantScope: vi.fn(),
  updateAssistantScope: vi.fn(),
  startSync: vi.fn(),
  getSyncStatus: vi.fn(),
  getSyncRun: vi.fn(),
  listFolders: vi.fn(),
  listMessages: vi.fn(),
  getMessage: vi.fn(),
  getThread: vi.fn(),
  updateFlags: vi.fn(),
  updateJobView: vi.fn(),
  confirmRecognition: vi.fn(),
  getReplyDraft: vi.fn(),
  saveDraft: vi.fn(),
  updateDraft: vi.fn(),
  listDrafts: vi.fn(),
  sendMail: vi.fn(),
  getAttachmentSources: vi.fn(),
  uploadAttachment: vi.fn(),
  downloadAttachment: vi.fn(),
  attachmentUrl: vi.fn(),
  getAiStatus: vi.fn(),
  generateAiDraft: vi.fn(),
  getAiPreferences: vi.fn(),
  updateAiPreferences: vi.fn(),
}));

vi.mock("./api", () => api);
vi.mock("../../api/jobs", () => ({ listJobs: vi.fn().mockResolvedValue({ items: [], total: 0 }) }));

function resetApi() {
  for (const mock of Object.values(api)) mock.mockReset();
  api.listAccounts.mockResolvedValue({ items: [makeAccount()], total: 1 });
  api.getMailSettings.mockResolvedValue(makeSettings());
  api.getAiStatus.mockResolvedValue(makeAiStatus({ configured: false }));
  api.getSyncStatus.mockResolvedValue(makeSyncStatus());
  api.listMessages.mockImplementation((params: { view: string }) =>
    Promise.resolve({ ...makeList(), view: params.view }),
  );
  api.getMessage.mockResolvedValue(makeDetail());
  api.listDrafts.mockResolvedValue([]);
  api.updateFlags.mockResolvedValue({ message_id: 11, is_read: true, is_starred: true });
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/mail"]}>
      <AntdApp>
        <MailPage />
      </AntdApp>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  resetApi();
});
afterEach(() => {
  window.sessionStorage.clear();
  vi.restoreAllMocks();
});

describe("MailPage folder and account switching", () => {
  it("loads accounts and the unified list", async () => {
    renderPage();
    expect(await screen.findByText("Interview invitation")).toBeInTheDocument();
    expect(api.listMessages).toHaveBeenCalledWith(
      expect.objectContaining({ view: "all", accountId: null }),
    );
  });

  it("switches the folder view without losing the account filter", async () => {
    renderPage();
    await screen.findByText("Interview invitation");
    fireEvent.click(
      screen.getByRole("tab", { name: (name: string) => name.includes(t("mail.folder.job")) }),
    );
    await waitFor(() =>
      expect(api.listMessages).toHaveBeenLastCalledWith(expect.objectContaining({ view: "job" })),
    );
  });

  it("keeps search text and folder when another account is selected", async () => {
    renderPage();
    await screen.findByText("Interview invitation");
    fireEvent.change(screen.getByPlaceholderText(t("mail.toolbar.searchPlaceholder")), {
      target: { value: "abc" },
    });
    fireEvent.click(
      screen.getByRole("tab", { name: (name: string) => name.includes(t("mail.folder.job")) }),
    );
    await waitFor(() =>
      expect(api.listMessages).toHaveBeenCalledWith(
        expect.objectContaining({ view: "job", keyword: "abc" }),
      ),
    );
    const accountName = t("mail.toolbar.accountAll", { count: 1 });
    fireEvent.click(
      screen.getByRole("button", {
        name: t("mail.toolbar.accountsAria", { account: accountName }),
      }),
    );
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByText("QQ mailbox"));
    await waitFor(() =>
      expect(api.listMessages).toHaveBeenCalledWith(
        expect.objectContaining({ view: "job", keyword: "abc", accountId: 1 }),
      ),
    );
  });
});

describe("MailPage hide-sent filter", () => {
  it("passes the caption toggle through to the list request", async () => {
    renderPage();
    await screen.findByText("Interview invitation");
    const toggle = screen.getByRole("button", { name: t("mail.list.hideSent") });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(toggle);
    await waitFor(() =>
      expect(api.listMessages).toHaveBeenLastCalledWith(
        expect.objectContaining({ view: "all", excludeSent: true }),
      ),
    );
  });

  it("clears the toggle from the empty-state filter reset", async () => {
    api.listMessages.mockImplementation((params: { view: MailMessageList["view"] }) =>
      Promise.resolve({ items: [], total: 0, next_cursor: null, view: params.view }),
    );
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: t("mail.list.hideSent") }));
    fireEvent.click(await screen.findByRole("button", { name: t("mail.empty.messages.reset") }));
    await waitFor(() =>
      expect(api.listMessages).toHaveBeenLastCalledWith(
        expect.objectContaining({ excludeSent: false }),
      ),
    );
  });
});

describe("MailPage responsive behaviour", () => {
  it("switches to a single column and back on phones", async () => {
    const original = window.matchMedia;
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: query.includes("max-width: 767px"),
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
    try {
      const { container } = renderPage();
      await screen.findByText("Interview invitation");
      fireEvent.click(
        screen.getByRole("button", {
          name: t("mail.list.openAria", { subject: "Interview invitation" }),
        }),
      );
      await waitFor(() =>
        expect(container.querySelector(".rf-mail-workspace.is-detail")).not.toBeNull(),
      );
      const back = screen.getByText(t("mail.reader.back")).closest("button");
      if (!back) throw new Error("back button missing");
      fireEvent.click(back);
      await waitFor(() =>
        expect(container.querySelector(".rf-mail-workspace.is-detail")).toBeNull(),
      );
    } finally {
      Object.defineProperty(window, "matchMedia", {
        configurable: true,
        writable: true,
        value: original,
      });
    }
  });
});

describe("MailPage unread handling", () => {
  it("does not auto-mark a message read again after a manual mark-unread", async () => {
    let readWrites = 0;
    api.updateFlags.mockImplementation((id: number, flags: { is_read?: boolean }) => {
      if (flags.is_read === true) readWrites += 1;
      return Promise.resolve({
        message_id: id,
        is_read: flags.is_read ?? true,
        is_starred: true,
      });
    });
    renderPage();
    await screen.findByText("Interview invitation");
    await waitFor(() => expect(readWrites).toBe(1));
    const markUnread = screen.getByText(t("mail.reader.markUnread")).closest("button");
    if (!markUnread) throw new Error("mark unread button missing");
    fireEvent.click(markUnread);
    await waitFor(() => expect(api.updateFlags).toHaveBeenCalledWith(11, { is_read: false }));
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(readWrites).toBe(1);
  });
});

describe("MailPage sync refresh", () => {
  it("refreshes the list automatically after a fast manual sync", async () => {
    let listCalls = 0;
    api.listMessages.mockImplementation(
      (params: { view: MailMessageList["view"]; limit?: number }) => {
        if (params.limit === 1) {
          return Promise.resolve({ items: [], total: 0, next_cursor: null, view: params.view });
        }
        listCalls += 1;
        const items =
          listCalls === 1
            ? [makeMessage({ id: 11, subject: "Before sync" })]
            : [makeMessage({ id: 12, subject: "After sync" })];
        return Promise.resolve({
          items,
          total: items.length,
          next_cursor: null,
          view: params.view,
        });
      },
    );
    api.startSync.mockResolvedValue({ run_ids: [77], started_at: "2026-12-07T02:00:00" });
    api.getSyncRun.mockResolvedValue({
      id: 77,
      account_id: 1,
      trigger: "manual",
      mode: "incremental",
      status: "succeeded",
      trusted: true,
      started_at: "2026-12-07T02:00:00",
      finished_at: "2026-12-07T02:00:00",
      fetched_count: 1,
      updated_count: 1,
      deleted_count: 0,
      folder_results: [],
      error: "",
    });
    renderPage();
    await screen.findByText("Before sync");
    const syncButton = screen.getAllByText(t("mail.toolbar.sync"))[0].closest("button");
    if (!syncButton) throw new Error("sync button missing");
    fireEvent.click(syncButton);
    expect(await screen.findByText("After sync")).toBeInTheDocument();
    expect(api.getSyncRun).toHaveBeenCalledWith(77);
  });
});

describe("MailPage sync exceptions", () => {
  it("keeps local mail and explains a failed sync", async () => {
    api.getSyncStatus.mockResolvedValue(
      makeSyncStatus({
        last_run: {
          id: 9,
          account_id: 1,
          trigger: "manual",
          mode: "incremental",
          status: "failed",
          trusted: false,
          started_at: "2026-12-07T02:00:00",
          finished_at: "2026-12-07T02:00:05",
          fetched_count: 0,
          updated_count: 0,
          deleted_count: 0,
          folder_results: [],
          error: "timeout",
        },
      }),
    );
    renderPage();
    expect(
      await screen.findByText(t("mail.sync.failed", { reason: "timeout" })),
    ).toBeInTheDocument();
    expect(screen.getByText(t("mail.sync.kept"))).toBeInTheDocument();
  });

  it("shows the bind-first-empty state when no mailbox exists", async () => {
    api.listAccounts.mockResolvedValue({ items: [], total: 0 });
    api.listMessages.mockResolvedValue({ ...makeList([]), total: 0 });
    renderPage();
    expect(await screen.findByText(t("mail.empty.accounts.title"))).toBeInTheDocument();
  });
});
