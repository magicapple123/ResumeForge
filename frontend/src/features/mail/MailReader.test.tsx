// SPDX-License-Identifier: Apache-2.0
import { App as AntdApp } from "antd";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import MailReader from "./MailReader";
import { makeDetail } from "../../test/mailFixtures";
import type { MailAttachment } from "./typesContent";

vi.mock("./api", () => ({ fetchAttachmentBlob: vi.fn() }));
import * as mailApi from "./api";

function inlineAttachment(overrides: Partial<MailAttachment> = {}): MailAttachment {
  return {
    id: 91,
    filename: "logo.png",
    content_type: "image/png",
    size_bytes: 100,
    source: "remote",
    status: "pending",
    is_inline: true,
    content_id: "1.png",
    resume_id: null,
    external_resume_id: null,
    user_file_id: null,
    can_download: true,
    ...overrides,
  };
}

function buttonByText(label: string): HTMLElement {
  const node = screen.getByText(label).closest("button");
  if (!node) throw new Error("button not found: " + label);
  return node;
}

function renderReader(overrides: Partial<Parameters<typeof MailReader>[0]> = {}) {
  const props: Parameters<typeof MailReader>[0] = {
    detail: makeDetail(),
    loading: false,
    error: "",
    replyPending: false,
    onReload: vi.fn(),
    onBack: vi.fn(),
    onReply: vi.fn(),
    onMarkUnread: vi.fn(),
    onOpenAssistant: vi.fn(),
    onDownloadAttachment: vi.fn(),
    ...overrides,
  };
  const view = render(
    <AntdApp>
      <MailReader {...props} />
    </AntdApp>,
  );
  return { props, view };
}

describe("MailReader reply-all visibility", () => {
  it("hides Reply all when this account is the only recipient", () => {
    renderReader({ detail: makeDetail({ can_reply_all: false }) });
    expect(screen.queryByText(t("mail.reader.replyAll"))).not.toBeInTheDocument();
    expect(buttonByText(t("mail.reader.reply"))).toBeInTheDocument();
  });

  it("shows Reply all when other To/Cc recipients exist", () => {
    const onReply = vi.fn();
    renderReader({
      detail: makeDetail({ can_reply_all: true, cc: [{ name: "HR", address: "hr@example.com" }] }),
      onReply,
    });
    fireEvent.click(buttonByText(t("mail.reader.replyAll")));
    expect(onReply).toHaveBeenCalledWith("reply_all");
  });
});

describe("MailReader surface contract", () => {
  it("keeps the star out of the reader (list-only entry point)", () => {
    const { view } = renderReader();
    expect(view.container.querySelectorAll("button[aria-pressed]")).toHaveLength(0);
  });

  it("renders the body in a sandboxed iframe and reports blocked remote images", () => {
    renderReader({
      detail: makeDetail({
        body_html: '<p>Hello</p><img src="https://tracker.example.com/pixel.gif" alt="">',
      }),
    });
    const frame = document.querySelector("iframe.rf-mail-body-frame");
    expect(frame).not.toBeNull();
    const sandbox = frame?.getAttribute("sandbox") ?? "";
    expect(sandbox).not.toContain("allow-scripts");
    expect(sandbox).not.toContain("allow-forms");
    expect(sandbox).not.toContain("allow-top-navigation");
    expect(frame?.getAttribute("title")).toBe(t("mail.reader.htmlFrameTitle"));
    const srcdoc = frame?.getAttribute("srcDoc") ?? "";
    expect(srcdoc).toContain("Hello");
    expect(srcdoc).toContain("default-src 'none'");
    expect(srcdoc).toContain("style-src 'unsafe-inline'");
    expect(srcdoc).not.toContain("tracker.example.com");
    expect(screen.getByText(t("mail.reader.blockedImages", { count: 1 }))).toBeInTheDocument();
  });

  it("falls back to plain text when no HTML part exists", () => {
    renderReader({
      detail: makeDetail({ body_html: "", body_text: "First line\n\nSecond line" }),
    });
    expect(screen.getByText("First line")).toBeInTheDocument();
    expect(screen.getByText("Second line")).toBeInTheDocument();
  });

  it("shows the deleted-original notice but keeps the message readable", () => {
    renderReader({ detail: makeDetail({ remote_deleted: true }) });
    expect(screen.getByText(t("mail.reader.deletedNotice"))).toBeInTheDocument();
  });

  it("marks the message unread from the action row", () => {
    const { props } = renderReader();
    fireEvent.click(buttonByText(t("mail.reader.markUnread")));
    expect(props.onMarkUnread).toHaveBeenCalledTimes(1);
  });

  it("shows the empty-reader hint when nothing is selected", () => {
    renderReader({ detail: undefined });
    expect(screen.getByText(t("mail.empty.reader.title"))).toBeInTheDocument();
  });

  it("adds the empty centering class to the pane only when no mail is selected", () => {
    renderReader({ detail: undefined });
    const pane = screen.getByLabelText(t("mail.a11y.reader"));
    expect(pane).toHaveClass("is-empty");
  });

  it("keeps the normal layout when a mail is selected", () => {
    renderReader();
    const pane = screen.getByLabelText(t("mail.a11y.reader"));
    expect(pane).not.toHaveClass("is-empty");
  });
});

describe("MailReader body frame remount", () => {
  it("keeps a single frame and remounts it when switching to another message", () => {
    const { view, props } = renderReader({
      detail: makeDetail({ id: 1, body_html: "<p>one</p>" }),
    });
    expect(view.container.querySelector("iframe.rf-mail-body-frame")).not.toBeNull();
    view.rerender(
      <AntdApp>
        <MailReader {...props} detail={makeDetail({ id: 2, body_html: "<p>two</p>" })} />
      </AntdApp>,
    );
    expect(view.container.querySelectorAll("iframe.rf-mail-body-frame")).toHaveLength(1);
  });
});

describe("MailReader inline image attachments", () => {
  it("hides a successfully rendered cid image from the attachment list", async () => {
    vi.mocked(mailApi.fetchAttachmentBlob).mockResolvedValue(
      new Blob(["0"], { type: "image/png" }),
    );
    renderReader({
      detail: makeDetail({
        body_html: '<div><img src="cid:1.png"></div>',
        attachments: [inlineAttachment()],
      }),
    });
    await waitFor(() => expect(screen.queryByText("logo.png")).not.toBeInTheDocument());
  });

  it("keeps a failed inline image in the attachment list", async () => {
    vi.mocked(mailApi.fetchAttachmentBlob).mockRejectedValue(new Error("missing"));
    renderReader({
      detail: makeDetail({
        body_html: '<div><img src="cid:1.png"></div>',
        attachments: [inlineAttachment({ id: 92, filename: "logo-failed.png" })],
      }),
    });
    await waitFor(() => expect(screen.getByText("logo-failed.png")).toBeInTheDocument());
  });
});
