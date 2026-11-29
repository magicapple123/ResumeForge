// SPDX-License-Identifier: Apache-2.0
/** #5 设置页：归档会话卡片——只列 archived，可恢复、可软删，空态与错误态齐全。 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AssistantConversationBrief } from "../../types/assistant";

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
}));

vi.mock("../../api/assistant", () => ({
  listAssistantConversations: (...args: unknown[]) => mocks.list(...args),
  updateAssistantConversation: (...args: unknown[]) => mocks.update(...args),
  deleteAssistantConversation: (...args: unknown[]) => mocks.remove(...args),
}));

import ArchivedConversationsCard from "./ArchivedConversationsCard";

function conversation(overrides: Partial<AssistantConversationBrief>): AssistantConversationBrief {
  return {
    id: 1,
    title: "示例对话",
    surface: "page",
    pinned: false,
    favorite: false,
    archived: false,
    group_name: "",
    message_count: 3,
    created_at: "2026-11-01T10:00:00+08:00",
    updated_at: "2026-11-02T10:00:00+08:00",
    ...overrides,
  };
}

function renderCard() {
  return render(
    <AntdApp>
      <ArchivedConversationsCard />
    </AntdApp>,
  );
}

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("ArchivedConversationsCard · 列表", () => {
  it("只展示已归档会话，未归档的过滤掉", async () => {
    mocks.list.mockResolvedValue([
      conversation({ id: 1, title: "归档甲", archived: true }),
      conversation({ id: 2, title: "归档乙", archived: true }),
      conversation({ id: 3, title: "普通对话", archived: false }),
    ]);

    renderCard();

    await screen.findByText("归档甲");
    expect(screen.getByText("归档乙")).toBeTruthy();
    expect(screen.queryByText("普通对话")).toBeNull();
  });

  it("没有归档会话时显示空态", async () => {
    mocks.list.mockResolvedValue([conversation({ archived: false })]);

    renderCard();

    await screen.findByText("还没有归档的会话");
  });

  it("取数失败显示错误态与重试出口", async () => {
    mocks.list.mockRejectedValue(new Error("读取归档会话失败"));

    renderCard();

    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
  });
});

describe("ArchivedConversationsCard · 动作", () => {
  it("恢复：PATCH archived=false 后从列表移除", async () => {
    mocks.list.mockResolvedValue([conversation({ id: 7, title: "要恢复的对话", archived: true })]);
    mocks.update.mockResolvedValue({});

    renderCard();
    await screen.findByText("要恢复的对话");

    fireEvent.click(screen.getByRole("button", { name: "恢复" }));

    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith(7, { archived: false }));
    await waitFor(() => expect(screen.queryByText("要恢复的对话")).toBeNull());
  });

  it("删除：二次确认后软删并从列表移除", async () => {
    mocks.list.mockResolvedValue([conversation({ id: 9, title: "要删除的对话", archived: true })]);
    mocks.remove.mockResolvedValue(undefined);

    renderCard();
    await screen.findByText("要删除的对话");

    fireEvent.click(screen.getByRole("button", { name: /删\s*除/ }));

    const confirmDialog = await screen.findByRole("dialog");
    fireEvent.click(within(confirmDialog).getByRole("button", { name: /删\s*除/ }));

    await waitFor(() => expect(mocks.remove).toHaveBeenCalledWith(9, "page"));
    await waitFor(() => expect(screen.queryByText("要删除的对话")).toBeNull());
  });
});
