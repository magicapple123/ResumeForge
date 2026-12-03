// SPDX-License-Identifier: Apache-2.0
/** 真实月历（E11）：按 remind_at 归集、周一起始的表头、月切换与紧凑色点。 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import dayjs from "dayjs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Reminder } from "../../types";
import { t } from "../../i18n";
import CalendarView from "./CalendarView";

const apiMocks = vi.hoisted(() => ({
  listReminders: vi.fn(),
}));

vi.mock("../../api/reminders", () => apiMocks);

/** 一条落在「当月第 3 天」的提醒：无论测试在几月跑，都保证在月格里可见。 */
function reminderInCurrentMonth(title: string): Reminder {
  return {
    id: 1,
    title,
    remind_at: dayjs().startOf("month").add(2, "day").hour(10).format("YYYY-MM-DDTHH:mm:ss"),
    kind: "interview",
    status: "active",
    track_id: null,
    job_id: null,
    resume_id: null,
    note: "",
    created_at: "2026-09-01T08:00:00",
    updated_at: "2026-09-01T08:00:00",
  };
}

function renderView(reminders: Reminder[] = [], compact = false) {
  return render(
    <AntdApp>
      <CalendarView reminders={reminders} compact={compact} />
    </AntdApp>,
  );
}

beforeEach(() => {
  apiMocks.listReminders.mockReset().mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("CalendarView", () => {
  it("渲染周一起始的表头与当月标题", async () => {
    renderView();

    // 组件先自拉 listReminders，加载完才画网格——先等列头出现。
    const headers = await screen.findAllByRole("columnheader");
    expect(headers.map((node) => node.textContent)).toEqual([
      "一",
      "二",
      "三",
      "四",
      "五",
      "六",
      "日",
    ]);

    // 标题是「YYYY 年 M 月」，跟随真实时钟，不在测试里写死。
    expect(screen.getByText(dayjs().format("YYYY 年 M 月"))).toBeInTheDocument();
  });

  it("把提醒按 remind_at 归集到月格并显示标题", async () => {
    renderView([reminderInCurrentMonth("参加某司二面")]);

    expect(await screen.findByText("参加某司二面")).toBeInTheDocument();
  });

  it("点「下个月」切换到下个月的标题", async () => {
    renderView();
    await screen.findAllByRole("columnheader");

    fireEvent.click(screen.getByRole("button", { name: "下个月" }));

    expect(screen.getByText(dayjs().add(1, "month").format("YYYY 年 M 月"))).toBeInTheDocument();
  });

  it("紧凑模式只画色点、不铺提醒标题", async () => {
    renderView([reminderInCurrentMonth("参加某司二面")], true);

    // 紧凑模式用于首页「近期提醒」卡：只给「这天有提醒」的信号，标题不进网格。
    await screen.findAllByRole("columnheader");
    expect(screen.queryByText("参加某司二面")).not.toBeInTheDocument();
  });
});

describe("CalendarView 点日期看当天安排", () => {
  /** 提醒固定落在当月第 3 天，取它的格子做精确点击。 */
  const dayKey = dayjs().startOf("month").add(2, "day").format("YYYY-MM-DD");

  it("点有提醒的日期格，弹出当天明细（含类型与状态）", async () => {
    renderView([reminderInCurrentMonth("参加某司二面")]);
    await screen.findAllByRole("columnheader");

    fireEvent.click(screen.getByLabelText(`${dayKey}，1 条提醒，查看当天安排`));

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("1 条提醒");
    expect(dialog).toHaveTextContent("参加某司二面");
    // 类型与状态要看得到，否则"具体事务"等于没说。
    expect(dialog).toHaveTextContent("面试");
    expect(dialog).toHaveTextContent("待办");
  });

  it("点没有安排的日期格，明确说明这一天没有安排", async () => {
    renderView([reminderInCurrentMonth("参加某司二面")]);
    await screen.findAllByRole("columnheader");

    // 取一个月里没有提醒的格子：当月第 1 天（提醒固定落在第 3 天）。
    const empty = dayjs().startOf("month");
    fireEvent.click(screen.getByLabelText(`${empty.format("YYYY-MM-DD")}，查看当天安排`));

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("这一天没有安排");
  });

  it("传入 onSelectDate 时由父组件接管，不弹内建明细", async () => {
    const onSelectDate = vi.fn();
    render(
      <AntdApp>
        <CalendarView
          reminders={[reminderInCurrentMonth("参加某司二面")]}
          onSelectDate={onSelectDate}
        />
      </AntdApp>,
    );
    await screen.findAllByRole("columnheader");

    fireEvent.click(screen.getByLabelText(`${dayKey}，1 条提醒，查看当天安排`));

    expect(onSelectDate).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

/**
 * #12：网格下的插图空态收进工具栏——「回到本月」旁一行低强调的「本月暂无提醒」。
 *
 * 判空口径只数**正在看的月份**：跨月补齐格里属于邻月的记录仍在它自己的日期上显示，
 * 但不该让本月看起来"有安排"。断言文案一律取 `t()`，不写中文字面量（CJK 棘轮）。
 */
describe("CalendarView 本月无提醒的提示（#12）", () => {
  const MONTH_EMPTY = "trackerUi.calendar.monthEmpty" as const;

  /** 找第一个「1 号不是周一」的月份：它的网格前面一定有上月补齐格。 */
  function monthOffsetWithLeadingPadding(): number {
    const start = dayjs().startOf("month");
    for (let offset = 0; offset < 12; offset += 1) {
      if (start.add(offset, "month").day() !== 1) return offset;
    }
    throw new Error("连续十二个月都从周一开始，构造不出跨月补齐格");
  }

  it("加载完成后才显示；本月有提醒时不显示", async () => {
    const withReminder = reminderInCurrentMonth("参加某司二面");
    const view = renderView([withReminder]);

    // 首帧还在拉数据：状态不能先跳出来再消失。
    expect(screen.queryByText(t(MONTH_EMPTY))).not.toBeInTheDocument();

    await screen.findAllByRole("columnheader");
    // 本月确实有记录 —— 不该出现"本月暂无提醒"。（按 aria-label 取格子，不写中文字面量。）
    expect(
      screen.getByLabelText(
        t("trackerUi.calendar.dayAria", {
          date: dayjs(withReminder.remind_at).format("YYYY-MM-DD"),
          count: 1,
        }),
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(t(MONTH_EMPTY))).not.toBeInTheDocument();

    // 换一份空数据（父组件重新取数后没有提醒）：提示随后出现。
    view.rerender(
      <AntdApp>
        <CalendarView reminders={[]} />
      </AntdApp>,
    );
    expect(await screen.findByText(t(MONTH_EMPTY))).toBeInTheDocument();
    // 提示进了工具栏，网格照常铺开（原来那一整块插图空态把月历挤下去的写法已删）。
    expect(screen.getAllByRole("columnheader")).toHaveLength(7);
    expect(document.querySelector(".ant-empty-image")).toBeNull();
  });

  it("相邻月有记录、本月没有：仍然提示本月暂无提醒", async () => {
    // 当前月放一条，切到下个月（本月为空、上一个邻月有记录）。
    renderView([reminderInCurrentMonth("参加某司二面")]);
    await screen.findAllByRole("columnheader");
    expect(screen.queryByText(t(MONTH_EMPTY))).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: t("trackerUi.calendar.nextMonth") }));
    // 邻月的记录不能让"本月"看起来有安排。
    expect(await screen.findByText(t(MONTH_EMPTY))).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: t("trackerUi.calendar.prevMonth") }));
    expect(screen.queryByText(t(MONTH_EMPTY))).not.toBeInTheDocument();
  });

  it("只有跨月补齐格里有记录时，格子照常显示而本月仍算空", async () => {
    const offset = monthOffsetWithLeadingPadding();
    const viewed = dayjs().startOf("month").add(offset, "month");
    // 网格第一格：本月 1 号往前补到周一，属于上个月。
    const paddingDate = viewed.subtract((viewed.day() + 6) % 7, "day");
    const paddingReminder: Reminder = {
      ...reminderInCurrentMonth("上月最后一周的安排"),
      id: 99,
      remind_at: paddingDate.hour(9).format("YYYY-MM-DDTHH:mm:ss"),
    };

    renderView([paddingReminder]);
    await screen.findAllByRole("columnheader");

    // 走到这个月（1 号不是周一，所以左边一定有补齐格）。
    for (let step = 0; step < offset; step += 1) {
      fireEvent.click(screen.getByRole("button", { name: t("trackerUi.calendar.nextMonth") }));
    }

    // 补齐格按它**自己的日期**显示记录（不是把它算成本月的）。
    expect(
      screen.getByLabelText(
        t("trackerUi.calendar.dayAria", { date: paddingDate.format("YYYY-MM-DD"), count: 1 }),
      ),
    ).toBeInTheDocument();
    // 但本月没有任何记录：提示仍然出现。
    expect(screen.getByText(t(MONTH_EMPTY))).toBeInTheDocument();

    // 点这一格仍然看得到当天安排（格子交互没被空提示影响）。
    fireEvent.click(
      screen.getByLabelText(
        t("trackerUi.calendar.dayAria", { date: paddingDate.format("YYYY-MM-DD"), count: 1 }),
      ),
    );
    expect(await screen.findByRole("dialog")).toHaveTextContent("上月最后一周的安排");
  });
});
