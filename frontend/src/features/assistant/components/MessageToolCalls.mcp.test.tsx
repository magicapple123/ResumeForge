// SPDX-License-Identifier: Apache-2.0
/** MCP tool call badge (L-15a): source tag, prefixed-name fallback, aria-label. */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AssistantToolCall } from "../../../types";
import { t } from "../../../i18n";

vi.mock("../../resume/versions/versionsApi", () => ({ restoreVersion: vi.fn() }));

import { MessageToolCalls } from "./MessageToolCalls";

function mcpCall(overrides: Partial<AssistantToolCall> = {}): AssistantToolCall {
  return {
    name: "mcp__demo__get_weather",
    arguments: {},
    link: "",
    summary: "summary",
    ok: true,
    error: "",
    ...overrides,
  };
}

function renderCalls(calls: AssistantToolCall[]) {
  return render(
    <AntdApp>
      <MessageToolCalls calls={calls} />
    </AntdApp>,
  );
}

async function openPanel() {
  const header = await screen.findByRole("button", {
    name: new RegExp(t("toolCalls.header", { count: 1 }).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
  });
  fireEvent.click(header);
}

afterEach(cleanup);

describe("MCP tool badge", () => {
  it("shows the badge with server and hides the full prefixed name when mcp field exists", async () => {
    renderCalls([
      mcpCall({
        mcp: { server: "demo", transport: "http", endpoint_host: "127.0.0.1" },
      }),
    ]);
    await openPanel();
    expect(
      screen.getByText(`${t("assistantTools.mcp.badge")} · demo`),
    ).toBeTruthy();
    expect(screen.queryByText("mcp__demo__get_weather")).toBeNull();
    expect(
      screen.getByLabelText(t("assistantTools.mcp.toolAria", { server: "demo" })),
    ).toBeTruthy();
  });

  it("still badges a legacy record that only carries the prefixed name", async () => {
    renderCalls([mcpCall()]);
    await openPanel();
    expect(
      screen.getByText(`${t("assistantTools.mcp.badge")} · demo`),
    ).toBeTruthy();
  });

  it("shows no badge for built-in tools", async () => {
    renderCalls([
      { name: "list_jobs", arguments: {}, link: "", summary: "summary", ok: true, error: "" },
    ]);
    await openPanel();
    expect(screen.queryByText(/MCP/)).toBeNull();
  });
});
