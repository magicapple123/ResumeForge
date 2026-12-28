// SPDX-License-Identifier: Apache-2.0
/**
 * 真实月历（E11）：按 `remind_at` 把提醒归集到月格里，色块/状态区分。
 *
 * 自绘 grid，不引入第三方日历库（前端依赖受控）。数据源 v1 仅提醒（active/archived
 * 计划），聚合 next_action 留 P1。待办蓝色、逾期红色、已结束灰色。
 *
 * 展示部分拆在 `CalendarMonth`，浏览器预览可以直接复用同一套月历而不触发 API。
 */
import type { Dayjs } from "dayjs";
import { useMemo } from "react";
import { listReminders } from "../../api/reminders";
import { useApi } from "../../hooks/useApi";
import type { Reminder } from "../../types";
import CalendarMonth from "./CalendarMonth";

interface Props {
  /** 覆盖自拉的数据（测试用）；缺省时组件自己拉 `listReminders`。 */
  reminders?: Reminder[];
  loading?: boolean;
  /** 紧凑模式：用于首页「近期提醒」卡，只画色点不铺标题。 */
  compact?: boolean;
  /** 接管「点了某一天」这个动作；不传时组件自己弹当天明细。 */
  onSelectDate?: (date: Dayjs) => void;
}

export default function CalendarView({
  reminders,
  loading: loadingProp,
  compact = false,
  onSelectDate,
}: Props) {
  const { data: fetched, loading: loadingFetched } = useApi(
    () => listReminders({ limit: 500 }),
    [],
  );
  const items = useMemo(() => reminders ?? fetched ?? [], [reminders, fetched]);
  const loading = loadingProp ?? loadingFetched;
  return (
    <CalendarMonth
      reminders={items}
      loading={loading}
      compact={compact}
      onSelectDate={onSelectDate}
    />
  );
}
