// SPDX-License-Identifier: Apache-2.0
/** 条目 34：侧栏两个区（最近 + 分组）、折叠 / 查看更多 / 组级动作与单行信息卡。 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../../i18n";
import type { AssistantConversationBrief } from "../../../types";
import ConversationSidebar from "./ConversationSidebar";
import { patchAssistantStream, resetAssistantStreamForTests } from "../hooks/assistantStreamCore";

const GROUP_NAME = "bytedance";
// L-12：空组用例的组名；ByText 断言只传变量，不新增中文断言行（CJK 棘轮）。
const EMPTY_GROUP = "空组";

function conversation(overrides: Partial<AssistantConversationBrief>): AssistantConversationBrief {
  return {
    id: 1,
    title: "conversation",
    surface: "page",
    pinned: false,
    favorite: false,
    archived: false,
    group_name: "",
    message_count: 3,
    created_at: "2026-11-20T10:00:00Z",
    updated_at: "2026-11-20T10:00:00Z",
    ...overrides,
  };
}

/** 10 段未分组（最近区默认只露 8 段）+ 3 段同组（其中 12 很旧，只会出现在组里）。 */
const CONVERSATIONS = [
  ...Array.from({ length: 8 }, (_, index) =>
    conversation({
      id: index + 1,
      title: `recent-${index + 1}`,
      updated_at: `2026-11-${String(27 - index).padStart(2, "0")}T10:00:00Z`,
    }),
  ),
  ...Array.from({ length: 2 }, (_, index) =>
    conversation({
      id: index + 9,
      title: `older-${index + 1}`,
      updated_at: `2026-11-${String(10 - index).padStart(2, "0")}T10:00:00Z`,
    }),
  ),
  conversation({
    id: 11,
    title: "in-group-new",
    group_name: GROUP_NAME,
    updated_at: new Date(Date.now() - 30_000).toISOString(),
  }),
  conversation({
    id: 12,
    title: "in-group-old",
    group_name: GROUP_NAME,
    updated_at: "2026-10-01T10:00:00Z",
  }),
  conversation({
    id: 13,
    title: "interview-group-conv",
    group_name: "interview-prep",
    updated_at: "2026-11-26T10:00:00Z",
  }),
];

const GROUP_CALLBACKS = {
  onCreateGroup: vi.fn(),
  onRenameGroup: vi.fn(),
  onDissolveGroup: vi.fn(),
};

function renderSidebar() {
  return render(
    <AntdApp>
      <ConversationSidebar
        conversations={CONVERSATIONS}
        loading={false}
        activeId={11}
        onCreate={vi.fn()}
        onSelect={vi.fn()}
        onDelete={vi.fn()}
        onRename={vi.fn()}
        onToggleFlag={vi.fn()}
        onArchive={vi.fn()}
        onFork={vi.fn()}
        onMoveToGroup={vi.fn()}
        {...GROUP_CALLBACKS}
      />
    </AntdApp>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});

afterEach(() => {
  resetAssistantStreamForTests();
  cleanup();
  document.body.innerHTML = "";
});

describe("会话侧栏分组（条目 34）", () => {
  it("最近区默认 8 条，「查看更多」原位展开全部", async () => {
    renderSidebar();

    expect(screen.getByText(t("assistantUi.sidebar.recent"))).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "older-1" })).not.toBeInTheDocument();
    const viewMore = t("assistantUi.sidebar.viewMore", { count: 5 });
    expect(screen.getByRole("button", { name: viewMore })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: viewMore }));
    expect(await screen.findByRole("button", { name: "older-1" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: t("assistantUi.sidebar.collapse") }),
    ).toBeInTheDocument();
  });

  it("分组默认折叠；展开后出现只属于组内的会话，再点收起", () => {
    renderSidebar();

    const groupToggle = screen.getByText(GROUP_NAME).closest("button")!;
    expect(groupToggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: "in-group-old" })).not.toBeInTheDocument();

    fireEvent.click(groupToggle);
    expect(groupToggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button", { name: "in-group-old" })).toBeInTheDocument();

    fireEvent.click(groupToggle);
    expect(screen.queryByRole("button", { name: "in-group-old" })).not.toBeInTheDocument();
  });

  it("组头 ⋯ 的重命名 / 解散各只触发一次组级回调", async () => {
    renderSidebar();

    fireEvent.click(
      screen.getByRole("button", {
        name: t("assistantUi.sidebar.group.moreAria", { name: GROUP_NAME }),
      }),
    );
    fireEvent.click(await screen.findByText(t("assistantUi.sidebar.group.rename")));
    expect(GROUP_CALLBACKS.onRenameGroup).toHaveBeenCalledTimes(1);
    expect(GROUP_CALLBACKS.onRenameGroup).toHaveBeenCalledWith(GROUP_NAME);

    fireEvent.click(
      screen.getByRole("button", {
        name: t("assistantUi.sidebar.group.moreAria", { name: GROUP_NAME }),
      }),
    );
    fireEvent.click(await screen.findByText(t("assistantUi.sidebar.group.dissolve")));
    expect(GROUP_CALLBACKS.onDissolveGroup).toHaveBeenCalledTimes(1);
    expect(GROUP_CALLBACKS.onDissolveGroup.mock.calls[0][0]).toMatchObject({
      name: GROUP_NAME,
      items: expect.any(Array),
    });
  });

  it("单行只有标题 + 相对时间；悬停 0.5s 才出精确时间 / 条数 / 分组信息卡", async () => {
    renderSidebar();

    // 常驻 meta 已经搬进信息卡：行内不再出现「3 条」与精确日期。
    expect(
      screen.queryByText(t("assistantUi.sidebar.row.info.messages", { count: 3 })),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("2026-11-28 09:00")).not.toBeInTheDocument();
    expect(
      screen
        .getAllByText(t("assistantUi.sidebar.time.justNow"))
        .some((element) => element.tagName === "TIME"),
    ).toBe(true);

    fireEvent.mouseEnter(screen.getByRole("button", { name: "in-group-new" }));
    expect(
      await screen.findByText(t("assistantUi.sidebar.row.info.messages", { count: 3 })),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.getByText(t("assistantUi.sidebar.row.info.group", { name: GROUP_NAME })),
      ).toBeInTheDocument(),
    );
  });

  it("L-12：没有会话但有分组时仍渲染分组，空组可在此新建、搜索时隐藏", () => {
    const onCreateInGroup = vi.fn();
    const { rerender } = render(
      <AntdApp>
        <ConversationSidebar
          conversations={[]}
          loading={false}
          groupRows={[{ name: "空组", count: 0 }]}
          activeId={null}
          onCreate={vi.fn()}
          onSelect={vi.fn()}
          onDelete={vi.fn()}
          onRename={vi.fn()}
          onToggleFlag={vi.fn()}
          onArchive={vi.fn()}
          onFork={vi.fn()}
          onMoveToGroup={vi.fn()}
          onCreateGroup={vi.fn()}
          onCreateInGroup={onCreateInGroup}
          onRenameGroup={vi.fn()}
          onDissolveGroup={vi.fn()}
        />
      </AntdApp>,
    );

    expect(screen.queryByText(t("assistantUi.sidebar.empty"))).not.toBeInTheDocument();
    const toggle = screen.getByText(EMPTY_GROUP).closest("button")!;
    fireEvent.click(toggle);
    expect(screen.getByText(t("assistantUi.sidebar.group.noConversations"))).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: t("assistantUi.sidebar.group.createInGroup") }),
    );
    expect(onCreateInGroup).toHaveBeenCalledWith("空组");

    // 搜索时只按会话过滤：空组没有可匹配的会话，整个组隐藏。
    rerender(
      <AntdApp>
        <ConversationSidebar
          conversations={[]}
          loading={false}
          groupRows={[{ name: "空组", count: 0 }]}
          activeId={null}
          search="空"
          onSearchChange={vi.fn()}
          onCreate={vi.fn()}
          onSelect={vi.fn()}
          onDelete={vi.fn()}
          onRename={vi.fn()}
          onToggleFlag={vi.fn()}
          onArchive={vi.fn()}
          onFork={vi.fn()}
          onMoveToGroup={vi.fn()}
          onCreateGroup={vi.fn()}
          onCreateInGroup={onCreateInGroup}
          onRenameGroup={vi.fn()}
          onDissolveGroup={vi.fn()}
        />
      </AntdApp>,
    );
    expect(screen.queryByText(EMPTY_GROUP)).not.toBeInTheDocument();
  });

  it("L-11：搜索默认收起，点放大镜展开、Esc 清空并回焦", async () => {
    const onSearchChange = vi.fn();
    render(
      <AntdApp>
        <ConversationSidebar
          conversations={CONVERSATIONS}
          loading={false}
          activeId={null}
          search=""
          onSearchChange={onSearchChange}
          onCreate={vi.fn()}
          onSelect={vi.fn()}
          onDelete={vi.fn()}
          onRename={vi.fn()}
          onToggleFlag={vi.fn()}
          onArchive={vi.fn()}
          onFork={vi.fn()}
          onMoveToGroup={vi.fn()}
          {...GROUP_CALLBACKS}
        />
      </AntdApp>,
    );

    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: t("assistantUi.sidebar.searchOpenAria") }));
    const input = screen.getByRole("textbox");
    expect(input).toHaveFocus();
    fireEvent.change(input, { target: { value: "abc" } });
    expect(onSearchChange).toHaveBeenLastCalledWith("abc");

    fireEvent.keyDown(input, { key: "Escape" });
    expect(onSearchChange).toHaveBeenLastCalledWith("");
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: t("assistantUi.sidebar.searchOpenAria") }),
      ).toHaveFocus(),
    );
  });

  it("L-11：生成中的会话右槽只显示呼吸绿点", () => {
    patchAssistantStream({ sendingConversationId: 11, streamingText: "…" });
    renderSidebar();
    expect(
      screen.getAllByRole("img", { name: t("assistantUi.sidebar.row.info.streaming") }).length,
    ).toBeGreaterThan(0);
  });

  it("L-11：分组默认只露 5 条，查看更多后展开全部", async () => {
    const many = Array.from({ length: 7 }, (_, index) =>
      conversation({
        id: 200 + index,
        title: `group-many-${index}`,
        group_name: GROUP_NAME,
        updated_at: `2026-11-${String(27 - index).padStart(2, "0")}T10:00:00Z`,
      }),
    );
    render(
      <AntdApp>
        <ConversationSidebar
          conversations={many}
          loading={false}
          activeId={null}
          onCreate={vi.fn()}
          onSelect={vi.fn()}
          onDelete={vi.fn()}
          onRename={vi.fn()}
          onToggleFlag={vi.fn()}
          onArchive={vi.fn()}
          onFork={vi.fn()}
          onMoveToGroup={vi.fn()}
          {...GROUP_CALLBACKS}
        />
      </AntdApp>,
    );

    const toggle = screen.getByText(GROUP_NAME).closest("button")!;
    fireEvent.click(toggle);
    const groupRegion = within(
      screen.getByRole("region", { name: t("assistantUi.sidebar.groups") }),
    );
    expect(groupRegion.getByRole("button", { name: "group-many-4" })).toBeInTheDocument();
    expect(groupRegion.queryByRole("button", { name: "group-many-5" })).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", {
        name: t("assistantUi.sidebar.viewMore", { count: 2 }),
      }),
    );
    expect(await groupRegion.findByRole("button", { name: "group-many-5" })).toBeInTheDocument();
    expect(groupRegion.getByRole("button", { name: "group-many-6" })).toBeInTheDocument();
  });
});
