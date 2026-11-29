// SPDX-License-Identifier: Apache-2.0
/**
 * #3 完成跨页提醒卡：订阅总线、6 秒自动收、× / Esc 同义关闭、跳回助手会话。
 */
import { cleanup, fireEvent, render, screen, act } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ConversationDoneCard from "./ConversationDoneCard";
import {
  notifyConversationDone,
  resetConversationDoneNoticeForTests,
} from "../conversationDoneNotice";
import { t } from "../../../i18n";

function LocationProbe() {
  const location = useLocation();
  return <span data-testid="probe">{`${location.pathname}${location.search}`}</span>;
}

function renderCard() {
  return render(
    <MemoryRouter>
      <ConversationDoneCard />
      <LocationProbe />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  resetConversationDoneNoticeForTests();
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ConversationDoneCard", () => {
  it("初始不渲染任何提醒", () => {
    renderCard();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("广播后显示会话名，点「查看会话」跳回助手页并关闭卡片", () => {
    renderCard();
    act(() => notifyConversationDone({ id: 42, title: "Salary negotiation" }));

    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByText("Salary negotiation")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: t("assistantDone.viewConversation") }));

    expect(screen.getByTestId("probe").textContent).toBe(
      "/assistant?conversation=42&surface=page",
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("按 Esc 与点 × 一样关闭卡片", () => {
    renderCard();
    act(() => notifyConversationDone({ id: 7, title: "Another conversation" }));

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("6 秒后自动收起", () => {
    vi.useFakeTimers();
    try {
      renderCard();
      act(() => notifyConversationDone({ id: 9, title: "Auto close me" }));
      expect(screen.getByRole("alert")).toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(6000);
      });
      expect(screen.queryByRole("alert")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("新提醒替换旧提醒，不残留上一条会话名", () => {
    renderCard();
    act(() => notifyConversationDone({ id: 1, title: "First conversation" }));
    act(() => notifyConversationDone({ id: 2, title: "Second conversation" }));

    expect(screen.queryByText("First conversation")).toBeNull();
    expect(screen.getByText("Second conversation")).toBeInTheDocument();
  });
});
