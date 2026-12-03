// SPDX-License-Identifier: Apache-2.0
/**
 * #03 助手回复每个阶段只显示**一处**进行提示。
 *
 * 验收口径（实施计划「各状态的优先顺序」）：
 * 1. 尚无真实正文且无可展开过程 → 「正在准备回答」；
 * 2. 已有思考内容 → 由可展开的思考过程承担；
 * 3. 已有工具步骤 → 「进行中 · N 个步骤」；
 * 4. 收到可见正文 → 正文末尾光标，过程入口中性呈现「处理过程」；
 * 5. 完成 / 失败 / 停止 / 重连按真实生命周期收尾，结束后不留进行态；
 * 6. 真实业务提示独立展示，不并入这条状态。
 *
 * 两条断言必须同时成立：**可见**的进行提示只有一处（`visibleProgressMarkers()`），
 * 且读屏播报（`reply-progress-announcement`）仍在——不能只把重复状态挪进不可见节点。
 */
import { App as AntdApp } from "antd";
import { cleanup, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  AssistantConversationDetail,
  AssistantMessage,
  AssistantToolCall,
} from "../../../types";
import { t } from "../../../i18n";
import AssistantMessageList from "./AssistantMessageList";

/** 测试数据（用户提问 / 回答正文）：不是界面文案，统一提成常量便于断言。 */
const USER_TEXT = "用户问题";
const PARTIAL_TEXT = "已经写出的部分";
const ANSWER_TEXT = "我找到了三份匹配的岗位";
const EXTRA_TEXT = "正在补充检索结果";
const STOPPED_TEXT = "只写了一半的回答";
const DONE_TEXT = "回答正文";
const REASONING_TEXT = "先看简历，再找岗位";
const REASONING_EXTRA = "先补充一次检索";
const ERROR_TEXT = "搜索服务超时";

const TOOL: AssistantToolCall = {
  name: "read_resume",
  arguments: {},
  summary: "已读取简历",
  link: "",
  ok: true,
  error: "",
};

function message(overrides: Partial<AssistantMessage> = {}): AssistantMessage {
  return {
    id: 1,
    conversation_id: 1,
    role: "assistant",
    content: DONE_TEXT,
    quoted_message_id: null,
    attachments: [],
    context: {},
    status: "complete",
    error: "",
    model: "test-model",
    created_at: "2026-12-03T10:00:00",
    ...overrides,
  };
}

function detailWith(messages: AssistantMessage[]): AssistantConversationDetail {
  return {
    id: 1,
    title: "conversation",
    surface: "page",
    pinned: false,
    favorite: false,
    archived: false,
    group_name: "",
    message_count: messages.length,
    created_at: "2026-12-03T10:00:00",
    updated_at: "2026-12-03T10:00:00",
    messages,
    legacy_skills: [],
  } as AssistantConversationDetail;
}

interface StreamProps {
  sending?: boolean;
  activeStream?: boolean;
  streamingText?: string;
  streamingReasoning?: string;
  streamingTools?: AssistantToolCall[];
  progressText?: string;
  streamError?: string;
  detail?: AssistantConversationDetail;
  activeMessageId?: number | null;
}

function renderList(props: StreamProps = {}) {
  return render(
    <AntdApp>
      <AssistantMessageList
        detail={props.detail ?? detailWith([message({ id: 1, role: "user", content: USER_TEXT })])}
        showLoading={false}
        activeStream={props.activeStream ?? true}
        sending={props.sending ?? true}
        activeMessageId={props.activeMessageId ?? null}
        pendingUserText=""
        pendingSentAt="2026-12-03T10:00:00"
        pendingUserAttachments={[]}
        streamingText={props.streamingText ?? ""}
        streamingReasoning={props.streamingReasoning ?? ""}
        streamingSources={[]}
        streamingSourceMap={[]}
        streamingTools={props.streamingTools ?? []}
        progressText={props.progressText ?? ""}
        streamError={props.streamError ?? ""}
        messageEndRef={createRef<HTMLDivElement>()}
        enabledSkillCount={0}
        skillsLoaded
        onChoosePrompt={vi.fn()}
        onManageSkills={vi.fn()}
        onQuote={vi.fn()}
        onDeleteMessage={vi.fn()}
        onEnterSelecting={vi.fn()}
        selecting={false}
        selectedIds={new Set<number>()}
        onToggleSelected={vi.fn()}
      />
    </AntdApp>,
  );
}

/**
 * 当前**可见**的进行提示。每个阶段必须恰好命中一个：
 * `status-row`（等待）· `reasoning`（只有思考）· `process`（有步骤）· `cursor`（正文输出中）。
 *
 * 用图标类名取而不是文字：过程入口的标题是可见文案，读屏播报又用同一句话，
 * 按文字取会把「视觉一处 + 播报一处」混在一起数。
 */
function visibleProgressMarkers(): string[] {
  const markers: string[] = [];
  if (document.querySelector('[data-testid="reply-progress-visible"]')) markers.push("status-row");
  if (document.querySelector('[data-testid="reply-cursor"]')) markers.push("cursor");
  if (document.querySelector('[data-testid="message-process-toggle"] .is-active'))
    markers.push("process");
  if (document.querySelector('[data-testid="message-reasoning"] .assistant-process-dot'))
    markers.push("reasoning");
  return markers;
}

function processIconState(): string {
  const icon = document.querySelector(
    '[data-testid="message-process-toggle"] .assistant-process-icon',
  );
  if (!icon) return "missing";
  if (icon.classList.contains("is-active")) return "running";
  if (icon.classList.contains("is-neutral")) return "neutral";
  return "done";
}

function announcement(): HTMLElement {
  return screen.getByTestId("reply-progress-announcement");
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("#03 每个阶段只有一处进行提示", () => {
  it("等待回复：只剩「正在准备回答」，没有思考占位与状态行叠加", () => {
    renderList();

    expect(visibleProgressMarkers()).toEqual(["status-row"]);
    // 旧实现会在这个位置再插一段「正在思考…」正文占位。
    expect(screen.queryByText(t("assistantUi.messageList.thinking"))).toBeNull();
    expect(screen.getByTestId("reply-progress-visible").textContent).toContain(
      t("assistantUi.messageList.preparing"),
    );
    // 读屏播报仍在。
    expect(announcement()).toHaveAttribute("role", "status");
    expect(announcement().textContent).toBe(t("assistantUi.messageList.preparing"));
  });

  it("已有工具步骤：由过程入口「进行中 · N 个步骤」独自承担", () => {
    renderList({ streamingTools: [TOOL, { ...TOOL, name: "search_jobs" }] });

    expect(visibleProgressMarkers()).toEqual(["process"]);
    const toggle = screen.getByTestId("message-process-toggle");
    expect(processIconState()).toBe("running");
    expect(toggle.textContent).toContain(t("assistantUi.process.running"));
    expect(toggle.textContent).toContain(t("assistantUi.process.steps", { count: 2 }));
    // 不再有额外的「正在准备回答」行。
    expect(document.querySelector('[data-testid="reply-progress-visible"]')).toBeNull();
    expect(announcement().textContent).toBe(
      `${t("assistantUi.process.running")} · ${t("assistantUi.process.steps", { count: 2 })}`,
    );
  });

  it("只有思考内容：由可展开的思考过程承担单一状态", () => {
    renderList({ streamingReasoning: REASONING_TEXT });

    expect(visibleProgressMarkers()).toEqual(["reasoning"]);
    const reasoning = screen.getByTestId("message-reasoning");
    expect(reasoning.textContent).toContain(t("assistantUi.reasoning.title"));
    expect(document.querySelector('[data-testid="reply-progress-visible"]')).toBeNull();
    expect(announcement().textContent).toBe(t("assistantUi.messageList.thinking"));
  });

  it("正文开始输出：由末尾光标承担，过程入口转为中性「处理过程」", () => {
    renderList({ streamingText: ANSWER_TEXT, streamingTools: [TOOL] });

    expect(visibleProgressMarkers()).toEqual(["cursor"]);
    const toggle = screen.getByTestId("message-process-toggle");
    expect(processIconState()).toBe("neutral");
    expect(toggle.textContent).toContain(t("assistantUi.process.neutral"));
    expect(toggle.textContent).not.toContain(t("assistantUi.process.running"));
    expect(screen.getByText(ANSWER_TEXT)).toBeInTheDocument();
    expect(announcement().textContent).toBe(t("assistantUi.messageList.streaming"));
  });

  it("已经输出正文后又收到工具步骤：仍然只保留正文光标一处", () => {
    renderList({
      streamingText: EXTRA_TEXT,
      streamingReasoning: REASONING_EXTRA,
      streamingTools: [TOOL],
    });

    expect(visibleProgressMarkers()).toEqual(["cursor"]);
    expect(processIconState()).toBe("neutral");
    // 有工具步骤时思考收进过程块内部，不再单独占一处状态。
    expect(screen.queryByTestId("message-reasoning")).toBeNull();
  });
});

describe("#03 生命周期收尾后不留进行态", () => {
  it("完成：过程块显示已完成，没有状态行与光标", () => {
    renderList({
      sending: false,
      detail: detailWith([
        message({ id: 1, role: "user", content: USER_TEXT }),
        message({ id: 2, content: DONE_TEXT, context: { tool_calls: [TOOL] } }),
      ]),
    });

    expect(visibleProgressMarkers()).toEqual([]);
    expect(processIconState()).toBe("done");
    expect(screen.getByTestId("message-process-toggle").textContent).toContain(
      t("assistantUi.process.done"),
    );
    expect(screen.queryByTestId("reply-progress-announcement")).toBeNull();
    expect(screen.getByText(DONE_TEXT)).toBeInTheDocument();
  });

  it("停止：收尾后正文落成历史消息，不留进行提示", () => {
    renderList({
      sending: false,
      detail: detailWith([
        message({ id: 1, role: "user", content: USER_TEXT }),
        message({ id: 2, content: STOPPED_TEXT, status: "cancelled" }),
      ]),
    });

    expect(visibleProgressMarkers()).toEqual([]);
    expect(screen.queryByTestId("reply-progress-announcement")).toBeNull();
    expect(screen.getByText(STOPPED_TEXT)).toBeInTheDocument();
  });

  it("失败：错误独立提示，进行态立即收尾", () => {
    renderList({ streamingText: PARTIAL_TEXT, streamError: ERROR_TEXT });

    expect(visibleProgressMarkers()).toEqual([]);
    expect(screen.queryByTestId("reply-progress-announcement")).toBeNull();
    expect(screen.getByText(ERROR_TEXT)).toBeInTheDocument();
    expect(screen.getByText(PARTIAL_TEXT)).toBeInTheDocument();
  });

  it("重连：pending 气泡被过滤，只剩一处等待提示", () => {
    renderList({
      activeMessageId: 505,
      detail: detailWith([
        message({ id: 504, role: "user", content: USER_TEXT }),
        message({ id: 505, content: "", status: "pending" }),
      ]),
    });

    expect(document.querySelectorAll(".assistant-message--assistant")).toHaveLength(1);
    expect(visibleProgressMarkers()).toEqual(["status-row"]);
    expect(screen.getByText(USER_TEXT)).toBeInTheDocument();
  });
});

describe("#03 真实业务提示独立展示", () => {
  it("搜索额度提示不并入进行态：仍只有一处可见进行提示", () => {
    const note = t("assistantLimits.paused.streamNote");
    renderList({ progressText: note, streamingText: PARTIAL_TEXT });

    expect(visibleProgressMarkers()).toEqual(["cursor"]);
    const notice = document.querySelector(".assistant-reply-notice");
    expect(notice?.textContent).toBe(note);
    // 提示独立成行，不落进过程块（这条用例没有工具步骤，过程块整体不渲染）。
    expect(document.querySelector(".assistant-process")).toBeNull();
    expect(notice?.closest(".assistant-message-body")).not.toBeNull();
  });
});
