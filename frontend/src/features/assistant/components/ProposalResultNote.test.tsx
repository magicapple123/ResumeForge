// SPDX-License-Identifier: Apache-2.0
/** ProposalResultNote（T01-A / 第 11–12 项）：终态状态行与真实记录入口。 */
import { App as AntdApp } from "antd";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { t } from "../../../i18n";
import type { AssistantProposalResult } from "../../../types";
import ProposalResultNote from "./ProposalResultNote";

const TARGET = "demo reminder";
const SUMMARY = "created one reminder";

function result(overrides: Partial<AssistantProposalResult> = {}): AssistantProposalResult {
  return {
    proposal_id: "p1",
    tool_name: "create_reminder",
    status: "executed",
    target: TARGET,
    summary: SUMMARY,
    ...overrides,
  };
}

function renderNote(overrides: Partial<AssistantProposalResult> = {}) {
  return render(
    <MemoryRouter>
      <AntdApp>
        <ProposalResultNote result={result(overrides)} />
      </AntdApp>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
});

describe("ProposalResultNote", () => {
  it("shows status, target and result summary for an executed proposal", () => {
    renderNote();
    expect(
      screen.getByText(new RegExp(t("assistantUi.proposalResult.executed", { target: TARGET }))),
    ).toBeTruthy();
    expect(screen.getByText(SUMMARY)).toBeTruthy();
    expect(screen.getByRole("status").getAttribute("aria-label")).toBe(
      t("assistantUi.proposalResult.aria", { target: TARGET }),
    );
  });

  it("renders a failed proposal as failed, never as executed", () => {
    renderNote({ status: "failed", summary: "" });
    expect(screen.getByText(t("assistantUi.proposalResult.failed"))).toBeTruthy();
    expect(
      screen.queryByText(t("assistantUi.proposalResult.executed", { target: TARGET })),
    ).toBeNull();
  });

  it("renders expired proposals and offers a restart entry", () => {
    renderNote({ status: "expired", summary: "" });
    expect(screen.getByText(t("assistantUi.proposalResult.expired"))).toBeTruthy();
    expect(
      screen.getByRole("button", { name: t("assistantUi.proposalResult.restart") }),
    ).toBeTruthy();
  });

  it("renders unknown results without implying the write failed", () => {
    renderNote({ status: "unknown", summary: "" });
    expect(screen.getByText(t("assistantUi.proposalResult.unknown"))).toBeTruthy();
    expect(screen.queryByText(t("assistantUi.proposalResult.failed"))).toBeNull();
  });

  it("links executed and unknown results to the real resume record", () => {
    renderNote({ status: "executed", resume_id: 12 });
    expect(
      screen.getByRole("button", { name: t("assistantUi.proposalResult.viewResume") }),
    ).toBeTruthy();
    cleanup();
    renderNote({ status: "unknown", resume_id: 12, summary: "" });
    expect(
      screen.getByRole("button", { name: t("assistantUi.proposalResult.review") }),
    ).toBeTruthy();
  });
});
