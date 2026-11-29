// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import type { AssistantConversationBrief } from "../../../types";
import {
  groupConversations,
  loadCollapsedGroups,
  loadRecentExpanded,
  pinnedConversations,
  recentConversations,
  relativeConversationTime,
  saveCollapsedGroups,
  saveRecentExpanded,
} from "./conversationGroups";

function conversation(id: number, updatedAt: string, group = ""): AssistantConversationBrief {
  return {
    id,
    title: `会话 ${id}`,
    surface: "page",
    pinned: false,
    favorite: false,
    archived: false,
    group_name: group,
    message_count: 2,
    created_at: "2026-11-01T00:00:00Z",
    updated_at: updatedAt,
  };
}

function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
    clear: () => data.clear(),
    key: (index: number) => [...data.keys()][index] ?? null,
    get length() {
      return data.size;
    },
  } satisfies Storage;
}

describe("groupConversations", () => {
  it("按 group_name 聚合，组按组内最新时间倒序，组内保留后端顺序", () => {
    const groups = groupConversations([
      conversation(1, "2026-11-26T10:00:00Z", "字节"),
      conversation(2, "2026-11-25T10:00:00Z", ""),
      conversation(3, "2026-11-28T10:00:00Z", "面试准备"),
      conversation(4, "2026-11-24T10:00:00Z", "字节"),
      conversation(5, "2026-11-27T10:00:00Z", ""),
    ]);

    expect(groups.map((group) => group.name)).toEqual(["面试准备", "字节"]);
    expect(groups[1].items.map((item) => item.id)).toEqual([1, 4]);
    expect(groups[1].latest).toBe("2026-11-26T10:00:00Z");
  });

  it("空组名不产生分组；只有空白也算未分组", () => {
    expect(groupConversations([conversation(1, "2026-11-27T10:00:00Z", " ")]).length).toBe(0);
  });

  it("L-12：合并注册表里的空组，count 读注册表、empty 为 true", () => {
    const groups = groupConversations(
      [conversation(1, "2026-11-26T10:00:00Z", "有会话")],
      [
        { name: "有会话", count: 1 },
        { name: "空组", count: 0 },
      ],
    );
    expect(groups.map((group) => group.name).sort()).toEqual(["有会话", "空组"].sort());
    const empty = groups.find((group) => group.name === "空组")!;
    expect(empty.items).toEqual([]);
    expect(empty.count).toBe(0);
    expect(empty.empty).toBe(true);
    const filled = groups.find((group) => group.name === "有会话")!;
    expect(filled.count).toBe(1);
    expect(filled.empty).toBe(false);
  });
});

describe("recentConversations", () => {
  it("默认 8 条，展开后返回全部", () => {
    const items = Array.from({ length: 11 }, (_, index) =>
      conversation(index + 1, `2026-11-${String(28 - index).padStart(2, "0")}T10:00:00Z`),
    );
    expect(recentConversations(items, false)).toHaveLength(8);
    expect(recentConversations(items, true)).toHaveLength(11);
  });

  it("置顶会话不重复出现在最近区", () => {
    const items = [
      conversation(1, "2026-11-28T10:00:00Z"),
      { ...conversation(2, "2026-11-27T10:00:00Z"), pinned: true },
    ];
    expect(recentConversations(items, true)).toEqual([items[0]]);
    expect(pinnedConversations(items)).toEqual([items[1]]);
  });
});

describe("relativeConversationTime", () => {
  const now = new Date("2026-11-28T10:00:00Z").getTime();

  it("一分钟内是「刚刚」", () => {
    expect(relativeConversationTime("2026-11-28T09:59:40Z", now)).toBe("刚刚");
  });

  it("分钟、小时、天逐级换算", () => {
    expect(relativeConversationTime("2026-11-28T09:45:00Z", now)).toBe("15 分钟前");
    expect(relativeConversationTime("2026-11-28T07:00:00Z", now)).toBe("3 小时前");
    expect(relativeConversationTime("2026-11-25T10:00:00Z", now)).toBe("3 天前");
  });

  it("一周以前退到 MM-DD", () => {
    const result = relativeConversationTime("2026-11-10T10:00:00Z", now);
    expect(result).toMatch(/^11-10$/);
  });

  it("坏时间返回空串（不显示 Invalid Date）", () => {
    expect(relativeConversationTime("not-a-date", now)).toBe("");
  });

  it("无时区后缀的 UTC 串按 UTC 解释，不会多出 8 小时", () => {
    // 后端当前序列化就是这种形态（不带 Z / +00:00）。
    expect(relativeConversationTime("2026-11-28T09:59:40", now)).toBe("刚刚");
    expect(relativeConversationTime("2026-11-28T07:00:00", now)).toBe("3 小时前");
  });
});

describe("侧栏折叠偏好", () => {
  it("折叠组名单往返；没存过返回 null（默认全折叠），坏 JSON 也退回 null", () => {
    const storage = fakeStorage();
    expect(loadCollapsedGroups(storage)).toBeNull();
    saveCollapsedGroups(["字节", "面试准备"], storage);
    expect(loadCollapsedGroups(storage)).toEqual(["字节", "面试准备"]);
    saveCollapsedGroups([], storage);
    expect(loadCollapsedGroups(storage)).toEqual([]);

    storage.setItem("assistant.sidebar.groups.collapsed.v1", "{bad");
    expect(loadCollapsedGroups(storage)).toBeNull();
  });

  it("最近区展开状态可往返，默认收起", () => {
    const storage = fakeStorage();
    expect(loadRecentExpanded(storage)).toBe(false);
    saveRecentExpanded(true, storage);
    expect(loadRecentExpanded(storage)).toBe(true);
  });
});
