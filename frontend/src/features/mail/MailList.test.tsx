// SPDX-License-Identifier: Apache-2.0
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import MailList from "./MailList";
import { makeList, makeLocalDraft, makeMessage } from "../../test/mailFixtures";

function renderList(overrides: Partial<Parameters<typeof MailList>[0]> = {}) {
  const props: Parameters<typeof MailList>[0] = {
    view: "all",
    items: makeList().items,
    total: 1,
    loading: false,
    error: "",
    sort: "newest",
    selectedId: 11,
    starPendingId: null,
    rowDetails: {},
    localDrafts: [],
    localDraftsError: "",
    excludeSent: false,
    searchActive: false,
    onReload: vi.fn(),
    onResetFilters: vi.fn(),
    onToggleExcludeSent: vi.fn(),
    onSortChange: vi.fn(),
    onOpen: vi.fn(),
    onToggleStar: vi.fn(),
    onMenuOpen: vi.fn(),
    onMenuAction: vi.fn(),
    onOpenLocalDraft: vi.fn(),
    onDeleteLocalDraft: vi.fn(),
    ...overrides,
  };
  render(
    <AntdApp>
      <MailList {...props} />
    </AntdApp>,
  );
  return props;
}

describe("MailList states", () => {
  it("shows the loading block while the first page is in flight", () => {
    renderList({ items: [], total: 0, loading: true });
    expect(screen.getByRole("status", { name: t("mail.loading.mail") })).toBeInTheDocument();
  });

  it("shows a retryable error state", () => {
    const props = renderList({ items: [], total: 0, error: "boom" });
    expect(screen.getByRole("alert")).toBeInTheDocument();
    const alert = screen.getByRole("alert");
    fireEvent.click(alert.querySelector("button") as HTMLButtonElement);
    expect(props.onReload).toHaveBeenCalledTimes(1);
  });

  it("uses a folder-specific empty description", () => {
    renderList({ view: "job", items: [], total: 0 });
    expect(screen.getByText(t("mail.empty.messages.job"))).toBeInTheDocument();
  });

  it("uses the spam empty description for the spam view", () => {
    renderList({ view: "spam", items: [], total: 0 });
    expect(screen.getByText(t("mail.empty.messages.spam"))).toBeInTheDocument();
  });

  it("offers a filter reset when the empty list is caused by a search", () => {
    const props = renderList({ items: [], total: 0, searchActive: true });
    fireEvent.click(screen.getByRole("button", { name: t("mail.empty.messages.reset") }));
    expect(props.onResetFilters).toHaveBeenCalledTimes(1);
  });

  it("adds the empty centering class to the scroll container only when there are no items", () => {
    renderList({ view: "unread", items: [], total: 0 });
    const scroll = screen
      .getByText(t("mail.empty.messages.unread"))
      .closest(".rf-mail-list-scroll");
    expect(scroll).toHaveClass("is-empty");
  });

  it("keeps the normal layout when the list has items", () => {
    renderList();
    const scroll = screen.getByText("Interview invitation").closest(".rf-mail-list-scroll");
    expect(scroll).not.toHaveClass("is-empty");
  });

  it("does not treat the first-page loading state as empty", () => {
    renderList({ items: [], total: 0, loading: true });
    const scroll = screen.getByRole("status").closest(".rf-mail-list-scroll");
    expect(scroll).not.toHaveClass("is-empty");
  });
});

describe("MailList hide-sent toggle", () => {
  const hideSent = () => screen.getByRole("button", { name: t("mail.list.hideSent") });

  it("is offered on every view that can contain sent mail", () => {
    for (const view of ["all", "job", "starred", "unread"] as const) {
      renderList({ view });
      expect(hideSent()).toHaveAttribute("aria-pressed", "false");
      cleanup();
    }
  });

  it("is absent on the sent and drafts views", () => {
    for (const view of ["sent", "drafts"] as const) {
      renderList({ view });
      expect(
        screen.queryByRole("button", { name: t("mail.list.hideSent") }),
      ).not.toBeInTheDocument();
      cleanup();
    }
  });

  it("reports the intended state instead of flipping it locally", () => {
    const props = renderList({ excludeSent: true });
    expect(hideSent()).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(hideSent());
    expect(props.onToggleExcludeSent).toHaveBeenCalledWith(false);
  });
});

describe("MailList rows", () => {
  it("renders the sender and subject without an account chip", () => {
    renderList();
    expect(screen.getByText("Recruiter")).toBeInTheDocument();
    expect(screen.getByText("Interview invitation")).toBeInTheDocument();
    expect(screen.queryByText(t("mail.provider.qq"))).not.toBeInTheDocument();
  });

  it("opens a row from the keyboard (button semantics) and marks the active one", () => {
    const props = renderList();
    const row = screen.getByRole("button", {
      name: t("mail.list.openAria", { subject: "Interview invitation" }),
    });
    expect(row).toHaveAttribute("aria-current", "true");
    fireEvent.click(row);
    expect(props.onOpen).toHaveBeenCalledWith(11);
  });

  it("exposes the star as a pressed toggle and reports the intended state", () => {
    const props = renderList();
    const star = screen.getByRole("button", {
      name: t("mail.list.unstarAria", { subject: "Interview invitation" }),
    });
    expect(star).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(star);
    expect(props.onToggleStar).toHaveBeenCalledTimes(1);
  });

  it("shows local drafts at the top of the drafts view", () => {
    const props = renderList({
      view: "drafts",
      items: [],
      total: 0,
      localDrafts: [makeLocalDraft()],
    });
    fireEvent.click(screen.getByRole("button", { name: t("mail.drafts.open") }));
    expect(props.onOpenLocalDraft).toHaveBeenCalledTimes(1);
  });

  it("changes the sort order from the caption dropdown", async () => {
    const props = renderList();
    fireEvent.click(screen.getByRole("button", { name: t("mail.list.sortAria") }));
    fireEvent.click(await screen.findByText(t("mail.list.sort.oldest")));
    expect(props.onSortChange).toHaveBeenCalledWith("oldest");
  });

  it("只有进入多选才露出勾选框：默认整列不渲染", async () => {
    const onToggle = vi.fn();
    const selection = {
      selectedIds: [] as number[],
      aiBusy: false,
      onToggle,
      onSelectAll: vi.fn(),
      onClear: vi.fn(),
      onAiClassify: vi.fn(),
    };
    const props = renderList({ selection });

    // 默认：没有任何勾选框，也没有留下一列空框。
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
    expect(document.querySelector(".rf-mail-row-check")).toBeNull();

    // 行菜单里有「多选」入口，但分发交给页面（这一步只验证入口存在）。
    const row = screen
      .getByRole("button", { name: t("mail.list.openAria", { subject: "Interview invitation" }) })
      .closest(".rf-mail-row-content") as HTMLElement;
    fireEvent.keyDown(row, { key: "F10", shiftKey: true });
    fireEvent.click(await screen.findByText(t("mail.rowMenu.batchSelect")));
    expect(props.onMenuAction).toHaveBeenCalledWith(
      expect.objectContaining({ id: 11 }),
      "batch_select",
    );
  });

  it("多选态下每行都有勾选框，清空后又收起", () => {
    const selection = {
      selectedIds: [11],
      aiBusy: false,
      onToggle: vi.fn(),
      onSelectAll: vi.fn(),
      onClear: vi.fn(),
      onAiClassify: vi.fn(),
    };
    const props = renderList({ selection });
    expect(screen.getAllByRole("checkbox")).toHaveLength(props.items.length);

    cleanup();
    renderList({
      selection: { ...selection, selectedIds: [] },
    });
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
  });

  it("opens the row context menu from the keyboard", async () => {
    renderList();
    const row = screen
      .getByRole("button", { name: t("mail.list.openAria", { subject: "Interview invitation" }) })
      .closest(".rf-mail-row-content") as HTMLElement;
    fireEvent.keyDown(row, { key: "F10", shiftKey: true });
    expect(await screen.findByText(t("mail.rowMenu.reply"))).toBeInTheDocument();
  });

  it("offers a delete action on local draft rows", () => {
    const props = renderList({
      view: "drafts",
      items: [],
      total: 0,
      localDrafts: [makeLocalDraft()],
    });
    fireEvent.click(
      screen.getByRole("button", { name: t("mail.drafts.deleteAria", { name: "Draft subject" }) }),
    );
    expect(props.onDeleteLocalDraft).toHaveBeenCalledTimes(1);
  });

  it("marks remote-deleted mail with the deleted notice", () => {
    renderList({ items: makeList([makeMessage({ remote_deleted: true })]).items });
    expect(screen.getByText(t("mail.list.notice"))).toBeInTheDocument();
  });
});

describe("MailList spam origin", () => {
  function spamRow() {
    return makeMessage({ folder_role: "spam", subject: "Spam invite" });
  }

  it("shows the spam-origin badge on a spam row outside the spam view", () => {
    renderList({ view: "all", items: [spamRow()] });
    expect(document.querySelector(".rf-mail-spam-origin")).toHaveTextContent(
      t("mail.reader.folder.spam"),
    );
  });

  it("hides the spam-origin badge inside the spam view", () => {
    renderList({ view: "spam", items: [spamRow()] });
    expect(document.querySelector(".rf-mail-spam-origin")).not.toBeInTheDocument();
  });

  it("offers the not-spam action on spam rows only", async () => {
    renderList({ items: [spamRow()] });
    const row = screen
      .getByRole("button", { name: t("mail.list.openAria", { subject: "Spam invite" }) })
      .closest(".rf-mail-row-content") as HTMLElement;
    fireEvent.keyDown(row, { key: "F10", shiftKey: true });
    expect(await screen.findByText(t("mail.rowMenu.notSpam"))).toBeInTheDocument();
  });

  it("does not offer the not-spam action on inbox rows", async () => {
    renderList();
    const row = screen
      .getByRole("button", { name: t("mail.list.openAria", { subject: "Interview invitation" }) })
      .closest(".rf-mail-row-content") as HTMLElement;
    fireEvent.keyDown(row, { key: "F10", shiftKey: true });
    expect(screen.queryByText(t("mail.rowMenu.notSpam"))).not.toBeInTheDocument();
  });
});
