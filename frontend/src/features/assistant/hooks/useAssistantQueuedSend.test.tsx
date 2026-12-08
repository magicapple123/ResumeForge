// SPDX-License-Identifier: Apache-2.0
/** #30 生成中排队：上限、队首插入、流结束后自动发同一会话的队首。 */
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearAssistantTurnSettingCache,
  setAssistantTurnSettingCache,
} from "../assistantTurnSettings";
import {
  ASSISTANT_QUEUE_LIMIT,
  clearAssistantQueue,
  enqueueAssistantMessage,
  getAssistantQueue,
} from "./assistantQueueStore";
import { useAssistantQueuedSend } from "./useAssistantQueuedSend";

function options(overrides: Record<string, unknown> = {}) {
  return {
    conversationId: 7 as number | null,
    sending: true,
    content: "下一问",
    attachmentsCount: 0,
    send: vi.fn(),
    stop: vi.fn(),
    clearContent: vi.fn(),
    notify: vi.fn(),
    ...overrides,
  };
}

/** #17：写「生成中再发一条」的设置（缓存没就绪时默认排队）。 */
function setMidTurnMode(mode: "queue" | "interrupt") {
  setAssistantTurnSettingCache({ mid_turn_mode: mode, expand_long_replies: false });
}

beforeEach(() => {
  clearAssistantQueue();
  clearAssistantTurnSettingCache();
});

describe("assistantQueueStore", () => {
  it("最多 3 条；front 把「打断并发送」插到队首", () => {
    expect(enqueueAssistantMessage({ conversationId: 7, text: "a" })).toBe("ok");
    expect(enqueueAssistantMessage({ conversationId: 7, text: "b" }, true)).toBe("ok");
    expect(enqueueAssistantMessage({ conversationId: 7, text: "c" })).toBe("ok");
    expect(enqueueAssistantMessage({ conversationId: 7, text: "d" })).toBe("full");
    expect(getAssistantQueue().map((item) => item.text)).toEqual(["b", "a", "c"]);
  });
});

describe("useAssistantQueuedSend", () => {
  it("默认（queue）生成中提交只入队并清空输入；流结束后自动发队首", async () => {
    const props = options();
    const { result, rerender } = renderHook(
      (current: ReturnType<typeof options>) => useAssistantQueuedSend(current),
      { initialProps: props },
    );
    act(() => result.current.submit());
    expect(props.send).not.toHaveBeenCalled();
    // 排队不打断本轮：stop 一次都不该被调用（#17 的默认行为）。
    expect(props.stop).not.toHaveBeenCalled();
    expect(props.clearContent).toHaveBeenCalledTimes(1);
    expect(result.current.queue.map((item) => item.text)).toEqual(["下一问"]);

    rerender({ ...props, sending: false });
    await waitFor(() => expect(props.send).toHaveBeenCalledTimes(1));
    expect(props.send.mock.calls[0][0]).toBe("下一问");
    expect(result.current.queue).toHaveLength(0);
  });

  it("interrupt 模式：生成中 submit 走「插队首 + 停本轮 + 取消暂停」（#17）", async () => {
    setMidTurnMode("interrupt");
    const props = options();
    const { result, rerender } = renderHook(
      (current: ReturnType<typeof options>) => useAssistantQueuedSend(current),
      { initialProps: props },
    );
    act(() => result.current.submit());
    // 打断本轮，但这一句已经插到队首，等 sending 变 false 就发出。
    expect(props.stop).toHaveBeenCalledTimes(1);
    expect(props.send).not.toHaveBeenCalled();
    expect(props.clearContent).toHaveBeenCalledTimes(1);
    expect(result.current.queue.map((item) => item.text)).toEqual(["下一问"]);

    rerender({ ...props, sending: false });
    await waitFor(() => expect(props.send).toHaveBeenCalledTimes(1));
    expect(props.send.mock.calls[0][0]).toBe("下一问");
  });

  it("interrupt 模式下空正文不打断也不入队（不发半截消息）", () => {
    setMidTurnMode("interrupt");
    const props = options({ content: "" });
    const { result } = renderHook(() => useAssistantQueuedSend(props));
    act(() => result.current.submit());
    expect(props.stop).not.toHaveBeenCalled();
    expect(props.send).not.toHaveBeenCalled();
    expect(result.current.queue).toHaveLength(0);
  });

  it("队列满时保留输入内容并提示，不静默丢掉", () => {
    const props = options();
    const { result } = renderHook(() => useAssistantQueuedSend(props));
    for (let i = 0; i < ASSISTANT_QUEUE_LIMIT; i += 1) {
      act(() => result.current.submit());
    }
    act(() => result.current.submit());
    expect(result.current.queue).toHaveLength(ASSISTANT_QUEUE_LIMIT);
    expect(props.notify).toHaveBeenCalledWith(`最多排队 ${ASSISTANT_QUEUE_LIMIT} 条，先等一条发完`);
    expect(props.clearContent).toHaveBeenCalledTimes(ASSISTANT_QUEUE_LIMIT);
  });

  it("排队 2 条按顺序各发一次（流结束后逐条发出）", async () => {
    const props = options({ content: "第一问" });
    const { result, rerender } = renderHook(
      (current: ReturnType<typeof options>) => useAssistantQueuedSend(current),
      { initialProps: props },
    );
    act(() => result.current.submit());
    rerender({ ...props, content: "第二问" });
    act(() => result.current.submit());
    expect(result.current.queue.map((item) => item.text)).toEqual(["第一问", "第二问"]);

    rerender({ ...props, content: "", sending: false });
    await waitFor(() => expect(props.send).toHaveBeenCalledTimes(1));
    expect(props.send.mock.calls[0][0]).toBe("第一问");
    expect(result.current.queue.map((item) => item.text)).toEqual(["第二问"]);

    // 真实链路里 send 会把 sending 置回 true；这里显式模拟，再等它结束。
    rerender({ ...props, content: "", sending: true });
    rerender({ ...props, content: "", sending: false });
    await waitFor(() => expect(props.send).toHaveBeenCalledTimes(2));
    expect(props.send.mock.calls[1][0]).toBe("第二问");
    expect(result.current.queue).toHaveLength(0);
  });

  it("停止会保留队列并暂停自动发送；继续发送才发队首", async () => {
    const props = options();
    const { result, rerender } = renderHook(
      (current: ReturnType<typeof options>) => useAssistantQueuedSend(current),
      { initialProps: props },
    );
    act(() => result.current.submit());
    expect(result.current.queue).toHaveLength(1);
    act(() => result.current.stopKeepingQueue());
    expect(props.stop).toHaveBeenCalledTimes(1);
    expect(result.current.queue).toHaveLength(1);
    expect(result.current.paused).toBe(true);

    rerender({ ...props, sending: false });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(props.send).not.toHaveBeenCalled();

    act(() => result.current.resumeQueue());
    await waitFor(() => expect(props.send).toHaveBeenCalledTimes(1));
    expect(props.send.mock.calls[0][0]).toBe("下一问");
    expect(result.current.queue).toHaveLength(0);
  });

  it("切到别的会话不展示也不发送；切回来仍能发（不串台、不丢队列）", async () => {
    const props = options();
    const { result, rerender } = renderHook(
      (current: ReturnType<typeof options>) => useAssistantQueuedSend(current),
      { initialProps: props },
    );
    act(() => result.current.submit());
    rerender({ ...props, conversationId: 8, sending: false });
    expect(result.current.queue).toHaveLength(0);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(props.send).not.toHaveBeenCalled();

    rerender({ ...props, conversationId: 7, sending: false });
    await waitFor(() => expect(props.send).toHaveBeenCalledTimes(1));
    expect(props.send.mock.calls[0][0]).toBe("下一问");
  });

  it("点队列消息可取回正文并从队列移除（可改）", () => {
    const props = options();
    const { result } = renderHook(() => useAssistantQueuedSend(props));
    act(() => result.current.submit());
    const id = result.current.queue[0].id;
    let text: string | null = null;
    act(() => {
      text = result.current.take(id);
    });
    expect(text).toBe("下一问");
    expect(result.current.queue).toHaveLength(0);
  });
});
