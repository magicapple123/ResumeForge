// SPDX-License-Identifier: Apache-2.0
/**
 * L-18 面试速览：空态不挂打印按钮；有数据桶头显示条数；body 打印作用域类打开时挂上、卸载后清掉。
 * 定位走 role / class / t() 键，不写中文 ByText 断言（cjkRatchet 口径）。
 */
import { App as AntdApp } from "antd";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import type { KnowledgeSummary } from "../../types";
import InterviewOverviewModal from "./InterviewOverviewModal";

const api = vi.hoisted(() => ({
  getKnowledgeInterviewOverview: vi.fn(),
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

const GROUPS_WITH_DATA = [
  {
    key: "company_research",
    items: [entry({ id: 1, title: "腾讯简报", company: "腾讯" })],
  },
  {
    key: "interview_review",
    items: [entry({ id: 2, title: "灵枢二面复盘" })],
  },
];

function printButton(): HTMLElement | null {
  return document.querySelector(".rf-overview-print");
}

function renderModal(open = true, company = "") {
  return render(
    <AntdApp>
      <InterviewOverviewModal open={open} company={company} onClose={vi.fn()} />
    </AntdApp>,
  );
}

beforeEach(() => {
  api.getKnowledgeInterviewOverview.mockResolvedValue({ groups: [] });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("InterviewOverviewModal L-18", () => {
  it("空态不显示打印按钮；body 打印类打开时挂上、卸载后清掉", async () => {
    const { unmount } = renderModal();
    await screen.findByText(t("knowledgePage.overview.empty"));

    expect(printButton()).toBeNull();
    expect(document.body.classList.contains("rf-overview-open")).toBe(true);

    unmount();
    expect(document.body.classList.contains("rf-overview-open")).toBe(false);
  });

  it("有数据时桶头显示条数，打印按钮出现在非空分支", async () => {
    api.getKnowledgeInterviewOverview.mockResolvedValue({ groups: GROUPS_WITH_DATA });
    renderModal();

    await screen.findByText(t("knowledgePage.overview.bucket.company_research"));
    const counts = [...document.querySelectorAll(".rf-overview-bucket-count")].map(
      (node) => node.textContent,
    );
    expect(counts).toEqual(["1", "1"]);
    expect(printButton()).toBeInTheDocument();
  });

  it("按公司筛选时不再渲染每条的公司 Tag", async () => {
    api.getKnowledgeInterviewOverview.mockResolvedValue({ groups: GROUPS_WITH_DATA });
    renderModal(true, "腾讯");

    await screen.findByText(t("knowledgePage.overview.bucket.company_research"));
    expect(document.querySelectorAll(".ant-tag")).toHaveLength(0);
  });
});
