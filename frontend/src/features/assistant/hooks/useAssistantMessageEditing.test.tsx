// SPDX-License-Identifier: Apache-2.0
/** #30 编辑重跑：确认文案、删除范围与重发文本。 */
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AssistantMessage } from "../../../types";

const deleteAssistantMessages = vi.fn();
vi.mock("../../../api/assistant", () => ({
  deleteAssistantMessages: (...args: unknown[]) => deleteAssistantMessages(...args),
}));

import { useAssistantMessageEditing } from "./useAssistantMessageEditing";

function message(overrides: Partial<AssistantMessage> = {}): AssistantMessage {
  return {
    id: 1,
    conversation_id: 7,
    role: "user",
    content: "旧问题",
    quoted_message_id: null,
    attachments: [],
    context: {},
    status: "complete",
    error: "",
    model: "",
    created_at: "2026-11-28T10:00:00",
    ...overrides,
  };
}

const target = message();
const later = message({ id: 2, role: "assistant", content: "旧回答" });

beforeEach(() => {
  deleteAssistantMessages.mockReset();
  deleteAssistantMessages.mockResolvedValue({ deleted: 2 });
});

describe("useAssistantMessageEditing", () => {
  it("确认后删掉这条及其后全部，再用新文本沿原上下文重发", async () => {
    const confirm = vi.fn();
    const send = vi.fn();
    const { result } = renderHook(() =>
      useAssistantMessageEditing({
        conversationId: 7,
        messages: [target, later],
        surface: "page",
        send,
        confirm,
        notifyError: vi.fn(),
      }),
    );
    act(() => result.current(target, "  改过的问题  "));
    expect(confirm).toHaveBeenCalledTimes(1);
    const options = confirm.mock.calls[0][0];
    expect(options.content).toContain("2 条");
    await act(async () => {
      await options.onOk();
    });
    expect(deleteAssistantMessages).toHaveBeenCalledWith(7, [1, 2], "page");
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toBe("改过的问题");
    expect(options.content).not.toContain("已写入数据");
  });

  it("删除范围内有写操作时，确认文案提示数据不会回滚", () => {
    const confirm = vi.fn();
    const wrote = message({
      id: 3,
      role: "assistant",
      context: {
        tool_calls: [
          {
            name: "update_resume",
            arguments: {},
            summary: "",
            link: "",
            ok: true,
            error: "",
            changed: true,
          },
        ],
      },
    });
    const { result } = renderHook(() =>
      useAssistantMessageEditing({
        conversationId: 7,
        messages: [target, wrote],
        surface: "page",
        send: vi.fn(),
        confirm,
        notifyError: vi.fn(),
      }),
    );
    act(() => result.current(target, "改过的问题"));
    expect(confirm.mock.calls[0][0].content).toContain("已写入数据");
  });
});
