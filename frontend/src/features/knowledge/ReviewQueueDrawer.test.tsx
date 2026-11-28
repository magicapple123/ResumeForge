// SPDX-License-Identifier: Apache-2.0
/**
 * L-16 复习队列抽屉：卡片列表、计数/进度、摘要溢出实测展开、本地跳过与接口确认语义。
 *
 * - 三条数据 → 三张卡；分类每条只出现一次；无摘要不渲染摘要节点；
 * - 溢出（scrollHeight > clientHeight + 1）才挂「展开」；
 * - 「还记得」调一次接口、卡片移除、计数 +1；「跳过」只本地移除，重开后回来；
 * - 接口失败：卡片保留、按钮恢复。
 *
 * 定位一律走卡片索引 / role / t() 键，不写中文 ByText 断言（cjkRatchet 口径）。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t, type MessageKey } from "../../i18n";
import { knowledgeCategoryLabel } from "../../i18n/enum/knowledge";
import type { KnowledgeSummary } from "../../types";
import ReviewQueueDrawer from "./ReviewQueueDrawer";

const api = vi.hoisted(() => ({
  getKnowledgeReviewQueue: vi.fn(),
  reviewKnowledgeEntry: vi.fn(),
}));

vi.mock("../../api/knowledge", () => api);

function entry(over: Partial<KnowledgeSummary>): KnowledgeSummary {
  return {
    id: 0,
    title: "",
    category: "",
    tags: [],
    source: "",
    content_excerpt: "",
    created_at: "2026-01-01T08:00:00",
    updated_at: "2026-01-01T08:00:00",
    ...over,
  };
}

const ITEMS: KnowledgeSummary[] = [
  entry({
    id: 1,
    title: "限流设计",
    category: "面经",
    company: "枢云",
    summary: "令牌桶与漏桶的取舍",
  }),
  entry({ id: 2, title: "STAR 模板", category: "", summary: "" }),
  entry({ id: 3, title: "腾讯简报", category: "公司信息", summary: "三面问了限流与缓存" }),
];

/** antd 给两个汉字按钮插空格，按字拼正则匹配。 */
function spaced(key: MessageKey): RegExp {
  return new RegExp(
    `^${Array.from(t(key))
      .map((char) => `\\s*${char}`)
      .join("")}\\s*$`,
  );
}

function cards(): NodeListOf<Element> {
  return document.querySelectorAll(".rf-review-card");
}

function cardButton(index: number, className: string): HTMLButtonElement {
  const card = cards()[index];
  return card.querySelector<HTMLButtonElement>(`.${className}`)!;
}

async function waitCardCount(count: number): Promise<void> {
  await waitFor(() => expect(cards()).toHaveLength(count));
}

function renderDrawer(open = true) {
  const onRewrite = vi.fn();
  const result = render(
    <AntdApp>
      <ReviewQueueDrawer open={open} onClose={vi.fn()} onRewrite={onRewrite} />
    </AntdApp>,
  );
  return { ...result, onRewrite };
}

beforeEach(() => {
  api.getKnowledgeReviewQueue.mockResolvedValue({ count: ITEMS.length, items: ITEMS });
  api.reviewKnowledgeEntry.mockResolvedValue({});
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("ReviewQueueDrawer L-16", () => {
  it("三条数据渲染三张卡，分类每条只出现一次", async () => {
    renderDrawer();
    await waitCardCount(3);

    expect(cards()).toHaveLength(3);
    const categoryLabel = knowledgeCategoryLabel("面经");
    expect(screen.getAllByText(categoryLabel)).toHaveLength(1);
    expect(
      screen.getByText(t("knowledgePage.reviewQueue.pending", { count: 3 })),
    ).toBeInTheDocument();
  });

  it("无摘要条目只渲染标题/元信息/动作，不挂摘要节点", async () => {
    renderDrawer();
    await waitCardCount(3);

    expect(cards()[1].querySelector(".rf-review-card-summary")).toBeNull();
  });

  it("实测溢出才显示「展开」，点开后切换为「收起」", async () => {
    // jsdom 无布局：scrollHeight/clientHeight 都是 0，这里桩出溢出高度。
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(80);
    renderDrawer();
    await waitCardCount(3);

    const expands = await screen.findAllByRole("button", {
      name: spaced("knowledgePage.reviewQueue.expand"),
    });
    expect(expands).toHaveLength(2);
    const expand = expands[0];
    expect(expand.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(expand);
    expect(
      screen.getByRole("button", { name: spaced("knowledgePage.reviewQueue.collapse") }),
    ).toBeInTheDocument();
  });

  it("「还记得」调一次接口，卡片移除且已处理计数 +1", async () => {
    renderDrawer();
    await waitCardCount(3);

    fireEvent.click(cardButton(0, "ant-btn-primary"));

    await waitFor(() => expect(api.reviewKnowledgeEntry).toHaveBeenCalledTimes(1));
    expect(api.reviewKnowledgeEntry).toHaveBeenCalledWith(1, true);
    await waitCardCount(2);
    expect(
      screen.getByText(t("knowledgePage.reviewQueue.processed", { done: 1, total: 3 })),
    ).toBeInTheDocument();
  });

  it("「跳过」只本地移除，不调接口；关掉重开后条目回来", async () => {
    const { rerender } = renderDrawer();
    await waitCardCount(3);

    fireEvent.click(cardButton(1, "ant-btn-text"));
    await waitCardCount(2);
    expect(api.reviewKnowledgeEntry).not.toHaveBeenCalled();

    rerender(
      <AntdApp>
        <ReviewQueueDrawer open={false} onClose={vi.fn()} onRewrite={vi.fn()} />
      </AntdApp>,
    );
    rerender(
      <AntdApp>
        <ReviewQueueDrawer open onClose={vi.fn()} onRewrite={vi.fn()} />
      </AntdApp>,
    );
    await waitCardCount(3);
  });

  it("接口失败时卡片保留，按钮恢复可点", async () => {
    api.reviewKnowledgeEntry.mockRejectedValue(new Error("network"));
    renderDrawer();
    await waitCardCount(3);

    fireEvent.click(cardButton(0, "ant-btn-primary"));

    await waitFor(() => expect(api.reviewKnowledgeEntry).toHaveBeenCalledTimes(1));
    await waitCardCount(3);
    await waitFor(() =>
      expect(cardButton(0, "ant-btn-primary")).not.toHaveClass("ant-btn-loading"),
    );
  });
});
