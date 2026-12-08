// SPDX-License-Identifier: Apache-2.0
import { App as AntdApp } from "antd";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import MailComposeModal from "./MailComposeModal";
import {
  makeAccount,
  makeAiStatus,
  makeAttachmentSources,
  makeDraft,
} from "../../test/mailFixtures";

const api = vi.hoisted(() => ({
  getAiPreferences: vi.fn(),
  saveDraft: vi.fn(),
  updateDraft: vi.fn(),
  sendMail: vi.fn(),
  generateAiDraft: vi.fn(),
  getAttachmentSources: vi.fn(),
  uploadAttachment: vi.fn(),
}));
vi.mock("./api", () => api);

function renderCompose(configured = true) {
  api.getAiPreferences.mockResolvedValue({
    tone: "",
    length: "",
    language: "",
    instruction: "",
    updated_at: null,
  });
  api.saveDraft.mockResolvedValue(makeDraft());
  api.updateDraft.mockResolvedValue(makeDraft());
  api.getAttachmentSources.mockResolvedValue(makeAttachmentSources());
  api.generateAiDraft.mockResolvedValue({
    subject: "Re: Interview",
    body_text: "AI generated body",
    model: "deepseek-flash",
    outbound_preview: {
      target_service: "deepseek",
      body_preview: "AI generated body",
      body_chars: 17,
      persistence: "memory_only",
    },
    context_used: ["current message"],
    degraded: false,
    error: "",
    generated_at: null,
  });
  const account = makeAccount();
  const view = render(
    <AntdApp>
      <MailComposeModal
        seed={{
          kind: "compose",
          accountId: account.id,
          to: [],
          cc: [],
          bcc: [],
          subject: "",
          body: "",
          inReplyToMessageId: null,
          threadId: null,
          replyDraft: null,
          draftId: null,
        }}
        accounts={[account]}
        aiStatus={makeAiStatus({ configured })}
        onClose={vi.fn()}
        onSent={vi.fn()}
        onDraftChanged={vi.fn()}
      />
    </AntdApp>,
  );
  return { view, account };
}

function buttonByText(label: string): HTMLElement {
  const node = screen.getByText(label).closest("button");
  if (!node) throw new Error("button not found: " + label);
  return node;
}

async function addAttachment(sourceLabel: string, optionLabel: string) {
  fireEvent.click(
    screen.getAllByText(t("mail.compose.attachmentAdd"))[0].closest("button") as HTMLElement,
  );
  if (sourceLabel !== t("mail.compose.attachInternal")) {
    fireEvent.click(screen.getByText(sourceLabel));
  }
  await screen.findByRole("checkbox", { name: optionLabel });
  fireEvent.click(screen.getByRole("checkbox", { name: optionLabel }));
  fireEvent.click(screen.getByRole("button", { name: t("mail.compose.attachAddSelected") }));
  fireEvent.click(buttonByText(t("mail.compose.attachBack")));
}

describe("MailCompose attachments", () => {
  it("mixes internal, external and device attachments and removes one", async () => {
    renderCompose();
    await addAttachment(t("mail.compose.attachInternal"), "Frontend resume");
    await addAttachment(t("mail.compose.attachExternal"), "portfolio.pdf");
    await addAttachment(t("mail.compose.attachDevice"), "notes.txt");

    expect(await screen.findByText("Frontend resume.pdf")).toBeInTheDocument();
    expect(screen.getByText("portfolio.pdf")).toBeInTheDocument();
    expect(screen.getByText("notes.txt")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: t("mail.compose.attachmentRemove", { name: "Frontend resume.pdf" }),
      }),
    );
    await waitFor(() => expect(screen.queryByText("Frontend resume.pdf")).toBeNull());
    expect(screen.getByText("portfolio.pdf")).toBeInTheDocument();
    expect(screen.getByText("notes.txt")).toBeInTheDocument();
  });
});

describe("MailCompose send checks", () => {
  it("blocks sending without a recipient and says what to fix", async () => {
    renderCompose();
    fireEvent.click(screen.getByRole("button", { name: t("mail.compose.send") }));
    expect(await screen.findByText(t("mail.compose.noRecipient"))).toBeInTheDocument();
    expect(api.sendMail).not.toHaveBeenCalled();
  });

  it("keeps the body and attachments when sending fails", async () => {
    renderCompose();
    fireEvent.change(screen.getByLabelText(t("mail.compose.to")), {
      target: { value: "campus@example.com" },
    });
    fireEvent.change(screen.getByLabelText(t("mail.compose.body")), {
      target: { value: "Hello body" },
    });
    api.sendMail.mockRejectedValue(new Error("smtp down"));
    fireEvent.click(screen.getByRole("button", { name: t("mail.compose.send") }));
    fireEvent.click(
      await screen.findByRole("button", { name: t("mail.compose.sendConfirmSubmit") }),
    );
    expect(await screen.findByText(/smtp down/)).toBeInTheDocument();
    expect(screen.getByLabelText(t("mail.compose.body"))).toHaveValue("Hello body");
    expect(screen.getByLabelText(t("mail.compose.to"))).toHaveValue("campus@example.com");
  });
});

describe("MailCompose AI", () => {
  it("degrades when the model is not configured", async () => {
    renderCompose(false);
    expect(await screen.findByText(t("mail.compose.aiUnavailable"))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t("mail.compose.aiGenerate") })).toBeDisabled();
  });

  it("fills an editable draft and exposes the outbound preview", async () => {
    renderCompose(true);
    fireEvent.change(screen.getByLabelText(t("mail.compose.body")), {
      target: { value: "Manual start" },
    });
    fireEvent.click(screen.getByRole("button", { name: t("mail.compose.aiGenerate") }));
    await waitFor(() =>
      expect(screen.getByLabelText(t("mail.compose.body"))).toHaveValue("AI generated body"),
    );
    fireEvent.click(screen.getByRole("button", { name: t("mail.compose.aiPreview") }));
    expect(await screen.findByText(t("mail.outbound.memoryOnly"))).toBeInTheDocument();
    expect(screen.getByText("AI generated body")).toBeInTheDocument();
  });
});
