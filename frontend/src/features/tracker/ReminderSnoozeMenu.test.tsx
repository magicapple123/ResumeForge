// SPDX-License-Identifier: Apache-2.0
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import ReminderSnoozeMenu from "./ReminderSnoozeMenu";

function openAt(now: Date, fakeTimers = false) {
  vi.useFakeTimers({ toFake: fakeTimers ? ["Date", "setTimeout", "clearTimeout"] : ["Date"] });
  vi.setSystemTime(now);
  const onSnooze = vi.fn();
  render(<ReminderSnoozeMenu onSnooze={onSnooze} />);
  fireEvent.click(screen.getByRole("button", { name: t("reminder.snooze.action") }));
  return onSnooze;
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("reminder snooze shortcuts", () => {
  it.each([
    [8, 59, "reminder.snooze.thisMorning", 1, 9],
    [9, 0, "reminder.snooze.tomorrowMorning", 2, 9],
    [19, 59, "reminder.snooze.tonight", 1, 20],
    [20, 0, "reminder.snooze.tomorrowEvening", 2, 20],
  ] as const)("at %d:%d saves the visible shortcut", (hour, minute, label, day, targetHour) => {
    const onSnooze = openAt(new Date(2026, 11, 1, hour, minute));
    fireEvent.click(screen.getByText(t(label)));
    expect(onSnooze).toHaveBeenCalledWith({
      until: new Date(2026, 11, day, targetHour).toISOString(),
    });
  });

  it.each([
    ["reminder.snooze.fifteenMinutes", 15],
    ["reminder.snooze.oneHour", 60],
  ] as const)("counts the delay in %s from the click", (label, minutes) => {
    const onSnooze = openAt(new Date(2026, 11, 1, 23, 57));
    const clickedAt = new Date(2026, 11, 1, 23, 58);
    vi.setSystemTime(clickedAt);
    fireEvent.click(screen.getByText(t(label)));
    expect(onSnooze).toHaveBeenCalledWith({
      until: new Date(clickedAt.getTime() + minutes * 60_000).toISOString(),
    });
  });

  it("refreshes an open menu at midnight and saves the refreshed time", async () => {
    const onSnooze = openAt(new Date(2026, 11, 1, 23, 59, 59), true);
    expect(screen.getByText(t("reminder.snooze.tomorrowMorning"))).toBeInTheDocument();
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    expect(screen.queryByText(t("reminder.snooze.tomorrowMorning"))).toBeNull();
    fireEvent.click(screen.getByText(t("reminder.snooze.thisMorning")));
    expect(onSnooze).toHaveBeenCalledWith({ until: new Date(2026, 11, 2, 9).toISOString() });
  });

  it("saves the default custom time at the minute shown by the picker", () => {
    const onSnooze = openAt(new Date(2026, 11, 1, 20, 32, 15, 250));
    fireEvent.click(screen.getByText(t("reminder.snooze.custom")));
    expect(screen.getByRole("textbox")).toHaveValue("2026-12-01 21:32");
    fireEvent.click(screen.getByRole("button", { name: /保\s*存/ }));
    expect(onSnooze).toHaveBeenCalledWith({ until: new Date(2026, 11, 1, 21, 32).toISOString() });
  });
});
