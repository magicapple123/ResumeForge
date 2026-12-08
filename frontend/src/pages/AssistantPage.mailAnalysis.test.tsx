// SPDX-License-Identifier: Apache-2.0
/**
 * Mail "analyze this email" deep link on the assistant page.
 *
 * Contract under test (mail page's "hand to TouTou" button):
 *   /assistant?new=1&mail_message_id=<id>&ask=<request>&autosend=1
 *
 * - the message is attached as a removable composer chip and its summary is
 *   appended to the outgoing question (the model must actually receive it);
 * - autosend submits exactly once and strips the flag so refresh/back cannot
 *   send a second question;
 * - without mail permission the page shows the guide card, keeps the prefilled
 *   question and never sends;
 * - a failed mail read only shows a light warning and does not block the chat.
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AssistantPage from "./AssistantPage";
import { t } from "../i18n";
import { resetAssistantStreamForTests } from "../features/assistant/hooks/assistantStreamStore";
import { CONVERSATIONS, conversationDetail, renderPage } from "../test/assistantPageHarness";

const mailMocks = vi.hoisted(() => ({
  fetchMailAnalysisMessage: vi.fn(),
  fetchMailAnalysisPermission: vi.fn(),
  enableAssistantMailDataScope: vi.fn(),
  enableMailAssistantScope: vi.fn(),
}));

const apiMocks = vi.hoisted(() => ({
  createAssistantConversation: vi.fn(),
  deleteAssistantConversation: vi.fn(),
  deleteAssistantMessage: vi.fn(),
  deleteAssistantMessages: vi.fn(),
  getAssistantConversation: vi.fn(),
  listAssistantConversations: vi.fn(),
  renameAssistantConversation: vi.fn(),
  updateAssistantConversation: vi.fn(),
  sendAssistantMessage: vi.fn(),
  listJobs: vi.fn(),
  listResumes: vi.fn(),
}));
const skillApiMocks = vi.hoisted(() => ({ listSkills: vi.fn() }));
const conversationSkillApiMocks = vi.hoisted(() => ({
  getConversationSkills: vi.fn(),
  setConversationSkills: vi.fn(),
}));
const agentTaskApiMocks = vi.hoisted(() => ({ listAgentTasks: vi.fn() }));

vi.mock("../api/assistant", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api/assistant")>()),
  createAssistantConversation: apiMocks.createAssistantConversation,
  deleteAssistantConversation: apiMocks.deleteAssistantConversation,
  deleteAssistantMessage: apiMocks.deleteAssistantMessage,
  deleteAssistantMessages: apiMocks.deleteAssistantMessages,
  getAssistantConversation: apiMocks.getAssistantConversation,
  listAssistantConversations: apiMocks.listAssistantConversations,
  renameAssistantConversation: apiMocks.renameAssistantConversation,
  updateAssistantConversation: apiMocks.updateAssistantConversation,
  sendAssistantMessage: apiMocks.sendAssistantMessage,
}));
vi.mock("../api/jobs", () => ({ listJobs: apiMocks.listJobs }));
vi.mock("../api/resumes", () => ({ listResumes: apiMocks.listResumes }));
vi.mock("../api/skill", () => ({ listSkills: skillApiMocks.listSkills }));
vi.mock("../api/conversationSkills", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api/conversationSkills")>()),
  getConversationSkills: conversationSkillApiMocks.getConversationSkills,
  setConversationSkills: conversationSkillApiMocks.setConversationSkills,
}));
vi.mock("../api/agentTasks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api/agentTasks")>()),
  listAgentTasks: agentTaskApiMocks.listAgentTasks,
}));
vi.mock("../features/assistant/mailAnalysisApi", () => mailMocks);

const MAIL = {
  id: 7,
  subject: "Interview invitation",
  from_name: "HR",
  from_address: "hr@acme.com",
  received_at: "2026-03-01T09:00:00",
  body_text: "Please confirm the interview on March 5.",
};
const ASK = "Analyze this interview email";
const CHIP = () => t("assistantComposer.mailContext.chip", { subject: MAIL.subject });
const ALLOWED = { dataScopeEnabled: true, mailScopeEnabled: true };
const DENIED = { dataScopeEnabled: false, mailScopeEnabled: false };

function LocationProbe() {
  const location = useLocation();
  return <span data-testid="location">{location.pathname + location.search}</span>;
}

function renderWithProbe(entry: string) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <AntdApp>
        <AssistantPage />
        <LocationProbe />
      </AntdApp>
    </MemoryRouter>,
  );
}

function locationText(): string {
  return screen.getByTestId("location").textContent ?? "";
}

function composer() {
  return screen.findByPlaceholderText(t("assistantComposer.placeholder.content"));
}

function sentContent(): string {
  return String(apiMocks.sendAssistantMessage.mock.calls[0]?.[1]?.content ?? "");
}

beforeEach(() => {
  resetAssistantStreamForTests();
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: vi.fn(),
  });
  apiMocks.listAssistantConversations.mockReset().mockResolvedValue(CONVERSATIONS);
  apiMocks.getAssistantConversation
    .mockReset()
    .mockImplementation((id: number) => Promise.resolve(conversationDetail(id)));
  apiMocks.createAssistantConversation
    .mockReset()
    .mockResolvedValue({ ...CONVERSATIONS[0], id: 99 });
  apiMocks.deleteAssistantConversation.mockReset().mockResolvedValue(undefined);
  apiMocks.deleteAssistantMessage.mockReset().mockResolvedValue(undefined);
  apiMocks.deleteAssistantMessages.mockReset().mockResolvedValue({ deleted: 0 });
  apiMocks.sendAssistantMessage.mockReset().mockResolvedValue(undefined);
  apiMocks.listJobs.mockReset().mockResolvedValue({ items: [], total: 0 });
  apiMocks.listResumes.mockReset().mockResolvedValue({ items: [], total: 0 });
  skillApiMocks.listSkills.mockReset().mockResolvedValue([]);
  conversationSkillApiMocks.getConversationSkills.mockReset().mockResolvedValue({
    skill_ids: [],
    skills: [],
    budget: { used_chars: 0, loaded_chars: 0, limit_chars: 12_000, truncated_skill_ids: [] },
  });
  conversationSkillApiMocks.setConversationSkills.mockReset();
  agentTaskApiMocks.listAgentTasks.mockReset().mockResolvedValue([]);
  mailMocks.fetchMailAnalysisMessage.mockReset().mockResolvedValue(MAIL);
  mailMocks.fetchMailAnalysisPermission.mockReset().mockResolvedValue(ALLOWED);
  mailMocks.enableAssistantMailDataScope.mockReset().mockResolvedValue(undefined);
  mailMocks.enableMailAssistantScope.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  window.localStorage.clear();
});

describe("邮件上下文附着", () => {
  it("shows a removable mail chip and sends the mail summary with the question", async () => {
    renderPage(`/assistant?new=1&mail_message_id=7&ask=${encodeURIComponent(ASK)}`);

    expect(await screen.findByText(CHIP())).toBeInTheDocument();
    expect(await composer()).toHaveValue(ASK);

    fireEvent.click(screen.getByRole("button", { name: t("assistantComposer.aria.send") }));

    await waitFor(() => expect(apiMocks.sendAssistantMessage).toHaveBeenCalledTimes(1));
    const content = sentContent();
    expect(content).toContain(ASK);
    expect(content).toContain(t("assistantComposer.mailContext.header"));
    expect(content).toContain(MAIL.subject);
    expect(content).toContain(MAIL.from_address);
    expect(content).toContain("Please confirm the interview on March 5.");
    // One round only: the chip is gone after the send.
    await waitFor(() => expect(screen.queryByText(CHIP())).not.toBeInTheDocument());
  });

  it("removes the chip without sending and then sends the plain question", async () => {
    renderPage(`/assistant?new=1&mail_message_id=7&ask=${encodeURIComponent(ASK)}`);

    await screen.findByText(CHIP());
    fireEvent.click(
      screen.getByRole("button", { name: t("assistantComposer.mailContext.removeAria") }),
    );
    await waitFor(() => expect(screen.queryByText(CHIP())).not.toBeInTheDocument());
    expect(apiMocks.sendAssistantMessage).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: t("assistantComposer.aria.send") }));
    await waitFor(() => expect(apiMocks.sendAssistantMessage).toHaveBeenCalledTimes(1));
    expect(sentContent()).not.toContain(t("assistantComposer.mailContext.header"));
  });
});

describe("autosend 一次性提交", () => {
  it("submits once and strips the flag from the URL", async () => {
    renderWithProbe(`/assistant?new=1&mail_message_id=7&ask=${encodeURIComponent(ASK)}&autosend=1`);

    await waitFor(() => expect(apiMocks.sendAssistantMessage).toHaveBeenCalledTimes(1));
    expect(sentContent()).toContain(ASK);
    await waitFor(() => expect(locationText()).not.toContain("autosend"));
    // Give the stream lifecycle a moment: no second submit may follow.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(apiMocks.sendAssistantMessage).toHaveBeenCalledTimes(1);
    expect(locationText()).toContain("mail_message_id=7");
  });

  it("does not submit when the prefilled question is empty", async () => {
    renderWithProbe("/assistant?new=1&mail_message_id=7&autosend=1");

    await waitFor(() => expect(mailMocks.fetchMailAnalysisPermission).toHaveBeenCalled());
    await waitFor(() => expect(mailMocks.fetchMailAnalysisMessage).toHaveBeenCalledWith(7));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(apiMocks.sendAssistantMessage).not.toHaveBeenCalled();
  });
});

describe("权限引导", () => {
  it("shows the guide card, keeps the question and never sends when mail is off", async () => {
    mailMocks.fetchMailAnalysisPermission.mockResolvedValue(DENIED);
    renderWithProbe(`/assistant?new=1&mail_message_id=7&ask=${encodeURIComponent(ASK)}&autosend=1`);

    expect(
      await screen.findByText(t("assistantComposer.mailContext.permissionTitle")),
    ).toBeInTheDocument();
    expect(screen.getByText(t("assistantComposer.mailContext.permissionBody"))).toBeInTheDocument();
    await waitFor(() => expect(locationText()).not.toContain("autosend"));
    expect(apiMocks.sendAssistantMessage).not.toHaveBeenCalled();
    expect(await composer()).toHaveValue(ASK);
    expect(mailMocks.enableAssistantMailDataScope).not.toHaveBeenCalled();
    expect(mailMocks.enableMailAssistantScope).not.toHaveBeenCalled();
  });

  it("enables both switches and retries the preserved question exactly once", async () => {
    mailMocks.fetchMailAnalysisPermission.mockResolvedValue(DENIED);
    renderWithProbe(`/assistant?new=1&mail_message_id=7&ask=${encodeURIComponent(ASK)}&autosend=1`);

    await screen.findByText(t("assistantComposer.mailContext.permissionTitle"));
    fireEvent.click(
      screen.getByRole("button", { name: t("assistantComposer.mailContext.permissionAction") }),
    );

    await waitFor(() => expect(mailMocks.enableAssistantMailDataScope).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mailMocks.enableMailAssistantScope).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(apiMocks.sendAssistantMessage).toHaveBeenCalledTimes(1));
    const content = sentContent();
    expect(content).toContain(ASK);
    expect(content).toContain(t("assistantComposer.mailContext.header"));
    expect(content).toContain(MAIL.subject);
    // Success hides the card; the retry does not repeat on a second click/renders.
    await waitFor(() =>
      expect(
        screen.queryByText(t("assistantComposer.mailContext.permissionTitle")),
      ).not.toBeInTheDocument(),
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(apiMocks.sendAssistantMessage).toHaveBeenCalledTimes(1);
  });

  it("surfaces a readable enable failure and sends nothing", async () => {
    mailMocks.fetchMailAnalysisPermission.mockResolvedValue({
      dataScopeEnabled: false,
      mailScopeEnabled: true,
    });
    mailMocks.enableAssistantMailDataScope.mockRejectedValue(
      new Error("scope rejected by backend"),
    );
    renderWithProbe(`/assistant?new=1&mail_message_id=7&ask=${encodeURIComponent(ASK)}`);

    await screen.findByText(t("assistantComposer.mailContext.permissionTitle"));
    fireEvent.click(
      screen.getByRole("button", { name: t("assistantComposer.mailContext.permissionAction") }),
    );

    expect(
      await screen.findByText(
        t("assistantComposer.mailContext.enableFailed", { message: "scope rejected by backend" }),
      ),
    ).toBeInTheDocument();
    expect(apiMocks.sendAssistantMessage).not.toHaveBeenCalled();
    // Only the missing gate is attempted; the already-enabled one is never touched.
    expect(mailMocks.enableMailAssistantScope).not.toHaveBeenCalled();
    expect(
      screen.getByText(t("assistantComposer.mailContext.permissionTitle")),
    ).toBeInTheDocument();
  });

  it("only calls the missing switch when just one gate is off", async () => {
    mailMocks.fetchMailAnalysisPermission.mockResolvedValue({
      dataScopeEnabled: true,
      mailScopeEnabled: false,
    });
    renderWithProbe(`/assistant?new=1&mail_message_id=7&ask=${encodeURIComponent(ASK)}`);

    await screen.findByText(t("assistantComposer.mailContext.permissionTitle"));
    fireEvent.click(
      screen.getByRole("button", { name: t("assistantComposer.mailContext.permissionAction") }),
    );

    await waitFor(() => expect(mailMocks.enableMailAssistantScope).toHaveBeenCalledTimes(1));
    expect(mailMocks.enableAssistantMailDataScope).not.toHaveBeenCalled();
    await waitFor(() => expect(apiMocks.sendAssistantMessage).toHaveBeenCalledTimes(1));
    expect(sentContent()).toContain(t("assistantComposer.mailContext.header"));
  });
});

describe("邮件读取失败", () => {
  it("shows a light warning and still answers the plain question", async () => {
    mailMocks.fetchMailAnalysisMessage.mockRejectedValue(new Error("boom"));
    renderWithProbe(`/assistant?new=1&mail_message_id=7&ask=${encodeURIComponent(ASK)}&autosend=1`);

    expect(
      await screen.findByText(t("assistantComposer.mailContext.loadFailed")),
    ).toBeInTheDocument();
    await waitFor(() => expect(apiMocks.sendAssistantMessage).toHaveBeenCalledTimes(1));
    expect(sentContent()).toBe(ASK);
    expect(
      screen.queryByText(t("assistantComposer.mailContext.permissionTitle")),
    ).not.toBeInTheDocument();
  });
});
