// SPDX-License-Identifier: Apache-2.0
import { App as AntdApp } from "antd";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import MailContextPane from "./MailContextPane";
import { makeDetail } from "../../test/mailFixtures";

function paneProps(
  overrides: Partial<Parameters<typeof MailContextPane>[0]> = {},
): Parameters<typeof MailContextPane>[0] {
  return {
    detail: makeDetail({
      job_related: false,
      context: { ...makeDetail().context, job: null, track: null },
    }),
    jobView: "auto",
    onLinkJob: vi.fn(),
    onConfirmRecognition: vi.fn(),
    onOpenClassifier: vi.fn(),
    onJobView: vi.fn(),
    onOpenAssistant: vi.fn(),
    onNavigateJob: vi.fn(),
    onNavigateTracker: vi.fn(),
    onNavigateResume: vi.fn(),
    ...overrides,
  };
}

function renderPane(overrides: Partial<Parameters<typeof MailContextPane>[0]> = {}) {
  return render(
    <AntdApp>
      <MailContextPane {...paneProps(overrides)} />
    </AntdApp>,
  );
}

describe("MailContextPane mark-as-job action (Q-22)", () => {
  it("hides the button and its hint when the mail is already recognized as job-related", () => {
    renderPane({
      detail: makeDetail({
        job_related: true,
        context: { ...makeDetail().context, job: null, track: null },
      }),
    });
    expect(screen.queryByText(t("mail.context.markJob"))).not.toBeInTheDocument();
    expect(screen.queryByText(t("mail.context.markJobHint"))).not.toBeInTheDocument();
  });

  it("keeps the button and its hint for a non-job mail", () => {
    renderPane({
      detail: makeDetail({
        job_related: false,
        context: { ...makeDetail().context, job: null, track: null },
      }),
    });
    expect(screen.getByText(t("mail.context.markJob"))).toBeInTheDocument();
    expect(screen.getByText(t("mail.context.markJobHint"))).toBeInTheDocument();
  });
});

describe("MailContextPane empty centering (Q-09)", () => {
  it("adds the empty centering class to the scroll column when no mail is selected", () => {
    renderPane({ detail: undefined });
    const scroll = screen.getByText(t("mail.empty.context")).closest(".rf-mail-context-scroll");
    expect(scroll).toHaveClass("is-empty");
  });

  it("drops the empty class once a mail is selected", () => {
    renderPane();
    const scroll = screen.getByText(t("mail.context.noJob")).closest(".rf-mail-context-scroll");
    expect(scroll).not.toHaveClass("is-empty");
  });
});
