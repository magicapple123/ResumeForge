// SPDX-License-Identifier: Apache-2.0
/**
 * #10 跨页生成指示条、interrupted 状态气泡与重连防双气泡单测。
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { App as AntdApp } from "antd";
import { createRef } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AssistantActiveRun, AssistantMessage } from "../../../types";
import { t } from "../../../i18n";

const assistantApiMocks = vi.hoisted(() => ({
  sendAssistantMessage: vi.fn(),
  regenerateAssistantMessage: vi.fn(),
  cancelAssistantRun: vi.fn(),
  getActiveConversationRun: vi.fn(),
  listActiveAssistantRuns: vi.fn(),
  subscribeAssistantRunEvents: vi.fn(),
}));

vi.mock("../../../api/assistant", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../api/assistant")>()),
  ...assistantApiMocks,
}));

import GlobalGeneratingIndicator from "./GlobalGeneratingIndicator";
import AssistantMessageBubble from "./AssistantMessageBubble";
import AssistantMessageList from "./AssistantMessageList";
import { patchAssistantStream, resetAssistantStreamForTests } from "../hooks/assistantStreamCore";

function LocationProbe() {
  const location = useLocation();
  return <span data-testid="route-probe">{`${location.pathname}${location.search}`}</span>;
}

function renderIndicator(initialEntry = "/tracker") {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <GlobalGeneratingIndicator />
      <LocationProbe />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  resetAssistantStreamForTests();
  assistantApiMocks.listActiveAssistantRuns.mockReset().mockResolvedValue([]);
  assistantApiMocks.subscribeAssistantRunEvents.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("GlobalGeneratingIndicator (#10)", () => {
  it("stays hidden when idle and on /assistant route", () => {
    const view = renderIndicator("/tracker");
    expect(screen.queryByRole("status")).toBeNull();
    view.unmount();

    act(() => {
      patchAssistantStream({
        sending: true,
        sendingConversationId: 12,
        activeConversationTitle: "Mock Interview Prep",
        toolSteps: 2,
      });
    });

    renderIndicator("/assistant");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("displays title + live toolSteps on /tracker, navigates back on click, and disappears on done", async () => {
    const run: AssistantActiveRun = {
      conversation_id: 55,
      message_id: 505,
      surface: "page",
      status: "running",
      last_seq: 1,
      truncated: false,
      tool_steps: 1,
      conversation_title: "Resume Critique Session",
      created_at: "2026-12-02T10:00:00Z",
      finished_at: null,
    };
    assistantApiMocks.listActiveAssistantRuns.mockResolvedValue([run]);
    let emitDone: () => void = () => undefined;
    assistantApiMocks.subscribeAssistantRunEvents.mockImplementation(
      (_msgId, _afterSeq, onEvent) => {
        onEvent({
          type: "tool",
          name: "read_resume",
          ok: true,
          summary: "loaded",
          seq: 2,
        });
        return new Promise<void>((resolve) => {
          emitDone = () => {
            onEvent({ type: "done", seq: 3 });
            resolve();
          };
        });
      },
    );

    renderIndicator("/tracker");

    await waitFor(() => {
      expect(screen.getByRole("status")).toBeInTheDocument();
      expect(screen.getByText(t("assistantGenerating.title"))).toBeInTheDocument();
      expect(screen.getByText("Resume Critique Session")).toBeInTheDocument();
      expect(
        screen.getByText(t("assistantGenerating.toolSteps", { count: 1 })),
      ).toBeInTheDocument();
    });

    fireEvent.click(
      screen.getByRole("button", { name: t("assistantGenerating.viewConversation") }),
    );
    expect(screen.getByTestId("route-probe").textContent).toBe("/assistant?conversation=55");
    expect(screen.queryByRole("status")).toBeNull();

    // Even if stream finishes afterwards, returning to /tracker keeps indicator hidden
    act(() => {
      emitDone();
    });
    await waitFor(() => {
      expect(screen.queryByRole("status")).toBeNull();
    });
  });
});

describe("AssistantMessageBubble & List interrupted state (#10)", () => {
  const baseMessage: AssistantMessage = {
    id: 90,
    conversation_id: 55,
    role: "assistant",
    kind: "normal",
    content: "Partial output before restart",
    quoted_message_id: null,
    attachments: [],
    context: { tool_calls: [] },
    status: "interrupted",
    error: "Restart interrupted",
    model: "deepseek-flash",
    created_at: "2026-12-02T10:00:00Z",
  };

  it("renders interrupted warning alert with localized copy and retry button", () => {
    const onRegenerate = vi.fn();
    render(
      <AntdApp>
        <MemoryRouter>
          <AssistantMessageBubble
            item={baseMessage}
            selected={false}
            showRegenerate
            regenerateDisabled={false}
            onQuote={vi.fn()}
            onDeleteMessage={vi.fn()}
            onRegenerate={onRegenerate}
            onEnterSelecting={vi.fn()}
          />
        </MemoryRouter>
      </AntdApp>,
    );

    expect(screen.getByText(t("assistantUi.messageList.interrupted"))).toBeInTheDocument();
    const retryPattern = new RegExp(
      `^${t("assistantUi.messageList.retry").split("").join("\\s*")}$`,
    );
    const retryBtn = screen.getByRole("button", { name: retryPattern });
    fireEvent.click(retryBtn);
    expect(onRegenerate).toHaveBeenCalledWith(baseMessage);
  });

  it("filters matching pending assistant message during active stream reconnect", () => {
    render(
      <AntdApp>
        <MemoryRouter>
          <AssistantMessageList
            detail={{
              id: 55,
              title: "Resume Critique Session",
              surface: "page",
              pinned: false,
              favorite: false,
              archived: false,
              group_name: "",
              memory_off: false,
              legacy_skills: [],
              message_count: 2,
              has_earlier: false,
              compaction: null,
              created_at: "2026-12-02T10:00:00Z",
              updated_at: "2026-12-02T10:00:00Z",
              messages: [
                {
                  id: 504,
                  conversation_id: 55,
                  role: "user",
                  kind: "normal",
                  content: "User question",
                  quoted_message_id: null,
                  attachments: [],
                  context: {},
                  status: "complete",
                  error: "",
                  model: "",
                  created_at: "2026-12-02T10:00:00Z",
                },
                {
                  id: 505,
                  conversation_id: 55,
                  role: "assistant",
                  kind: "normal",
                  content: "",
                  quoted_message_id: null,
                  attachments: [],
                  context: {},
                  status: "pending",
                  error: "",
                  model: "deepseek-flash",
                  created_at: "2026-12-02T10:00:00Z",
                },
              ],
            }}
            showLoading={false}
            activeStream
            sending
            activeMessageId={505}
            pendingUserText=""
            pendingSentAt=""
            pendingUserAttachments={[]}
            streamingText="Live delta chunk"
            streamingReasoning=""
            streamingSources={[]}
            streamingSourceMap={[]}
            streamingTools={[]}
            progressText=""
            streamError=""
            messageEndRef={createRef<HTMLDivElement>()}
            enabledSkillCount={0}
            skillsLoaded
            onChoosePrompt={vi.fn()}
            onManageSkills={vi.fn()}
            onQuote={vi.fn()}
            onDeleteMessage={vi.fn()}
            onEnterSelecting={vi.fn()}
            selecting={false}
            selectedIds={new Set()}
            onToggleSelected={vi.fn()}
          />
        </MemoryRouter>
      </AntdApp>,
    );

    expect(screen.getByText("User question")).toBeInTheDocument();
    expect(screen.getByText("Live delta chunk")).toBeInTheDocument();
    expect(screen.queryByText(t("assistantUi.messageList.preparing"))).toBeNull();
  });
});
