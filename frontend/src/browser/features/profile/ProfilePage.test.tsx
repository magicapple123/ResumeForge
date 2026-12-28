// SPDX-License-Identifier: Apache-2.0
import { App as AntdApp } from "antd";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../../i18n";
import { PROFILE_SECTION_BY_KEY } from "../../core/contract";
import { BrowserError } from "../../core/errors";
import { BrowserPlatformProvider } from "../../platform/context";
import type { BrowserPlatform } from "../../platform/contracts";
import ProfilePage from "./ProfilePage";
import {
  deleteProfileEntry,
  listProfileEntries,
  saveProfileEntries,
  type ProfileEntryRecord,
} from "./repository";

vi.mock("./repository", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./repository")>();
  return {
    ...actual,
    listProfileEntries: vi.fn(),
    saveProfileEntries: vi.fn(),
    deleteProfileEntry: vi.fn(),
  };
});

const listMock = vi.mocked(listProfileEntries);
const saveMock = vi.mocked(saveProfileEntries);
const deleteMock = vi.mocked(deleteProfileEntry);
const platform = { db: {} } as unknown as BrowserPlatform;
const UPDATED_AT = "2026-12-28 13:42:30";

function renderPage() {
  return render(
    <AntdApp>
      <BrowserPlatformProvider platform={platform}>
        <ProfilePage />
      </BrowserPlatformProvider>
    </AntdApp>,
  );
}

function record(
  overrides: Partial<ProfileEntryRecord> &
    Pick<ProfileEntryRecord, "entryId" | "sectionKey" | "values">,
): ProfileEntryRecord {
  return { id: 1, sortOrder: 0, revision: 1, updatedAt: UPDATED_AT, ...overrides };
}

function sectionName(key: string): string {
  return PROFILE_SECTION_BY_KEY.get(key)?.name ?? key;
}

beforeEach(() => {
  listMock.mockReset();
  saveMock.mockReset();
  deleteMock.mockReset();
  listMock.mockResolvedValue([]);
});

afterEach(() => {
  window.history.replaceState(null, "", "/");
});

describe("ProfilePage", () => {
  it("shows loading, then the empty state with 13 built-in sections and a blank singleton draft", async () => {
    let resolveList!: (records: ProfileEntryRecord[]) => void;
    listMock.mockImplementation(
      () =>
        new Promise<ProfileEntryRecord[]>((resolve) => {
          resolveList = resolve;
        }),
    );
    renderPage();
    expect(screen.getByTestId("profile-page")).toBeInTheDocument();
    expect(screen.getByTestId("profile-loading")).toBeInTheDocument();
    resolveList([]);
    await waitFor(() => expect(screen.queryByTestId("profile-loading")).not.toBeInTheDocument());

    expect(screen.getByTestId("profile-empty")).toBeInTheDocument();
    expect(screen.getByTestId("profile-custom-notice")).toBeInTheDocument();
    expect(screen.getByTestId("profile-filled-count")).toHaveTextContent(
      t("browserProfile.header.filled", { count: 0 }),
    );
    expect(screen.getByTestId("profile-nav-mobile")).toBeInTheDocument();
    expect(screen.getByTestId("profile-nav-educations")).toHaveAttribute(
      "href",
      "#profile-section-educations",
    );
    expect(screen.queryByTestId("profile-unsaved-count")).not.toBeInTheDocument();
    expect(screen.getAllByTestId(/^profile-section-/)).toHaveLength(13);

    expect(screen.getByTestId("profile-entry-basic_info")).toBeInTheDocument();
    expect(screen.getByTestId("profile-field-basic_info.name")).toBeInTheDocument();
    expect(screen.getByTestId("profile-photo-input")).toHaveAttribute(
      "accept",
      "image/png,image/jpeg,image/webp",
    );
    expect(screen.getByTestId("profile-save-basic_info")).toBeDisabled();

    const emptyEducation = screen.getByTestId("profile-entry-educations");
    expect(within(emptyEducation).getByTestId("profile-add-educations")).toBeInTheDocument();
    expect(within(emptyEducation).getByText(t("browserProfile.empty.section"))).toBeInTheDocument();
  });

  it("shows errorText with a retry action when loading fails, then recovers", async () => {
    listMock.mockRejectedValueOnce(new BrowserError("storage.readFailed"));
    renderPage();
    const errorBox = await screen.findByTestId("profile-error");
    expect(within(errorBox).getByText(t("browserProfile.error.loadTitle"))).toBeInTheDocument();
    expect(
      within(errorBox).getByText(t("browserCommon.error.storageReadFailed")),
    ).toBeInTheDocument();

    listMock.mockResolvedValueOnce([]);
    fireEvent.click(
      within(errorBox).getByRole("button", { name: t("browserProfile.error.retryLoad") }),
    );
    await waitFor(() =>
      expect(screen.getByTestId("profile-section-basic_info")).toBeInTheDocument(),
    );
    expect(screen.queryByTestId("profile-error")).not.toBeInTheDocument();
    expect(listMock).toHaveBeenCalledTimes(2);
  });

  it("saves a new basic_info singleton (insert path) only after the user types", async () => {
    const savedId = "a".repeat(24);
    saveMock.mockImplementation(async (_db, sectionKey, entries) =>
      entries.map((entry, index) => ({
        id: index + 1,
        entryId: entry.entryId ?? savedId,
        sectionKey,
        sortOrder: index,
        values: { ...entry.values },
        revision: 1,
        updatedAt: UPDATED_AT,
      })),
    );
    renderPage();
    const nameInput = await screen.findByTestId("profile-field-basic_info.name");
    expect(screen.getByTestId("profile-save-basic_info")).toBeDisabled();
    fireEvent.change(nameInput, { target: { value: "Ada Lovelace" } });
    expect(screen.getByTestId("profile-unsaved-count")).toHaveTextContent(
      t("browserProfile.header.unsaved", { count: 1 }),
    );
    fireEvent.click(screen.getByTestId("profile-save-basic_info"));

    await waitFor(() => expect(saveMock).toHaveBeenCalledTimes(1));
    const [, savedSection, savedEntries] = saveMock.mock.calls[0];
    expect(savedSection).toBe("basic_info");
    expect(savedEntries).toHaveLength(1);
    expect(savedEntries[0].entryId).toBeNull();
    expect(savedEntries[0].values["basic_info.name"]).toBe("Ada Lovelace");

    expect(await screen.findByTestId("profile-saved")).toHaveTextContent(
      t("browserProfile.save.successTitle"),
    );
    expect(screen.queryByTestId("profile-unsaved-count")).not.toBeInTheDocument();
    expect(screen.queryByTestId("profile-save-basic_info")).toBeDisabled();
    expect(screen.getByTestId("profile-filled-count")).toHaveTextContent(
      t("browserProfile.header.filled", { count: 1 }),
    );
    expect(screen.getByTestId(`profile-entry-item-${savedId}`)).toBeInTheDocument();
    expect(screen.getByTestId("profile-field-basic_info.name")).toHaveValue("Ada Lovelace");
  });

  it("adds, saves and then hard-deletes a multi entry only after confirmation", async () => {
    const savedId = "b".repeat(24);
    saveMock.mockImplementation(async (_db, sectionKey, entries) =>
      entries.map((entry) => ({
        id: 5,
        entryId: entry.entryId ?? savedId,
        sectionKey,
        sortOrder: 0,
        values: { ...entry.values },
        revision: 1,
        updatedAt: UPDATED_AT,
      })),
    );
    deleteMock.mockResolvedValue(undefined);
    renderPage();
    await screen.findByTestId("profile-section-educations");
    fireEvent.click(
      within(screen.getByTestId("profile-entry-educations")).getByTestId("profile-add-educations"),
    );

    const school = await screen.findByTestId("profile-field-educations.school");
    expect(screen.getAllByTestId("profile-add-educations")).toHaveLength(1);
    expect(screen.getByTestId("profile-save-educations")).toBeDisabled();
    fireEvent.change(school, { target: { value: "University X" } });
    fireEvent.click(screen.getByTestId("profile-save-educations"));

    await waitFor(() => expect(saveMock).toHaveBeenCalledTimes(1));
    expect(saveMock.mock.calls[0][2][0].values["educations.school"]).toBe("University X");
    const deleteButton = await screen.findByTestId(`profile-delete-${savedId}`);
    expect(screen.getByTestId(`profile-entry-item-${savedId}`)).toBeInTheDocument();

    fireEvent.click(deleteButton);
    expect(await screen.findByText(t("browserProfile.delete.description"))).toBeInTheDocument();
    expect(deleteMock).not.toHaveBeenCalled();
    fireEvent.click(
      await screen.findByRole("button", { name: t("browserProfile.delete.confirm") }),
    );

    await waitFor(() =>
      expect(deleteMock).toHaveBeenCalledWith(platform.db, "educations", savedId),
    );
    await waitFor(() =>
      expect(screen.queryByTestId(`profile-entry-item-${savedId}`)).not.toBeInTheDocument(),
    );
    expect(
      within(screen.getByTestId("profile-entry-educations")).getByTestId("profile-add-educations"),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("profile-saved")).not.toBeInTheDocument();
  });

  it("keeps a failed save dirty and visible with errorText until the retry succeeds", async () => {
    const savedId = "c".repeat(24);
    saveMock.mockRejectedValueOnce(new BrowserError("storage.writeFailed"));
    renderPage();
    fireEvent.change(await screen.findByTestId("profile-field-basic_info.name"), {
      target: { value: "Grace" },
    });
    fireEvent.click(screen.getByTestId("profile-save-basic_info"));

    const alert = await screen.findByTestId("profile-save-error-basic_info");
    expect(
      within(alert).getByText(
        t("browserProfile.error.saveTitle", { section: sectionName("basic_info") }),
      ),
    ).toBeInTheDocument();
    expect(
      within(alert).getByText(t("browserCommon.error.storageWriteFailed")),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("profile-saved")).not.toBeInTheDocument();
    expect(screen.getByTestId("profile-unsaved-count")).toBeInTheDocument();
    expect(screen.getByTestId("profile-field-basic_info.name")).toHaveValue("Grace");
    expect(screen.getByTestId("profile-save-basic_info")).toBeEnabled();

    saveMock.mockImplementation(async (_db, sectionKey, entries) =>
      entries.map((entry) => ({
        id: 1,
        entryId: entry.entryId ?? savedId,
        sectionKey,
        sortOrder: 0,
        values: { ...entry.values },
        revision: 1,
        updatedAt: UPDATED_AT,
      })),
    );
    fireEvent.click(within(alert).getByTestId("profile-retry-save-basic_info"));
    await waitFor(() => expect(saveMock).toHaveBeenCalledTimes(2));
    expect(await screen.findByTestId("profile-saved")).toBeInTheDocument();
    expect(screen.queryByTestId("profile-save-error-basic_info")).not.toBeInTheDocument();
    expect(screen.getByTestId(`profile-entry-item-${savedId}`)).toBeInTheDocument();
  });

  it("clears a stale save error when the edit is reverted and nothing is left to retry", async () => {
    saveMock.mockRejectedValueOnce(new BrowserError("storage.writeFailed"));
    renderPage();
    const nameInput = await screen.findByTestId("profile-field-basic_info.name");
    fireEvent.change(nameInput, { target: { value: "Temporary" } });
    fireEvent.click(screen.getByTestId("profile-save-basic_info"));
    const alert = await screen.findByTestId("profile-save-error-basic_info");

    fireEvent.change(nameInput, { target: { value: "" } });
    expect(screen.queryByTestId("profile-unsaved-count")).not.toBeInTheDocument();
    fireEvent.click(within(alert).getByTestId("profile-retry-save-basic_info"));
    await waitFor(() =>
      expect(screen.queryByTestId("profile-save-error-basic_info")).not.toBeInTheDocument(),
    );
    expect(saveMock).toHaveBeenCalledTimes(1);
  });

  it("keeps an entry when delete fails and retries the delete", async () => {
    const entryId = "f".repeat(24);
    listMock.mockResolvedValue([
      record({ entryId, sectionKey: "skills", values: { "skills.name": "Go" } }),
    ]);
    deleteMock.mockRejectedValueOnce(new BrowserError("storage.writeFailed"));
    renderPage();
    fireEvent.click(await screen.findByTestId(`profile-delete-${entryId}`));
    fireEvent.click(
      await screen.findByRole("button", { name: t("browserProfile.delete.confirm") }),
    );

    const alert = await screen.findByTestId("profile-delete-error-skills");
    expect(
      within(alert).getByText(t("browserCommon.error.storageWriteFailed")),
    ).toBeInTheDocument();
    expect(screen.getByTestId(`profile-entry-item-${entryId}`)).toBeInTheDocument();

    deleteMock.mockResolvedValueOnce(undefined);
    fireEvent.click(within(alert).getByTestId("profile-retry-delete-skills"));
    await waitFor(() => expect(deleteMock).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(screen.queryByTestId(`profile-entry-item-${entryId}`)).not.toBeInTheDocument(),
    );
    expect(screen.queryByTestId("profile-delete-error-skills")).not.toBeInTheDocument();
  });

  it("loads existing entries and submits only the changed one", async () => {
    const firstId = "d".repeat(24);
    const secondId = "e".repeat(24);
    listMock.mockResolvedValue([
      record({
        id: 1,
        entryId: firstId,
        sectionKey: "educations",
        sortOrder: 0,
        values: { "educations.school": "Old School" },
        updatedAt: "2026-12-28 09:00:00",
      }),
      record({
        id: 2,
        entryId: secondId,
        sectionKey: "educations",
        sortOrder: 1,
        values: { "educations.school": "Other" },
        updatedAt: "2026-12-28 10:00:00",
      }),
    ]);
    saveMock.mockImplementation(async (_db, sectionKey, entries) =>
      entries.map((entry) => ({
        id: 2,
        entryId: entry.entryId ?? secondId,
        sectionKey,
        sortOrder: 1,
        values: { ...entry.values },
        revision: 2,
        updatedAt: UPDATED_AT,
      })),
    );
    renderPage();
    const inputs = await screen.findAllByTestId("profile-field-educations.school");
    expect(inputs).toHaveLength(2);
    expect(inputs[0]).toHaveValue("Old School");
    expect(screen.getByTestId("profile-last-saved-educations")).toBeInTheDocument();
    expect(screen.getByTestId("profile-save-educations")).toBeDisabled();

    fireEvent.change(inputs[1], { target: { value: "Other Updated" } });
    fireEvent.click(screen.getByTestId("profile-save-educations"));
    await waitFor(() => expect(saveMock).toHaveBeenCalledTimes(1));
    expect(saveMock.mock.calls[0][2]).toHaveLength(1);
    expect(saveMock.mock.calls[0][2][0].entryId).toBe(secondId);
    expect(saveMock.mock.calls[0][2][0].values["educations.school"]).toBe("Other Updated");
    expect(await screen.findByTestId("profile-saved")).toBeInTheDocument();
    expect(screen.getByTestId(`profile-entry-item-${firstId}`)).toBeInTheDocument();
    expect(screen.getByTestId(`profile-entry-item-${secondId}`)).toBeInTheDocument();
  });

  it("keeps free-text values in an AutoComplete enum field and saves them", async () => {
    const entryId = "1".repeat(24);
    const enumField = PROFILE_SECTION_BY_KEY.get("experiences")?.fields.find(
      (field) => field.key === "work_type",
    );
    const initialValue = enumField?.enumSuggestions[0] ?? "";
    listMock.mockResolvedValue([
      record({
        entryId,
        sectionKey: "experiences",
        values: { "experiences.work_type": initialValue },
      }),
    ]);
    saveMock.mockImplementation(async (_db, sectionKey, entries) =>
      entries.map((entry) => ({
        id: 1,
        entryId: entry.entryId ?? entryId,
        sectionKey,
        sortOrder: 0,
        values: { ...entry.values },
        revision: 2,
        updatedAt: UPDATED_AT,
      })),
    );
    renderPage();
    const workType = await screen.findByTestId("profile-field-experiences.work_type");
    expect(workType).toHaveValue(initialValue);
    fireEvent.change(workType, { target: { value: "Remote internship" } });
    expect(screen.getByTestId("profile-unsaved-count")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("profile-save-experiences"));
    await waitFor(() => expect(saveMock).toHaveBeenCalledTimes(1));
    expect(saveMock.mock.calls[0][2][0].values["experiences.work_type"]).toBe("Remote internship");
    expect(await screen.findByTestId("profile-saved")).toBeInTheDocument();
  });

  it("opens a deep-linked section from the hash and marks it active", async () => {
    window.history.replaceState(null, "", "#profile-section-educations");
    renderPage();
    await screen.findByTestId("profile-section-educations");
    await waitFor(() =>
      expect(document.getElementById("profile-section-title-educations")).toHaveFocus(),
    );
    expect(screen.getByTestId("profile-nav-educations")).toHaveAttribute(
      "aria-current",
      "location",
    );
  });

  it("lands on a search-linked query entry and clears the query on manual navigation", async () => {
    const entryId = "2".repeat(24);
    listMock.mockResolvedValue([
      record({
        entryId,
        sectionKey: "educations",
        values: { "educations.school": "Target School" },
      }),
    ]);
    window.history.replaceState(null, "", `/?section=educations&entry=${entryId}`);
    renderPage();
    const entry = await screen.findByTestId(`profile-entry-item-${entryId}`);
    await waitFor(() => expect(entry).toHaveFocus());
    expect(screen.getByTestId("profile-nav-educations")).toHaveAttribute(
      "aria-current",
      "location",
    );
    expect(screen.getByTestId("profile-field-educations.school")).toHaveValue("Target School");

    fireEvent.click(screen.getByTestId("profile-nav-skills"));
    await waitFor(() => expect(window.location.search).toBe(""));
    expect(window.location.hash).toBe("#profile-section-skills");
    expect(document.getElementById("profile-section-title-skills")).toHaveFocus();
  });
});
