// SPDX-License-Identifier: Apache-2.0
import { App as AntdApp } from "antd";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import MailBindAccountModal from "./MailBindAccountModal";

const api = vi.hoisted(() => ({
  getProviderCatalog: vi.fn(),
  testAccount: vi.fn(),
  createAccount: vi.fn(),
  reauthAccount: vi.fn(),
  getOAuthAuthorizeUrl: vi.fn(),
}));
vi.mock("./api", () => api);

function renderBind() {
  api.getProviderCatalog.mockResolvedValue({
    items: [
      {
        provider: "imap",
        auth_types: ["password"],
        imap_host: "imap.example.com",
        imap_port: 993,
        imap_security: "ssl",
        smtp_host: "smtp.example.com",
        smtp_port: 465,
        smtp_security: "ssl",
        supports_oauth: false,
      },
    ],
    sync_interval_choices: [0, 1, 5, 15],
    default_sync_interval_minutes: 5,
    default_first_sync_days: 90,
    secure_storage: {},
  });
  api.testAccount.mockResolvedValue({
    ok: true,
    code: "",
    message: "",
    folders: ["INBOX"],
    capabilities: {},
  });
  render(
    <AntdApp>
      <MailBindAccountModal mode="create" account={null} onClose={vi.fn()} onSaved={vi.fn()} />
    </AntdApp>,
  );
}

describe("MailBindAccountModal custom IMAP", () => {
  it("offers ssl/starttls/none security and sends the chosen values", async () => {
    renderBind();
    fireEvent.click(await screen.findByRole("button", { name: t("mail.provider.imap") }));
    expect(screen.getByLabelText(t("mail.bind.imapSecurity"))).toBeInTheDocument();
    expect(screen.getByLabelText(t("mail.bind.smtpSecurity"))).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(t("mail.bind.email")), {
      target: { value: "custom@example.com" },
    });
    fireEvent.change(screen.getByLabelText(t("mail.bind.password")), {
      target: { value: "secret-app-password" },
    });

    const securitySelects = screen.getAllByRole("combobox");
    fireEvent.mouseDown(securitySelects[0]);
    fireEvent.click(await screen.findByText(t("mail.bind.securityNone")));
    fireEvent.click(screen.getByRole("button", { name: t("mail.bind.test") }));
    await waitFor(() => expect(api.testAccount).toHaveBeenCalled());
    expect(api.testAccount).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "imap",
        email_address: "custom@example.com",
        settings: expect.objectContaining({ imap_security: "none", smtp_security: "ssl" }),
      }),
    );
  });

  it("saves a custom IMAP account with the selected encryption", async () => {
    api.createAccount.mockResolvedValue({
      id: 2,
      provider: "imap",
      email_address: "custom@example.com",
      display_name: "",
      label: "",
      auth_type: "password",
      status: "active",
      status_reason: "",
      settings: {},
      capabilities: {},
      sync_options: {},
      storage: "dpapi",
      has_secret: true,
      last_sync_at: null,
      last_sync_error: "",
      unread_count: 0,
      message_count: 0,
      created_at: "2026-12-07T00:00:00",
      folders: [],
    });
    renderBind();
    fireEvent.click(await screen.findByRole("button", { name: t("mail.provider.imap") }));
    fireEvent.change(screen.getByLabelText(t("mail.bind.email")), {
      target: { value: "custom@example.com" },
    });
    fireEvent.change(screen.getByLabelText(t("mail.bind.password")), {
      target: { value: "secret-app-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: t("mail.bind.save") }));
    await waitFor(() => expect(api.createAccount).toHaveBeenCalled());
    expect(api.createAccount).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "imap",
        settings: expect.objectContaining({
          imap_security: "ssl",
          smtp_security: "ssl",
        }),
      }),
    );
  });
});
