// SPDX-License-Identifier: Apache-2.0
/** #30：无会话时列表容器带 is-empty（撑高居中），骨架屏与会话态都不带。 */
import { App as AntdApp } from "antd";
import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { t } from "../../../i18n";
import type { AssistantConversationBrief } from "../../../types";
import ConversationSidebar from "./ConversationSidebar";

function conversation(): AssistantConversationBrief {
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
  };
}

function renderWith(conversations: AssistantConversationBrief[], loading: boolean) {
  return render(
    <AntdApp>
      <ConversationSidebar
        conversations={conversations}
        loading={loading}
        activeId={null}
        onCreate={vi.fn()}
        onSelect={vi.fn()}
        onDelete={vi.fn()}
        onRename={vi.fn()}
        onToggleFlag={vi.fn()}
        onArchive={vi.fn()}
        onFork={vi.fn()}
        onMoveToGroup={vi.fn()}
        onBatchDelete={vi.fn()}
      />
    </AntdApp>,
  );
}

describe("ConversationSidebar 空态（#30）", () => {
  it("没有会话时列表容器是 is-empty，并渲染空态文案", () => {
    const { container, getByText } = renderWith([], false);
    const list = container.querySelector(".assistant-conversation-list");
    expect(list).not.toBeNull();
    expect(list).toHaveClass("is-empty");
    expect(getByText(t("assistantUi.sidebar.empty"))).toBeInTheDocument();
  });

  it("骨架屏从顶部排，不带 is-empty", () => {
    const { container } = renderWith([], true);
    const list = container.querySelector(".assistant-conversation-list");
    expect(list).not.toBeNull();
    expect(list).not.toHaveClass("is-empty");
    expect(container.querySelector(".assistant-conversation-skeleton")).not.toBeNull();
  });

  it("有会话时列表恢复顶部对齐，不带 is-empty", () => {
    const { container, getByRole } = renderWith([conversation()], false);
    expect(getByRole("button", { name: "对话" })).toBeInTheDocument();  // i18n-ok: 断言真实中文无障碍名
    expect(container.querySelector(".assistant-conversation-list.is-empty")).toBeNull();
  });
});
