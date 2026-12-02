// SPDX-License-Identifier: Apache-2.0
/**
 * #10 后台助手 run 重连、seq 去重、显式停止与页面恢复单测。
 */
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AssistantActiveRun, AssistantStreamEvent } from "../../../types";

const assistantApiMocks = vi.hoisted(() => ({
  sendAssistantMessage: vi.fn(),
  regenerateAssistantMessage: vi.fn(),
  cancelAssistantRun: vi.fn(),
  getActiveConversationRun: vi.fn(),
  listActiveAssistantRuns: vi.fn(),
  subscribeAssistantRunEvents: vi.fn(),
}));

vi.mock("../../../api/assistant", () => assistantApiMocks);

import { createSSEFrameParserState, parseSSEFrames, consumeSSEGet } from "../../../api/stream";
import {
  attachAssistantRun,
  bootstrapActiveAssistantRun,
  getAssistantStreamState,
  registerAssistantStreamInstance,
  resetAssistantStreamForTests,
  resetFinishedConversationsForTests,
  restoreConversationActiveRun,
  stopAssistantStream,
  useFinishedConversations,
} from "./assistantStreamStore";
import { useRestoreStreamingConversation } from "./useRestoreStreamingConversation";
import {
  resetConversationDoneNoticeForTests,
  subscribeConversationDone,
  type ConversationDoneNotice,
} from "../conversationDoneNotice";

function makeRun(overrides: Partial<AssistantActiveRun> = {}): AssistantActiveRun {
  return {
    conversation_id: 21,
    message_id: 201,
    surface: "page",
    status: "running",
    last_seq: 3,
    truncated: false,
    tool_steps: 0,
    conversation_title: "Backend Architecture Review",
    created_at: "2026-12-02T10:00:00Z",
    finished_at: null,
    ...overrides,
  };
}

beforeEach(() => {
  resetAssistantStreamForTests();
  resetFinishedConversationsForTests();
  resetConversationDoneNoticeForTests();
  assistantApiMocks.sendAssistantMessage.mockReset();
  assistantApiMocks.regenerateAssistantMessage.mockReset();
  assistantApiMocks.cancelAssistantRun.mockReset().mockResolvedValue({
    message_id: 201,
    status: "cancelled",
    cancelled: true,
  });
  assistantApiMocks.getActiveConversationRun.mockReset().mockResolvedValue(null);
  assistantApiMocks.listActiveAssistantRuns.mockReset().mockResolvedValue([]);
  assistantApiMocks.subscribeAssistantRunEvents.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("parseSSEFrames & consumeSSEGet (#10)", () => {
  it("extracts SSE id frames and sends Last-Event-ID header when afterSeq > 0", async () => {
    const encoder = new TextEncoder();
    const chunks = [
      encoder.encode('id: 5\ndata: {"type":"delta","text":"hello","seq":5}\n\n'),
      encoder.encode('id: 6\ndata: {"type":"done","seq":6}\n\n'),
    ];
    let idx = 0;
    const fakeResponse = {
      ok: true,
      body: {
        getReader: () => ({
          read: async () =>
            idx < chunks.length
              ? { done: false, value: chunks[idx++] }
              : { done: true, value: undefined },
        }),
      },
    } as unknown as Response;
    const fetchMock = vi.fn().mockResolvedValue(fakeResponse);
    vi.stubGlobal("fetch", fetchMock);

    const received: Array<{ event: AssistantStreamEvent; id?: string }> = [];
    await consumeSSEGet<AssistantStreamEvent>(
      "/api/assistant/runs/9/events?after=4",
      (event, eventId) => received.push({ event, id: eventId }),
      undefined,
      4,
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Headers).get("Last-Event-ID")).toBe("4");
    expect(received).toEqual([
      { event: { type: "delta", text: "hello", seq: 5 }, id: "5" },
      { event: { type: "done", seq: 6 }, id: "6" },
    ]);
  });

  it("handles trailing CRLF SSE frame boundaries cleanly", () => {
    const parser = createSSEFrameParserState();
    const { frames } = parseSSEFrames(parser, 'id: 2\r\ndata: {"type":"delta","seq":2}\r\n\r\n');
    expect(frames).toEqual([{ id: "2", data: '{"type":"delta","seq":2}' }]);
  });
});

describe("assistantStreamRunReconnect (#10)", () => {
  it("deduplicates repeated seq events and tracks toolSteps during reconnect", async () => {
    let releaseStream: () => void = () => undefined;
    const streamGate = new Promise<void>((resolve) => {
      releaseStream = resolve;
    });
    const reloadConversations = vi.fn().mockResolvedValue(undefined);
    const loadDetail = vi.fn().mockResolvedValue(undefined);
    const unregister = registerAssistantStreamInstance({
      activeIdRef: { current: 21 },
      reloadConversations,
      loadDetail,
    });

    assistantApiMocks.subscribeAssistantRunEvents.mockImplementation(
      async (_msgId, _afterSeq, onEvent) => {
        onEvent(
          {
            type: "start",
            user_message_id: 200,
            assistant_message_id: 201,
            conversation_title: "Backend Architecture Review",
            seq: 1,
          },
          "1",
        );
        onEvent({ type: "delta", text: "First part ", seq: 2 }, "2");
        // Duplicate seq=2 via JSON & SSE id: MUST NOT render twice
        onEvent({ type: "delta", text: "First part ", seq: 2 }, "2");
        onEvent({ type: "tool", name: "list_jobs", ok: true, summary: "3 jobs", seq: 3 }, "3");
        // Duplicate tool seq=3: MUST NOT increment toolSteps twice
        onEvent({ type: "tool", name: "list_jobs", ok: true, summary: "3 jobs", seq: 3 }, "3");
        onEvent({ type: "delta", text: "Second part", seq: 4 }, "4");
        await streamGate;
        onEvent({ type: "done", seq: 5 }, "5");
      },
    );

    const attachPromise = attachAssistantRun(makeRun());

    await waitFor(() => {
      const snap = getAssistantStreamState();
      expect(snap.sending).toBe(true);
      expect(snap.toolSteps).toBe(1);
      expect(snap.streamingText).toBe("First part Second part");
      expect(snap.runSeq).toBe(4);
    });

    releaseStream();
    await attachPromise;
    unregister();

    const finalState = getAssistantStreamState();
    expect(finalState.sending).toBe(false);
    expect(finalState.toolSteps).toBe(0);
    expect(loadDetail).toHaveBeenCalledWith(21);
  });

  it("refreshes conversation detail on truncated signal while keeping trailing stream", async () => {
    const reloadConversations = vi.fn().mockResolvedValue(undefined);
    const loadDetail = vi.fn().mockResolvedValue(undefined);
    const unregister = registerAssistantStreamInstance({
      activeIdRef: { current: 21 },
      reloadConversations,
      loadDetail,
    });

    assistantApiMocks.subscribeAssistantRunEvents.mockImplementation(
      async (_msgId, _afterSeq, onEvent) => {
        onEvent({ type: "truncated", latest_seq: 2005, truncated: true });
        onEvent({ type: "delta", text: "tail output", seq: 1500 }, "1500");
        onEvent({ type: "done", seq: 1501 }, "1501");
      },
    );

    await attachAssistantRun(makeRun());
    unregister();

    expect(loadDetail).toHaveBeenCalledTimes(2);
    expect(loadDetail).toHaveBeenCalledWith(21);
  });

  it("calls POST /runs/{id}/cancel BEFORE aborting local SSE reader on explicit stop", async () => {
    const callOrder: string[] = [];
    let abortSignal: AbortSignal | undefined;

    assistantApiMocks.subscribeAssistantRunEvents.mockImplementation(
      (_msgId, _afterSeq, onEvent, signal) => {
        abortSignal = signal;
        onEvent({
          type: "start",
          user_message_id: 200,
          assistant_message_id: 201,
          conversation_title: "Stop Test",
          seq: 1,
        });
        return new Promise<void>((_resolve, reject) => {
          signal?.addEventListener("abort", () => {
            callOrder.push("local_abort");
            reject(new DOMException("Aborted", "AbortError"));
          });
        });
      },
    );
    assistantApiMocks.cancelAssistantRun.mockImplementation(async (msgId, surface) => {
      callOrder.push(`cancel_api:${msgId}:${surface}`);
      expect(abortSignal?.aborted).toBe(false);
      return { message_id: msgId, status: "cancelled", cancelled: true };
    });

    const attachPromise = attachAssistantRun(makeRun({ conversation_title: "Stop Test" }));
    await waitFor(() => expect(getAssistantStreamState().activeMessageId).toBe(201));

    await stopAssistantStream();
    await attachPromise;

    expect(callOrder).toEqual(["cancel_api:201:page", "local_abort"]);
    expect(getAssistantStreamState().sending).toBe(false);
  });

  it("does not fire completion notification when cancelled event ends the stream", async () => {
    window.history.replaceState(null, "", "/tracker");
    const notices: ConversationDoneNotice[] = [];
    const unsubscribe = subscribeConversationDone((notice) => notices.push(notice));

    assistantApiMocks.subscribeAssistantRunEvents.mockImplementation(
      async (_msgId, _afterSeq, onEvent) => {
        onEvent({ type: "delta", text: "partial", seq: 2 }, "2");
        onEvent({ type: "cancelled", status: "cancelled", seq: 3 }, "3");
      },
    );

    await attachAssistantRun(makeRun());
    unsubscribe();
    expect(notices).toHaveLength(0);
    const { result } = renderHook(() => useFinishedConversations());
    expect(result.current.has(21)).toBe(false);
  });

  it("bootstrapActiveAssistantRun & useRestoreStreamingConversation restore active run on mount", async () => {
    const activeRun = makeRun({ conversation_id: 33, message_id: 303 });
    assistantApiMocks.listActiveAssistantRuns.mockResolvedValue([activeRun]);
    let finishStream: () => void = () => undefined;
    assistantApiMocks.subscribeAssistantRunEvents.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finishStream = resolve;
        }),
    );

    const selectConversation = vi.fn();
    renderHook(() =>
      useRestoreStreamingConversation({
        sending: false,
        sendingConversationId: null,
        activeId: null,
        requestedConversationId: undefined,
        startNew: false,
        surface: "page",
        selectConversation,
      }),
    );

    await waitFor(() => {
      expect(selectConversation).toHaveBeenCalledWith(33);
      expect(assistantApiMocks.subscribeAssistantRunEvents).toHaveBeenCalledWith(
        303,
        0,
        expect.any(Function),
        expect.any(AbortSignal),
        "page",
      );
    });
    finishStream();
  });

  it("respects ?new=1 and does not steal draft into background active run", async () => {
    assistantApiMocks.listActiveAssistantRuns.mockResolvedValue([makeRun()]);
    const selectConversation = vi.fn();

    renderHook(() =>
      useRestoreStreamingConversation({
        sending: false,
        sendingConversationId: null,
        activeId: null,
        requestedConversationId: undefined,
        startNew: true,
        surface: "page",
        selectConversation,
      }),
    );

    await act(async () => {
      await bootstrapActiveAssistantRun("page");
    });
    expect(selectConversation).not.toHaveBeenCalled();
  });

  it("restores active run directly when requestedConversationId is specified on reload", async () => {
    const activeRun = makeRun({ conversation_id: 44, message_id: 404 });
    assistantApiMocks.getActiveConversationRun.mockResolvedValue(activeRun);
    let finishStream: () => void = () => undefined;
    assistantApiMocks.subscribeAssistantRunEvents.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finishStream = resolve;
        }),
    );

    const selectConversation = vi.fn();
    renderHook(() =>
      useRestoreStreamingConversation({
        sending: false,
        sendingConversationId: null,
        activeId: null,
        requestedConversationId: 44,
        startNew: false,
        surface: "page",
        selectConversation,
      }),
    );

    await waitFor(() => {
      expect(assistantApiMocks.getActiveConversationRun).toHaveBeenCalledWith(44, "page");
      expect(assistantApiMocks.subscribeAssistantRunEvents).toHaveBeenCalledWith(
        404,
        0,
        expect.any(Function),
        expect.any(AbortSignal),
        "page",
      );
    });
    finishStream();
    await waitFor(() => expect(getAssistantStreamState().sending).toBe(false));

    const direct = await restoreConversationActiveRun(44, "page");
    expect(direct?.message_id).toBe(404);
    finishStream();
  });
});
