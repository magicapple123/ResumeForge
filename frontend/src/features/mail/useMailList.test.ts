// SPDX-License-Identifier: Apache-2.0
/**
 * Q-16：`bumpUnread` 的本地计数语义。
 *
 * 这里只钉纯增减/夹取行为——「什么时候该调它」由 MailPage 的用例覆盖
 * （标记未读 +1、打开未读自动标已读 -1），两者分工不重叠。
 */
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const listMessages = vi.fn();

vi.mock("./api", () => ({
  listMessages: (...args: unknown[]) => listMessages(...args),
}));

import { useMailList } from "./useMailList";

const BASE_PARAMS = {
  view: "all" as const,
  accountId: null,
  keyword: "",
  onlyAttachment: false,
  excludeSent: false,
  needsReplyOnly: false,
  sort: "newest" as const,
  refreshKey: 0,
};

function mockCounts(unreadTotal: number) {
  listMessages.mockImplementation((params: { view: string }) =>
    Promise.resolve({
      items: [],
      total: params.view === "unread" ? unreadTotal : 0,
      next_cursor: null,
      view: params.view,
    }),
  );
}

describe("useMailList bumpUnread (Q-16)", () => {
  beforeEach(() => {
    listMessages.mockReset();
  });

  it("已知道真实未读数时按 delta 增减", async () => {
    mockCounts(3);
    const { result } = renderHook(() => useMailList(BASE_PARAMS));

    await act(async () => {
      await result.current.reloadCounts(null);
    });
    await waitFor(() => expect(result.current.viewCounts.unread).toBe(3));

    act(() => result.current.bumpUnread(1));
    expect(result.current.viewCounts.unread).toBe(4);

    act(() => result.current.bumpUnread(-1));
    expect(result.current.viewCounts.unread).toBe(3);
  });

  it("减到 0 以下时夹在 0，不出现负数", async () => {
    mockCounts(0);
    const { result } = renderHook(() => useMailList(BASE_PARAMS));

    await act(async () => {
      await result.current.reloadCounts(null);
    });
    await waitFor(() => expect(result.current.viewCounts.unread).toBe(0));

    act(() => result.current.bumpUnread(-1));
    expect(result.current.viewCounts.unread).toBe(0);
  });

  it("还不知道真实值时不猜数字", async () => {
    mockCounts(3);
    const { result } = renderHook(() => useMailList(BASE_PARAMS));

    // 一次 counts 都没拉过 → viewCounts.unread 不存在
    expect(result.current.viewCounts.unread).toBeUndefined();
    act(() => result.current.bumpUnread(-1));
    expect(result.current.viewCounts.unread).toBeUndefined();
  });
});
