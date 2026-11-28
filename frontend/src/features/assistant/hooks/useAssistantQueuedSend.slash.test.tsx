// SPDX-License-Identifier: Apache-2.0
/** #26：发送前剔除 `/技能名` 提示 token（正文其余部分逐字保留）。 */
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearAssistantQueue } from "./assistantQueueStore";
import { forgetSlashTokens, rememberSlashToken } from "../components/composer/slashCommands";
import { useAssistantQueuedSend } from "./useAssistantQueuedSend";

function options(overrides: Record<string, unknown> = {}) {
  return {
    conversationId: 7 as number | null,
    sending: false,
    content: "",
    attachmentsCount: 0,
    send: vi.fn(),
    stop: vi.fn(),
    clearContent: vi.fn(),
    notify: vi.fn(),
    ...overrides,
  };
}

beforeEach(() => {
  clearAssistantQueue();
  forgetSlashTokens();
});

describe("useAssistantQueuedSend 剔除斜杠 token", () => {
  it("直接从面板选的技能：发送时正文不含 /技能名", () => {
    rememberSlashToken("简历诊断");
    const props = options({ content: "/简历诊断 帮我把这段写短一点" });
    const { result } = renderHook(() => useAssistantQueuedSend(props));

    act(() => result.current.submit());

    expect(props.send).toHaveBeenCalledTimes(1);
    expect(props.send.mock.calls[0][0]).toBe("帮我把这段写短一点");
  });

  it("排队那条也剔（排队与直接发用同一条规则）", () => {
    rememberSlashToken("简历诊断");
    const props = options({ content: "/简历诊断 第二问", sending: true });
    const { result } = renderHook(() => useAssistantQueuedSend(props));

    act(() => result.current.submit());

    expect(result.current.queue.map((item) => item.text)).toEqual(["第二问"]);
  });

  it("打断并发送同样剔除", () => {
    rememberSlashToken("简历诊断");
    const props = options({ content: "/简历诊断 打断这句", sending: true });
    const { result } = renderHook(() => useAssistantQueuedSend(props));

    act(() => result.current.interruptAndSend());

    expect(result.current.queue.map((item) => item.text)).toEqual(["打断这句"]);
  });

  it("用户手打的斜杠不被误伤（只剔面板插入过的名字）", () => {
    rememberSlashToken("简历诊断");
    const props = options({ content: "/usr/local 是什么" });
    const { result } = renderHook(() => useAssistantQueuedSend(props));

    act(() => result.current.submit());

    expect(props.send.mock.calls[0][0]).toBe("/usr/local 是什么");
  });
});
