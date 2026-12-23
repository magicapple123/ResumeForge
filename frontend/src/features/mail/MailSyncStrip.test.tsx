// SPDX-License-Identifier: Apache-2.0
import { App as AntdApp } from "antd";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import MailSyncStrip from "./MailSyncStrip";
import type { MailSyncStatus } from "./types";
import { makeSyncStatus } from "../../test/mailFixtures";

function renderStrip(status: MailSyncStatus | undefined) {
  const onIntervalChange = vi.fn();
  const onOpenClassifier = vi.fn();
  const onReauth = vi.fn();
  render(
    <AntdApp>
      <MailSyncStrip
        status={status}
        loading={false}
        error=""
        syncing={false}
        view="all"
        onIntervalChange={onIntervalChange}
        onOpenClassifier={onOpenClassifier}
        onReauth={onReauth}
      />
    </AntdApp>,
  );
  return { onIntervalChange, onOpenClassifier, onReauth };
}

const PAUSED_ACCOUNT = {
  id: 1,
  email_address: "paused@example.test",
  reason: "邮箱授权已失效，请重新授权该邮箱",
};

describe("MailSyncStrip paused state", () => {
  it("shows the paused notice and reauth action when an account needs reauthorization", () => {
    const { onReauth } = renderStrip(
      makeSyncStatus({
        auto_sync_paused: true,
        paused_accounts: [PAUSED_ACCOUNT],
      }),
    );

    expect(screen.getByText(t("mail.sync.paused", { count: 1 }))).toBeInTheDocument();
    expect(screen.getByText(PAUSED_ACCOUNT.reason)).toBeInTheDocument();
    // Paused state replaces the "every N minutes" auto-sync caption.
    expect(screen.queryByText(t("mail.sync.autoEvery", { minutes: 5 }))).not.toBeInTheDocument();

    const reauthButton = screen.getByRole("button", {
      name: t("mail.accounts.reauth"),
    });
    fireEvent.click(reauthButton);
    expect(onReauth).toHaveBeenCalledWith(PAUSED_ACCOUNT);
  });

  it("keeps the normal auto-sync caption when no account is paused", () => {
    renderStrip(makeSyncStatus());

    expect(screen.queryByText(t("mail.sync.paused", { count: 1 }))).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: t("mail.accounts.reauth") }),
    ).not.toBeInTheDocument();
    expect(screen.getByText(t("mail.sync.autoEvery", { minutes: 5 }))).toBeInTheDocument();
  });

  it("shows the off caption when auto sync is disabled despite a positive interval", () => {
    renderStrip(makeSyncStatus({ interval_minutes: 15, auto_sync_enabled: false }));
    expect(screen.getByText(t("mail.sync.autoOff"))).toBeInTheDocument();
    expect(screen.queryByText(t("mail.sync.autoEvery", { minutes: 15 }))).not.toBeInTheDocument();
  });

  it("still surfaces a failed last run when nothing is paused", () => {
    renderStrip(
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
    expect(screen.getByText(t("mail.sync.failed", { reason: "timeout" }))).toBeInTheDocument();
  });
});
