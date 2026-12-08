// SPDX-License-Identifier: Apache-2.0
/** MessageCollapse (#13B): >480px collapses, expands, assistant-only; #18 默认展开设置。 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../../i18n";
import {
  clearAssistantTurnSettingCache,
  setAssistantTurnSettingCache,
} from "../assistantTurnSettings";
import MessageCollapse from "./MessageCollapse";

const LONG_TEXT = "This is a very long answer line.\n".repeat(120);

/** Locale-agnostic name matcher: the label is translated, the line count is dynamic. */
function expandName() {
  return new RegExp(t("assistantUi.collapse.expand").split("{lines}")[0]);
}

/** #18：写模块缓存（组件只在挂载时读一次初始值，所以必须"先设缓存、后 render"）。 */
function setExpandByDefault(expand: boolean) {
  setAssistantTurnSettingCache({ mid_turn_mode: "queue", expand_long_replies: expand });
}

beforeEach(() => {
  // 默认用例走"出厂值"：缓存空 = 收起，与 #18 之前的体验一致。
  clearAssistantTurnSettingCache();
});

afterEach(() => {
  cleanup();
  clearAssistantTurnSettingCache();
  vi.restoreAllMocks();
});

function mockScrollHeight(value: number) {
  // jsdom does no layout: scrollHeight is always 0, so the measured height must be mocked.
  return vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(value);
}

describe("MessageCollapse", () => {
  it("collapses above the threshold and removes the limit after expanding", () => {
    mockScrollHeight(900);
    render(
      <MessageCollapse enabled content={LONG_TEXT}>
        <p>first conclusion</p>
        <p>last detail</p>
      </MessageCollapse>,
    );
    // (900 - 480) / 24 (default line height) = 17.5 -> 18 lines.
    const expand = screen.getByRole("button", { name: expandName() });
    expect(expand.getAttribute("aria-expanded")).toBe("false");
    expect(expand.textContent).toContain(t("assistantUi.collapse.expand", { lines: 18 }));
    // Collapsing is display-only: the content and the toggle both remain.
    expect(screen.getByText("last detail")).toBeTruthy();

    fireEvent.click(expand);
    const collapse = screen.getByRole("button", {
      name: new RegExp(t("assistantUi.collapse.collapse")),
    });
    expect(collapse.getAttribute("aria-expanded")).toBe("true");
  });

  it("renders no collapse entry under the threshold", () => {
    mockScrollHeight(400);
    render(
      <MessageCollapse enabled content="short answer">
        <p>short answer</p>
      </MessageCollapse>,
    );
    expect(screen.queryByRole("button", { name: expandName() })).toBeNull();
    expect(screen.getByText("short answer")).toBeTruthy();
  });

  it("never collapses non-assistant messages (enabled=false ignores tall content)", () => {
    mockScrollHeight(2000);
    render(
      <MessageCollapse enabled={false} content={LONG_TEXT}>
        <p>user message</p>
      </MessageCollapse>,
    );
    expect(screen.queryByRole("button", { name: expandName() })).toBeNull();
  });

  it("设置「长回答默认展开」后，新挂载的长回答直接铺开、没有折叠按钮（#18）", () => {
    setExpandByDefault(true);
    mockScrollHeight(900);
    const { container } = render(
      <MessageCollapse enabled content={LONG_TEXT}>
        <p>first conclusion</p>
        <p>last detail</p>
      </MessageCollapse>,
    );
    // 没有折叠入口，也没有 480px 的高度上限与底部渐隐。
    expect(screen.queryByRole("button", { name: expandName() })).toBeNull();
    const body = container.querySelector(".assistant-message-collapse-body") as HTMLElement;
    expect(body.style.maxHeight).toBe("");
    expect(container.querySelector(".assistant-message-collapse-fade")).toBeNull();
    expect(screen.getByText("last detail")).toBeTruthy();
  });

  it("改设置不追溯：已挂载的消息保持挂载时的收起状态（#18 的明确取舍）", () => {
    mockScrollHeight(900);
    const { rerender } = render(
      <MessageCollapse enabled content={LONG_TEXT}>
        <p>first conclusion</p>
        <p>last detail</p>
      </MessageCollapse>,
    );
    const expand = screen.getByRole("button", { name: expandName() });
    expect(expand.getAttribute("aria-expanded")).toBe("false");

    // 打开设置后再回来：组件重渲染，但初始值只在挂载时读一次。
    setExpandByDefault(true);
    rerender(
      <MessageCollapse enabled content={LONG_TEXT}>
        <p>first conclusion</p>
        <p>last detail</p>
      </MessageCollapse>,
    );
    expect(screen.getByRole("button", { name: expandName() })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });
});
