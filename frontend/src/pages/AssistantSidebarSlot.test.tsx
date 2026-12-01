// SPDX-License-Identifier: Apache-2.0
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../i18n";
import AssistantSidebarSlot, { type AssistantSidebarSlotProps } from "./AssistantSidebarSlot";

vi.mock("../features/assistant/components/ConversationSidebar", () => ({
  default: ({ className }: { className?: string }) => (
    <aside className={className ? `assistant-sidebar ${className}` : "assistant-sidebar"} />
  ),
}));

function buildSlotProps(): AssistantSidebarSlotProps {
  return {
    compact: false,
    surface: "page",
    historyOpen: false,
    onHistoryOpenChange: vi.fn(),
    drawerVisible: false,
    drawerOpen: false,
    onDrawerOpenChange: vi.fn(),
    conversationsState: {
      conversations: [],
      conversationsLoading: false,
      groups: [],
      groupsLoading: false,
      activeId: null,
      conversationSearch: "",
      handleConversationSearch: vi.fn(),
    } as unknown as AssistantSidebarSlotProps["conversationsState"],
    sidebarActions: {
      handleSidebarCreate: vi.fn(),
      handleSidebarSelect: vi.fn(),
      handleSidebarDelete: vi.fn(),
      handleSidebarRestored: vi.fn(),
      handleSidebarBatchDelete: vi.fn(),
      handleSidebarRename: vi.fn(),
      handleSidebarToggleFlag: vi.fn(),
      handleSidebarArchive: vi.fn(),
      handleSidebarFork: vi.fn(),
      handleMemoryToggle: vi.fn(),
      openGroupModal: vi.fn(),
      openCreateGroup: vi.fn(),
      handleCreateInGroup: vi.fn(),
      openRenameGroup: vi.fn(),
      handleDissolveGroup: vi.fn(),
    } as unknown as AssistantSidebarSlotProps["sidebarActions"],
    clearContextRefs: vi.fn(),
  };
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("AssistantSidebarSlot width variable sync (Q1)", () => {
  it("syncs --assistant-sidebar-w with width on initial render, keyboard resize, drag, and double-click reset", () => {
    const { container } = render(
      <AntdApp>
        <AssistantSidebarSlot {...buildSlotProps()} />
      </AntdApp>,
    );

    const resizeBox = container.querySelector<HTMLElement>(".assistant-sidebar-resize");
    expect(resizeBox).not.toBeNull();
    expect(resizeBox?.style.width).toBe("280px");
    expect(resizeBox?.style.getPropertyValue("--assistant-sidebar-w")).toBe("280px");

    const grip = screen.getByRole("separator", { name: t("assistantUi.sidebar.resizeAria") });
    expect(grip).toHaveAttribute("tabindex", "0");
    grip.focus();
    expect(grip).toHaveFocus();

    fireEvent.keyDown(grip, { key: "ArrowRight" });
    expect(resizeBox?.style.width).toBe("296px");
    expect(resizeBox?.style.getPropertyValue("--assistant-sidebar-w")).toBe("296px");

    fireEvent.keyDown(grip, { key: "ArrowLeft" });
    expect(resizeBox?.style.width).toBe("280px");
    expect(resizeBox?.style.getPropertyValue("--assistant-sidebar-w")).toBe("280px");

    fireEvent.mouseDown(grip, { clientX: 280 });
    fireEvent.mouseMove(window, { clientX: 460 });
    fireEvent.mouseUp(window);
    expect(resizeBox?.style.width).toBe("420px");
    expect(resizeBox?.style.getPropertyValue("--assistant-sidebar-w")).toBe("420px");

    fireEvent.doubleClick(grip);
    expect(resizeBox?.style.width).toBe("280px");
    expect(resizeBox?.style.getPropertyValue("--assistant-sidebar-w")).toBe("280px");
  });
});
