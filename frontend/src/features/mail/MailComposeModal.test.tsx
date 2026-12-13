// SPDX-License-Identifier: Apache-2.0
import { App as AntdApp } from "antd";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import MailComposeModal from "./MailComposeModal";
import {
  makeAccount,
  makeAiStatus,
  makeAttachmentSources,
  makeDraft,
} from "../../test/mailFixtures";
import {
  applyMailAiDraftResult,
  clearMailAiDraftInput,
  readMailAiDraftInput,
} from "./mailAiDraftStore";
import type { MailComposeSeed } from "./mailOverlay";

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

/**
 * Q-10：起草已改成**服务端任务**，弹窗不再等 Promise；结果由轮询层经
 * `applyMailAiDraftResult` 交回。这里只钉"发起了什么任务"与"结果回来后编辑器怎么变"，
 * 轮询本身归 `backgroundTasks` 的测试。
 */
const taskMocks = vi.hoisted(() => ({
  startAiTask: vi.fn(),
  attachAiTaskUi: vi.fn(() => () => {}),
}));

vi.mock("../../utils/aiTaskEntry", () => taskMocks);

/** 默认没有正在跑的任务；"重开时任务仍在进行"的用例单独给一份。 */
const taskRegistry = vi.hoisted(() => ({
  getBackgroundTasks: vi.fn(() => [] as Record<string, unknown>[]),
}));

vi.mock("../../utils/backgroundTasks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../utils/backgroundTasks")>()),
  ...taskRegistry,
}));

function renderCompose(configured = true, seedOverrides: Partial<MailComposeSeed> = {}) {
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
          ...seedOverrides,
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

describe("MailCompose reply quote", () => {
  it("keeps the quote out of the editor and sends it exactly once", async () => {
    const quote = "在 2026-12-07 11:42，hr@example.com 写道：\n> 下周一上午十点，请确认。";
    const account = makeAccount();
    api.getAiPreferences.mockResolvedValue({
      tone: "",
      length: "",
      language: "",
      instruction: "",
      updated_at: null,
    });
    api.getAttachmentSources.mockResolvedValue(makeAttachmentSources());
    api.saveDraft.mockResolvedValue(makeDraft());
    api.updateDraft.mockResolvedValue(makeDraft());
    api.sendMail.mockResolvedValue({
      ok: true,
      message_id: "m1",
      thread_id: 7,
      sent_at: "2026-12-12T10:00:00",
      local_message_id: 1,
      delivery_record_id: 1,
      remote_saved: true,
      warning: "",
    });

    render(
      <AntdApp>
        <MailComposeModal
          seed={{
            kind: "reply",
            accountId: account.id,
            to: ["hr@example.com"],
            cc: [],
            bcc: [],
            subject: "Re: 面试邀请",
            body: "",
            quotedText: quote,
            inReplyToMessageId: 5,
            threadId: 3,
            replyDraft: null,
            draftId: null,
          }}
          accounts={[account]}
          aiStatus={makeAiStatus({})}
          onClose={vi.fn()}
          onSent={vi.fn()}
          onDraftChanged={vi.fn()}
        />
      </AntdApp>,
    );

    // 编辑区是空的：没有自称自呼的称呼、没有 `>` 原文。
    expect(screen.getByLabelText(t("mail.compose.body"))).toHaveValue("");
    // 引用在折叠区里，展开能看到原文（用夹具里的原句断言，避免把界面文案写死在测试里）。
    fireEvent.click(screen.getByText(t("mail.compose.quotedOriginal")));
    expect(
      await screen.findByText(new RegExp(quote.split("\n")[1].replace(/^>\s*/, ""))),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(t("mail.compose.body")), {
      target: { value: "收到，准时参加。" },
    });
    fireEvent.click(screen.getByRole("button", { name: t("mail.compose.send") }));
    fireEvent.click(
      await screen.findByRole("button", { name: t("mail.compose.sendConfirmSubmit") }),
    );

    await waitFor(() => expect(api.sendMail).toHaveBeenCalledTimes(1));
    const sent = api.sendMail.mock.calls[0][0] as { body_text: string };
    expect(sent.body_text).toBe(`收到，准时参加。\n\n${quote}`);
    expect(sent.body_text.split("写道：").length - 1).toBe(1);
  });
});

describe("MailCompose AI", () => {
  beforeEach(() => {
    taskMocks.startAiTask.mockReset();
    taskMocks.startAiTask.mockResolvedValue({ id: 7, key: "mail_ai_draft#7" });
    taskMocks.attachAiTaskUi.mockClear();
    taskRegistry.getBackgroundTasks.mockReturnValue([]);
    clearMailAiDraftInput();
  });

  afterEach(() => {
    cleanup();
    document.body.innerHTML = "";
  });

  it("degrades when the model is not configured", async () => {
    renderCompose(false);
    expect(await screen.findByText(t("mail.compose.aiUnavailable"))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t("mail.compose.aiGenerate") })).toBeDisabled();
  });

  it("runs a server-side task (kind/payload/label) and attaches the header task bar", async () => {
    renderCompose(true, { to: ["hr@example.com"], subject: "Re: Interview", body: "Manual start" });

    fireEvent.click(screen.getByRole("button", { name: t("mail.compose.aiGenerate") }));

    await waitFor(() => expect(taskMocks.startAiTask).toHaveBeenCalledTimes(1));
    expect(taskMocks.startAiTask).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "mail_ai_draft",
        payload: expect.objectContaining({
          mode: "compose",
          message_id: null,
          thread_id: null,
          to: ["hr@example.com"],
          subject: "Re: Interview",
          body_text: "Manual start",
          save_defaults: false,
        }),
        label: t("mail.compose.task.label", { target: "Re: Interview" }),
      }),
    );
    // 有人在看时不该再弹居中通知；取消入口就在页头任务条上。
    await waitFor(() => expect(taskMocks.attachAiTaskUi).toHaveBeenCalledWith("mail_ai_draft#7"));
  });

  it("fills an empty editor straight from the task result and exposes the outbound preview", async () => {
    renderCompose(true, { subject: "Re: Interview" });

    fireEvent.click(screen.getByRole("button", { name: t("mail.compose.aiGenerate") }));
    await waitFor(() => expect(taskMocks.startAiTask).toHaveBeenCalledTimes(1));

    // 等价于轮询层在任务完成时派发 result_ref：编辑器里没有字，直接填。
    await act(async () => {
      applyMailAiDraftResult(7, {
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
      });
    });

    await waitFor(() =>
      expect(screen.getByLabelText(t("mail.compose.body"))).toHaveValue("AI generated body"),
    );
    fireEvent.click(screen.getByRole("button", { name: t("mail.compose.aiPreview") }));
    expect(await screen.findByText(t("mail.outbound.memoryOnly"))).toBeInTheDocument();
    expect(screen.getByText("AI generated body")).toBeInTheDocument();
  });

  it("asks before replacing text the user already wrote", async () => {
    renderCompose(true, { subject: "Re: Interview", body: "我自己写了一半" });

    fireEvent.click(screen.getByRole("button", { name: t("mail.compose.aiGenerate") }));
    await waitFor(() => expect(taskMocks.startAiTask).toHaveBeenCalledTimes(1));

    await act(async () => {
      applyMailAiDraftResult(7, { subject: "AI subject", body_text: "AI body" });
    });

    const confirmRoot = await waitFor(() => {
      const node = document.querySelector(".ant-modal-confirm");
      if (!(node instanceof HTMLElement)) throw new Error("confirm root not found");
      return node;
    });
    expect(confirmRoot.textContent).toContain(t("mail.compose.aiReplace.title"));
    // 还没确认：用户写的字原地不动。
    expect(screen.getByLabelText(t("mail.compose.body"))).toHaveValue("我自己写了一半");

    fireEvent.click(
      within(confirmRoot).getByRole("button", {
        name: new RegExp(Array.from(t("mail.compose.aiReplace.confirm")).join("\\s*")),
      }),
    );

    await waitFor(() =>
      expect(screen.getByLabelText(t("mail.compose.body"))).toHaveValue("AI body"),
    );
  });

  it("restores recipient, subject and AI requirements after leaving the page", async () => {
    const first = renderCompose(true);
    fireEvent.change(screen.getByLabelText(t("mail.compose.to")), {
      target: { value: "campus@example.com" },
    });
    fireEvent.change(screen.getByLabelText(t("mail.compose.subject")), {
      target: { value: "面试时间确认" },
    });
    // 写信要求折叠在「自定义要求」里：展开后填一句，切页回来要还在。
    fireEvent.click(screen.getByText(t("mail.compose.aiInstruction")));
    fireEvent.change(
      await screen.findByPlaceholderText(t("mail.compose.aiInstructionPlaceholder")),
      {
        target: { value: "语气诚恳，150 字以内" },
      },
    );
    await waitFor(() =>
      expect(readMailAiDraftInput()).toMatchObject({
        to: "campus@example.com",
        subject: "面试时间确认",
        requirements: { instruction: "语气诚恳，150 字以内" },
      }),
    );
    first.view.unmount();

    renderCompose(true);

    expect(screen.getByLabelText(t("mail.compose.to"))).toHaveValue("campus@example.com");
    expect(screen.getByLabelText(t("mail.compose.subject"))).toHaveValue("面试时间确认");
    fireEvent.click(screen.getByText(t("mail.compose.aiInstruction")));
    expect(
      await screen.findByPlaceholderText(t("mail.compose.aiInstructionPlaceholder")),
    ).toHaveValue("语气诚恳，150 字以内");
  });

  it("tells the user when the draft task is still running after reopening", async () => {
    taskRegistry.getBackgroundTasks.mockReturnValue([
      { key: "mail_ai_draft#9", kind: "mail_ai_draft", id: 9, status: "running" },
    ]);

    renderCompose(true, { subject: "Re: Interview" });

    expect(await screen.findByText(t("mail.compose.aiTaskRunning"))).toBeInTheDocument();
    expect(taskMocks.attachAiTaskUi).toHaveBeenCalledWith("mail_ai_draft#9");
  });
});
