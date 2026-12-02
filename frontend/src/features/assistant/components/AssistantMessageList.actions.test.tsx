// SPDX-License-Identifier: Apache-2.0
/**
 * 消息操作（F37 + #23）：动作一份定义，右键菜单与末尾「⋯」共用。
 *
 * #23 起「⋯」进入每条消息的末尾信息行，**所有宽度都显示**（不再只是 ≤767 的兜底），
 * 与平铺的复制 / 引用 / 重新生成同一行；危险动作仍只在菜单里。
 *
 * 旧断言按行内操作条的 `button` 取；现在改用 `fireEvent.contextMenu(bubble)` 打开菜单后
 * 按 `menuitem` 取——三件事必须仍然成立：重新生成只在最后一条助手回答、
 * 生成中禁用、每条消息都有复制。
 */
// @ts-expect-error Node 内置模块：@types/node 未安装，但本文件只在 Node（vitest）里跑。
import { readFileSync } from "node:fs";
// @ts-expect-error 同上。
import { dirname, resolve } from "node:path";
// @ts-expect-error 同上。
import { fileURLToPath } from "node:url";
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AssistantConversationDetail,
  AssistantMessage,
  AssistantToolCall,
} from "../../../types";
import { t } from "../../../i18n";

const createKnowledge = vi.fn();
vi.mock("../../../api/knowledge", () => ({
  createKnowledge: (...args: unknown[]) => createKnowledge(...args),
}));

import AssistantMessageList from "./AssistantMessageList";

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

const DETAIL: AssistantConversationDetail = {
  id: 1,
  title: "conversation",
  surface: "page",
  pinned: false,
  favorite: false,
  archived: false,
  group_name: "",
  message_count: 4,
  created_at: "2026-08-20T10:00:00",
  updated_at: "2026-08-20T10:00:00",
  messages: [
    message({ id: 1, role: "user", content: "first question" }),
    message({ id: 2, role: "assistant", content: "first answer" }),
    message({ id: 3, role: "user", content: "second question" }),
    message({ id: 4, role: "assistant", content: "second answer" }),
  ],
};

const onDeleteMessage = vi.fn();

function renderList(
  props: {
    sending?: boolean;
    streamingTools?: AssistantToolCall[];
    progressText?: string;
    detail?: AssistantConversationDetail;
    onEditMessage?: (message: AssistantMessage, text: string) => void;
    onRegenerate?: (message: AssistantMessage) => void;
  } = {},
) {
  return render(
    <AntdApp>
      <AssistantMessageList
        detail={props.detail ?? DETAIL}
        showLoading={false}
        activeStream
        sending={props.sending ?? false}
        pendingUserText=""
        pendingSentAt="2026-08-20T10:00:00"
        pendingUserAttachments={[]}
        streamingText=""
        streamingReasoning=""
        streamingSources={[]}
        streamingSourceMap={[]}
        streamingTools={props.streamingTools ?? []}
        progressText={props.progressText ?? ""}
        streamError=""
        messageEndRef={createRef<HTMLDivElement>()}
        enabledSkillCount={0}
        skillsLoaded
        onChoosePrompt={vi.fn()}
        onManageSkills={vi.fn()}
        onQuote={vi.fn()}
        onDeleteMessage={onDeleteMessage}
        onEditMessage={props.onEditMessage}
        onRegenerate={props.onRegenerate ?? vi.fn()}
        onEnterSelecting={vi.fn()}
        selecting={false}
        selectedIds={new Set<number>()}
        onToggleSelected={vi.fn()}
      />
    </AntdApp>,
  );
}

/** 打开第 index 条消息的右键菜单（span 内任意节点右键都行）。 */
async function openMenu(index: number) {
  const bubbles = document.querySelectorAll(".assistant-message");
  fireEvent.contextMenu(bubbles[index]);
  const menu = await screen.findByRole("menu");
  return within(menu);
}

function label(key: Parameters<typeof t>[0]) {
  return t(key);
}

/**
 * 按菜单项文案取元素：antd 把 `icon` 渲染成带 `aria-label` 的 `role="img"`，可访问名
 * 会是「copy 复制」，用 `{ name }` 精确匹配取不到。这里按可见文案（title-content）取，
 * 取不到就抛错——与 `getByRole` 一样是强断言，不会静默跳过。
 */
function menuItem(menu: ReturnType<typeof within>, key: Parameters<typeof t>[0]) {
  const text = label(key);
  const found = menu
    .getAllByRole("menuitem")
    .find((node: HTMLElement) => node.textContent === text);
  if (!found) throw new Error(`menu item not found: ${text}`);
  return found;
}

beforeEach(() => {
  createKnowledge.mockReset();
  createKnowledge.mockResolvedValue({ id: 21, title: "answer" });
  onDeleteMessage.mockReset();
});

afterEach(() => {
  cleanup();
});

describe("message list actions (F37)", () => {
  it("puts every action in the context menu: regenerate only on the last assistant answer", async () => {
    renderList();
    const menu = await openMenu(3);
    const labels = menu.getAllByRole("menuitem").map((item) => item.textContent);
    expect(labels).toEqual([
      label("assistantUi.messageActions.quote"),
      label("assistantUi.messageActions.copy"),
      label("assistantUi.saveKnowledge.button"),
      label("assistantUi.messageActions.regenerate"),
      label("common.action.batchSelect"),
      label("assistantUi.messageActions.delete"),
    ]);
    // 每条消息都有复制（含用户消息）。
    cleanup();
    renderList();
    const first = await openMenu(0);
    expect(menuItem(first, "assistantUi.messageActions.copy")).toBeTruthy();
  });

  it("keeps regenerate disabled while generating", async () => {
    renderList({ sending: true });
    const menu = await openMenu(3);
    expect(menuItem(menu, "assistantUi.messageActions.regenerate")).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("keeps delete disabled while generating（#12：后端同样 409）", async () => {
    renderList({ sending: true });
    const menu = await openMenu(2);
    expect(menuItem(menu, "assistantUi.messageActions.delete")).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("pending 消息即使不在本轮流式发送中也禁用删除（#12：重开页面后仍生成中）", async () => {
    renderList({
      detail: {
        ...DETAIL,
        messages: [
          message({ id: 1, role: "user", content: "问" }),
          message({ id: 2, role: "assistant", content: "", status: "pending" }),
        ],
      },
    });
    const menu = await openMenu(1);
    expect(menuItem(menu, "assistantUi.messageActions.delete")).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("确认框说清是移入回收站、可恢复，而不是永久删除（#12）", async () => {
    renderList();
    const menu = await openMenu(2);
    fireEvent.click(menuItem(menu, "assistantUi.messageActions.delete"));
    expect(
      await screen.findByText(t("assistantUi.messageList.confirm.deleteNote")),
    ).toBeInTheDocument();
  });

  it("does not offer save/regenerate on user messages", async () => {
    renderList();
    const menu = await openMenu(2);
    const texts = menu.getAllByRole("menuitem").map((item) => item.textContent);
    expect(texts).not.toContain(label("assistantUi.saveKnowledge.button"));
    expect(texts).not.toContain(label("assistantUi.messageActions.regenerate"));
  });

  it("opens the save-as-knowledge dialog from the menu and shows the saved link", async () => {
    renderList();
    const menu = await openMenu(1);
    fireEvent.click(menuItem(menu, "assistantUi.saveKnowledge.button"));
    expect(await screen.findByRole("dialog")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t("assistantUi.saveKnowledge.save") }));
    await waitFor(() => expect(createKnowledge).toHaveBeenCalledTimes(1));
    expect(
      await screen.findByRole("link", {
        name: t("assistantUi.saveKnowledge.saved", { title: "answer" }),
      }),
    ).toBeTruthy();
  });

  it("deletes through the menu after confirmation", async () => {
    renderList();
    const menu = await openMenu(2);
    fireEvent.click(menuItem(menu, "assistantUi.messageActions.delete"));
    const confirm = await screen.findByRole("button", {
      name: t("assistantUi.messageList.action.delete"),
    });
    fireEvent.click(confirm);
    await waitFor(() => expect(onDeleteMessage).toHaveBeenCalledWith(DETAIL.messages[2]));
  });

  it("用户消息可以就地编辑，保存时把新文本交给重跑流程（#30）", async () => {
    const onEditMessage = vi.fn();
    renderList({ onEditMessage });
    const menu = await openMenu(2);
    fireEvent.click(menuItem(menu, "assistantUi.messageActions.edit"));
    const input = await screen.findByRole("textbox", {
      name: t("assistantUi.messageEdit.aria.input"),
    });
    fireEvent.change(input, { target: { value: "改过的问题" } });
    fireEvent.click(screen.getByRole("button", { name: t("assistantUi.messageEdit.submit") }));
    expect(onEditMessage).toHaveBeenCalledWith(DETAIL.messages[2], "改过的问题");
  });

  it("失败的助手消息直接给「重试」，点了用 regenerate 重跑这条（#30）", async () => {
    const failed = message({ id: 4, status: "error", error: "模型服务超时" });
    const detail: AssistantConversationDetail = {
      ...DETAIL,
      messages: [message({ id: 3, role: "user", content: "问题" }), failed],
    };
    const onRegenerate = vi.fn();
    renderList({ detail, onRegenerate });
    expect(screen.getByText(failed.error)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /重\s*试/ }));
    expect(onRegenerate).toHaveBeenCalledWith(failed);
  });

  it("失败的那轮已写入数据时不提供普通重试，只说明不能直接重试（#30）", () => {
    const failed = message({
      id: 4,
      status: "error",
      error: "写完后连接断了",
      context: {
        tool_calls: [
          {
            name: "update_resume",
            arguments: {},
            summary: "改了简历",
            link: "",
            ok: true,
            error: "",
            changed: true,
          },
        ],
      },
    });
    const detail: AssistantConversationDetail = {
      ...DETAIL,
      messages: [message({ id: 3, role: "user", content: "问题" }), failed],
    };
    renderList({ detail, onRegenerate: vi.fn() });
    expect(screen.queryByRole("button", { name: t("assistantUi.messageList.retry") })).toBeNull();
    expect(screen.getByText(t("assistantUi.messageList.retryWriteBlocked"))).toBeInTheDocument();
  });
});

describe("message actions css guard (F37)", () => {
  const css = readFileSync(
    resolve(
      dirname(fileURLToPath(import.meta.url)),
      "../../../styles/assistant-message-actions.css",
    ),
    "utf8",
  );

  it("removed the inline hover action bar", () => {
    // 只匹配独立的 `.assistant-message-actions` 规则块，不误伤 `-more` 后缀。
    expect(css).not.toMatch(/\.assistant-message-actions\s*\{/);
    expect(css).not.toContain("assistant-message-actions:hover");
  });

  it("shows the ⋯ trigger at every width (message footer, #23)", () => {
    // 末尾信息行统一：宽档也显示「⋯」。
    expect(css).toMatch(/\.assistant-message-actions-more\s*\{[\s\S]*?display:\s*flex;/);
    // 旧的"宽档隐藏"不能复活：它会让桌面丢掉菜单入口（只剩右键，触屏设备没有任何入口）。
    expect(css).not.toMatch(
      /\.assistant-message-actions-more\s*\{[\s\S]*?display:\s*none;[\s\S]*?\}/,
    );
  });
});
