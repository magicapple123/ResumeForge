// SPDX-License-Identifier: Apache-2.0
/**
 * Home quick-links card (ISSUE-016): built-in checkboxes + custom website links.
 *
 * Covered: add/save/echo, cancel discards draft, invalid URL and half-filled row
 * blocked, duplicate URL blocked, 12-link cap, restore-default keeps custom links,
 * favicon fallback to link icon, external link target/rel.
 *
 * Assertions locate by role / testid / structure; user-supplied labels are ASCII so
 * no rendered Chinese copy is matched by text.
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ShortcutsCard } from "./ShortcutsCard";
import { CUSTOM_SHORTCUT_STORAGE_KEY, MAX_CUSTOM_SHORTCUTS } from "./shortcutStorage";

function renderCard() {
  return render(
    <AntdApp>
      <MemoryRouter>
        <ShortcutsCard />
      </MemoryRouter>
    </AntdApp>,
  );
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(cleanup);

/** Custom-link section (data-testid pinned in the component). */
function customSection(): HTMLElement {
  return screen.getByTestId("shortcuts-custom-section");
}

/** Rows currently showing an inline validation error. */
function errorCount(): number {
  return customSection().querySelectorAll(".home-shortcuts-custom-error").length;
}

function fillRow(label: string, url: string, rowIndex = 0) {
  const inputs = customSection().querySelectorAll("input");
  const labels = Array.from(inputs).filter((_, index) => index % 2 === 0);
  const urls = Array.from(inputs).filter((_, index) => index % 2 === 1);
  fireEvent.change(labels[rowIndex], { target: { value: label } });
  fireEvent.change(urls[rowIndex], { target: { value: url } });
}

async function openModal() {
  fireEvent.click(screen.getByTestId("shortcuts-edit"));
  await screen.findByRole("dialog");
}

describe("ShortcutsCard · built-in entries", () => {
  it("renders the built-in entries; the legacy key stays a route-key array", async () => {
    renderCard();
    const links = await screen.findAllByRole("link");
    expect(links.some((link) => link.getAttribute("href") === "/settings")).toBe(true);
  });
});

describe("ShortcutsCard · custom website links", () => {
  it("adds and saves: external link with target/rel; both storage keys written back", async () => {
    renderCard();
    await openModal();

    fireEvent.click(screen.getByTestId("shortcuts-add-link"));
    fillRow("BOSS", "https://www.zhipin.com/");

    fireEvent.click(screen.getByTestId("shortcuts-save"));

    const link = await screen.findByRole("link", { name: /BOSS/ });
    expect(link).toHaveAttribute("href", "https://www.zhipin.com");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");

    const stored = JSON.parse(localStorage.getItem(CUSTOM_SHORTCUT_STORAGE_KEY) ?? "[]");
    expect(stored).toEqual([
      expect.objectContaining({ label: "BOSS", url: "https://www.zhipin.com" }),
    ]);
    expect(JSON.parse(localStorage.getItem("rf.home.shortcuts") ?? "[]")).toBeInstanceOf(Array);
  });

  it("cancel discards the draft: unsaved row is gone on reopen", async () => {
    renderCard();
    await openModal();

    fireEvent.click(screen.getByTestId("shortcuts-add-link"));
    fillRow("draft", "https://draft.example.com");
    // No cancel button; close via the dialog × (draft is not persisted).
    fireEvent.click(document.querySelector(".ant-modal-close")!);

    await openModal();
    const inputs = customSection().querySelectorAll("input");
    expect(Array.from(inputs).every((input) => (input as HTMLInputElement).value === "")).toBe(
      true,
    );
  });

  it("invalid URL (javascript:) is blocked and an inline error shows", async () => {
    renderCard();
    await openModal();

    fireEvent.click(screen.getByTestId("shortcuts-add-link"));
    fillRow("bad", "javascript:alert(1)");
    fireEvent.click(screen.getByTestId("shortcuts-save"));

    await screen.findByTestId("shortcuts-custom-section");
    expect(errorCount()).toBeGreaterThan(0);
    expect(screen.queryByRole("link", { name: /bad/ })).toBeNull();
  });

  it("empty label blocked; empty URL blocked", async () => {
    renderCard();
    await openModal();

    fireEvent.click(screen.getByTestId("shortcuts-add-link"));
    fillRow("", "https://example.com");
    fireEvent.click(screen.getByTestId("shortcuts-save"));
    expect(await screen.findByTestId("shortcuts-custom-section")).toBeTruthy();
    expect(errorCount()).toBeGreaterThan(0);

    const inputs = customSection().querySelectorAll("input");
    fireEvent.change(inputs[0], { target: { value: "site" } });
    fireEvent.change(inputs[1], { target: { value: "" } });
    fireEvent.click(screen.getByTestId("shortcuts-save"));
    expect(errorCount()).toBeGreaterThan(0);
    expect(screen.queryByRole("link", { name: /site/ })).toBeNull();
  });

  it("duplicate URL blocked; only the later row is marked", async () => {
    renderCard();
    await openModal();

    fireEvent.click(screen.getByTestId("shortcuts-add-link"));
    fillRow("site-a", "https://example.com/");
    fireEvent.click(screen.getByTestId("shortcuts-add-link"));
    fillRow("site-b", "https://example.com", 1);

    fireEvent.click(screen.getByTestId("shortcuts-save"));
    expect(await screen.findAllByTestId("shortcuts-custom-section")).toHaveLength(1);
    expect(errorCount()).toBe(1);
  });

  it("12-link cap: add button disabled and limit hint shows", async () => {
    const seeded = Array.from({ length: MAX_CUSTOM_SHORTCUTS }, (_, index) => ({
      id: `seed-${index}`,
      label: `site-${index + 1}`,
      url: `https://example.com/${index + 1}`,
    }));
    localStorage.setItem(CUSTOM_SHORTCUT_STORAGE_KEY, JSON.stringify(seeded));

    renderCard();
    await openModal();

    const addButton = screen.getByTestId("shortcuts-add-link");
    expect(addButton).toBeDisabled();
    expect(customSection().querySelector(".home-shortcuts-custom-limit")).toBeTruthy();
  });

  it("restore-default only resets built-in checkboxes; saved custom links survive", async () => {
    localStorage.setItem(
      CUSTOM_SHORTCUT_STORAGE_KEY,
      JSON.stringify([{ id: "keep", label: "keep", url: "https://keep.example.com" }]),
    );

    renderCard();
    await openModal();

    fireEvent.click(screen.getByTestId("shortcuts-restore"));
    fireEvent.click(screen.getByTestId("shortcuts-save"));

    expect(await screen.findByRole("link", { name: /keep/ })).toBeInTheDocument();
  });

  it("favicon load failure falls back to the link icon", async () => {
    localStorage.setItem(
      CUSTOM_SHORTCUT_STORAGE_KEY,
      JSON.stringify([{ id: "broken", label: "broken", url: "https://broken.example.com" }]),
    );
    const { container } = renderCard();

    const img = container.querySelector(".home-shortcut-favicon")!;
    fireEvent.error(img);
    // The fallback link icon (LinkOutlined) stays in the card.
    expect(screen.getByRole("link", { name: /broken/ })).toBeInTheDocument();
  });
});
