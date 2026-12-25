// SPDX-License-Identifier: Apache-2.0
/** 「常用表达」面板（W17）：四态、精简筛选、卡片动作、计数与脏提示。 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { at } from "./i18n";
import { MOCK_PHRASES } from "./mockPhrases";
import PhraseLibraryPanel from "./PhraseLibraryPanel";

function renderPanel(overrides: Partial<React.ComponentProps<typeof PhraseLibraryPanel>> = {}) {
  const handlers = {
    onInsert: vi.fn(),
    onRequestDelete: vi.fn(),
    onCopy: vi.fn(),
    onEdit: vi.fn(),
    onRetry: vi.fn(),
    onCollectCurrent: vi.fn(),
    onCreate: vi.fn(),
  };
  const props: React.ComponentProps<typeof PhraseLibraryPanel> = {
    phrases: MOCK_PHRASES,
    insertEnabled: true,
    ...handlers,
    ...overrides,
  };
  const view = render(
    <AntdApp>
      <PhraseLibraryPanel {...props} />
    </AntdApp>,
  );
  return { ...handlers, ...view };
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("PhraseLibraryPanel · 四态", () => {
  it("加载中显示加载态（role=status）", () => {
    renderPanel({ phrases: [], loading: true });
    expect(screen.getByRole("status")).toBeTruthy();
    expect(screen.queryByText(at("assets.empty"))).toBeNull();
  });

  it("错误态优先于空态，并带重试", () => {
    const onRetry = vi.fn();
    renderPanel({ phrases: [], error: "network down", onRetry });
    expect(screen.getByRole("alert")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: at("assets.error.retry") }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(at("assets.empty"))).toBeNull();
  });

  it("一条都没有：空态 + 新建入口 + 收藏指引，且不渲染筛选条", () => {
    const { onCreate } = renderPanel({ phrases: [] });
    expect(screen.getByText(at("assets.empty"))).toBeTruthy();
    expect(screen.getByText(at("assets.empty.hint"))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: at("assets.action.create") }));
    expect(onCreate).toHaveBeenCalledTimes(1);
    expect(screen.queryByLabelText(at("assets.filter.search"))).toBeNull();
  });

  it("有数据：渲染卡片、无重复大标题、无四维 meta、无旧计数措辞", () => {
    renderPanel();
    expect(screen.getByText(at("assets.list.count", { count: MOCK_PHRASES.length }))).toBeTruthy();
    expect(screen.queryByText(at("assets.panel.title"))).toBeNull();
    for (const phrase of MOCK_PHRASES) {
      expect(screen.getByText(phrase.text)).toBeTruthy();
    }
    expect(document.querySelector(".resume-phrase-card-meta")).toBeNull();
  });

  it("卡片只露最多 3 个标签，余下显示 +N", () => {
    const rich = {
      ...MOCK_PHRASES[0],
      job_tags: ["one", "two", "three", "four", "five"],
    };
    renderPanel({ phrases: [rich] });
    const card = screen.getByText(rich.text).closest("[data-phrase-id]") as HTMLElement;
    expect(within(card).getByText("one")).toBeTruthy();
    expect(within(card).getByText("three")).toBeTruthy();
    expect(within(card).queryByText("four")).toBeNull();
    expect(within(card).getByText("+2")).toBeTruthy();
  });
});

describe("PhraseLibraryPanel · 精简筛选", () => {
  it("只有搜索框 + 岗位标签下拉，没有类型 / 语言 / 排序 / 折叠按钮", () => {
    renderPanel();
    expect(screen.getByLabelText(at("assets.filter.search"))).toBeTruthy();
    expect(screen.getAllByRole("combobox")).toHaveLength(1);
    expect(screen.getByLabelText(at("assets.filter.tag"))).toBeTruthy();
    expect(screen.queryByLabelText(at("assets.filter.kind"))).toBeNull();
    expect(screen.queryByLabelText(at("assets.filter.language"))).toBeNull();
    expect(screen.queryByLabelText(at("assets.filter.sort"))).toBeNull();
    expect(screen.queryByText(at("assets.filter.active", { count: 1 }))).toBeNull();
    expect(screen.queryByText(at("assets.filter.reset"))).toBeNull();
  });

  it("关键词同时命中正文与标签；清空后恢复全部", () => {
    renderPanel();
    const search = screen.getByLabelText(at("assets.filter.search"));
    fireEvent.change(search, { target: { value: "latency" } });
    expect(screen.getByText(MOCK_PHRASES[0].text)).toBeTruthy();
    expect(screen.queryByText(MOCK_PHRASES[2].text)).toBeNull();
    fireEvent.change(search, { target: { value: "sre" } });
    expect(screen.getByText(MOCK_PHRASES[2].text)).toBeTruthy();
    expect(screen.queryByText(MOCK_PHRASES[0].text)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: at("assets.filter.reset") }));
    expect(screen.getByText(MOCK_PHRASES[0].text)).toBeTruthy();
  });

  it("标签筛选后计数变为「显示 X / 共 N 条」，空结果用统一的「清空筛选」", async () => {
    renderPanel();
    fireEvent.mouseDown(screen.getByLabelText(at("assets.filter.tag")));
    const option = await screen.findByText("backend", {
      selector: ".ant-select-item-option-content",
    });
    fireEvent.click(option);
    await waitFor(() =>
      expect(
        screen.getByText(
          at("assets.list.filteredCount", { visible: 3, total: MOCK_PHRASES.length }),
        ),
      ).toBeTruthy(),
    );
    expect(screen.queryByText(MOCK_PHRASES[1].text)).toBeNull();
    fireEvent.change(screen.getByLabelText(at("assets.filter.search")), {
      target: { value: "zzz-no-match" },
    });
    expect(await screen.findByText(at("assets.empty.filtered"))).toBeTruthy();
    const resetButtons = screen.getAllByRole("button", { name: at("assets.filter.reset") });
    expect(resetButtons.length).toBeGreaterThanOrEqual(2);
    fireEvent.click(resetButtons[0]);
    expect(screen.getByText(MOCK_PHRASES[0].text)).toBeTruthy();
  });
});

describe("PhraseLibraryPanel · 动作与禁用", () => {
  it("插入回调带整条表达；卡片按钮文案为「插入」", () => {
    const { onInsert } = renderPanel();
    const first = screen.getAllByRole("button", {
      name: at("assets.action.insertAria", { index: 1 }),
    })[0];
    expect(first.textContent).toContain(at("assets.action.insert"));
    fireEvent.click(first);
    expect(onInsert).toHaveBeenCalledTimes(1);
    expect((onInsert.mock.calls[0][0] as { id: number }).id).toBe(MOCK_PHRASES[0].id);
  });

  it("插入禁用时给出原因 tooltip", async () => {
    const { onInsert } = renderPanel({
      insertEnabled: false,
      insertDisabledReason: at("assets.insert.locked"),
    });
    const button = screen.getByRole("button", {
      name: at("assets.action.insertAria", { index: 1 }),
    });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(onInsert).not.toHaveBeenCalled();
    fireEvent.mouseEnter(document.querySelector(".resume-phrase-card-insert") as Element);
    expect(await screen.findByText(at("assets.insert.locked"))).toBeTruthy();
  });

  it("删除与复制收在「⋯」菜单里，仍保留三项（编辑/复制/删除）", async () => {
    const openMenu = () => {
      fireEvent.click(
        screen.getAllByRole("button", { name: at("assets.action.moreAria", { index: 1 }) })[0],
      );
    };
    const first = renderPanel();
    openMenu();
    expect(await screen.findByText(at("assets.action.edit"))).toBeTruthy();
    expect(screen.getByText(at("assets.action.copy"))).toBeTruthy();
    expect(screen.getByText(at("assets.action.delete"))).toBeTruthy();
    fireEvent.click(screen.getByText(at("assets.action.edit")));
    expect(first.onEdit).toHaveBeenCalledTimes(1);
    cleanup();
    document.body.innerHTML = "";
    const second = renderPanel();
    openMenu();
    fireEvent.click(await screen.findByText(at("assets.action.copy")));
    expect(second.onCopy).toHaveBeenCalledTimes(1);
    cleanup();
    document.body.innerHTML = "";
    const third = renderPanel();
    openMenu();
    fireEvent.click(await screen.findByText(at("assets.action.delete")));
    expect(third.onRequestDelete).toHaveBeenCalledTimes(1);
  });

  it("宿主没提供任何卡片动作回调时不渲染「⋯」入口", () => {
    renderPanel({ onCopy: undefined, onRequestDelete: undefined, onEdit: undefined });
    expect(
      screen.queryByRole("button", { name: at("assets.action.moreAria", { index: 1 }) }),
    ).toBeNull();
  });

  it("收藏入口在宿主提供回调时出现，禁用有原因", async () => {
    renderPanel({
      collectEnabled: false,
      collectDisabledReason: at("assets.collect.locked"),
    });
    const collect = screen.getByRole("button", { name: at("assets.action.collectAria") });
    expect(collect).toBeDisabled();
    fireEvent.mouseEnter(document.querySelector(".resume-assets-head-action-wrap") as Element);
    expect(await screen.findByText(at("assets.collect.locked"))).toBeTruthy();
  });

  it("已收藏回调可触发；顶部显示新建一条", () => {
    const { onCollectCurrent, onCreate } = renderPanel();
    fireEvent.click(screen.getByRole("button", { name: at("assets.action.collectAria") }));
    expect(onCollectCurrent).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: at("assets.action.create") }));
    expect(onCreate).toHaveBeenCalledTimes(1);
  });

  it("hasUnsavedChanges 时顶部常驻黄字提示", () => {
    renderPanel({ hasUnsavedChanges: true });
    expect(screen.getByText(at("assets.dirty.hint"))).toBeTruthy();
  });
});
