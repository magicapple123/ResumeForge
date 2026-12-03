// SPDX-License-Identifier: Apache-2.0
/**
 * `/` 命令的两段式（04）：选中只入草稿，**点发送 / 再按一次 Enter** 才执行。
 *
 * 这个文件只测第二段与它的边界：
 * - 单发一枚标签（正文空也能提交）、标签被移除后不再执行；
 * - 草稿归属按会话（切走读不到、切回来还在）；
 * - 合成态、正在回复、重复点击都不误提交；
 * - `/压缩` 走预估 → 确认 → 真压；取消与不可用都有原因；
 * - `/导出对话` 真的调用导出接口；`/总结对话` 作为普通消息发出（带用户补充）。
 */
import { App as AntdApp } from "antd";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../api/assistant", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../api/assistant")>();
  return {
    ...actual,
    exportConversation: vi.fn(),
    compactAssistantConversation: vi.fn(),
    restoreAssistantConversation: vi.fn(),
  };
});

vi.mock("../../../utils/download", () => ({ downloadBlob: vi.fn() }));

import {
  compactAssistantConversation,
  exportConversation,
  restoreAssistantConversation,
} from "../../../api/assistant";
import { downloadBlob } from "../../../utils/download";
import { t } from "../../../i18n";
import type { AssistantCompactionResult, ContextUsage } from "../../../types";
import { formatPercent } from "../contextUsageFormat";
import AssistantComposer from "./AssistantComposer";
import { resetSlashDrafts } from "./composer/useSlashDraft";

type ComposerProps = Parameters<typeof AssistantComposer>[0];

function baseProps(overrides: Partial<ComposerProps> = {}): ComposerProps {
  return {
    content: "",
    attachments: [],
    sending: false,
    attachmentReads: 0,
    jobIds: [],
    resumeRefs: [],
    webSearch: false,
    reasoningEffort: "" as const,
    skillCatalog: [],
    selectedSkills: [],
    skillBudget: null,
    skillsLoaded: true,
    togglingSkillId: null,
    onContentChange: vi.fn(),
    onJobIdsChange: vi.fn(),
    onResumeRefsChange: vi.fn(),
    onWebSearchChange: vi.fn(),
    onReasoningEffortChange: vi.fn(),
    onToggleSkill: vi.fn(),
    onManageSkills: vi.fn(),
    onAddAttachment: vi.fn(),
    onRemoveAttachment: vi.fn(),
    quoted: null,
    onClearQuote: vi.fn(),
    onSend: vi.fn(),
    onStop: vi.fn(),
    ...overrides,
  };
}

/**
 * 受控草稿的真实用法（正文由外层 state 持有），并允许测试切会话。
 * 切会话时用 `key` 重挂载：这样"草稿命令跟着会话走"考的才是 store，而不是组件 state。
 */
function renderComposer(overrides: Partial<ComposerProps> = {}) {
  const props = baseProps(overrides);
  function Harness({ conversationId }: { conversationId: number | null }) {
    const [content, setContent] = useState(props.content);
    return (
      <MemoryRouter>
        <AntdApp>
          <AssistantComposer
            {...props}
            conversationId={conversationId}
            content={content}
            onContentChange={(value) => {
              setContent(value);
              props.onContentChange(value);
            }}
          />
        </AntdApp>
      </MemoryRouter>
    );
  }
  const at = (conversationId: number | null) => (
    <Harness key={`c${conversationId ?? "draft"}`} conversationId={conversationId} />
  );
  const view = render(at(overrides.conversationId ?? null));
  return {
    props,
    setConversation: (id: number | null) => view.rerender(at(id)),
    ...view,
  };
}

const textarea = () => document.querySelector<HTMLTextAreaElement>(".assistant-composer textarea")!;
const sendButton = () => screen.getByRole("button", { name: t("assistantComposer.aria.send") });

function type(value: string) {
  const node = textarea();
  node.focus();
  fireEvent.change(node, { target: { value } });
}

/** 从面板里选一条命令（键盘 Enter，等价于鼠标点击）。 */
function pickCommand(query: string) {
  type(query);
  fireEvent.keyDown(textarea(), { key: "Enter" });
}

/** 第二次 Enter = 提交。 */
function pressEnter() {
  fireEvent.keyDown(textarea(), { key: "Enter" });
}

function compactionResult(
  overrides: Partial<AssistantCompactionResult> = {},
): AssistantCompactionResult {
  return {
    dry_run: true,
    percent_before: 28,
    percent_after: 9,
    turns_covered: 17,
    tool_results_masked: 8,
    model: "assistant-model",
    created_at: "",
    covered_until_message_id: 45,
    summary: null,
    compaction: null,
    reason: "",
    ...overrides,
  };
}

const USAGE: ContextUsage = {
  buckets: [],
  total: 1000,
  window: 100_000,
  percent: 1,
  partial: false,
  usage_actual: null,
};

beforeEach(() => {
  vi.mocked(exportConversation).mockReset();
  vi.mocked(compactAssistantConversation).mockReset();
  vi.mocked(restoreAssistantConversation).mockReset();
  vi.mocked(downloadBlob).mockReset();
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  resetSlashDrafts();
});

describe("第二段：点发送或再按一次 Enter 才执行", () => {
  it("选中不执行；再按一次 Enter 执行一次（联网）", () => {
    const onWebSearchChange = vi.fn();
    renderComposer({ onWebSearchChange, webSearch: false });

    pickCommand("/联");
    expect(onWebSearchChange).not.toHaveBeenCalled();

    pressEnter();

    expect(onWebSearchChange).toHaveBeenCalledTimes(1);
    expect(onWebSearchChange).toHaveBeenCalledWith(true);
    // 执行后标签消失，不留一条"已经发过的命令"。
    expect(screen.queryByTestId("slash-draft")).toBeNull();
  });

  it("单独一枚标签也能用发送按钮提交（正文空着）", () => {
    const onWebSearchChange = vi.fn();
    renderComposer({ onWebSearchChange, webSearch: false });
    pickCommand("/联");

    // 正文是空的，按钮不能因为"没文字"而禁用（04 定稿）。
    expect(sendButton()).toBeEnabled();
    act(() => {
      fireEvent.click(sendButton());
    });

    expect(onWebSearchChange).toHaveBeenCalledWith(true);
  });

  it("命令提交不会顺带发出一条消息", () => {
    const onSend = vi.fn();
    renderComposer({ onSend });
    type("正文留着 /联");
    fireEvent.keyDown(textarea(), { key: "Enter" });
    pressEnter();

    expect(onSend).not.toHaveBeenCalled();
    // 本机命令保留草稿正文：用户随后可以主动发出。
    expect(textarea().value).toBe("正文留着 ");
  });

  it("重复点发送只执行一次", () => {
    const onWebSearchChange = vi.fn();
    renderComposer({ onWebSearchChange, webSearch: false });
    pickCommand("/联");

    const button = sendButton();
    act(() => {
      fireEvent.click(button);
      fireEvent.click(button);
    });

    expect(onWebSearchChange).toHaveBeenCalledTimes(1);
  });

  it("标签移除后，发送走普通消息而不是执行命令", () => {
    const onSend = vi.fn();
    const onWebSearchChange = vi.fn();
    renderComposer({ onSend, onWebSearchChange });
    type("你好 /联");
    fireEvent.keyDown(textarea(), { key: "Enter" });

    act(() => {
      fireEvent.click(
        screen.getByRole("button", {
          name: t("assistantComposer.slash.draft.removeAria", {
            command: `/${t("assistantComposer.slash.command.web")}`,
          }),
        }),
      );
    });
    act(() => {
      fireEvent.click(sendButton());
    });

    expect(onWebSearchChange).not.toHaveBeenCalled();
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it("中间输入的正文本不产生标签（只有选中命令才入草稿）", () => {
    renderComposer();
    type("/ 这只是一段正文");
    expect(screen.queryByTestId("slash-draft")).toBeNull();
  });
});

describe("会话归属与忙碌态", () => {
  it("切到别的会话读不到草稿命令，切回来还在", () => {
    const { setConversation } = renderComposer({ conversationId: 1 });
    pickCommand("/联");
    expect(screen.getByTestId("slash-draft")).toBeInTheDocument();

    act(() => setConversation(2));
    expect(screen.queryByTestId("slash-draft")).toBeNull();

    act(() => setConversation(1));
    expect(screen.getByTestId("slash-draft")).toBeInTheDocument();
  });

  it("正在回复时提交命令不执行、也不进队列，并给出原因", () => {
    const onSend = vi.fn();
    const onWebSearchChange = vi.fn();
    renderComposer({ sending: true, onSend, onWebSearchChange });
    pickCommand("/联");

    pressEnter();

    expect(onWebSearchChange).not.toHaveBeenCalled();
    expect(onSend).not.toHaveBeenCalled();
    // 命令还留着：这轮结束后用户可以直接提交。
    expect(screen.getByTestId("slash-draft")).toBeInTheDocument();
  });

  it("合成中按 Enter 不执行命令", () => {
    const onWebSearchChange = vi.fn();
    renderComposer({ onWebSearchChange });
    pickCommand("/联");

    fireEvent.compositionStart(textarea());
    pressEnter();

    expect(onWebSearchChange).not.toHaveBeenCalled();
    expect(screen.getByTestId("slash-draft")).toBeInTheDocument();
  });
});

describe("/压缩：预估 → 确认 → 真压", () => {
  it("显式发送只出预估，确认后才真压一次", async () => {
    vi.mocked(compactAssistantConversation)
      .mockResolvedValueOnce(compactionResult())
      .mockResolvedValueOnce(compactionResult({ dry_run: false }));
    const onContextChanged = vi.fn();
    renderComposer({ conversationId: 7, contextUsage: USAGE, onContextChanged });

    pickCommand("/压缩");
    pressEnter();

    // 第一跳只是 dry-run：不写库、不调模型。
    await waitFor(() => expect(compactAssistantConversation).toHaveBeenCalledWith(7, true));
    const preview = await screen.findByText(
      t("contextUsage.compaction.preview", {
        before: formatPercent(28),
        after: formatPercent(9),
        turns: 17,
      }),
    );
    expect(preview).toBeInTheDocument();
    // 还没发任何聊天消息（只有一枚待确认的弹窗）。
    expect(screen.queryByText(t("assistantComposer.slash.task.summarize"))).toBeNull();

    const confirm = screen.getAllByRole("button", {
      name: t("contextUsage.compaction.action.compact"),
    });
    act(() => {
      fireEvent.click(confirm[confirm.length - 1]);
    });

    await waitFor(() => expect(compactAssistantConversation).toHaveBeenLastCalledWith(7, false));
    expect(onContextChanged).toHaveBeenCalledTimes(1);
  });

  it("取消确认不会真压（不给一条假聊天消息）", async () => {
    vi.mocked(compactAssistantConversation).mockResolvedValueOnce(compactionResult());
    renderComposer({ conversationId: 7, contextUsage: USAGE });

    pickCommand("/压缩");
    pressEnter();
    await waitFor(() => expect(compactAssistantConversation).toHaveBeenCalledWith(7, true));
    // 预估弹窗挂上来之后才谈得上"取消"。
    await screen.findByRole("button", { name: t("contextUsage.compaction.action.compact") });

    act(() => {
      // antd 会在两个汉字之间插一个空格（"取 消"），所以按名字匹配时用宽松正则。
      fireEvent.click(screen.getByRole("button", { name: /取\s*消/ }));
    });

    expect(compactAssistantConversation).not.toHaveBeenCalledWith(7, false);
  });

  it("没有可压缩内容时说明原因，确认按钮不可点", async () => {
    vi.mocked(compactAssistantConversation).mockResolvedValueOnce(
      compactionResult({ turns_covered: 0 }),
    );
    renderComposer({ conversationId: 7, contextUsage: USAGE });

    pickCommand("/压缩");
    pressEnter();

    expect(await screen.findByText(t("contextUsage.compaction.nothing"))).toBeInTheDocument();
    const confirm = screen.getAllByRole("button", {
      name: t("contextUsage.compaction.action.compact"),
    });
    expect(confirm[confirm.length - 1]).toBeDisabled();
  });

  it("草稿对话里没有 /压缩 这条命令（没记录就没得压）", () => {
    renderComposer();
    type("/压缩");
    // 被藏起来了：面板给空结果，而不是列一条点了必然失败的入口。
    expect(screen.getByTestId("slash-empty")).toBeInTheDocument();
    expect(screen.queryAllByRole("option")).toHaveLength(0);
  });

  it("有压缩摘要时才提供 /还原上下文", () => {
    const { unmount } = renderComposer({ conversationId: 7, contextUsage: USAGE });
    type("/还原");
    expect(screen.getByTestId("slash-empty")).toBeInTheDocument();
    unmount();

    renderComposer({
      conversationId: 7,
      contextUsage: {
        ...USAGE,
        compaction: {
          covered_until_message_id: 45,
          turns: 3,
          tokens_before: 100,
          tokens_after: 40,
          model: "",
          created_at: "",
          masked_tool_results: 1,
        },
      },
    });
    type("/还原");
    expect(screen.getAllByRole("option")[0]).toHaveTextContent(
      t("assistantComposer.slash.command.restore"),
    );
  });
});

describe("/导出对话 与 /总结对话", () => {
  it("导出调用既有 Markdown 下载链路", async () => {
    const blob = new Blob(["# chat"], { type: "text/markdown" });
    vi.mocked(exportConversation).mockResolvedValue({ blob, filename: "chat.md" });
    renderComposer({ conversationId: 7 });

    pickCommand("/导出");
    pressEnter();

    await waitFor(() => expect(exportConversation).toHaveBeenCalledWith(7, "md", "page"));
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledWith(blob, "chat.md"));
  });

  it("导出失败给出原因，不假装成功", async () => {
    const reason = "网络不可用";
    vi.mocked(exportConversation).mockRejectedValue(new Error(reason));
    renderComposer({ conversationId: 7 });

    pickCommand("/导出");
    pressEnter();

    await waitFor(() => expect(downloadBlob).not.toHaveBeenCalled());
    // 错误原文来自异常（可读原因），有用例守着它不被吞掉。
    expect(await screen.findByText(reason)).toBeInTheDocument();
  });

  it("总结作为助手任务走正常消息路径，并带上用户补充", () => {
    const onSend = vi.fn();
    renderComposer({ onSend, content: "顺便列出待办" });
    type("顺便列出待办 /总结");
    fireEvent.keyDown(textarea(), { key: "Enter" });
    pressEnter();

    expect(onSend).toHaveBeenCalledTimes(1);
    const instruction = t("assistantComposer.slash.task.summarize");
    const sent = textarea().value;
    expect(sent).toContain(instruction);
    expect(sent).toContain("顺便列出待办");
    // 标签已清掉，不会重复执行。
    expect(screen.queryByTestId("slash-draft")).toBeNull();
  });
});

describe("/清空 与本地操作", () => {
  it("/清空 清掉正文、附件与关联（唯一按提交动作清草稿的命令）", () => {
    const onRemoveAttachment = vi.fn();
    const onJobIdsChange = vi.fn();
    const onResumeRefsChange = vi.fn();
    renderComposer({
      onRemoveAttachment,
      onJobIdsChange,
      onResumeRefsChange,
      attachments: [
        { id: 4, name: "a.png", mime_type: "image/png", data: "data:,", size: 1, kind: "image" },
      ],
    });
    type("要清掉的正文 /清空");
    fireEvent.keyDown(textarea(), { key: "Enter" });
    pressEnter();

    expect(textarea().value).toBe("");
    expect(onRemoveAttachment).toHaveBeenCalledWith(4);
    expect(onJobIdsChange).toHaveBeenCalledWith([]);
    expect(onResumeRefsChange).toHaveBeenCalledWith([]);
  });

  it("/思考 沿档位表推进一档", () => {
    const onReasoningEffortChange = vi.fn();
    renderComposer({ onReasoningEffortChange, reasoningEffort: "" });
    pickCommand("/思考");
    pressEnter();

    expect(onReasoningEffortChange).toHaveBeenCalledWith("none");
  });

  it("/上下文 打开工具栏那枚用量弹层", async () => {
    renderComposer({ conversationId: 7, contextUsage: USAGE });
    pickCommand("/上下文");
    expect(screen.queryByText(t("contextUsage.title"))).toBeNull();

    pressEnter();

    expect(await screen.findByText(t("contextUsage.title"))).toBeInTheDocument();
    const panel = document.querySelector(".assistant-context-usage-panel");
    expect(panel).not.toBeNull();
    expect(within(panel as HTMLElement).getByText(t("contextUsage.estimate"))).toBeInTheDocument();
  });
});
