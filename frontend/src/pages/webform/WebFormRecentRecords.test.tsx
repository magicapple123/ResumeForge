// SPDX-License-Identifier: Apache-2.0
/**
 * 初始态右卡「最近填写」（T08 · T03 · 15）。
 *
 * 守五件事：
 * 1. 0 条时给完整空态（标题 + 「会发生什么」+ 次要入口），「查看全部」disabled 而不隐藏；
 * 2. 有条目时默认最多铺 10 条，每条固定行高、显示时间/页面/成功计数；
 * 3. 「查看全部」就地展开到接口上限（100 条）并变「收起」，不开抽屉；
 * 4. 15：1–10 条时入口整个不渲染（点了只会白跑一次请求），11 条起才出现；
 * 5. 「看看打开过的网址」复用地址栏那份 urlHistory，选中即回填。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import webFormPageZh from "../../i18n/messages/zh-CN.webFormPage";
import webFormRecordsZh from "../../i18n/messages/zh-CN.webFormRecords";
import { WebFormRecentRecords } from "./WebFormRecentRecords";
import type { WebFormUrlHistory } from "../../types";

const apiMocks = vi.hoisted(() => ({
  listWebFormRecordsPage: vi.fn(),
  getWebFormRecord: vi.fn(),
  deleteWebFormRecord: vi.fn(),
}));

vi.mock("../../api/webform", () => apiMocks);

const zh = webFormPageZh;
const recordsZh = webFormRecordsZh;

const HISTORY: WebFormUrlHistory[] = [
  { id: 1, url: "https://example.com/job/1", title: "opened-company", last_used_at: "" },
];

function record(id: number, overrides: Record<string, unknown> = {}) {
  return {
    id,
    url: "",
    page_title: `record-${id}`,
    filled: id,
    unverified: 0,
    failed: 0,
    source: "batch",
    created_at: "2026-09-27T10:30:00",
    ...overrides,
  };
}

/** 一批摘要记录 + 它们的真实总数（测试关心"总数"这个判据，所以允许 length ≠ total）。 */
function page(count: number, total = count) {
  return { items: Array.from({ length: count }, (_, index) => record(index + 1)), total };
}

function renderCard(overrides: Partial<Parameters<typeof WebFormRecentRecords>[0]> = {}) {
  const onUseUrl = vi.fn();
  const props: Parameters<typeof WebFormRecentRecords>[0] = {
    urlHistory: [],
    onUseUrl,
    ...overrides,
  };
  const view = render(
    <AntdApp>
      <WebFormRecentRecords {...props} />
    </AntdApp>,
  );
  /** 改 props 重渲染：同一位置同一组件，内部状态（含展开态）保留。 */
  const rerender = (next: Partial<Parameters<typeof WebFormRecentRecords>[0]>) =>
    view.rerender(
      <AntdApp>
        <WebFormRecentRecords {...props} {...next} />
      </AntdApp>,
    );
  return { onUseUrl, rerender };
}

beforeEach(() => {
  apiMocks.listWebFormRecordsPage.mockResolvedValue({ items: [], total: 0 });
  // 明细按 id 返回，`detail?.id === record.id` 那条判据才成立（否则一直转圈）。
  apiMocks.getWebFormRecord.mockImplementation(async (id: number) => ({
    ...record(id),
    items: [],
    page_snapshot: "",
  }));
  apiMocks.deleteWebFormRecord.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("WebFormRecentRecords", () => {
  it("empty: explains what happens and keeps View all visible but disabled", async () => {
    renderCard();

    expect(await screen.findByText(recordsZh["webFormRecords.empty.none"])).toBeInTheDocument();
    expect(screen.getByText(zh["webFormPage.recent.emptyWhat"])).toBeInTheDocument();
    expect(screen.getByText(zh["webFormPage.recent.emptyBody"])).toBeInTheDocument();

    const viewAll = screen.getByRole("button", { name: zh["webFormPage.recent.viewAll"] });
    expect(viewAll).toBeInTheDocument();
    expect(viewAll).toBeDisabled();
  });

  it("T03：默认铺 10 条（不再是 3 条），并带时间 / 页面 / 已填数", async () => {
    apiMocks.listWebFormRecordsPage.mockResolvedValue({
      items: Array.from({ length: 12 }, (_, index) => record(index + 1)),
      total: 12,
    });
    renderCard();

    expect(await screen.findByText("record-1")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(10);
    expect(screen.queryByText("record-11")).toBeNull();
    expect(
      screen.getByText(recordsZh["webFormRecords.tag.filled"].replace("{count}", "1")),
    ).toBeInTheDocument();
  });

  it("T03：「查看全部」就地展开到接口上限，按钮变「收起」，不再开抽屉", async () => {
    apiMocks.listWebFormRecordsPage.mockResolvedValue({
      items: Array.from({ length: 12 }, (_, index) => record(index + 1)),
      total: 12,
    });
    renderCard();

    const viewAll = await screen.findByRole("button", { name: zh["webFormPage.recent.viewAll"] });
    await waitFor(() => expect(viewAll).toBeEnabled());
    fireEvent.click(viewAll);

    // 第二次请求取满 100 条（接口 page_size 上限）。
    await waitFor(() => expect(apiMocks.listWebFormRecordsPage).toHaveBeenCalledWith(1, 100));
    // 列表当场变长，按钮同时变「收起」。
    expect(
      await screen.findByRole("button", { name: zh["webFormPage.recent.collapse"] }),
    ).toBeTruthy();
    await waitFor(() => expect(screen.getAllByRole("listitem")).toHaveLength(12));
  });

  it("the empty state reuses the URL history and fills the address back", async () => {
    const { onUseUrl } = renderCard({ urlHistory: HISTORY });

    const entry = await screen.findByRole("button", { name: zh["webFormPage.recent.urls"] });
    expect(entry).toBeEnabled();
    fireEvent.click(entry);

    fireEvent.click(await screen.findByText("opened-company"));
    expect(onUseUrl).toHaveBeenCalledWith(HISTORY[0]);
  });

  it("50 条历史全部渲染在限高菜单内，弹层根带收口类名", async () => {
    const fifty: WebFormUrlHistory[] = Array.from({ length: 50 }, (_, index) => ({
      id: index + 1,
      url: `https://example.com/company-${index + 1}/jobs?query=frontend`,
      title: "",
      last_used_at: "",
    }));
    renderCard({ urlHistory: fifty });

    const entry = await screen.findByRole("button", { name: zh["webFormPage.recent.urls"] });
    fireEvent.click(entry);

    const menu = await screen.findByRole("menu");
    expect(menu).toBeInTheDocument();
    expect(menu.querySelectorAll(".ant-dropdown-menu-item")).toHaveLength(50);
    expect(menu.closest(".rf-webform-url-history-menu")).not.toBeNull();
  });

  it("the URL history entry is disabled when there is nothing to show", async () => {
    renderCard();
    const entry = await screen.findByRole("button", { name: zh["webFormPage.recent.urls"] });
    expect(entry).toBeDisabled();
  });
});

describe("15：展开入口只在确有更多内容时出现", () => {
  it("1–10 条不渲染展开入口，也不会多发一次请求", async () => {
    apiMocks.listWebFormRecordsPage.mockResolvedValue(page(10));
    renderCard();

    expect(await screen.findByText("record-1")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(10);
    // 10 条已经全在首屏，入口点下去只会重发一次同样的查询。
    expect(screen.queryByRole("button", { name: zh["webFormPage.recent.viewAll"] })).toBeNull();
    expect(screen.queryByRole("button", { name: zh["webFormPage.recent.collapse"] })).toBeNull();
    expect(apiMocks.listWebFormRecordsPage).toHaveBeenCalledTimes(1);
    expect(apiMocks.listWebFormRecordsPage).toHaveBeenCalledWith(1, 10);
  });

  it("11 条起出现入口，点开就地展开到 100 条并变「收起」", async () => {
    apiMocks.listWebFormRecordsPage.mockResolvedValue(page(11));
    renderCard();

    const viewAll = await screen.findByRole("button", { name: zh["webFormPage.recent.viewAll"] });
    await waitFor(() => expect(viewAll).toBeEnabled());
    // 折叠态先铺 10 条，第 11 条确实被截掉了——入口是有意义的。
    expect(screen.queryByText("record-11")).toBeNull();

    fireEvent.click(viewAll);
    await waitFor(() => expect(apiMocks.listWebFormRecordsPage).toHaveBeenCalledWith(1, 100));
    await waitFor(() => expect(screen.getAllByRole("listitem")).toHaveLength(11));
    expect(screen.getByText("record-11")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: zh["webFormPage.recent.collapse"] })).toBeEnabled();
  });

  it("总数回落到 10 条时复位展开态并藏掉入口", async () => {
    apiMocks.listWebFormRecordsPage.mockResolvedValue(page(11));
    const { rerender } = renderCard();
    const viewAll = await screen.findByRole("button", { name: zh["webFormPage.recent.viewAll"] });
    await waitFor(() => expect(viewAll).toBeEnabled());
    fireEvent.click(viewAll);
    await waitFor(() => expect(apiMocks.listWebFormRecordsPage).toHaveBeenCalledWith(1, 100));
    expect(
      await screen.findByRole("button", { name: zh["webFormPage.recent.collapse"] }),
    ).toBeTruthy();

    // 删掉一条后由外部刷新（refreshKey +1）：总数回到 10，已经没有"更多"。
    apiMocks.listWebFormRecordsPage.mockResolvedValue(page(10));
    rerender({ refreshKey: 1 });

    await waitFor(() =>
      expect(screen.queryByRole("button", { name: zh["webFormPage.recent.collapse"] })).toBeNull(),
    );
    expect(screen.queryByRole("button", { name: zh["webFormPage.recent.viewAll"] })).toBeNull();
    // 收起后自动回到 10 条的请求，不会继续挂着 100 条的查询。
    await waitFor(() => expect(apiMocks.listWebFormRecordsPage).toHaveBeenLastCalledWith(1, 10));
  });

  it("点记录标题仍能就地展开该条明细（与展开入口无关）", async () => {
    apiMocks.listWebFormRecordsPage.mockResolvedValue(page(3));
    renderCard();

    const title = await screen.findByRole("button", { name: "record-2" });
    expect(title).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(title);

    await waitFor(() => expect(apiMocks.getWebFormRecord).toHaveBeenCalledWith(2));
    await waitFor(() => expect(title).toHaveAttribute("aria-expanded", "true"));
    expect(document.querySelector(".webform-recent-detail")).not.toBeNull();
  });
});
