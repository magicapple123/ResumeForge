// SPDX-License-Identifier: Apache-2.0
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { App } from "antd";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import zhTracker from "../../../i18n/messages/browser/zh-CN.tracker";
import type { BrowserPlatform } from "../../platform/contracts";
import { BrowserPlatformProvider } from "../../platform/context";
import {
  TrackDuplicateError,
  createTrack,
  deleteTrack,
  listJobOptions,
  listResumeOptions,
  listTrackEvents,
  listTracks,
  quickChangeTrackStatus,
  updateTrack,
  type TrackRow,
} from "./repository";
import {
  completeReminder,
  createReminder,
  deleteReminder,
  listReminders,
  listRemindersForTrack,
  reopenReminder,
  updateReminder,
  type ReminderRow,
} from "./reminderRepository";
import TrackerPage from "./TrackerPage";
import { localInputToUtcStamp } from "./trackerUtils";

vi.mock("./repository", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./repository")>();
  return {
    ...actual,
    listTracks: vi.fn(),
    listTrackEvents: vi.fn(),
    listJobOptions: vi.fn(),
    listResumeOptions: vi.fn(),
    createTrack: vi.fn(),
    updateTrack: vi.fn(),
    quickChangeTrackStatus: vi.fn(),
    deleteTrack: vi.fn(),
  };
});

vi.mock("./reminderRepository", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./reminderRepository")>();
  return {
    ...actual,
    listReminders: vi.fn(),
    listRemindersForTrack: vi.fn(),
    createReminder: vi.fn(),
    updateReminder: vi.fn(),
    completeReminder: vi.fn(),
    reopenReminder: vi.fn(),
    deleteReminder: vi.fn(),
  };
});

const platform = {
  db: { id: "fake-db" },
  datasets: { subscribe: () => () => undefined },
} as unknown as BrowserPlatform;

function makeTrack(overrides: Partial<TrackRow> = {}): TrackRow {
  return {
    id: 1,
    company: "Acme",
    title: "Backend Intern",
    status: "applied",
    stage_note: "Round 1",
    applied_at: "2026-12-20",
    status_date: "2026-12-21",
    next_action: "Follow up",
    next_action_date: "2099-01-01",
    note: "Note body",
    evidence: "",
    job_id: null,
    resume_id: null,
    resume_title: "",
    channel: "referral",
    link: "https://example.com/apply",
    source: "manual",
    created_at: "2026-12-20 10:00:00",
    updated_at: "2026-12-21 10:00:00",
    deleted_at: null,
    ...overrides,
  };
}

function makeReminder(overrides: Partial<ReminderRow> = {}): ReminderRow {
  return {
    id: 1,
    title: "Interview",
    remind_at: "2099-01-02 01:30:00",
    kind: "interview",
    status: "active",
    track_id: null,
    job_id: null,
    resume_id: null,
    note: "",
    recurrence: "none",
    recurrence_until: null,
    last_notified_at: null,
    external_resume_id: null,
    source_mail_message_id: null,
    created_at: "2026-12-20 10:00:00",
    updated_at: "2026-12-20 10:00:00",
    deleted_at: null,
    occurrence_status: "pending",
    ...overrides,
  };
}

function renderPage(entry = "/tracker") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <App>
        <BrowserPlatformProvider platform={platform}>
          <TrackerPage />
        </BrowserPlatformProvider>
      </App>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.mocked(listTracks).mockReset().mockResolvedValue([makeTrack()]);
  vi.mocked(listTrackEvents).mockReset().mockResolvedValue([]);
  vi.mocked(listJobOptions).mockReset().mockResolvedValue([]);
  vi.mocked(listResumeOptions).mockReset().mockResolvedValue([]);
  vi.mocked(createTrack).mockReset().mockResolvedValue(2);
  vi.mocked(updateTrack)
    .mockReset()
    .mockResolvedValue({ statusChanged: false, previousStatus: "applied" });
  vi.mocked(quickChangeTrackStatus).mockReset().mockResolvedValue({ changed: true });
  vi.mocked(deleteTrack).mockReset().mockResolvedValue(true);
  vi.mocked(listReminders).mockReset().mockResolvedValue([makeReminder()]);
  vi.mocked(listRemindersForTrack).mockReset().mockResolvedValue([]);
  vi.mocked(createReminder).mockReset().mockResolvedValue(2);
  vi.mocked(updateReminder).mockReset().mockResolvedValue(undefined);
  vi.mocked(completeReminder).mockReset().mockResolvedValue(undefined);
  vi.mocked(reopenReminder).mockReset().mockResolvedValue(true);
  vi.mocked(deleteReminder).mockReset().mockResolvedValue(true);
});

describe("TrackerPage", () => {
  it("renders track cards, summary stats and toolbar controls from live rows", async () => {
    renderPage();
    expect(await screen.findByTestId("track-card-1")).toBeInTheDocument();
    expect(screen.getByTestId("tracker-page")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 1, name: zhTracker["browserTracker.page.title"] }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("group", { name: zhTracker["browserTracker.summary.tracksAria"] }),
    ).toBeInTheDocument();
    expect(screen.getByTestId("tracker-search")).toBeInTheDocument();
    expect(screen.getByTestId("tracker-add-track")).toBeInTheDocument();
    expect(screen.getByTestId("tracker-add-reminder")).toBeInTheDocument();
    expect(screen.getByTestId("tracker-tab-tracks")).toBeInTheDocument();
    expect(screen.getByTestId("tracker-tab-reminders")).toBeInTheDocument();
    expect(screen.getByTestId("track-status-quick-1")).toBeInTheDocument();
    expect(screen.getByTestId("track-history-1")).toBeInTheDocument();
    expect(screen.getByTestId("track-edit-1")).toBeInTheDocument();
    expect(screen.getByTestId("track-delete-1")).toBeInTheDocument();
    expect(screen.getByTestId("tracker-stat-total")).toHaveTextContent("1");
    expect(screen.getByTestId("tracker-stat-active")).toHaveTextContent("1");
  });

  it("creates a track through the modal and refreshes the list", async () => {
    renderPage();
    await screen.findByTestId("track-card-1");
    fireEvent.click(screen.getByTestId("tracker-add-track"));
    expect(await screen.findByTestId("track-form-modal")).toBeInTheDocument();
    fireEvent.change(screen.getByTestId("track-company-input"), { target: { value: "Globex" } });
    fireEvent.change(screen.getByTestId("track-title-input"), {
      target: { value: "Platform Engineer" },
    });
    fireEvent.click(screen.getByTestId("track-save-button"));
    await waitFor(() => expect(vi.mocked(createTrack)).toHaveBeenCalledTimes(1));
    const [db, input] = vi.mocked(createTrack).mock.calls[0];
    expect(db).toBe(platform.db);
    expect(input).toMatchObject({
      company: "Globex",
      title: "Platform Engineer",
      status: "applied",
      channel: "unknown",
      link: "",
    });
    await waitFor(() => expect(screen.queryByTestId("track-form-modal")).not.toBeInTheDocument());
    expect(vi.mocked(listTracks).mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it("offers to edit the existing record when a duplicate key is rejected", async () => {
    vi.mocked(createTrack).mockRejectedValueOnce(new TrackDuplicateError(1, false));
    renderPage();
    await screen.findByTestId("track-card-1");
    fireEvent.click(screen.getByTestId("tracker-add-track"));
    await screen.findByTestId("track-form-modal");
    fireEvent.change(screen.getByTestId("track-company-input"), { target: { value: "Acme" } });
    fireEvent.change(screen.getByTestId("track-title-input"), {
      target: { value: "Backend Intern" },
    });
    fireEvent.click(screen.getByTestId("track-save-button"));
    expect(await screen.findByTestId("track-duplicate-alert")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("track-edit-existing-button"));
    await waitFor(() => expect(screen.getByTestId("track-company-input")).toHaveValue("Acme"));
  });

  it("requires confirmation before deleting a track", async () => {
    vi.mocked(listTracks)
      .mockReset()
      .mockResolvedValueOnce([makeTrack()])
      .mockResolvedValue([makeTrack()]);
    renderPage();
    await screen.findByTestId("track-card-1");
    fireEvent.click(screen.getByTestId("track-delete-1"));
    expect(await screen.findByTestId("track-delete-confirm-modal")).toBeInTheDocument();
    expect(screen.getByTestId("track-delete-confirm-button")).toBeInTheDocument();
    expect(vi.mocked(deleteTrack)).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("track-delete-confirm-button"));
    await waitFor(() => expect(vi.mocked(deleteTrack)).toHaveBeenCalledWith(platform.db, 1));
    await waitFor(() =>
      expect(screen.queryByTestId("track-delete-confirm-modal")).not.toBeInTheDocument(),
    );
  });

  it("lists reminders, completes one and stores a new reminder as a UTC stamp", async () => {
    renderPage("/tracker?tab=reminders");
    expect(await screen.findByTestId("reminder-card-1")).toBeInTheDocument();
    expect(screen.getByTestId("reminder-state-1")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("reminder-complete-1"));
    await waitFor(() => expect(vi.mocked(completeReminder)).toHaveBeenCalledWith(platform.db, 1));
    fireEvent.click(screen.getByTestId("reminder-add-button"));
    expect(await screen.findByTestId("reminder-form-modal")).toBeInTheDocument();
    fireEvent.change(screen.getByTestId("reminder-title-input"), {
      target: { value: "Final interview" },
    });
    const localValue = "2026-12-29T09:30";
    fireEvent.change(screen.getByTestId("reminder-at-input"), { target: { value: localValue } });
    fireEvent.click(screen.getByTestId("reminder-save-button"));
    await waitFor(() => expect(vi.mocked(createReminder)).toHaveBeenCalledTimes(1));
    const [, input] = vi.mocked(createReminder).mock.calls[0];
    expect(input.title).toBe("Final interview");
    expect(input.remind_at).toBe(localInputToUtcStamp(localValue));
    expect(input.kind).toBe("other");
    expect(input.track_id).toBeNull();
  });

  it("opens the read-only history drawer from ?track= and loads events", async () => {
    renderPage("/tracker?track=1");
    expect(await screen.findByTestId("track-history-drawer")).toBeInTheDocument();
    await waitFor(() => expect(vi.mocked(listTrackEvents)).toHaveBeenCalledWith(platform.db, 1));
    await waitFor(() =>
      expect(vi.mocked(listRemindersForTrack)).toHaveBeenCalledWith(platform.db, 1),
    );
  });

  it("opens the reminder edit modal from ?reminder= and switches to the reminders tab", async () => {
    renderPage("/tracker?reminder=1");
    expect(await screen.findByTestId("reminder-form-modal")).toBeInTheDocument();
    expect(screen.getByTestId("reminder-title-input")).toHaveValue("Interview");
    expect(screen.getByTestId("tracker-tab-reminders")).toBeInTheDocument();
  });

  it("does not stack the history drawer under a reminder deep link", async () => {
    renderPage("/tracker?track=1&reminder=1");
    expect(await screen.findByTestId("reminder-form-modal")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByTestId("track-history-drawer")).not.toBeInTheDocument(),
    );
  });

  it("applies search and status filters from the URL and clears them", async () => {
    vi.mocked(listTracks).mockResolvedValue([
      makeTrack({ id: 1, company: "Acme", status: "applied" }),
      makeTrack({ id: 2, company: "Globex", status: "interview" }),
    ]);
    renderPage("/tracker?q=globex&status=interview");
    expect(await screen.findByTestId("track-card-2")).toBeInTheDocument();
    expect(screen.queryByTestId("track-card-1")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("tracker-clear-filters"));
    expect(await screen.findByTestId("track-card-1")).toBeInTheDocument();
    expect(screen.getByTestId("tracker-track-count")).toHaveTextContent("2");
  });

  it("shows an error state with retry when loading fails", async () => {
    vi.mocked(listTracks)
      .mockRejectedValueOnce(new Error("storage down"))
      .mockResolvedValue([makeTrack()]);
    renderPage();
    const errorBox = await screen.findByTestId("tracker-error");
    fireEvent.click(within(errorBox).getByRole("button"));
    expect(await screen.findByTestId("track-card-1")).toBeInTheDocument();
  });
});
