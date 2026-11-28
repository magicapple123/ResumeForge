// SPDX-License-Identifier: Apache-2.0
/** #30 生成中排队：上限、队首插入、流结束后自动发同一会话的队首。 */
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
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

beforeEach(() => {
  clearAssistantQueue();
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
  it("生成中提交只入队并清空输入；流结束后自动发队首", async () => {
    const props = options();
    const { result, rerender } = renderHook(
      (current: ReturnType<typeof options>) => useAssistantQueuedSend(current),
      { initialProps: props },
    );
    act(() => result.current.submit());
    expect(props.send).not.toHaveBeenCalled();
    expect(props.clearContent).toHaveBeenCalledTimes(1);
    expect(result.current.queue.map((item) => item.text)).toEqual(["下一问"]);

    rerender({ ...props, sending: false });
    await waitFor(() => expect(props.send).toHaveBeenCalledTimes(1));
    expect(props.send.mock.calls[0][0]).toBe("下一问");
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
