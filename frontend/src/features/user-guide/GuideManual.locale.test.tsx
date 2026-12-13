// SPDX-License-Identifier: Apache-2.0
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import I18nProvider from "../../i18n/I18nProvider";
import { applyServerLocale } from "../../i18n/localeStore";
import GuideManual from "./GuideManual";
import { getGuideManualSections } from "./guideManualContent";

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
        <GuideManual {...navigation} />
      </AntdApp>,
      { wrapper: EnglishProvider },
    );

    expect(screen.getByRole("heading", { name: "Complete Your Personal Profile" })).toBeTruthy();
    expect(document.body.textContent ?? "").not.toContain("完善个人资料");

    fireEvent.change(screen.getByRole("textbox", { name: "Search all help (across sections)" }), {
      target: { value: "application form" },
    });
    expect(screen.getAllByText(/application form/i).length).toBeGreaterThan(0);
  });
});
