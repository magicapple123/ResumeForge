// SPDX-License-Identifier: Apache-2.0
/**
 * #7 参考来源归属：来源属于**助手回答**，不属于提问。
 *
 * 这一组用例守四件事：
 * 1. 用户气泡上不再有来源卡（改版前所有角色都渲染，刷新后来源跑到提问一侧）；
 * 2. 助手气泡正常显示来源；
 * 3. 旧会话（来源只写在用户消息的 context 上）仍然显示在回答下方，且用完即止；
 * 4. 搜索失败 / 断流时来源照样列出，但标成「上次检索到的来源」并落在错误提示下方。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  AssistantConversationDetail,
  AssistantMessage,
  AssistantSource,
} from "../../../types";
import { t } from "../../../i18n";
import AssistantMessageList from "./AssistantMessageList";

const USER_TEXT = "找几个岗位";
const ANSWER_ONE = "第一轮回答";
const ANSWER_TWO = "第二轮回答";
const ERROR_TEXT = "搜索服务不可用";

const SOURCE_A: AssistantSource = { title: "示例 A", url: "https://example.com/a", snippet: "" };
const SOURCE_B: AssistantSource = { title: "示例 B", url: "https://example.com/b", snippet: "" };

function message(overrides: Partial<AssistantMessage> = {}): AssistantMessage {
  return {
    id: 1,
    conversation_id: 1,
    role: "assistant",
    content: "answer",
    quoted_message_id: null,
    attachments: [],
    context: {},
    status: "complete",
    error: "",
    model: "test-model",
    created_at: "2026-08-20T10:00:00",
    ...overrides,
  };
}

function renderList(detail: AssistantConversationDetail) {
  return render(
    <AntdApp>
      <AssistantMessageList
        detail={detail}
        showLoading={false}
        activeStream={false}
        sending={false}
        pendingUserText=""
        pendingSentAt="2026-08-20T10:00:00"
        pendingUserAttachments={[]}
        streamingText=""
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
    </AntdApp>,
  );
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
    created_at: "2026-08-20T10:00:00",
    updated_at: "2026-08-20T10:00:00",
    messages,
    legacy_skills: [],
  } as AssistantConversationDetail;
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  window.localStorage.clear();
});

describe("参考来源归属（#7）", () => {
  it("用户气泡没有来源卡，助手气泡有", () => {
    renderList(
      detailWith([
        message({ id: 1, role: "user", content: USER_TEXT, context: { sources: [SOURCE_A] } }),
        message({
          id: 2,
          role: "assistant",
          content: ANSWER_ONE,
          context: { sources: [SOURCE_A] },
        }),
      ]),
    );

    const userArticle = screen.getByText(USER_TEXT).closest("article") as HTMLElement;
    const assistantArticle = screen.getByText(ANSWER_ONE).closest("article") as HTMLElement;
    expect(userArticle.querySelector(".assistant-sources")).toBeNull();
    expect(assistantArticle.querySelector(".assistant-sources")).not.toBeNull();
    // 两边都有时不重复：整页只有助手那一个来源块。
    expect(document.querySelectorAll(".assistant-sources")).toHaveLength(1);
  });

  it("旧会话（来源只写在用户消息上）也显示在回答下方，且只用一次", () => {
    renderList(
      detailWith([
        message({ id: 1, role: "user", content: USER_TEXT, context: { sources: [SOURCE_A] } }),
        message({ id: 2, role: "assistant", content: ANSWER_ONE }),
        message({ id: 3, role: "user", content: USER_TEXT }),
        message({ id: 4, role: "assistant", content: ANSWER_TWO }),
      ]),
    );

    const first = screen.getByText(ANSWER_ONE).closest("article") as HTMLElement;
    const second = screen.getByText(ANSWER_TWO).closest("article") as HTMLElement;
    const sources = first.querySelector(".assistant-sources") as HTMLElement;
    expect(sources).not.toBeNull();
    // 折叠面板里的条目要展开才渲染：展开后确认拿到的确实是用户那条消息上的来源。
    fireEvent.click(sources.querySelector(".ant-collapse-header") as HTMLElement);
    expect(sources.textContent).toContain(SOURCE_A.title);
    // 序号并进了链接文字（与正文里的 `[来源N]` 对齐），不是 `<ol>` 的原生 marker。
    expect(screen.getByRole("link", { name: /示例 A/ })).toHaveTextContent("1.");
    // 上一轮的检索结果不该漏给下一轮回答。
    expect(second.querySelector(".assistant-sources")).toBeNull();
  });

  it("失败态：来源放在错误提示下方，并标注「上次检索到的来源」", () => {
    renderList(
      detailWith([
        message({ id: 1, role: "user", content: USER_TEXT, context: { sources: [SOURCE_B] } }),
        message({
          id: 2,
          role: "assistant",
          content: "",
          status: "error",
          error: ERROR_TEXT,
        }),
      ]),
    );

    const article = screen.getByText(ERROR_TEXT).closest("article") as HTMLElement;
    const alert = article.querySelector(".assistant-run-notice");
    const sources = article.querySelector(".assistant-sources-block");
    expect(alert).not.toBeNull();
    expect(sources).not.toBeNull();
    expect(article.querySelector(".assistant-sources-stale")?.textContent).toBe(
      t("assistantUi.sources.stale"),
    );
    fireEvent.click(sources?.querySelector(".ant-collapse-header") as HTMLElement);
    expect(sources?.textContent).toContain(SOURCE_B.title);
    // 顺序：错误在前，来源在后（`FOLLOWING` 表示 sources 在 alert 之后）。
    expect(
      (alert as HTMLElement).compareDocumentPosition(sources as HTMLElement) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("正常回答不带「上次检索到的来源」标注", () => {
    renderList(
      detailWith([
        message({ id: 1, role: "user", content: USER_TEXT }),
        message({
          id: 2,
          role: "assistant",
          content: ANSWER_ONE,
          context: { sources: [SOURCE_A] },
        }),
      ]),
    );

    const article = screen.getByText(ANSWER_ONE).closest("article") as HTMLElement;
    expect(article.querySelector(".assistant-sources")).not.toBeNull();
    expect(article.querySelector(".assistant-sources-stale")).toBeNull();
  });
});
