// SPDX-License-Identifier: Apache-2.0
/**
 * #19：提醒行「完成 / 跳过 / 稍后」的悬停提示。
 *
 * 三条提示各自解释后果，且必须与后端语义一致：
 * - 稍后只改这一次时刻，不取消计划；
 * - 跳过只跳过这一次，重复提醒仍继续；
 * - 完成只完成这一次，重复提醒仍会再来。
 * 文案准确性守卫：断言关键措辞，后端语义若变，这里先红。
 */
import { App as AntApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { t } from "../../i18n";
import type { Reminder } from "../../types";
import ReminderListItem from "./ReminderListItem";
import ReminderSnoozeMenu from "./ReminderSnoozeMenu";

const ITEM = {
  id: 1,
  title: "参加某司二面",
  remind_at: "2026-09-21T10:00:00",
  kind: "interview",
  status: "active",
  track_id: null,
  job_id: null,
  resume_id: null,
  note: "",
  created_at: "2026-09-19T08:00:00",
  updated_at: "2026-09-19T08:00:00",
} as unknown as Reminder;

const noop = () => undefined;

function renderRow() {
  return render(
    <AntApp>
      <ReminderListItem
        item={ITEM}
        selecting={false}
        selected={false}
        onToggle={noop}
        onDetail={noop}
        onEdit={noop}
        onRemove={noop}
        onRestore={noop}
        onStatus={noop}
        onSnooze={noop}
        contextActions={() => []}
      />
    </AntApp>,
  );
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

/** 悬停按钮后等 Tooltip 出现（antd 的 mouseEnterDelay 是 0.4s）。 */
async function hoverAndRead(buttonName: RegExp, hint: string) {
  fireEvent.mouseEnter(screen.getByRole("button", { name: buttonName }));
  await waitFor(() => expect(screen.getByText(hint)).toBeInTheDocument(), { timeout: 3000 });
}

describe("提醒动作的后果提示（#19）", () => {
  it("悬停「完成」显示完成后的真实结果（重复提醒仍继续）", async () => {
    renderRow();
    const hint = t("reminderItem.hint.done");
    await hoverAndRead(/完成提醒/, hint);
    // 语义守卫：不能把「完成」写成"这件事彻底结束"。
    expect(hint).toContain("仍会");
  });

  it("悬停「跳过」说明不算完成、重复提醒继续", async () => {
    renderRow();
    const hint = t("reminderItem.hint.skip");
    await hoverAndRead(/跳过这一次提醒/, hint);
    expect(hint).toContain("继续下一次");
  });

  it("悬停「稍后」说明只改这一次时刻，不取消计划", async () => {
    renderRow();
    const hint = t("reminderItem.hint.snooze");
    await hoverAndRead(new RegExp(t("reminder.snooze.action")), hint);
    expect(hint).toContain("不会取消计划");
  });

  it("「稍后」菜单展开后提示自动让位，不再叠在菜单上（#19）", async () => {
    render(
      <AntApp>
        <ReminderSnoozeMenu
          disabled={false}
          tooltip={t("reminderItem.hint.snooze")}
          onSnooze={noop}
        />
      </AntApp>,
    );
    const trigger = screen.getByRole("button", { name: t("reminder.snooze.action") });
    fireEvent.mouseEnter(trigger);
    await waitFor(
      () => expect(screen.getByText(t("reminderItem.hint.snooze"))).toBeInTheDocument(),
      {
        timeout: 3000,
      },
    );

    fireEvent.click(trigger);
    // 菜单打开后 Tooltip 进入 leave 态（antd 会给浮层加 hidden class）。
    // jsdom 不触发 transitionend，所以这里断言 class 而不是等 DOM 卸载。
    await waitFor(
      () => {
        const tip = document.querySelector(".ant-tooltip");
        expect(tip?.className ?? "").toContain("ant-tooltip-hidden");
      },
      { timeout: 3000 },
    );
  });
});
