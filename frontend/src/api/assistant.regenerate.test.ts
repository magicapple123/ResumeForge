// SPDX-License-Identifier: Apache-2.0
/** #30 失败重试必须打到后端的 regenerate 端点（而不是重新发一条用户消息）。 */
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ consumeSSE: vi.fn() }));
vi.mock("./stream", () => ({ consumeSSE: mocks.consumeSSE }));

import { regenerateAssistantMessage } from "./assistant";

describe("regenerateAssistantMessage", () => {
  it("对指定会话与消息调用 regenerate，并带上 surface", async () => {
    mocks.consumeSSE.mockResolvedValue(undefined);
    await regenerateAssistantMessage(
      7,
      4,
      { reasoning_effort: "medium" },
      vi.fn(),
      undefined,
      "page",
    );
    expect(mocks.consumeSSE).toHaveBeenCalledTimes(1);
    const [url, payload, , signal, ...rest] = mocks.consumeSSE.mock.calls[0] as [
      string,
      unknown,
      unknown,
      AbortSignal | undefined,
      ...unknown[],
    ];
    expect(url).toBe("/api/assistant/conversations/7/messages/4/regenerate?surface=page");
    expect(payload).toEqual({ reasoning_effort: "medium" });
    expect(signal).toBeUndefined();
    expect(rest).toHaveLength(0);
  });
});
