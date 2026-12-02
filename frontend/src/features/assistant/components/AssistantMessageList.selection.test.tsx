// SPDX-License-Identifier: Apache-2.0
/**
 * #11 消息多选：不跳顶 + 选框样式。
 *
 * 跳顶的根因是**包装元素换了类型**：普通态 `<Fragment>`、多选态 `<label>`，一进多选
 * React 就把整张列表的 DOM 重建成新节点，滚动容器被夹回 0（浏览器把已不存在的旧节点
 * 上的 scrollTop 丢掉），「展开全文」/「思考过程」的内部 state 也随旧节点一起消失。
 *
 * 所以这里的关键断言不是"多选态长什么样"，而是**进出多选前后是同一条 DOM 节点**
 * （`toBe` 比的是节点身份）——只要节点被复用，滚动位置与展开态就都留得住。
 * 真实滚动由 `D:\rf_tools\verify\11\` 下的 Playwright 探针在 Chromium 里量（jsdom 没有布局）。
 */
// @ts-expect-error Node 内置模块：@types/node 未安装，但本文件只在 Node（vitest）里跑。
import { readFileSync } from "node:fs";
// @ts-expect-error 同上。
import { dirname, resolve } from "node:path";
// @ts-expect-error 同上。
import { fileURLToPath } from "node:url";
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AssistantConversationDetail, AssistantMessage } from "../../../types";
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
  message_count: 2,
  created_at: "2026-08-20T10:00:00",
  updated_at: "2026-08-20T10:00:00",
  messages: [
    message({ id: 1, role: "user", content: "第一个问题" }),
    message({
      id: 2,
      role: "assistant",
      content: "第一个回答",
      context: { reasoning: "先看简历，再看岗位要求。" },
    }),
  ],
};

interface Options {
  selecting?: boolean;
  selectedIds?: ReadonlySet<number>;
  onToggleSelected?: (item: AssistantMessage) => void;
}

function list({
  selecting = false,
  selectedIds = new Set<number>(),
  onToggleSelected = vi.fn(),
}: Options = {}) {
  return (
    <AntdApp>
      <AssistantMessageList
        detail={DETAIL}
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
        selecting={selecting}
        selectedIds={selectedIds}
        onToggleSelected={onToggleSelected}
      />
    </AntdApp>
  );
}

function slots(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(".assistant-message-slot"));
}

beforeEach(() => {
  createKnowledge.mockReset();
  createKnowledge.mockResolvedValue({ id: 21, title: "answer" });
});

afterEach(() => {
  cleanup();
});

describe("message multi-select keeps the same DOM (no jump-to-top)", () => {
  it("进入 / 退出多选都复用同一条消息节点（不重建 → scrollTop 与展开态留得住）", () => {
    const view = render(list());
    const before = slots();
    expect(before).toHaveLength(2);
    // 普通态：没有勾选框，也没有多选 class；用户消息的气泡右对齐不会被包装元素影响。
    expect(before[0]).not.toHaveClass("assistant-message-pick");
    expect(before[0].querySelector(".ant-checkbox-wrapper")).toBeNull();
    const probe = before[0];
    probe.dataset.probe = "first-message";

    view.rerender(list({ selecting: true }));

    const during = slots();
    expect(during).toHaveLength(2);
    // 同一个节点：不是"长得一样的新节点"，是 React 复用了原来那个。
    expect(during[0]).toBe(probe);
    expect(during[0].isConnected).toBe(true);
    expect(during[0].dataset.probe).toBe("first-message");
    expect(during[0]).toHaveClass("assistant-message-pick");
    expect(during[0].querySelector(".ant-checkbox-wrapper")).toBeTruthy();
    expect(during[1].querySelector(".ant-checkbox-wrapper")).toBeTruthy();

    view.rerender(list({ selecting: false }));

    const after = slots();
    expect(after[0]).toBe(probe);
    expect(after[0]).not.toHaveClass("assistant-message-pick");
    expect(after[0].querySelector(".ant-checkbox-wrapper")).toBeNull();
  });

  it("「思考过程」的展开态进出多选后保留（内部 state 没被重建）", () => {
    const view = render(list());
    const toggle = screen.getByTestId("message-reasoning");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    // 中文断言走 toHaveTextContent / 结构定位：用 ByText 查询会被 i18n 棘轮记为待迁移文案。
    expect(document.querySelector(".assistant-process-body")).toHaveTextContent(
      "先看简历，再看岗位要求。",
    );

    view.rerender(list({ selecting: true }));
    // 同一个按钮节点 + 仍然是展开的：进多选不该收起用户已经打开的内容。
    expect(screen.getByTestId("message-reasoning")).toBe(toggle);
    expect(screen.getByTestId("message-reasoning")).toHaveAttribute("aria-expanded", "true");
    expect(document.querySelector(".assistant-process-body")).toHaveTextContent(
      "先看简历，再看岗位要求。",
    );

    view.rerender(list({ selecting: false }));
    expect(screen.getByTestId("message-reasoning")).toHaveAttribute("aria-expanded", "true");
  });

  it("点消息内的按钮不触发勾选，点正文空白才勾选", () => {
    const onToggleSelected = vi.fn();
    render(list({ selecting: true, onToggleSelected }));

    // 「复 制」按钮（末尾操作条）——点它只复制，不该顺带把这条勾上。
    fireEvent.click(screen.getByRole("button", { name: t("assistantUi.messageActions.copy") }));
    expect(onToggleSelected).not.toHaveBeenCalled();

    // 「思考过程」的展开按钮同理（它还是个 button）。
    fireEvent.click(screen.getByTestId("message-reasoning"));
    expect(onToggleSelected).not.toHaveBeenCalled();

    // 点正文空白 → 勾选这条。
    fireEvent.click(document.querySelectorAll(".assistant-message-body")[1]);
    expect(onToggleSelected).toHaveBeenCalledTimes(1);
    expect(onToggleSelected).toHaveBeenCalledWith(DETAIL.messages[1]);
  });

  it("点勾选框只切换一次（不会和整行点击叠成两次）", () => {
    const onToggleSelected = vi.fn();
    render(list({ selecting: true, onToggleSelected }));
    const input = document.querySelector<HTMLInputElement>(
      ".assistant-message-pick .ant-checkbox-input",
    );
    expect(input).toBeTruthy();
    fireEvent.click(input!);
    expect(onToggleSelected).toHaveBeenCalledTimes(1);
  });

  it("已勾选的消息带上选中态 class 与 checked 勾选框", () => {
    render(list({ selecting: true, selectedIds: new Set([2]) }));
    const checks = document.querySelectorAll(".assistant-message-pick .ant-checkbox-input");
    expect((checks[0] as HTMLInputElement).checked).toBe(false);
    expect((checks[1] as HTMLInputElement).checked).toBe(true);
    expect(document.querySelectorAll(".assistant-message--selected")).toHaveLength(1);
  });
});

/**
 * 样式回归：jsdom 不算层叠（仓库没启用 CSS 处理），只能按源码守。
 * 这些断言守的正是"看得见"的那几条契约，改坏了必须显式改测试。
 */
describe("message multi-select css contract", () => {
  const read = (relative: string) =>
    readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), relative), "utf8");

  const shell = read("../../../styles/assistant-message-shell.css");
  const layout = read("../../../styles/assistant-layout.css");
  const floating = read("../../tou-tou/tou-tou-assistant.css");

  it("勾选框绝对定位、不参与排版（正文宽度不被挤掉）", () => {
    const rule = /\.assistant-message-pick > \.ant-checkbox-wrapper\s*\{([^}]*)\}/.exec(shell);
    expect(rule).toBeTruthy();
    expect(rule![1]).toContain("position: absolute");
    // 旧的 flex + gap 把正文从 812 挤到 784，必须彻底消失。
    expect(shell).not.toMatch(/\.assistant-message-pick\s*\{[^}]*display:\s*flex/);
    expect(shell).not.toMatch(/\.assistant-message-pick\s*\{[^}]*gap:\s*8px/);
  });

  it("选框是 18px 的圆：antd 6 把框画在 .ant-checkbox 上（没有 -inner）", () => {
    const rule = /\.assistant-message-pick \.ant-checkbox\s*\{([^}]*)\}/.exec(shell);
    expect(rule).toBeTruthy();
    expect(rule![1]).toContain("width: 18px");
    expect(rule![1]).toContain("height: 18px");
    expect(rule![1]).toContain("border-radius: 50%");
    // 选中填充走品牌色，不是 antd 的主色块。
    expect(shell).toMatch(
      /\.assistant-message-pick \.ant-checkbox-checked[^{]*\{[^}]*background:\s*var\(--rf-brand-fill\)/,
    );
    // 勾的比例：5×9、1.6px 描边。
    const check = /\.assistant-message-pick \.ant-checkbox::after\s*\{([^}]*)\}/.exec(shell);
    expect(check).toBeTruthy();
    expect(check![1]).toContain("width: 5px");
    expect(check![1]).toContain("height: 9px");
    expect(check![1]).toContain("border-width: 1.6px");
  });

  it("选中态是品牌淡底，不再有通栏描边", () => {
    const rule = /\.assistant-message--selected \.assistant-message-body\s*\{([^}]*)\}/.exec(shell);
    expect(rule).toBeTruthy();
    expect(rule![1]).toContain("background: var(--rf-brand-tint)");
    expect(rule![1]).toContain("outline: none");
    expect(shell).not.toContain("outline: 2px solid var(--rf-info)");
    expect(shell).not.toMatch(/\.assistant-message--selected\s*\{[^}]*box-shadow/);
  });

  it("多选时收起消息内的操作，时间与用量不受影响", () => {
    const rule =
      /\.assistant-workspace\.is-selecting \.assistant-message-foot-actions\s*\{([^}]*)\}/.exec(
        layout,
      );
    expect(rule).toBeTruthy();
    expect(rule![1]).toContain("display: none");
    // 只藏动作条，别整行 footer 都藏掉（时间 / 用量要留着）。
    expect(layout).not.toMatch(/\.assistant-workspace\.is-selecting \.assistant-message-foot\s*\{/);
  });

  it("浮窗这种只剩 8px 留白的形态：多选态补内边距，框贴正文左缘不被裁", () => {
    expect(floating).toMatch(
      /\.tt-assistant-card \.assistant-page--floating \.assistant-workspace\.is-selecting \.assistant-messages\s*\{[^}]*padding-left:\s*26px/,
    );
    expect(floating).toMatch(
      /\.tt-assistant-card \.assistant-page--floating \.assistant-message-pick > \.ant-checkbox-wrapper\s*\{[^}]*left:\s*0/,
    );
  });
});
