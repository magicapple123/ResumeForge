// SPDX-License-Identifier: Apache-2.0
import { App as AntdApp } from "antd";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import MailFilterBar from "./MailFilterBar";
import { MAIL_VIEW_ORDER } from "./mailLabels";

function renderBar(view: "all" | "spam" = "all") {
  render(
    <AntdApp>
      <MailFilterBar
        view={view}
        counts={{ all: 46, job: 18, starred: 0, unread: 2, sent: 3, drafts: 2, spam: 2 }}
        searchValue=""
        onlyAttachment={false}
        needsReplyOnly={false}
        showContextToggle={false}
        onViewChange={vi.fn()}
        onSearchChange={vi.fn()}
        onAttachmentOnlyChange={vi.fn()}
        onNeedsReplyChange={vi.fn()}
        onOpenContext={vi.fn()}
      />
    </AntdApp>,
  );
}

describe("MailFilterBar spam tab", () => {
  it("places the spam tab after drafts and keeps the existing tab order", () => {
    const order = Array.from(MAIL_VIEW_ORDER);
    expect(order).toEqual(["all", "job", "starred", "unread", "sent", "drafts", "spam"]);
    renderBar();
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      `${t("mail.folder.all")}46`,
      `${t("mail.folder.job")}18`,
      `${t("mail.folder.starred")}0`,
      `${t("mail.folder.unread")}2`,
      `${t("mail.folder.sent")}3`,
      `${t("mail.folder.drafts")}2`,
      `${t("mail.folder.spam")}2`,
    ]);
    expect(tabs[tabs.length - 1]).toHaveAccessibleName(new RegExp(t("mail.folder.spam")));
  });
});
