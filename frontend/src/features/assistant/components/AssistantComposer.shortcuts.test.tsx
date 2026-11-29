// SPDX-License-Identifier: Apache-2.0
/** 助手快捷键（#33）：Esc 停止生成（弹层优先）、Cmd/Ctrl+K 聚焦输入框。 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "../../../i18n";
import AssistantComposer from "./AssistantComposer";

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

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("Esc 停止生成", () => {
  it("生成中按 Esc 会停止（焦点不在输入框里也生效）", () => {
    const onStop = vi.fn();
    renderComposer({ sending: true, onStop });
    // 焦点在别处（用户刚点过消息 / 滚过列表）：这是 Esc 挂在 document 上的理由。
    const outside = screen.getByRole("button", { name: t("assistantComposer.aria.stop") });
    outside.focus();

    fireEvent.keyDown(document, { key: "Escape" });

    expect(onStop).toHaveBeenCalledTimes(1);
  });

  it("没有在生成时按 Esc 不做任何事", () => {
    const onStop = vi.fn();
    renderComposer({ sending: false, onStop });

    fireEvent.keyDown(document, { key: "Escape" });

    expect(onStop).not.toHaveBeenCalled();
  });

  it("弹层打开时 Esc 只关弹层（不让一次按键关两层）", () => {
    const onStop = vi.fn();
    renderComposer({ sending: true, onStop });
    // 任意一种 antd 浮层：它自己会处理 Esc，快捷键必须让路。
    const overlay = document.createElement("div");
    overlay.className = "ant-modal-wrap";
    document.body.appendChild(overlay);

    fireEvent.keyDown(document, { key: "Escape" });

    expect(onStop).not.toHaveBeenCalled();
  });

  it("已经关掉的浮层（hidden 类）不挡 Esc", () => {
    const onStop = vi.fn();
    renderComposer({ sending: true, onStop });
    const closed = document.createElement("div");
    closed.className = "ant-popover ant-popover-hidden";
    document.body.appendChild(closed);

    fireEvent.keyDown(document, { key: "Escape" });

    expect(onStop).toHaveBeenCalledTimes(1);
  });
});

describe("Cmd/Ctrl+K 聚焦输入框", () => {
  it("Ctrl+K 把焦点送进输入框，光标在末尾且不选中已有文字", () => {
    renderComposer({ content: "一段已经写了一半的提问" });

    fireEvent.keyDown(document, { key: "k", ctrlKey: true });

    const node = textarea();
    expect(document.activeElement).toBe(node);
    expect(node.selectionStart).toBe(node.value.length);
    // 不选中：否则下一次输入会把整段替换掉。
    expect(node.selectionStart).toBe(node.selectionEnd);
  });

  it("⌘K 与 Ctrl+K 等价，并拦下浏览器默认行为", () => {
    renderComposer({ content: "abc" });

    // fireEvent 返回 false 表示事件被 preventDefault 了。
    const notPrevented = fireEvent.keyDown(document, { key: "K", metaKey: true });

    expect(notPrevented).toBe(false);
    expect(document.activeElement).toBe(textarea());
  });

  it("单独的 K 不触发（必须带修饰键）", () => {
    renderComposer({ content: "abc" });
    const outside = document.body;
    outside.focus();

    fireEvent.keyDown(document, { key: "k" });

    expect(document.activeElement).not.toBe(textarea());
  });
});
