// SPDX-License-Identifier: Apache-2.0
import { App as AntdApp } from "antd";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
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
  markMailNotSpam: vi.fn(),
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
vi.mock("../../api/jobs", () => ({
  listJobs: vi.fn().mockResolvedValue({ items: [], total: 0 }),
}));

const taskMocks = vi.hoisted(() => ({
  startAiTask: vi.fn(),
  attachAiTaskUi: vi.fn(() => () => {}),
}));

vi.mock("../../utils/aiTaskEntry", () => taskMocks);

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

function renderPage(initialEntry = "/mail") {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <AntdApp>
        <MailPage />
      </AntdApp>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  resetApi();
  taskMocks.startAiTask.mockReset();
  taskMocks.startAiTask.mockResolvedValue({ id: 3, key: "mail_ai_classify#3" });
  taskMocks.attachAiTaskUi.mockClear();
});
afterEach(() => {
  window.sessionStorage.clear();
  vi.restoreAllMocks();
});

describe("MailPage not-spam move", () => {
  function seedSpam() {
    api.listMessages.mockImplementation((params: { view: string; limit?: number }) => {
      const items =
        params.limit === 1
          ? []
          : [makeMessage({ folder_role: "spam", id: 11, subject: "Spam invite" })];
      return Promise.resolve({
        items,
        total: items.length,
        next_cursor: null,
        view: params.view,
      });
    });
  }

  async function openSpamMenu() {
    renderPage();
    await screen.findByText("Spam invite");
    const row = screen
      .getByRole("button", { name: t("mail.list.openAria", { subject: "Spam invite" }) })
      .closest(".rf-mail-row-content") as HTMLElement;
    fireEvent.keyDown(row, { key: "F10", shiftKey: true });
    await screen.findByText(t("mail.rowMenu.notSpam"));
  }

  it("calls the not-spam endpoint and shows the success toast", async () => {
    seedSpam();
    api.markMailNotSpam.mockResolvedValue(undefined);
    await openSpamMenu();
    fireEvent.click(screen.getByText(t("mail.rowMenu.notSpam")));
    await waitFor(() => expect(api.markMailNotSpam).toHaveBeenCalledWith(11));
    expect(await screen.findByText(t("mail.toast.notSpamDone"))).toBeInTheDocument();
  });

  it("surfaces the server failure detail without dropping the row", async () => {
    seedSpam();
    api.markMailNotSpam.mockRejectedValue(new Error("Server rejected the move"));
    await openSpamMenu();
    fireEvent.click(screen.getByText(t("mail.rowMenu.notSpam")));
    expect(
      await screen.findByText(
        t("mail.toast.notSpamFailed", { message: "Server rejected the move" }),
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Spam invite")).toBeInTheDocument();
  });

  it("reloads the list, per-view counts and the open detail after a successful move", async () => {
    seedSpam();
    api.markMailNotSpam.mockResolvedValue(undefined);
    await openSpamMenu();
    const listCallsBefore = api.listMessages.mock.calls.length;
    const detailCallsBefore = api.getMessage.mock.calls.length;

    fireEvent.click(screen.getByText(t("mail.rowMenu.notSpam")));

    await waitFor(() => expect(api.markMailNotSpam).toHaveBeenCalledWith(11));
    await waitFor(() =>
      expect(api.getMessage.mock.calls.length).toBeGreaterThan(detailCallsBefore),
    );
    await waitFor(() =>
      expect(api.listMessages.mock.calls.length).toBeGreaterThan(listCallsBefore),
    );
    const countCalls = api.listMessages.mock.calls.filter(
      ([params]) => (params as { limit?: number } | undefined)?.limit === 1,
    );
    expect(countCalls.some(([params]) => (params as { view?: string })?.view === "spam")).toBe(
      true,
    );
  });
});
