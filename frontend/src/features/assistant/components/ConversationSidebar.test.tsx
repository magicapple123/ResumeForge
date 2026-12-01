// SPDX-License-Identifier: Apache-2.0
/** ConversationSidebar 批量选择：勾选若干段对话 → 确认 → 把 id 列表交给父级。 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../../i18n";
import type { AssistantConversationBrief } from "../../../types";
import ConversationSidebar from "./ConversationSidebar";

function conversation(overrides: Partial<AssistantConversationBrief>): AssistantConversationBrief {
  return {
    id: 1,
    title: "对话",
    surface: "page",
    pinned: false,
    favorite: false,
    archived: false,
    group_name: "",
    message_count: 2,
    created_at: "2026-10-01T10:00:00",
    updated_at: "2026-10-01T10:00:00",
    ...overrides,
  };
}

const CONVERSATIONS = [
  conversation({ id: 1, title: "简历修改讨论" }),
  conversation({ id: 2, title: "面试复盘" }),
];

// L-13 菜单用例按标题找行；byText 断言只传变量，避免新增存量中文字面量（CJK 棘轮）。
const MENU_TITLE = "简历修改讨论";

function sidebarProps(
  onBatchDelete: (ids: number[]) => void,
  conversations: AssistantConversationBrief[] = CONVERSATIONS,
  loading = false,
) {
  return {
    conversations,
    loading,
    activeId: null,
    onCreate: vi.fn(),
    onSelect: vi.fn(),
    onDelete: vi.fn(),
    onRename: vi.fn(),
    onToggleFlag: vi.fn(),
    onArchive: vi.fn(),
    onFork: vi.fn(),
    onMoveToGroup: vi.fn(),
    onBatchDelete,
  };
}

function renderSidebar(
  onBatchDelete: (ids: number[]) => void,
  conversations: AssistantConversationBrief[] = CONVERSATIONS,
  loading = false,
) {
  return render(
    <AntdApp>
      <ConversationSidebar {...sidebarProps(onBatchDelete, conversations, loading)} />
    </AntdApp>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("ConversationSidebar title editor", () => {
  async function editTitle(conversations = CONVERSATIONS, showGroups = false) {
    const props = sidebarProps(vi.fn(), conversations);
    render(
      <AntdApp>
        <ConversationSidebar
          {...props}
          onCreateGroup={showGroups ? vi.fn() : undefined}
          onRenameGroup={showGroups ? vi.fn() : undefined}
          onDissolveGroup={showGroups ? vi.fn() : undefined}
        />
      </AntdApp>,
    );
    if (showGroups) {
      fireEvent.click(screen.getByText(conversations[0].group_name));
    }
    const titleButtons = screen.getAllByRole("button", { name: conversations[0].title });
    expect(titleButtons).toHaveLength(showGroups ? 2 : 1);
    const title = titleButtons[0];
    const row = title.closest(".assistant-conversation-row") as HTMLElement;
    fireEvent.contextMenu(title);
    fireEvent.click(await screen.findByText(t("assistantUi.sidebar.action.rename")));
    const editor = within(row).getByRole("textbox");
    const save = within(row).getByRole("button", { name: t("assistantUi.sidebar.saveTitleAria") });
    expect(
      within(row).queryByRole("button", { name: t("assistantUi.sidebar.moreAria") }),
    ).toBeNull();
    return { props, row, editor, save };
  }

  it("keeps focus inside the editor and saves exactly once when leaving for another conversation", async () => {
    const { props, row, editor, save } = await editTitle();
    fireEvent.change(editor, { target: { value: "  Updated title  " } });
    fireEvent.blur(editor, { relatedTarget: save });
    expect(props.onRename).not.toHaveBeenCalled();
    expect(editor).toBeInTheDocument();
    const other = screen.getByRole("button", { name: CONVERSATIONS[1].title });
    fireEvent.blur(save, { relatedTarget: other });
    fireEvent.click(other);
    expect(props.onRename).toHaveBeenCalledExactlyOnceWith(1, "Updated title");
    expect(props.onSelect).toHaveBeenCalledExactlyOnceWith(2);
    expect(props.onRename.mock.invocationCallOrder[0]).toBeLessThan(
      props.onSelect.mock.invocationCallOrder[0],
    );
    expect(within(row).queryByRole("textbox")).toBeNull();
  });

  it("cancels a blank title on blur", async () => {
    const { props, row, editor } = await editTitle();
    fireEvent.change(editor, { target: { value: "   " } });
    fireEvent.blur(editor);
    expect(props.onRename).not.toHaveBeenCalled();
    expect(within(row).queryByRole("textbox")).toBeNull();
  });

  it("keeps Escape inside the editor and leaves the copy under its group in view mode", async () => {
    const { props, editor, row } = await editTitle(
      [conversation({ id: 1, pinned: true, group_name: "Applications" }), CONVERSATIONS[1]],
      true,
    );
    const onEscape = vi.fn();
    document.addEventListener("keydown", onEscape);
    try {
      expect(document.querySelectorAll(".assistant-conversation-row input")).toHaveLength(1);
      fireEvent.change(editor, { target: { value: "Unsaved" } });
      fireEvent.keyDown(editor, { key: "Escape" });
      expect(onEscape).not.toHaveBeenCalled();
      expect(props.onRename).not.toHaveBeenCalled();
      expect(within(row).queryByRole("textbox")).toBeNull();
    } finally {
      document.removeEventListener("keydown", onEscape);
    }
  });
});

describe("ConversationSidebar context menu", () => {
  it.each(["escape", "outside", "scroll", "keyboard"] as const)(
    "restores the next hover card after closing by %s",
    async (path) => {
      renderSidebar(vi.fn());
      const opener = screen.getByRole("button", { name: CONVERSATIONS[0].title });
      const target = screen.getByRole("button", { name: CONVERSATIONS[1].title });
      if (path === "keyboard") fireEvent.keyDown(opener, { key: "F10", shiftKey: true });
      else fireEvent.contextMenu(opener);
      await screen.findByRole("menu");
      if (path === "outside") fireEvent.pointerDown(document.body);
      else if (path === "scroll") fireEvent.scroll(document);
      else fireEvent.keyDown(document, { key: "Escape" });
      fireEvent.mouseEnter(target.closest(".assistant-conversation-item")!);
      await waitFor(() => {
        const card = document.querySelector(".assistant-hovercard-title");
        expect(card).toHaveTextContent(CONVERSATIONS[1].title);
        expect(card).toBeVisible();
      });
    },
  );
});

describe("ConversationSidebar 批量选择", () => {
  /** 加载态不是空态：加载中不出现「暂无对话」（用户截图里空态文案 + 转圈图标同屏）；
      加载完成且确实没有会话时才显示空态。 */
  it("加载中显示加载提示，加载完成且无会话才显示「暂无对话」", () => {
    const onBatchDelete = vi.fn();
    const view = renderSidebar(onBatchDelete, [], true);

    expect(screen.queryByText("暂无对话")).not.toBeInTheDocument();
    expect(screen.getByText("正在加载对话…")).toBeInTheDocument();

    view.rerender(
      <AntdApp>
        <ConversationSidebar {...sidebarProps(onBatchDelete, [], false)} />
      </AntdApp>,
    );
    expect(screen.getByText("暂无对话")).toBeInTheDocument();
    expect(screen.queryByText("正在加载对话…")).not.toBeInTheDocument();
  });

  /** 右键会话条目，从菜单点「批量选择」（入口已从侧栏按钮收进右键菜单，R8）。 */
  async function enterSelectingViaContextMenu(title: string) {
    fireEvent.contextMenu(screen.getByRole("button", { name: title }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /批量选择/ }));
  }

  it("displays selection controls for every row as soon as selection mode starts", async () => {
    renderSidebar(vi.fn());
    await enterSelectingViaContextMenu(CONVERSATIONS[0].title);
    for (const item of CONVERSATIONS) {
      const row = screen
        .getByRole("button", { name: item.title })
        .closest(".assistant-conversation-row");
      expect(row).toHaveClass("is-selecting");
      expect(within(row as HTMLElement).getByRole("checkbox")).not.toBeChecked();
    }
  });

  it("右键菜单进入多选 → 勾 2 项 → 删除所选 → 确认 → 把 id 列表交给父级", async () => {
    const onBatchDelete = vi.fn();
    renderSidebar(onBatchDelete);

    await screen.findByRole("button", { name: "简历修改讨论" });
    // R8：侧栏不再有直接的「批量选择」按钮。
    expect(screen.queryByRole("button", { name: /批量选择/ })).not.toBeInTheDocument();
    await enterSelectingViaContextMenu("简历修改讨论");

    fireEvent.click(await screen.findByRole("checkbox", { name: "选择对话 简历修改讨论" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "选择对话 面试复盘" }));
    expect(screen.getByText("已选 2 项")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "删除所选" }));
    const confirmRoot = await waitFor(() => {
      const root = document.querySelector(".ant-modal-confirm");
      expect(root).not.toBeNull();
      return root as HTMLElement;
    });
    expect(confirmRoot.textContent).toContain("删除选中的对话");
    expect(confirmRoot.textContent).toContain("这 2 段对话");
    fireEvent.click(within(confirmRoot).getByRole("button", { name: /删\s*除/ }));

    await waitFor(() => expect(onBatchDelete).toHaveBeenCalledWith([1, 2]));
  });

  it("退出选择清空选区", async () => {
    const onBatchDelete = vi.fn();
    renderSidebar(onBatchDelete);

    await enterSelectingViaContextMenu("简历修改讨论");
    fireEvent.click(await screen.findByRole("checkbox", { name: "选择对话 简历修改讨论" }));
    expect(screen.getByText("已选 1 项")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "退出选择" }));

    expect(screen.queryByText(/已选/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "删除所选" })).not.toBeInTheDocument();
    expect(onBatchDelete).not.toHaveBeenCalled();
  });

  it("全选覆盖全部可见会话（去分页后 12 条也不只选本页 10 条）", async () => {
    const onBatchDelete = vi.fn();
    const many = Array.from({ length: 12 }, (_, index) =>
      conversation({ id: index + 1, title: `对话 ${index + 1}` }),
    );
    renderSidebar(onBatchDelete, many);

    await screen.findByRole("button", { name: "对话 1" });
    fireEvent.contextMenu(screen.getByRole("button", { name: "对话 1" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /批量选择/ }));

    fireEvent.click(await screen.findByRole("checkbox", { name: /全选本页/ }));
    expect(screen.getByText("已选 12 项")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "删除所选" }));
    const confirmRoot = await waitFor(() => {
      const root = document.querySelector(".ant-modal-confirm");
      expect(root).not.toBeNull();
      return root as HTMLElement;
    });
    expect(confirmRoot.textContent).toContain("删除选中的对话");
    expect(confirmRoot.textContent).toContain("这 12 段对话");
    fireEvent.click(within(confirmRoot).getByRole("button", { name: /删\s*除/ }));

    await waitFor(() => expect(onBatchDelete).toHaveBeenCalledTimes(1));
    expect(onBatchDelete.mock.calls[0][0]).toHaveLength(12);
  });
});

describe("ConversationSidebar 临时对话（L-13）", () => {
  it("新建下拉里的「临时对话」把 memoryOff 透传给 onCreate", async () => {
    const onBatchDelete = vi.fn();
    const onCreate = vi.fn();
    render(
      <AntdApp>
        <ConversationSidebar {...sidebarProps(onBatchDelete)} onCreate={onCreate} />
      </AntdApp>,
    );

    const caret = screen.getByRole("button", { name: t("assistantUi.memory.newTemporary") });
    expect(caret).toHaveClass("ant-btn-primary");
    fireEvent.click(caret);
    fireEvent.click(await screen.findByText(t("assistantUi.memory.newTemporaryHint")));
    expect(onCreate).toHaveBeenCalledWith({ memoryOff: true });
  });

  it("菜单标签随 memory_off 切换，点击把会话交给 onToggleMemory", async () => {
    const onBatchDelete = vi.fn();
    const onToggleMemory = vi.fn();
    const temporary = conversation({ id: 1, title: MENU_TITLE, memory_off: true });
    render(
      <AntdApp>
        <ConversationSidebar
          {...sidebarProps(onBatchDelete, [temporary])}
          onToggleMemory={onToggleMemory}
        />
      </AntdApp>,
    );

    fireEvent.contextMenu(screen.getByRole("button", { name: MENU_TITLE }));
    const item = await screen.findByRole("menuitem", {
      name: new RegExp(t("assistantUi.memory.action.memoryOn")),
    });
    expect(item).toBeInTheDocument();
    fireEvent.click(item);
    expect(onToggleMemory).toHaveBeenCalledWith(temporary);
  });
});
