// SPDX-License-Identifier: Apache-2.0
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../i18n";
import AssistantSidebarSlot, { type AssistantSidebarSlotProps } from "./AssistantSidebarSlot";

vi.mock("../features/assistant/components/ConversationSidebar", () => ({
  default: ({ className, onCollapse }: { className?: string; onCollapse?: () => void }) => (
    <aside className={className ? `assistant-sidebar ${className}` : "assistant-sidebar"}>
      {onCollapse && (
        <button type="button" aria-label="collapse-mock" onClick={onCollapse}>
          collapse
        </button>
      )}
    </aside>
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

describe("AssistantSidebarSlot 会话栏收起 / 展开（Q17）", () => {
  const COLLAPSED_KEY = "assistant.sidebar.collapsed";
  const WIDTH_KEY = "assistant.sidebar.width";

  function renderSlot(overrides: Partial<AssistantSidebarSlotProps> = {}) {
    return render(
      <AntdApp>
        <AssistantSidebarSlot {...buildSlotProps()} {...overrides} />
      </AntdApp>,
    );
  }

  it("点「收起会话栏」后完整侧栏消失，只留浮层展开按钮", () => {
    const { container } = renderSlot();
    expect(container.querySelector(".assistant-sidebar-resize")).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "collapse-mock" }));

    expect(container.querySelector(".assistant-sidebar-resize")).toBeNull();
    expect(container.querySelector(".assistant-sidebar")).toBeNull();
    expect(container.querySelector(".assistant-sidebar-slot.is-collapsed")).not.toBeNull();
    expect(
      screen.getByRole("button", { name: t("assistantUi.sidebar.expandAria") }),
    ).toBeInTheDocument();
    expect(window.localStorage.getItem(COLLAPSED_KEY)).toBe("1");
  });

  it("点浮层按钮恢复侧栏，并回到原来的宽度偏好", () => {
    window.localStorage.setItem(COLLAPSED_KEY, "1");
    window.localStorage.setItem(WIDTH_KEY, "320");
    const { container } = renderSlot();

    expect(container.querySelector(".assistant-sidebar-resize")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: t("assistantUi.sidebar.expandAria") }));

    const resizeBox = container.querySelector<HTMLElement>(".assistant-sidebar-resize");
    expect(resizeBox).not.toBeNull();
    expect(resizeBox?.style.width).toBe("320px");
    expect(window.localStorage.getItem(COLLAPSED_KEY)).toBe("0");
  });

  it("存储里的坏值回退展开", () => {
    window.localStorage.setItem(COLLAPSED_KEY, "yes");
    const { container } = renderSlot();

    expect(container.querySelector(".assistant-sidebar-resize")).not.toBeNull();
    expect(container.querySelector(".assistant-sidebar-expand-fab")).toBeNull();
  });

  it("浮窗（compact）与平板抽屉（drawerVisible）没有收起 / 展开入口", () => {
    const compact = renderSlot({ compact: true, historyOpen: true });
    expect(screen.queryByRole("button", { name: "collapse-mock" })).toBeNull();
    expect(compact.container.querySelector(".assistant-sidebar-expand-fab")).toBeNull();
    cleanup();

    const drawer = renderSlot({ drawerVisible: true });
    expect(screen.queryByRole("button", { name: "collapse-mock" })).toBeNull();
    expect(drawer.container.querySelector(".assistant-sidebar-expand-fab")).toBeNull();
  });

  it("#31 展开按钮用面板图标（两态同形），状态只靠 aria-label 表达", () => {
    window.localStorage.setItem(COLLAPSED_KEY, "1");
    const { container } = renderSlot();

    const fab = container.querySelector<HTMLButtonElement>(".assistant-sidebar-expand-fab");
    expect(fab).not.toBeNull();
    // 面板图标 = 圆角矩形 + 靠左竖线；没有方向箭头。
    expect(fab?.querySelector("svg rect")).not.toBeNull();
    expect(fab?.querySelector("svg path")?.getAttribute("d")).toBe("M8 6v12");
    expect(fab?.querySelector("svg path[transform]")).toBeNull();
    // 两态同形后 aria / tooltip 是唯一线索。
    expect(fab).toHaveAttribute("aria-label", t("assistantUi.sidebar.expandAria"));
    expect(fab).toHaveAttribute("aria-expanded", "false");
  });
});
