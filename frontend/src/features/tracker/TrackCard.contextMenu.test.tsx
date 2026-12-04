// SPDX-License-Identifier: Apache-2.0
/**
 * 进度行的右键菜单（#08）——单独成文件是因为 `TrackCard.test.tsx` 已贴 500 行预算。
 *
 * 与 ⋮ 三点菜单**同一份动作**（快速编辑 / 编辑 / 删除），另加一项「更改状态」
 * 子菜单（与状态胶囊同源）。三条边界必须一起验，只验"能弹出来"是不够的：
 *
 * 1. **作用域**：只有卡片可见内容会弹；行间空白、链接上的右键都不归我们；
 * 2. **命中当前记录**：菜单项是这一行的闭包，点下去带的必须是 `track.id === 1`；
 * 3. **防重**：提交中「更改状态」整组不可用（与胶囊同一条逻辑），点不出第二条事件。
 *
 * 2026-12-04（问题 5）：两处菜单都不再显示「来源」（手动添加 / 识别导入）。它是系统
 * 字段、不能点，占着菜单顶部只会被读成"菜单坏了"。删来源项时那条紧随其后的分隔线
 * 必须一起删——菜单以一条空线开头是最典型的残留形态，所以下面钉住了"两端不是线"。
 */
import { App as AntdApp } from "antd";
import { createEvent, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import { TRACK_STATUS_LABEL_KEYS } from "../../i18n/enum/tracker";
import type { Track, TrackStatus } from "../../types";
import TrackCard from "./TrackCard";

const COMPANY = "\u793a\u4f8b\u79d1\u6280";
const JOB_TITLE = "\u540e\u7aef\u5f00\u53d1";
const LINK_URL = "https://jobs.example.com/apply?utm_source=referral";

const BASE: Track = {
  id: 1,
  company: COMPANY,
  title: JOB_TITLE,
  status: "applied",
  stage_note: "",
  applied_at: "2026-09-18",
  status_date: "",
  next_action: "",
  next_action_date: "",
  note: "",
  evidence: "",
  job_id: null,
  resume_id: null,
  external_resume_id: null,
  channel: "unknown",
  resume_title: "",
  link: "",
  source: "manual",
  created_at: "2026-09-18T08:00:00",
  updated_at: "2026-09-18T08:00:00",
};

/** 夹具：一条有阶段说明、有下一步与日期的普通记录（右键菜单不挑内容）。 */
describe("TrackCard 的右键菜单（#08）", () => {
  const statusLabel = (value: TrackStatus) => t(TRACK_STATUS_LABEL_KEYS[value]);

  function renderMenuCard(patch: Partial<Track> = {}, statusPending = false) {
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    const onStatusChange = vi.fn();
    const view = render(
      <MemoryRouter initialEntries={["/tracker"]}>
        <AntdApp>
          {/* 用真实的 `.tracker-list` 包一层：行与行之间的空白就属于它，不在卡片里。 */}
          <div className="tracker-list">
            <TrackCard
              track={{ ...BASE, ...patch }}
              onEdit={onEdit}
              onDelete={onDelete}
              onStatusChange={onStatusChange}
              statusPending={statusPending}
              onQuickFields={vi.fn()}
            />
          </div>
        </AntdApp>
      </MemoryRouter>,
    );
    const card = view.container.querySelector<HTMLElement>(".track-card");
    if (!card) throw new Error("track-card 没有渲染，后面的断言都无从谈起");
    return { card, root: view.container, onEdit, onDelete, onStatusChange };
  }

  /** 右键一次并返回原生事件：`defaultPrevented` 是"谁接管了这一下"的唯一硬证据。 */
  function rightClick(target: Element) {
    const event = createEvent.contextMenu(target, { bubbles: true, cancelable: true });
    fireEvent(target, event);
    return event;
  }

  /** 子菜单标题的读屏名里带着箭头图标的 "right"，按文字前缀取它。 */
  const statusEntry = (menu: HTMLElement) =>
    within(menu).getByRole("menuitem", { name: new RegExp(t("trackerUi.card.action.status")) });

  /** 菜单里"项 / 分隔线"的排列，按 DOM 顺序（`querySelectorAll` 保证文档序）。 */
  function menuRows(menu: HTMLElement): (string | null)[] {
    return Array.from(menu.querySelectorAll('[role="menuitem"], [role="separator"]')).map((node) =>
      node.getAttribute("role"),
    );
  }

  /** 两端都不是分隔线：删掉来源项却留下它的 divider 时，这条断言立刻炸。 */
  function expectNoEdgeDivider(menu: HTMLElement) {
    const rows = menuRows(menu);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0]).not.toBe("separator");
    expect(rows[rows.length - 1]).not.toBe("separator");
  }

  it("右键卡片正文弹出菜单：只剩动作，来源项与它那条分隔线都不在了", async () => {
    const { card } = renderMenuCard({ stage_note: "一面已过" });
    rightClick(card);

    const menu = await screen.findByRole("menu");
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((node) => node.textContent),
    ).toEqual([
      // 2026-12-04（问题 5）：来源（手动添加 / 识别导入）已从菜单里移除。
      t("trackerUi.quick.action"),
      t("trackerUi.card.action.edit"),
      t("trackerUi.card.action.status"),
      t("trackerUi.card.action.delete"),
    ]);
    // 一条分隔线都没有（原来是 source 后面那条）；两端更不可能是线。
    expect(within(menu).queryAllByRole("separator")).toHaveLength(0);
    expectNoEdgeDivider(menu);
  });

  it("⋮ 三点菜单与右键同一份动作，同样不含来源项、不遗留空分隔线", async () => {
    renderMenuCard({ stage_note: "一面已过" });

    fireEvent.click(
      screen.getByRole("button", {
        name: t("trackerUi.card.aria.more", { name: COMPANY }),
      }),
    );

    const menu = await screen.findByRole("menu");
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((node) => node.textContent),
    ).toEqual([
      t("trackerUi.quick.action"),
      t("trackerUi.card.action.edit"),
      t("trackerUi.card.action.delete"),
    ]);
    expect(within(menu).queryAllByRole("separator")).toHaveLength(0);
    expectNoEdgeDivider(menu);
  });

  it("「编辑」「删除」打到当前记录：删除沿用父级的可撤销软删（不在卡片里再问一次）", async () => {
    const { card, onEdit, onDelete } = renderMenuCard();
    rightClick(card);

    const menu = await screen.findByRole("menu");
    fireEvent.click(within(menu).getByRole("menuitem", { name: t("trackerUi.card.action.edit") }));
    expect(onEdit).toHaveBeenCalledTimes(1);

    rightClick(card);
    const reopened = await screen.findByRole("menu");
    fireEvent.click(
      within(reopened).getByRole("menuitem", { name: t("trackerUi.card.action.delete") }),
    );
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it("「更改状态」是子菜单，点某一格把目标状态交出去（作用域与胶囊一致）", async () => {
    const { card, onStatusChange } = renderMenuCard({ status: "applied" });
    rightClick(card);

    const menu = await screen.findByRole("menu");
    // 子菜单走 antd 默认的 hover 展开：React 的 onMouseEnter 由 mouseover 合成，
    // 在 jsdom 里必须派发 mouseOver（原生 mouseenter 不冒泡，React 收不到）。
    fireEvent.mouseOver(statusEntry(menu));
    fireEvent.click(await screen.findByRole("menuitem", { name: statusLabel("interview") }));

    expect(onStatusChange).toHaveBeenCalledTimes(1);
    expect(onStatusChange).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }), "interview");
  });

  it("提交中「更改状态」不可用：点它不展开子菜单，也不会发出第二条状态事件", async () => {
    const { card, onStatusChange } = renderMenuCard({ status: "applied" }, true);
    rightClick(card);

    const menu = await screen.findByRole("menu");
    const entry = statusEntry(menu);
    expect(entry).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(entry);

    expect(screen.queryByRole("menuitem", { name: statusLabel("interview") })).toBeNull();
    expect(onStatusChange).not.toHaveBeenCalled();
  });

  it("Esc 关闭菜单：按键被我们接住，菜单进入关闭状态（键盘用户不必去点空白）", async () => {
    const { card } = renderMenuCard();
    rightClick(card);
    await screen.findByRole("menu");
    const popup = () => document.querySelector(".ant-dropdown");
    // 打开态：还在入场动画里，没有 "-leave"。
    expect(popup()?.className).not.toMatch(/ant-slide-\w+-leave/);

    const escape = createEvent.keyDown(document, { key: "Escape" });
    fireEvent(document, escape);

    // 关掉 = `open` 已置 false（rc-motion 随即进入 leave；jsdom 不会跑完动画，
    // 所以判据取"进入了 leave"，而不是等它真的从 DOM 里消失）。
    expect(escape.defaultPrevented).toBe(true);
    await waitFor(() => expect(popup()?.className).toMatch(/ant-slide-\w+-leave/));
  });

  it("键盘也能打开：菜单键 / Shift+F10（右键没有键盘等价物）", async () => {
    const { card } = renderMenuCard();

    fireEvent.keyDown(card, { key: "ContextMenu" });

    expect(await screen.findByRole("menu")).toBeInTheDocument();
  });

  it("链接上的右键归浏览器：不拦原生菜单，也不弹行菜单", () => {
    const { card } = renderMenuCard({ link: LINK_URL });
    const link = screen.getByRole("link", {
      name: t("trackerUi.card.aria.link", { name: COMPANY }),
    });

    // rc-trigger 打开行菜单的第一件事就是 `preventDefault()`：它没被调用 = 原生菜单照常弹。
    expect(rightClick(link).defaultPrevented).toBe(false);
    expect(screen.queryByRole("menu")).toBeNull();

    // 对照组：同一张卡的正文照旧接管，证明上面不是"菜单整体坏了"。
    expect(rightClick(card).defaultPrevented).toBe(true);
  });

  it("岗位名的右键归行菜单（#6：它已是组合键按钮，没有原生「在新标签页打开」可让位）", async () => {
    const { card } = renderMenuCard({ job_id: 7, job_link_id: 7 });
    const entry = screen.getByRole("button", { name: JOB_TITLE });

    expect(rightClick(entry).defaultPrevented).toBe(true);
    expect(await screen.findByRole("menu")).toBeInTheDocument();

    // 对照组：整行右键照旧接管，证明上面不是"菜单整体坏了"。
    expect(rightClick(card).defaultPrevented).toBe(true);
  });

  it("选中文字后右键归浏览器：行菜单不弹，原生菜单也不被拦", () => {
    const { card } = renderMenuCard({ stage_note: "一面已过" });
    // 用户在这行文字上划选复制过：这份选区就是"我要处理这段文字"的信号。
    const selection = vi
      .spyOn(window, "getSelection")
      .mockReturnValue({ isCollapsed: false, toString: () => "一面已过" } as unknown as Selection);
    try {
      expect(rightClick(card).defaultPrevented).toBe(false);
      expect(screen.queryByRole("menu")).toBeNull();
    } finally {
      selection.mockRestore();
    }
  });

  it("卡片之间的空白（`.tracker-list`）不弹菜单", () => {
    const { root } = renderMenuCard();

    // 行间空白属于列表容器，不在 `<article>` 里：这里右键应当什么也不发生。
    expect(rightClick(root).defaultPrevented).toBe(false);
    expect(screen.queryByRole("menu")).toBeNull();
  });
});
