// SPDX-License-Identifier: Apache-2.0
/**
 * #31「本轮改动（N 处）」卡片：计数、可撤销/不可撤销分级、撤销后变「已撤销」。
 *
 * 断言一律走 `t()` 与 testid（不写中文/英文字面量）：文案归语言包，测试只钉结构与行为。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AssistantToolCall } from "../../../types";
import { t } from "../../../i18n";
import { resetUndoneVersions } from "./resumeUndoState";

const restoreVersion = vi.fn();
vi.mock("../../resume/versions/versionsApi", () => ({
  restoreVersion: (...args: unknown[]) => restoreVersion(...args),
}));

import RoundChangesCard from "./RoundChangesCard";

function call(overrides: Partial<AssistantToolCall> = {}): AssistantToolCall {
  return {
    name: "update_resume_field",
    arguments: {},
    summary: "Updated one resume field",
    link: "/resumes",
    ok: true,
    error: "",
    changed: true,
    preview: {
      before: "3.8/4.0",
      after: "3.9/4.0",
      version_id: 12,
      undo_text: "Assistant snapshot before edit",
      resume_id: 3,
      revision: 9,
    },
    ...overrides,
  };
}

function renderCard(calls: AssistantToolCall[]) {
  return render(
    <AntdApp>
      <RoundChangesCard calls={calls} />
    </AntdApp>,
  );
}

/** 展开折叠头（标题始终可见，明细展开后才有内容）。 */
async function expand(count: number) {
  const heading = t("toolCalls.round.heading", { count }).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  fireEvent.click(screen.getByRole("button", { name: new RegExp(heading) }));
  await screen.findByTestId("round-change-0");
}

beforeEach(() => {
  restoreVersion.mockReset();
  restoreVersion.mockResolvedValue({});
  resetUndoneVersions();
});

afterEach(() => {
  cleanup();
});

describe("RoundChangesCard", () => {
  it("renders one row per write with its object, action and undoability", async () => {
    renderCard([call(), call({ name: "create_job", preview: null, summary: "Created a job" })]);
    expect(screen.getByText(t("toolCalls.round.heading", { count: 2 }))).toBeTruthy();
    expect(screen.getByTestId("round-changes")).toHaveAttribute("aria-expanded", "false");
    await expand(2);
    expect(screen.getByTestId("round-changes")).toHaveAttribute("aria-expanded", "true");

    const first = screen.getByTestId("round-change-0");
    expect(within(first).getByText(t("toolCalls.round.object.resume"))).toBeTruthy();
    expect(within(first).getByText(t("toolCalls.round.action.update"))).toBeTruthy();
    expect(
      within(first).getByRole("button", { name: new RegExp(t("assistantUi.toolCalls.undo")) }),
    ).toBeTruthy();

    const second = screen.getByTestId("round-change-1");
    expect(within(second).getByText(t("toolCalls.round.object.job"))).toBeTruthy();
    expect(within(second).getByText(t("toolCalls.round.action.create"))).toBeTruthy();
    // Not undoable: an honest hint + a real destination, and no button that does nothing.
    expect(within(second).getByText(t("toolCalls.round.manualHint"))).toBeTruthy();
    expect(
      within(second).getByText(t("toolCalls.round.gotoPage")).closest("a")?.getAttribute("href"),
    ).toBe("/jobs");
    expect(
      within(second).queryByRole("button", { name: new RegExp(t("assistantUi.toolCalls.undo")) }),
    ).toBeNull();
  });

  it("renders nothing at all when the round made no writes", () => {
    renderCard([call({ changed: false })]);
    expect(screen.queryByTestId("round-changes")).toBeNull();
    expect(screen.queryByText(t("toolCalls.round.heading", { count: 0 }))).toBeNull();
  });

  it("undo restores the whole resume to the snapshotted version, then marks the row undone", async () => {
    renderCard([call()]);
    await expand(1);
    const row = screen.getByTestId("round-change-0");
    fireEvent.click(
      within(row).getByRole("button", { name: new RegExp(t("assistantUi.toolCalls.undo")) }),
    );

    // Confirm wording must stay explicit about restoring the whole resume.
    expect(
      await screen.findByText(t("assistantUi.toolCalls.undoConfirmContent", { version: 12 })),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t("assistantUi.toolCalls.undoConfirmOk") }));

    await waitFor(() => expect(restoreVersion).toHaveBeenCalledWith(3, 12, 9));
    const undoneRow = await screen.findByTestId("round-change-0");
    await waitFor(() =>
      expect(within(undoneRow).getByText(t("assistantUi.toolCalls.undoDone"))).toBeTruthy(),
    );
    // Second click is impossible: the button is gone once undone.
    expect(
      within(undoneRow).queryByRole("button", {
        name: new RegExp(t("assistantUi.toolCalls.undo")),
      }),
    ).toBeNull();
  });

  it("keeps the row undoable when the restore fails", async () => {
    restoreVersion.mockRejectedValue(new Error("revision conflict"));
    renderCard([call()]);
    await expand(1);
    const row = screen.getByTestId("round-change-0");
    fireEvent.click(
      within(row).getByRole("button", { name: new RegExp(t("assistantUi.toolCalls.undo")) }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: t("assistantUi.toolCalls.undoConfirmOk") }),
    );

    expect(await screen.findByText("revision conflict")).toBeTruthy();
    expect(
      within(screen.getByTestId("round-change-0")).getByRole("button", {
        name: new RegExp(t("assistantUi.toolCalls.undo")),
      }),
    ).toBeTruthy();
  });
});
