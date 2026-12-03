// SPDX-License-Identifier: Apache-2.0
/**
 * 任务 7 回归：长会话标题悬停跑马灯。
 *
 * 失败形态（修复前，实机量到的数字）：标题视窗 205px、单份标题 587px。轨道
 * `.assistant-title-mq` 自带 `max-width: 100%`，运行态虽然写了 `width: max-content`，
 * 仍被压回视窗宽度（193px）——第二份整份落在裁剪区外，`translateX(calc(-50% - 18px))`
 * 又按这个被压窄的轨道算百分比，于是循环距离是 114px 而不是 605px：文字只走了一小段
 * 就跳回开头，右端还被抠掉一刀。
 *
 * 这里从两头钉死：CSS 侧断言运行态解除上限、位移改成量出来的 px；组件侧用假几何
 * （copy 420 / 视窗 180）断言一份完整周期 = 单份宽 + 间隔，且离开即停。
 */
// @ts-expect-error Node 内置模块：@types/node 未安装，但 vitest 运行在 Node 里。
import { readFileSync } from "node:fs";
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AssistantConversationBrief } from "../../../types";
import ConversationSidebarRow from "./ConversationSidebarRow";

declare const process: { cwd(): string };

const SIDEBAR_CSS = readFileSync(
  [process.cwd(), "src", "styles", "assistant-sidebar.css"].join("/"),
  "utf8",
);

/** 取某条选择器的声明块；找不到直接抛错（改名/删规则时测试会立刻红）。 */
function ruleBlock(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`).exec(SIDEBAR_CSS);
  if (!match) throw new Error(`rule not found: ${selector}`);
  return match[1];
}

describe("marquee track is not clamped to the viewport", () => {
  it("keeps the static track capped but releases the running track", () => {
    // 静止态靠 max-width 把轨道收在视窗内（省略号 / 渐隐都以此为前提）。
    expect(ruleBlock(".assistant-title-mq")).toContain("max-width: 100%");
    const run = ruleBlock(".assistant-title-mq.run");
    expect(run).toContain("max-width: none");
    // 轨道宽 = 两份标题 + 间隔的自然宽度，不再回到视窗宽度。
    expect(run).toContain("width: max-content");
    expect(run).toContain("assistant-title-move");
  });

  it("animates by one measured period instead of a percentage of the track", () => {
    const keyframes = /@keyframes\s+assistant-title-move\s*\{([\s\S]*?)\n\}/.exec(SIDEBAR_CSS);
    expect(keyframes).not.toBeNull();
    const body = keyframes ? keyframes[1] : "";
    expect(body).toContain("translateX(calc(-1 * var(--mq-shift");
    expect(body).not.toContain("-50%");
  });

  it("drops the button ellipsis while the track is scrolling", () => {
    const block = ruleBlock(
      ".assistant-conversation-title.is-clipped .assistant-conversation-button",
    );
    expect(block).toContain("text-overflow: clip");
  });

  it("keeps the reduced-motion escape hatch for the running track", () => {
    expect(SIDEBAR_CSS).toContain("animation: none");
    const blocks = [
      ...SIDEBAR_CSS.matchAll(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{([\s\S]*?)\n\}/g),
    ].map((match) => match[1]);
    expect(blocks.length).toBeGreaterThan(0);
    // 至少有一个 reduced-motion 块同时提到运行态轨道与 animation: none。
    expect(
      blocks.some((body) => body.includes(".assistant-title-mq.run") && body.includes("none")),
    ).toBe(true);
  });
});

describe("row actions reserve their space", () => {
  it("keeps the timestamp slot at least as wide as the action button", () => {
    // ⋯ 绝对定位占内容框最右 30px；悬停时时间只是 visibility: hidden，占位宽度
    // 跟着文案变（「刚刚」23px < 30px），不设下限时标题会从按钮下面穿过去。
    expect(ruleBlock(".assistant-conversation-time")).toContain("min-width: 30px");
  });

  it("leaves the same 30px to the running row, which has no timestamp to yield", () => {
    const block = ruleBlock(
      ".assistant-conversation-row.is-running:not(.is-selecting) .assistant-conversation-line",
    );
    expect(block).toContain("padding-right: 30px");
  });
});

// --- 组件侧：用假几何验证「周期 = 单份宽 + 间隔」与「离开即停」 ---

const VIEW_WIDTH = 180;
/** 单份标题的自然宽度；每个用例可改（小于视窗即不溢出）。 */
let copyWidth = 420;

function conversation(title: string): AssistantConversationBrief {
  return {
    id: 91,
    title,
    surface: "page",
    pinned: false,
    favorite: false,
    archived: false,
    group_name: "",
    message_count: 4,
    created_at: "2026-10-01T10:00:00",
    updated_at: "2026-10-01T10:00:00",
  };
}

function renderRow(title: string) {
  const props = {
    conversation: conversation(title),
    activeId: null,
    selecting: false,
    selected: false,
    onToggleSelected: vi.fn(),
    actions: [],
    menuOpen: false,
    onMenuOpenChange: vi.fn(),
    editing: false,
    onFinishEditing: vi.fn(),
    onCancelEditing: vi.fn(),
    onSelect: vi.fn(),
  };
  render(
    <AntdApp>
      <ConversationSidebarRow {...props} />
    </AntdApp>,
  );
  const viewport = screen
    .getByRole("button", { name: title })
    .closest(".assistant-conversation-title") as HTMLElement;
  const track = viewport.querySelector(".assistant-title-mq") as HTMLElement;
  return { viewport, track };
}

beforeEach(() => {
  copyWidth = 420;
  // jsdom 没有布局引擎：按类名喂几何，模拟「单份标题比视窗宽」。
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList.contains("assistant-title-mq-copy") ? copyWidth : 0;
    },
  });
  Object.defineProperty(HTMLElement.prototype, "clientWidth", {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList.contains("assistant-conversation-title") ? VIEW_WIDTH : 0;
    },
  });
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  // 几何 getter 是全局改写，用完必须还原，避免污染同进程里的其它用例。
  delete (HTMLElement.prototype as unknown as Record<string, unknown>).offsetWidth;
  delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientWidth;
});

describe("marquee behaviour on a long title", () => {
  it("starts only on hover and shifts by exactly one copy plus the gap", () => {
    const { viewport, track } = renderRow("An intentionally very long conversation title here");
    // 溢出：静止态就该带渐隐，但还不滚动。
    expect(viewport).toHaveClass("is-clipped");
    expect(track).not.toHaveClass("run");
    expect(track.querySelectorAll(".assistant-title-mq-copy")).toHaveLength(1);

    fireEvent.mouseEnter(viewport);
    expect(track).toHaveClass("run");
    // 轨道 = 两份 + 间隔；一个完整周期 = 单份 + 间隔 = 438px。
    expect(track.querySelectorAll(".assistant-title-mq-copy")).toHaveLength(2);
    expect(track.style.getPropertyValue("--mq-shift")).toBe("438px");
    expect(track.style.getPropertyValue("--mq-gap")).toBe("18px");
    // 时长与位移同源：438px / 64px/s。
    expect(track.style.getPropertyValue("--mqd")).toBe(`${438 / 64}s`);
    // 第二份只服务视觉循环，不进可访问树。
    expect(track.querySelectorAll('.assistant-title-mq-copy[aria-hidden="true"]')).toHaveLength(1);
  });

  it("returns to the resting state as soon as the pointer leaves", () => {
    const { viewport, track } = renderRow("An intentionally very long conversation title here");
    fireEvent.mouseEnter(viewport);
    expect(track).toHaveClass("run");
    fireEvent.mouseLeave(viewport);
    expect(track).not.toHaveClass("run");
    expect(track.querySelectorAll(".assistant-title-mq-copy")).toHaveLength(1);
  });

  it("does not scroll a title that fits the viewport", () => {
    copyWidth = 120;
    const { viewport, track } = renderRow("Short title");
    expect(viewport).not.toHaveClass("is-clipped");
    fireEvent.mouseEnter(viewport);
    expect(track).not.toHaveClass("run");
    expect(track.querySelectorAll(".assistant-title-mq-copy")).toHaveLength(1);
  });
});
