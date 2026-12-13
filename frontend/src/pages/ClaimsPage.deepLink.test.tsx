// SPDX-License-Identifier: Apache-2.0
import { App as AntdApp } from "antd";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useSearchParams } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ClaimsPage from "./ClaimsPage";
import { t } from "../i18n";

const apiMocks = vi.hoisted(() => ({
  getClaim: vi.fn(),
  getClaimBaseline: vi.fn(),
  listClaimsPage: vi.fn(),
}));

vi.mock("../api/claims", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...apiMocks,
}));

function CurrentQuery() {
  const [params] = useSearchParams();
  return <output data-testid="current-query">{params.toString()}</output>;
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/claims?claim_id=8"]}>
      <AntdApp>
        <ClaimsPage />
        <CurrentQuery />
      </AntdApp>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  apiMocks.getClaim.mockReset().mockResolvedValue({
    id: 8,
    title: "指定台账条目",
    category: "项目经历",
    subject: "示例项目",
    source_fact: "负责项目开发。",
    candidate_wording: "完成项目开发",
    sources: [],
    entry_ids: [],
    entry_ids_auto: false,
    responsibility_level: "参与",
    verification_status: "待确认",
    allowed_uses: [],
    interview_details: { decisions: [], difficulties: [], verification: [], result: null },
    boundary: "",
    risk_notes: [],
    last_verified: "",
    created_at: "2026-01-01T00:00:00",
    updated_at: "2026-01-01T00:00:00",
    warnings: [],
  });
  apiMocks.getClaimBaseline.mockResolvedValue({
    confirmed_count: 0,
    baseline_text: "",
    blocked_wording: [],
    warnings: [],
    covered_entries: [],
    total_confirmed_count: 0,
    linked_confirmed_count: 0,
  });
  apiMocks.listClaimsPage.mockResolvedValue({
    items: [],
    total: 0,
    confirmed_count: 0,
    pending_count: 0,
    category_counts: {},
  });
});

afterEach(() => cleanup());

describe("ClaimsPage deep link", () => {
  it("claim_id opens the matching edit form and removes the one-time parameter", async () => {
    renderPage();

    await waitFor(() => expect(apiMocks.getClaim).toHaveBeenCalledWith(8));
    expect(await screen.findByText(t("claimForm.title.edit"))).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId("current-query")).not.toHaveTextContent("claim_id");
    });
  });
});
