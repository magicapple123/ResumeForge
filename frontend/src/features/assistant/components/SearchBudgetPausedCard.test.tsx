// SPDX-License-Identifier: Apache-2.0
/**
 * Search-budget pause card.
 *
 * Guards four things: it only renders while paused (not after "continue" or a normal
 * finish), it shows the used count/limit and the already-executed queries truthfully,
 * "continue" fires exactly one request (locked while running and after success), and a
 * failure surfaces the backend reason instead of pretending it worked.
 *
 * No Chinese literals here on purpose — the `cjkRatchet` guard budgets inline CJK lines,
 * so copy is asserted through `t()` keys rather than duplicated literals.
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const resumeMocks = vi.hoisted(() => ({ resumeAssistantSearch: vi.fn() }));
const settingMocks = vi.hoisted(() => ({
  getAssistantSearchLimit: vi.fn(),
  saveAssistantSearchLimit: vi.fn(),
}));

vi.mock("../hooks/assistantResumeSearch", () => resumeMocks);
vi.mock("../../../api/settingsAssistantSearch", () => settingMocks);

import SearchBudgetPausedCard from "./SearchBudgetPausedCard";
import { t } from "../../../i18n";
import type { AssistantSearchBudget } from "../../../types/assistantSearch";

const QUERIES = ["acme.com careers", "beta.io jobs", "gamma.dev hiring"];

const PAUSED: AssistantSearchBudget = {
  used: 5,
  limit: 5,
  paused: true,
  queries: QUERIES,
  resumed_count: 0,
};

function renderCard(budget: AssistantSearchBudget = PAUSED, disabled = false) {
  return render(
    <AntdApp>
      <SearchBudgetPausedCard
        budget={budget}
        conversationId={7}
        messageId={42}
        disabled={disabled}
      />
    </AntdApp>,
  );
}

/** The button label carries the quota (read from settings), so it only appears async. */
async function findResumeButton(count = 5) {
  return screen.findByRole("button", {
    name: t("assistantLimits.paused.resumeWithQuota", { count }),
  });
}

beforeEach(() => {
  window.localStorage.clear();
  resumeMocks.resumeAssistantSearch.mockReset();
  resumeMocks.resumeAssistantSearch.mockResolvedValue(null);
  settingMocks.getAssistantSearchLimit.mockReset();
  settingMocks.getAssistantSearchLimit.mockResolvedValue({ max_web_searches: 5 });
});

afterEach(cleanup);

describe("SearchBudgetPausedCard", () => {
  it("shows the used count, the effective limit and the queries already searched", async () => {
    renderCard();

    expect(
      screen.getByText(t("assistantLimits.paused.title", { used: 5, limit: 5 })),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        t("assistantLimits.paused.queries", {
          queries: QUERIES.join(t("assistantLimits.paused.querySeparator")),
        }),
      ),
    ).toBeInTheDocument();
    // Continuing adds the current setting value on top: the button must say +5 once loaded.
    expect(await findResumeButton()).toBeInTheDocument();
  });

  it("renders nothing once paused is false (already continued or finished normally)", () => {
    renderCard({ ...PAUSED, paused: false, resumed_by: 99 });

    // The AntdApp wrapper always renders a container div, so assert on the card itself.
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("fires exactly one resume request even when clicked twice", async () => {
    let release: (value: string | null) => void = () => {};
    resumeMocks.resumeAssistantSearch.mockImplementation(
      () => new Promise<string | null>((resolve) => (release = resolve)),
    );
    renderCard();
    const button = await findResumeButton();

    fireEvent.click(button);
    fireEvent.click(button);

    expect(resumeMocks.resumeAssistantSearch).toHaveBeenCalledTimes(1);
    expect(resumeMocks.resumeAssistantSearch).toHaveBeenCalledWith({
      conversationId: 7,
      messageId: 42,
      surface: "page",
    });
    release(null);
    // Locked after success too: the card disappears when the refreshed detail arrives.
    await waitFor(() => expect(button).toBeDisabled());
    fireEvent.click(button);
    expect(resumeMocks.resumeAssistantSearch).toHaveBeenCalledTimes(1);
  });

  it("surfaces the backend reason on failure and lets the user retry", async () => {
    const failure = "Only the last reply can be continued";
    resumeMocks.resumeAssistantSearch.mockResolvedValue(failure);
    renderCard();
    const button = await findResumeButton();

    fireEvent.click(button);

    expect(await screen.findByText(failure)).toBeInTheDocument();
    await waitFor(() => expect(button).not.toBeDisabled());
  });

  it("dismissing only hides the card locally and sends no request", async () => {
    renderCard();
    fireEvent.click(screen.getByRole("button", { name: t("assistantLimits.paused.dismiss") }));

    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: t("assistantLimits.paused.dismiss") }),
      ).toBeNull(),
    );
    expect(resumeMocks.resumeAssistantSearch).not.toHaveBeenCalled();
    // Remembered per message so a refresh does not pop the card up again.
    expect(window.localStorage.getItem("resumeforge.assistant.searchPausedDismissed.42")).toBe("1");
  });

  it("disables the buttons while another run is streaming", async () => {
    renderCard(PAUSED, true);

    expect(await findResumeButton()).toBeDisabled();
  });
});
