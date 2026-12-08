// SPDX-License-Identifier: Apache-2.0
import { App as AntdApp } from "antd";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import MailAssistantScopeModal from "./MailAssistantScopeModal";
import { makeAccount, makeAiStatus, makeSettings } from "../../test/mailFixtures";

const api = vi.hoisted(() => ({
  getAssistantScope: vi.fn(),
  getMailSettings: vi.fn(),
  updateAssistantScope: vi.fn(),
  updateMailSettings: vi.fn(),
}));
vi.mock("./api", () => api);

function renderScope() {
  api.getAssistantScope.mockResolvedValue({
    enabled: false,
    scope: "job",
    account_ids: [],
    thread_id: null,
  });
  api.getMailSettings.mockResolvedValue(makeSettings());
  api.updateAssistantScope.mockResolvedValue({
    enabled: false,
    scope: "job",
    account_ids: [],
    thread_id: null,
  });
  const onSaved = vi.fn();
  render(
    <AntdApp>
      <MailAssistantScopeModal
        accounts={[makeAccount()]}
        aiStatus={makeAiStatus({ configured: true })}
        initialThreadId={5}
        onClose={vi.fn()}
        onSaved={onSaved}
      />
    </AntdApp>,
  );
  return { onSaved };
}

describe("MailAssistantScopeModal", () => {
  it("is off by default and explains the default job scope", async () => {
    renderScope();
    const toggle = await screen.findByRole("switch", { name: t("mail.scope.enable") });
    expect(toggle).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText(t("mail.scope.defaultJob"))).toBeInTheDocument();
    expect(screen.getByText(t("mail.scope.readOnlyHint"))).toBeInTheDocument();
  });

  it("saves the default disabled job scope", async () => {
    renderScope();
    await screen.findByRole("switch", { name: t("mail.scope.enable") });
    fireEvent.click(screen.getByRole("button", { name: t("mail.scope.save") }));
    expect(api.updateAssistantScope).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: false, scope: "job", account_ids: [], thread_id: null }),
    );
  });
});
