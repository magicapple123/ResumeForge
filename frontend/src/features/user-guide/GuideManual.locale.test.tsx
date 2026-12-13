// SPDX-License-Identifier: Apache-2.0
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import I18nProvider from "../../i18n/I18nProvider";
import { t } from "../../i18n";
import { applyServerLocale } from "../../i18n/localeStore";
import { getGuideManualSections } from "./guideManualContent";
import UserGuideModal from "./UserGuideModal";

const navigation = {
  onNavigate: vi.fn(),
  onClose: vi.fn(),
};

beforeEach(() => {
  applyServerLocale("zh-CN");
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
  applyServerLocale("zh-CN");
});

describe("GuideManual language content", () => {
  it("keeps all nine sections and 179 help entries in both languages", () => {
    const chinese = getGuideManualSections("zh-CN");
    const english = getGuideManualSections("en-US");
    const countItems = (sections: typeof chinese) =>
      sections.reduce(
        (sectionCount, section) =>
          sectionCount +
          section.groups.reduce((groupCount, group) => groupCount + group.items.length, 0),
        0,
      );

    expect(english).toHaveLength(9);
    expect(countItems(chinese)).toBe(179);
    expect(countItems(english)).toBe(179);
    expect(english.map((section) => section.id)).toEqual(chinese.map((section) => section.id));
  });

  it("shows and searches the English guide when the interface is English", () => {
    applyServerLocale("en-US");
    const EnglishProvider = ({ children }: { children: ReactNode }) => (
      <I18nProvider locale="en-US">{children}</I18nProvider>
    );
    render(
      <AntdApp>
        <MemoryRouter>
          <UserGuideModal open {...navigation} />
        </MemoryRouter>
      </AntdApp>,
      { wrapper: EnglishProvider },
    );

    fireEvent.click(screen.getByRole("button", { name: "Guide (9 sections)" }));
    expect(screen.getByRole("heading", { name: "Complete Your Personal Profile" })).toBeTruthy();
    expect(document.body.textContent ?? "").not.toContain("完善个人资料");

    fireEvent.change(screen.getByRole("textbox", { name: "Search the guide" }), {
      target: { value: "application form" },
    });
    expect(screen.getAllByText(/application form/i).length).toBeGreaterThan(0);
  });

  it("opens all help, expands the same FAQ and returns to the current chapter", () => {
    render(
      <AntdApp>
        <MemoryRouter>
          <UserGuideModal open initialQuickStart {...navigation} />
        </MemoryRouter>
      </AntdApp>,
    );
    fireEvent.click(
      screen.getByRole("button", { name: t("userGuideFlow.modal.action.viewFullGuide") }),
    );
    const article = screen.getByRole("article");
    const faq = "如何导入已有简历？";
    expect(article.querySelectorAll("details")).toHaveLength(3);
    fireEvent.click(within(article).getByText(faq));
    expect(within(article).getByText(faq).closest("details")).toHaveAttribute("open");

    fireEvent.click(within(article).getByRole("button", { name: /全部说明/ }));
    expect(article.querySelectorAll("details")).toHaveLength(21);
    fireEvent.click(within(article).getByRole("button", { name: "返回本节" }));
    expect(article.querySelectorAll("details")).toHaveLength(3);
  });

  it("searches all chapters without repeating a curated FAQ and restores the active topic", () => {
    render(
      <AntdApp>
        <MemoryRouter>
          <UserGuideModal open initialQuickStart {...navigation} />
        </MemoryRouter>
      </AntdApp>,
    );
    fireEvent.click(
      screen.getByRole("button", { name: t("userGuideFlow.modal.action.viewFullGuide") }),
    );
    fireEvent.click(screen.getByRole("button", { name: /助手与 AI 配置/ }));
    fireEvent.click(screen.getByRole("tab", { name: "配置 AI" }));
    const search = screen.getByRole("textbox", { name: "搜索指南" });
    const article = screen.getByRole("article");
    fireEvent.change(search, { target: { value: "邮件" } });
    expect(within(article).getByRole("heading", { name: /搜索结果/ })).toBeInTheDocument();
    expect(article.querySelectorAll(".is-search mark").length).toBeGreaterThan(0);
    const prompts = Array.from(article.querySelectorAll("summary"), (item) => item.textContent);
    expect(new Set(prompts).size).toBe(prompts.length);
    fireEvent.change(search, { target: { value: "a-query-with-no-results" } });
    expect(article).toHaveTextContent(t("userGuideFlow.manual.searchEmpty"));
    fireEvent.click(within(article).getByRole("button", { name: "返回指南" }));
    expect(search).toHaveValue("");
    expect(screen.getByRole("tab", { name: "配置 AI" })).toHaveAttribute("aria-selected", "true");
    expect(within(article).getByRole("button", { name: /打开设置/ })).toBeInTheDocument();
  });
});
