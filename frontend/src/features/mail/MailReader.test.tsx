// SPDX-License-Identifier: Apache-2.0
import { App as AntdApp } from "antd";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import MailReader from "./MailReader";
import { makeDetail } from "../../test/mailFixtures";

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

  it("renders the body and reports blocked remote images", () => {
    renderReader({
      detail: makeDetail({
        body_html: '<p>Hello</p><img src="https://tracker.example.com/pixel.gif" alt="">',
      }),
    });
    expect(screen.getByText("Hello")).toBeInTheDocument();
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
