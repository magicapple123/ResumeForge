// SPDX-License-Identifier: Apache-2.0
/**
 * `/` 命令面板（#26 + 04）：输入触发、过滤、键盘游标、空结果，以及"选中只入草稿"。
 *
 * 这里的断言只看**面板这一段**：选中之后草稿标签出现、命令没有被执行。第二段（点发送/
 * 再按一次 Enter 才执行）在 `AssistantComposer.slashDraft.test.tsx`。
 */
import { App as AntdApp } from "antd";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "../../../i18n";
import type { AssistantSkill } from "../../../types";
import AssistantComposer from "./AssistantComposer";
import { SLASH_COMMANDS } from "./composer/slashCommands";
import { resetSlashDrafts } from "./composer/useSlashDraft";
import { onAssistantCommand } from "../assistantCommandBus";

function skill(id: number, name: string): AssistantSkill {
  return {
    id,
    name,
    description: "",
    enabled: true,
    source_name: "",
    prompt_chars: 10,
    files: [],
    updated_at: "2026-11-28T00:00:00",
  };
}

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
 * 受控输入框的真实用法：`content` 由外部 state 持有。
 * 直接把 props 写死的话，"输入 `/` 之后面板打开"这件事根本不会发生（value 没变）。
 */
function renderComposer(overrides: Partial<ComposerProps> = {}) {
  const props = baseProps(overrides);
  function Harness() {
    const [content, setContent] = useState(props.content);
    return (
      <MemoryRouter>
        <AntdApp>
          <AssistantComposer
            {...props}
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
  return { props, ...render(<Harness />) };
}

const textarea = () => document.querySelector<HTMLTextAreaElement>(".assistant-composer textarea")!;

/** 模拟"用户敲进这段文字，光标在末尾"。 */
function type(value: string) {
  const node = textarea();
  node.focus();
  fireEvent.change(node, { target: { value } });
}

/** 草稿态（没有会话 id）里被藏掉的命令：没有记录就没得导出/压缩/还原。 */
const HIDDEN_IN_DRAFT = 3;

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  resetSlashDrafts();
});

describe("AssistantComposer 斜杠面板：打开与过滤", () => {
  it("输入 / 弹出面板，列出草稿态可用的命令", () => {
    renderComposer();
    expect(screen.queryByTestId("slash-menu")).toBeNull();

    type("/");

    const panel = screen.getByTestId("slash-menu");
    expect(panel).toBeInTheDocument();
    expect(within(panel).getAllByRole("option")).toHaveLength(
      SLASH_COMMANDS.length - HIDDEN_IN_DRAFT,
    );
    expect(textarea().getAttribute("aria-expanded")).toBe("true");
  });

  it("继续输入即过滤；只留命中的那条命令", () => {
    renderComposer();
    type("/清");

    const options = screen.getAllByRole("option");
    expect(options).toHaveLength(1);
    expect(options[0].textContent).toContain(t("assistantComposer.slash.command.clear"));
  });

  it("没有匹配时给空结果文案，不是一块空白面板", () => {
    renderComposer();
    type("/zzz");

    expect(screen.getByTestId("slash-empty")).toHaveTextContent(t("assistantComposer.slash.empty"));
    expect(screen.queryAllByRole("option")).toHaveLength(0);
  });

  it("URL 里的斜杠不弹面板（触发必须在行首或空白之后）", () => {
    renderComposer();
    type("https://a/b");
    expect(screen.queryByTestId("slash-menu")).toBeNull();
  });

  it("技能也进面板，排在内置命令之后", () => {
    renderComposer({ skillCatalog: [skill(3, "简历诊断")] });
    type("/");

    const options = screen.getAllByRole("option");
    expect(options).toHaveLength(SLASH_COMMANDS.length - HIDDEN_IN_DRAFT + 1);
    expect(options[options.length - 1].textContent).toContain("简历诊断");
  });
});

describe("AssistantComposer 斜杠面板：键盘", () => {
  it("↓ / ↑ 移动高亮，aria-activedescendant 跟着走（只有一项高亮）", () => {
    renderComposer();
    type("/");

    const first = screen.getAllByRole("option")[0];
    expect(textarea().getAttribute("aria-activedescendant")).toBe(first.id);
    expect(first).toHaveAttribute("aria-selected", "true");

    fireEvent.keyDown(textarea(), { key: "ArrowDown" });

    const second = screen.getAllByRole("option")[1];
    expect(textarea().getAttribute("aria-activedescendant")).toBe(second.id);
    expect(
      screen.getAllByRole("option").filter((node) => node.getAttribute("aria-selected") === "true"),
    ).toHaveLength(1);
  });

  it("面板打开时 Enter 只把命令加进草稿：不发送、也不执行", () => {
    const onSend = vi.fn();
    const onWebSearchChange = vi.fn();
    // `/联` 只剩「联网」一条：Enter 的落点确定。
    renderComposer({ onSend, onWebSearchChange, webSearch: false });
    type("/联");
    fireEvent.keyDown(textarea(), { key: "Enter" });

    expect(onSend).not.toHaveBeenCalled();
    // 04：选中这一步**不**执行——开关没变，草稿里多了一条待执行命令。
    expect(onWebSearchChange).not.toHaveBeenCalled();
    expect(screen.getByTestId("slash-draft")).toHaveTextContent(
      t("assistantComposer.slash.command.web"),
    );
    // 正文里的 `/联` 被剔掉，用户写的内容不受影响。
    expect(textarea().value).toBe("");
    expect(screen.queryByTestId("slash-menu")).toBeNull();
  });

  it("Tab 与点击同样只入草稿", () => {
    const onManageSkills = vi.fn();
    renderComposer({ onManageSkills });
    type("/技");
    fireEvent.keyDown(textarea(), { key: "Tab" });

    expect(onManageSkills).not.toHaveBeenCalled();
    expect(screen.getByTestId("slash-draft")).toBeInTheDocument();
  });

  it("Esc 只关面板，不停生成、也不执行命令", () => {
    const onStop = vi.fn();
    renderComposer({ sending: true, onStop });
    type("/");

    fireEvent.keyDown(textarea(), { key: "Escape" });

    expect(screen.queryByTestId("slash-menu")).toBeNull();
    expect(onStop).not.toHaveBeenCalled();
    // 只是关菜单：没有产生待执行命令。
    expect(screen.queryByTestId("slash-draft")).toBeNull();
  });

  it("输入法合成期间回车不发送；合成结束后面板按上屏文本出现", () => {
    const onSend = vi.fn();
    renderComposer({ onSend });

    fireEvent.compositionStart(textarea());
    type("/");
    expect(screen.queryByTestId("slash-menu")).toBeNull();
    fireEvent.keyDown(textarea(), { key: "Enter" });
    expect(onSend).not.toHaveBeenCalled();

    // 合成结束后立刻按上屏文本重判，面板出现，不必再敲字符。
    fireEvent.compositionEnd(textarea());
    expect(screen.getByTestId("slash-menu")).toBeInTheDocument();
  });

  it("面板已开时进入拼音合成不消失；上屏后按文本过滤", () => {
    renderComposer();
    type("/");
    expect(screen.queryByTestId("slash-empty")).toBeNull();

    fireEvent.compositionStart(textarea());
    type("/新");
    // 合成中：change 被忽略，面板保持打开、不回落成空结果。
    expect(screen.getByTestId("slash-menu")).toBeInTheDocument();
    expect(screen.queryByTestId("slash-empty")).toBeNull();

    fireEvent.compositionEnd(textarea());
    const options = screen.getAllByRole("option");
    expect(options).toHaveLength(1);
    expect(options[0].textContent).toContain(t("assistantComposer.slash.command.new"));
  });
});

describe("AssistantComposer 斜杠面板：选中技能", () => {
  it("选中技能把 /关键词 换成 /技能名 并启用它一次", () => {
    const onToggleSkill = vi.fn();
    const onSend = vi.fn();
    renderComposer({
      skillCatalog: [skill(9, "简历诊断")],
      onToggleSkill,
      onSend,
    });
    type("/简历");
    fireEvent.keyDown(textarea(), { key: "Enter" });

    expect(onToggleSkill).toHaveBeenCalledTimes(1);
    expect(onToggleSkill.mock.calls[0][0]).toMatchObject({ id: 9 });
    expect(onToggleSkill.mock.calls[0][1]).toBe(true);
    expect(textarea().value).toBe("/简历诊断 ");
    expect(onSend).not.toHaveBeenCalled();
    // 技能不是命令：不产生待执行标签，它的生效看 selectedSkills。
    expect(screen.queryByTestId("slash-draft")).toBeNull();
  });

  it("已经启用的技能再选一次是取消（面板上带勾号）", () => {
    const onToggleSkill = vi.fn();
    renderComposer({
      skillCatalog: [skill(9, "简历诊断")],
      selectedSkills: [{ id: 9, name: "简历诊断", description: "" }],
      onToggleSkill,
    });
    type("/简历");

    // 勾号标记：`aria-selected` 表示"当前键盘高亮"，勾选状态用 check 图标表达。
    expect(document.querySelector(".assistant-slash-option-check")).not.toBeNull();
    fireEvent.keyDown(textarea(), { key: "Enter" });

    expect(onToggleSkill).toHaveBeenCalledWith(expect.objectContaining({ id: 9 }), false);
    expect(textarea().value).toBe("");
  });
});

describe("AssistantComposer 斜杠面板：命令只入草稿", () => {
  it("选中新命令替换旧标签（一段草稿只放一条待执行命令）", () => {
    renderComposer();
    type("/联");
    fireEvent.keyDown(textarea(), { key: "Enter" });
    expect(screen.getByTestId("slash-draft")).toHaveTextContent(
      t("assistantComposer.slash.command.web"),
    );

    type("/思");
    fireEvent.keyDown(textarea(), { key: "Enter" });

    const draft = screen.getAllByTestId("slash-draft");
    expect(draft).toHaveLength(1);
    expect(draft[0]).toHaveTextContent(t("assistantComposer.slash.command.think"));
  });

  it("命令前的正文保留在草稿里（只剔掉 /关键词）", () => {
    renderComposer();
    type("帮我看这段 /清");
    fireEvent.keyDown(textarea(), { key: "Enter" });

    expect(textarea().value).toBe("帮我看这段 ");
    expect(screen.getByTestId("slash-draft")).toBeInTheDocument();
  });

  it("标签上的 × 可以移除，正文不受影响", () => {
    renderComposer();
    type("正文 /联");
    fireEvent.keyDown(textarea(), { key: "Enter" });
    expect(screen.getByTestId("slash-draft")).toBeInTheDocument();

    const remove = screen.getByRole("button", {
      name: t("assistantComposer.slash.draft.removeAria", {
        command: `/${t("assistantComposer.slash.command.web")}`,
      }),
    });
    act(() => {
      fireEvent.click(remove);
    });

    expect(screen.queryByTestId("slash-draft")).toBeNull();
    expect(textarea().value).toBe("正文 ");
  });

  it("新对话命令也只入草稿，不广播、不发送", () => {
    const seen: string[] = [];
    const onSend = vi.fn();
    const unsubscribe = onAssistantCommand((detail) => seen.push(detail.action));
    renderComposer({ onSend });
    type("/新");
    fireEvent.keyDown(textarea(), { key: "Enter" });
    unsubscribe();

    expect(seen).toEqual([]);
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.getByTestId("slash-draft")).toBeInTheDocument();
  });
});
