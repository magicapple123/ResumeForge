// SPDX-License-Identifier: Apache-2.0
/**
 * L-19 抽题自测：正面题干 / 翻面答案；正文默认不渲染、点开出现、切下张自动收起；
 * → 换卡、Space 翻面。定位走 role / class / t() 键，不写中文 ByText 断言。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t, type MessageKey } from "../../i18n";
import type { Knowledge } from "../../types/knowledge";
import QuizCardsDrawer from "./QuizCardsDrawer";

const api = vi.hoisted(() => ({
  getKnowledgeQuizCards: vi.fn(),
}));

vi.mock("../../api/knowledge", () => api);

function entry(over: Partial<Knowledge>): Knowledge {
  return {
    id: 0,
    title: "",
    category: "",
    tags: [],
    content: "",
    source: "",
    created_at: "2026-01-01T08:00:00",
    updated_at: "2026-01-01T08:00:00",
    ...over,
  };
}

const CARDS: Knowledge[] = [
  entry({
    id: 1,
    question: "限流怎么设计",
    title: "卡一",
    summary: "摘要甲",
    key_points: ["要点甲"],
    content: "正文甲",
  }),
  entry({ id: 2, question: "RAG 切分策略", title: "卡二", summary: "摘要乙", content: "正文乙" }),
  entry({ id: 3, question: "STAR 怎么讲", title: "卡三", summary: "摘要丙", content: "正文丙" }),
];

function spaced(key: MessageKey): RegExp {
  return new RegExp(
    `^${Array.from(t(key))
      .map((char) => `\\s*${char}`)
      .join("")}\\s*$`,
  );
}

function renderDrawer() {
  return render(
    <AntdApp>
      <QuizCardsDrawer open onClose={vi.fn()} />
    </AntdApp>,
  );
}

function cardContainer(): HTMLElement {
  return document.querySelector(".rf-quiz-card") as HTMLElement;
}

function faceText(): string {
  return document.querySelector(".rf-quiz-card-face")?.textContent ?? "";
}

beforeEach(() => {
  api.getKnowledgeQuizCards.mockResolvedValue({ items: CARDS });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("QuizCardsDrawer L-19", () => {
  it("正面显示题干；翻面后显示参考答案", async () => {
    renderDrawer();
    await waitFor(() => expect(faceText()).toContain("限流怎么设计"));

    expect(document.querySelector(".knowledge-card-content")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: spaced("knowledgePage.quiz.flip") }));

    expect(await screen.findByText(t("knowledgePage.quiz.answer"))).toBeInTheDocument();
  });

  it("正文默认不渲染，点开才出现，切下张自动收起", async () => {
    renderDrawer();
    await waitFor(() => expect(faceText()).toContain("限流怎么设计"));
    fireEvent.click(screen.getByRole("button", { name: spaced("knowledgePage.quiz.flip") }));

    const toggle = await screen.findByRole("button", {
      name: spaced("knowledgePage.quiz.showContent"),
    });
    expect(document.querySelector(".knowledge-card-content")).toBeNull();

    fireEvent.click(toggle);
    expect(document.querySelector(".knowledge-card-content")).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: spaced("knowledgePage.quiz.next") }));
    await waitFor(() => expect(faceText()).toContain("RAG 切分策略"));
    expect(document.querySelector(".knowledge-card-content")).toBeNull();
  });

  it("ArrowRight 切换到下一张，进度推进", async () => {
    renderDrawer();
    await waitFor(() => expect(faceText()).toContain("限流怎么设计"));

    fireEvent.keyDown(cardContainer(), { key: "ArrowRight" });

    await waitFor(() => expect(faceText()).toContain("RAG 切分策略"));
    expect(
      screen.getByText(t("knowledgePage.quiz.progress", { current: 2, total: 3 })),
    ).toBeInTheDocument();
  });

  it("Space 在非按钮焦点上翻面", async () => {
    renderDrawer();
    await waitFor(() => expect(faceText()).toContain("限流怎么设计"));

    fireEvent.keyDown(cardContainer(), { key: " " });

    expect(await screen.findByText(t("knowledgePage.quiz.answer"))).toBeInTheDocument();
  });
});
