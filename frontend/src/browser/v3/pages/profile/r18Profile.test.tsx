// SPDX-License-Identifier: Apache-2.0
/** R18 profile page: multi-entry add/reorder/delete, hide & restore fields, real persistence. */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type ReactNode, useMemo, useState } from "react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import { PROFILE_SECTION_BY_KEY, type ProfileFieldContract } from "../../../core/contract";
import { loadHiddenProfileFieldIds } from "../../../domain/profileEntries";
import { listProfileEntries, saveProfileEntries } from "../../../features/profile/repository";
import type { BrowserPlatform } from "../../../platform/contracts";
import { BrowserPlatformProvider } from "../../../platform/context";
import { closeConnection, openWorkspace, type Workspace } from "../../../test/env";
import { loadProfileRows } from "../resumes/workbenchSource";
import { V3Context, type V3ContextValue } from "../../ui/context";
import ProfilePage from "./ProfilePage";

let ws: Workspace;
let platform: BrowserPlatform;

beforeAll(async () => {
  ws = await openWorkspace();
  platform = { db: ws.db } as unknown as BrowserPlatform;
}, 60000);

afterAll(() => {
  if (ws) closeConnection(ws);
});

beforeEach(async () => {
  await ws.db.run("DELETE FROM profile_entry");
  await ws.db.run("DELETE FROM profile_field_preference");
});

afterEach(() => {
  window.history.replaceState(null, "", "/");
});

function Harness({ children }: { children: ReactNode }) {
  const { message } = AntdApp.useApp();
  const [refreshKey, setRefreshKey] = useState(0);
  const value = useMemo<V3ContextValue>(
    () => ({
      path: "/profile",
      tab: null,
      go: () => undefined,
      open: () => undefined,
      close: () => undefined,
      overlay: null,
      small: false,
      narrow: false,
      mode: "light",
      setMode: () => undefined,
      refreshKey,
      refresh: () => setRefreshKey((key) => key + 1),
      message,
    }),
    [message, refreshKey],
  );
  return <V3Context.Provider value={value}>{children}</V3Context.Provider>;
}

function renderProfile(section: string) {
  window.history.replaceState(null, "", `/profile?section=${section}`);
  return render(
    <AntdApp>
      <BrowserPlatformProvider platform={platform}>
        <Harness>
          <ProfilePage />
        </Harness>
      </BrowserPlatformProvider>
    </AntdApp>,
  );
}

function fieldOf(sectionKey: string, fieldId: string): ProfileFieldContract {
  const field = PROFILE_SECTION_BY_KEY.get(sectionKey)?.fields.find(
    (item) => item.fieldId === fieldId,
  );
  if (!field) throw new Error(`missing field ${fieldId}`);
  return field;
}

function byName(label: string): RegExp {
  // antd inserts a space between two-character Chinese button labels.
  const chars = label.trim().split("");
  const pattern = chars.map((char) => char.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s*");
  return new RegExp(pattern);
}

async function savedSchools(): Promise<string[]> {
  const rows = (await listProfileEntries(ws.db)).filter(
    (entry) => entry.sectionKey === "educations",
  );
  return rows.map((entry) => entry.values["educations.school"] ?? "");
}

describe("R18 ProfilePage multi-entry flows", () => {
  it("adds, saves, reorders and deletes education entries against the real database", async () => {
    const section = PROFILE_SECTION_BY_KEY.get("educations")!;
    const school = fieldOf("educations", "educations.school");
    renderProfile("educations");
    await waitFor(() =>
      expect(screen.getByRole("button", { name: byName(V3.s_b9f3eb29) })).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByRole("button", { name: byName(V3.s_b9f3eb29) }));
    const addButton = await screen.findByRole("button", { name: byName(V3.s_1808fbb0) });
    fireEvent.click(addButton);
    await waitFor(() =>
      expect(screen.getAllByRole("textbox", { name: school.label })).toHaveLength(1),
    );
    // The empty-state add button is replaced by the list footer button after the first row.
    fireEvent.click(screen.getByRole("button", { name: byName(V3.s_1808fbb0) }));
    await waitFor(() =>
      expect(screen.getAllByRole("textbox", { name: school.label })).toHaveLength(2),
    );
    const inputs = screen.getAllByRole("textbox", { name: school.label });
    fireEvent.change(inputs[0], { target: { value: "甲大学" } }); // i18n-ok: 测试夹具数据
    fireEvent.change(inputs[1], { target: { value: "乙大学" } }); // i18n-ok: 测试夹具数据
    fireEvent.click(screen.getByRole("button", { name: byName(V3.s_43821acd) }));
    await waitFor(async () => expect(await savedSchools()).toEqual(["甲大学", "乙大学"])); // i18n-ok: 测试夹具数据

    // Reorder while editing and save: stored sort_order follows the moved list.
    fireEvent.click(screen.getByRole("button", { name: byName(V3.s_b9f3eb29) }));
    const moveUp = await screen.findByRole("button", {
      name: `${V3.lite_move_up} ${section.name} 2`,
    });
    const values = () =>
      screen
        .getAllByRole("textbox", { name: school.label })
        .map((input) => (input as HTMLInputElement).value);
    fireEvent.click(moveUp);
    await waitFor(() => expect(values()).toEqual(["乙大学", "甲大学"])); // i18n-ok: 测试夹具数据
    fireEvent.click(screen.getByRole("button", { name: byName(V3.s_43821acd) }));
    await waitFor(async () => expect(await savedSchools()).toEqual(["乙大学", "甲大学"])); // i18n-ok: 测试夹具数据
    await waitFor(() => expect(values()).toEqual(["乙大学", "甲大学"])); // i18n-ok: 测试夹具数据
    const orders = (await listProfileEntries(ws.db))
      .filter((entry) => entry.sectionKey === "educations")
      .map((entry) => entry.sortOrder);
    expect(orders).toEqual([0, 1]);

    // Cancel after moving restores the stored order and does not persist.
    fireEvent.click(screen.getByRole("button", { name: byName(V3.s_b9f3eb29) }));
    fireEvent.click(
      await screen.findByRole("button", { name: `${V3.lite_move_up} ${section.name} 2` }),
    );
    fireEvent.click(screen.getByRole("button", { name: byName(V3.s_37be2581) }));
    expect(await savedSchools()).toEqual(["乙大学", "甲大学"]); // i18n-ok: 测试夹具数据

    // Delete the first entry only after confirmation; the other stays.
    fireEvent.click(screen.getByRole("button", { name: byName(V3.s_b9f3eb29) }));
    const heads = await waitFor(() => {
      const nodes = document.querySelectorAll(".pfEntryHead");
      expect(nodes).toHaveLength(2);
      return Array.from(nodes) as HTMLElement[];
    });
    fireEvent.click(within(heads[0]).getByRole("button", { name: byName(V3.s_b0228f55) }));
    const pop = await waitFor(() => {
      const el = document.querySelector(".ant-popover") as HTMLElement | null;
      expect(el).not.toBeNull();
      return el as HTMLElement;
    });
    const confirmButtons = within(pop).getAllByRole("button");
    fireEvent.click(confirmButtons[confirmButtons.length - 1]);
    await waitFor(async () => expect(await savedSchools()).toEqual(["甲大学"])); // i18n-ok: 测试夹具数据
  });
});

describe("R18 ProfilePage hidden fields", () => {
  it("hides and restores a field, persists the preference and filters the fill source", async () => {
    const phone = fieldOf("basic_info", "basic_info.phone");
    const sentinel = "HIDDEN_SENTINEL_13900001111";
    await saveProfileEntries(ws.db, "basic_info", [
      {
        values: {
          "basic_info.name": "张三",
          "basic_info.phone": sentinel,
          "basic_info.email": "zhang@example.com",
        },
      },
    ]);
    renderProfile("basic_info");
    await waitFor(() =>
      expect(screen.getByRole("textbox", { name: phone.label })).toHaveValue(sentinel),
    );
    fireEvent.click(screen.getByRole("button", { name: byName(V3.s_b9f3eb29) }));
    fireEvent.click(await screen.findByRole("button", { name: `${V3.lite_hide} ${phone.label}` }));
    await waitFor(async () =>
      expect(await loadHiddenProfileFieldIds(ws.db)).toEqual(new Set(["basic_info.phone"])),
    );
    await waitFor(() =>
      expect(screen.queryByRole("textbox", { name: phone.label })).not.toBeInTheDocument(),
    );
    // Hidden value stays in profile_entry but is filtered out of the resume fill source.
    const stored = await ws.db.get<{ values: string }>(
      'SELECT "values" AS "values" FROM profile_entry WHERE section_key = ?',
      ["basic_info"],
    );
    expect(stored?.values).toContain(sentinel);
    expect(JSON.stringify(await loadProfileRows(ws.db))).not.toContain(sentinel);

    const showButton = await screen.findByRole("button", {
      name: `${V3.lite_show} ${phone.label}`,
    });
    fireEvent.click(showButton);
    await waitFor(async () => expect(await loadHiddenProfileFieldIds(ws.db)).toEqual(new Set()));
    await waitFor(() =>
      expect(screen.getByRole("textbox", { name: phone.label })).toHaveValue(sentinel),
    );
    expect(JSON.stringify(await loadProfileRows(ws.db))).toContain(sentinel);
  });

  it("rejects saving basic_info without a name and recovers without losing edits", async () => {
    const name = fieldOf("basic_info", "basic_info.name");
    const phone = fieldOf("basic_info", "basic_info.phone");
    renderProfile("basic_info");
    await waitFor(() =>
      expect(screen.getByRole("button", { name: byName(V3.s_b9f3eb29) })).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole("button", { name: byName(V3.s_b9f3eb29) }));
    fireEvent.change(await screen.findByRole("textbox", { name: phone.label }), {
      target: { value: "13800002222" },
    });
    fireEvent.click(screen.getByRole("button", { name: byName(V3.s_43821acd) }));
    await waitFor(() => {
      const input = screen.getByRole("textbox", { name: name.label });
      expect(input.className).toContain("ant-input-status-error");
    });
    expect((await listProfileEntries(ws.db)).length).toBe(0);
    expect(screen.getByRole("textbox", { name: phone.label })).toHaveValue("13800002222");

    fireEvent.change(screen.getByRole("textbox", { name: name.label }), {
      target: { value: "李四" },
    });
    fireEvent.click(screen.getByRole("button", { name: byName(V3.s_43821acd) }));
    await waitFor(async () => {
      const rows = await listProfileEntries(ws.db);
      expect(rows[0]?.values["basic_info.name"]).toBe("李四");
      expect(rows[0]?.values["basic_info.phone"]).toBe("13800002222");
    });

    // A fresh mount (page reload) restores the saved values from SQLite.
    cleanup();
    renderProfile("basic_info");
    await waitFor(() =>
      expect(screen.getByRole("textbox", { name: name.label })).toHaveValue("李四"),
    );
    expect(screen.getByRole("textbox", { name: phone.label })).toHaveValue("13800002222");
  });
});
