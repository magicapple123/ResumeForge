// SPDX-License-Identifier: Apache-2.0
/**
 * 真实月历（E11）：按 ``remind_at`` 把提醒归集到月格里，色块/状态区分。
 *
 * 自绘 grid，不引入第三方日历库（前端依赖受控）。数据源 v1 仅提醒（active/archived
 * 计划），聚合 next_action 留 P1。待办蓝色、逾期红色、已结束灰色。
 *
 * 组件默认自拉 ``listReminders``；传入 ``reminders`` 时用它覆盖（测试 / 父组件已取数时）。
 */
import { LeftOutlined, RightOutlined } from "@ant-design/icons";
import { Button, Listy, Modal, Space, Tag, Tooltip, Typography } from "antd";
import EmptyState from "../../components/common/EmptyState";
import LoadingBlock from "../../components/common/LoadingBlock";
import { ListyItem, ListyMeta } from "../../components/common/ListyItem";
import { LISTY_ITEM_PADDING_SMALL } from "../../components/common/listyPadding";
import dayjs from "dayjs";
import type { Dayjs } from "dayjs";
import { useMemo, useState } from "react";
import { listReminders } from "../../api/reminders";
import { useApi } from "../../hooks/useApi";
import { t, type MessageKey } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import type { Reminder, ReminderKind, ReminderStatus } from "../../types";
import { formatDateTime } from "../../utils/format";

interface Props {
  /** 覆盖自拉的数据（测试用）；缺省时组件自己拉 ``listReminders``。 */
  reminders?: Reminder[];
  loading?: boolean;
  /** 紧凑模式：用于首页「近期提醒」卡，只画色点不铺标题。 */
  compact?: boolean;
  /**
   * 接管「点了某一天」这个动作；**不传时组件自己弹当天明细**。
   *
   * 首页、求职进度、提醒面板三处都用这个组件，明细内建在这里才能保证三处行为一致
   * ——否则「首页点日期没反应、进度页能点」这种不一致迟早会出现。
   */
  onSelectDate?: (date: Dayjs) => void;
}

/** 星期表头：周一开始（国内习惯）。显示名在语言包，渲染处 t()。 */
const WEEKDAY_LABEL_KEYS: readonly MessageKey[] = [
  "trackerUi.calendar.weekday.mon",
  "trackerUi.calendar.weekday.tue",
  "trackerUi.calendar.weekday.wed",
  "trackerUi.calendar.weekday.thu",
  "trackerUi.calendar.weekday.fri",
  "trackerUi.calendar.weekday.sat",
  "trackerUi.calendar.weekday.sun",
];

/** 提醒类型 / 状态的显示名：键是协议值（与后端逐字对应），值指向语言包 key。 */
const KIND_LABEL_KEYS: Record<ReminderKind, MessageKey> = {
  interview: "trackerUi.reminderKind.interview",
  assessment_deadline: "trackerUi.reminderKind.assessmentDeadline",
  hr_reply: "trackerUi.reminderKind.hrReply",
  other: "trackerUi.reminderKind.other",
};

/** CR-28：`status` 只剩 active/archived（"这一次"是否处理过由后端 occurrence 决定）。 */
const STATUS_LABEL_KEYS: Record<ReminderStatus, MessageKey> = {
  active: "reminder.status.active",
  archived: "reminder.status.archived",
};

/** 未知取值原样显示（与旧的 `?? item.kind` 同义）。 */
function kindLabel(kind: string): string {
  const key = KIND_LABEL_KEYS[kind as ReminderKind];
  return key ? t(key) : kind;
}

function statusLabel(status: string): string {
  const key = STATUS_LABEL_KEYS[status as ReminderStatus];
  return key ? t(key) : status;
}

/** 提醒在月历上的颜色：状态优先，逾期再单独标红。 */
function reminderColor(reminder: Reminder, now: Dayjs): string {
  if (reminder.status === "archived") return "default";
  const remindAt = dayjs(reminder.remind_at);
  if (remindAt.isValid() && remindAt.isBefore(now, "day")) return "red";
  return "blue";
}

/** 把某一天的提醒按「待办 → 已结束」排序，紧凑模式只关心有没有。 */
function sortForDay(items: Reminder[]): Reminder[] {
  const rank = (status: string): number => (status === "active" ? 0 : 1);
  return [...items].sort((a, b) => rank(a.status) - rank(b.status));
}

export default function CalendarView({
  reminders,
  loading: loadingProp,
  compact = false,
  onSelectDate,
}: Props) {
  // 本组件用模块级 t()：必须订阅语言变化，否则切语言后月历停在旧文案。
  useLocale();
  const [month, setMonth] = useState<Dayjs>(() => dayjs().startOf("month"));
  // 被点开的那一天（内建明细用）。`null` 表示没打开。
  const [detailDate, setDetailDate] = useState<Dayjs | null>(null);
  const { data: fetched, loading: loadingFetched } = useApi(
    () => listReminders({ limit: 500 }),
    [],
  );

  const items = useMemo(() => reminders ?? fetched ?? [], [reminders, fetched]);
  const loading = loadingProp ?? loadingFetched;
  const now = dayjs();

  // 按 remind_at 归集到「YYYY-MM-DD」。同一天可能有多条。
  const byDay = useMemo(() => {
    const map = new Map<string, Reminder[]>();
    for (const reminder of items) {
      const key = dayjs(reminder.remind_at).format("YYYY-MM-DD");
      const bucket = map.get(key) ?? [];
      bucket.push(reminder);
      map.set(key, bucket);
    }
    return map;
  }, [items]);

  /**
   * 「这个月有没有提醒」只看**正在看的月份**（#12）：跨月补齐格里属于别的月份的记录
   * 仍然照自己的日期显示，但不该让本月看起来"有安排"。
   */
  const monthIsEmpty = useMemo(() => {
    const inMonth = items.filter((reminder) => {
      const date = dayjs(reminder.remind_at);
      return date.isValid() && date.isSame(month, "month");
    });
    return inMonth.length === 0;
  }, [items, month]);

  // 月历网格：从当月 1 号往前补到周一，一直铺到覆盖整月的最后一天所在的周。
  const cells = useMemo(() => {
    const first = month.startOf("month");
    const daysInMonth = month.daysInMonth();
    // dayjs 的 day()：0=周日 … 6=周六；换算成「周一起始」的偏移。
    const offset = (first.day() + 6) % 7;
    const gridStart = first.subtract(offset, "day");
    const total = offset + daysInMonth;
    const weeks = Math.ceil(total / 7);
    return Array.from({ length: weeks * 7 }, (_, index) => gridStart.add(index, "day"));
  }, [month]);

  const isToday = (date: Dayjs): boolean => date.isSame(now, "day");
  const isCurrentMonth = (date: Dayjs): boolean => date.isSame(month, "month");

  const openDay = (date: Dayjs) => {
    if (onSelectDate) {
      onSelectDate(date);
      return;
    }
    setDetailDate(date);
  };

  const detailItems = detailDate
    ? sortForDay(byDay.get(detailDate.format("YYYY-MM-DD")) ?? [])
    : [];

  return (
    <div className="calendar-view">
      <div className="calendar-view-head">
        {/* 工具栏里现在多了「本月暂无提醒」（#12），窄容器（首页卡、380px）必须能换行，
            否则这行会被撑出横向滚动。 */}
        <Space wrap size={[8, 4]}>
          <Button
            size="small"
            icon={<LeftOutlined />}
            aria-label={t("trackerUi.calendar.prevMonth")}
            onClick={() => setMonth((current) => current.subtract(1, "month"))}
          />
          <Typography.Text strong>
            {month.format(t("trackerUi.calendar.monthTitle"))}
          </Typography.Text>
          <Button
            size="small"
            icon={<RightOutlined />}
            aria-label={t("trackerUi.calendar.nextMonth")}
            onClick={() => setMonth((current) => current.add(1, "month"))}
          />
          <Button size="small" onClick={() => setMonth(dayjs().startOf("month"))}>
            {t("trackerUi.calendar.thisMonth")}
          </Button>
          {/* #12：空提示收进工具栏（原来在网格下画一整块插图空态，把月历挤下去）。
              只在本月为空、且已加载完成时出现；低强调，不与「回到本月」抢注意力。 */}
          {!loading && monthIsEmpty ? (
            <Typography.Text type="secondary" className="calendar-view-month-empty">
              {t("trackerUi.calendar.monthEmpty")}
            </Typography.Text>
          ) : null}
        </Space>
        {!compact && (
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {t("trackerUi.calendar.hint")}
          </Typography.Text>
        )}
      </div>

      {loading ? (
        <LoadingBlock />
      ) : (
        <div className="calendar-view-grid" role="grid">
          {WEEKDAY_LABEL_KEYS.map((labelKey) => (
            <div key={labelKey} className="calendar-view-weekday" role="columnheader">
              {t(labelKey)}
            </div>
          ))}
          {cells.map((date) => {
            const key = date.format("YYYY-MM-DD");
            const dayItems = sortForDay(byDay.get(key) ?? []);
            const dimmed = !isCurrentMonth(date);
            return (
              <button
                type="button"
                key={key}
                className={`calendar-view-cell${isToday(date) ? " is-today" : ""}${
                  dimmed ? " is-dimmed" : ""
                }`}
                onClick={() => openDay(date)}
                aria-label={
                  dayItems.length
                    ? t("trackerUi.calendar.dayAria", { date: key, count: dayItems.length })
                    : t("trackerUi.calendar.dayAriaEmpty", { date: key })
                }
              >
                <span className="calendar-view-day">{date.date()}</span>
                {compact
                  ? dayItems.length > 0 && (
                      <span className="calendar-view-dots">
                        {dayItems.slice(0, 3).map((item) => (
                          <Tooltip key={item.id} title={item.title}>
                            <Tag
                              color={reminderColor(item, now)}
                              className="calendar-view-dot"
                              aria-hidden
                            >
                              {""}
                            </Tag>
                          </Tooltip>
                        ))}
                      </span>
                    )
                  : dayItems.length > 0 && (
                      <span className="calendar-view-items">
                        {dayItems.slice(0, 2).map((item) => (
                          <Tooltip
                            key={item.id}
                            title={`${formatDateTime(item.remind_at)} · ${kindLabel(item.kind)}`}
                          >
                            <span
                              className="calendar-view-item"
                              style={{ borderLeftColor: reminderColor(item, now) }}
                            >
                              {item.title}
                            </span>
                          </Tooltip>
                        ))}
                        {dayItems.length > 2 && (
                          <span className="calendar-view-more">+{dayItems.length - 2}</span>
                        )}
                      </span>
                    )}
              </button>
            );
          })}
        </div>
      )}

      <Modal
        open={detailDate !== null}
        title={
          detailDate
            ? detailItems.length > 0
              ? t("trackerUi.calendar.detailTitle", {
                  date: detailDate.format(t("trackerUi.calendar.dayTitle")),
                  count: detailItems.length,
                })
              : detailDate.format(t("trackerUi.calendar.dayTitle"))
            : ""
        }
        onCancel={() => setDetailDate(null)}
        footer={null}
        width={520}
        styles={{
          body: { maxHeight: "var(--rf-modal-body-max-h)", overflowY: "auto", overflowX: "hidden" },
        }}
      >
        {detailItems.length === 0 ? (
          <EmptyState inline description={t("trackerUi.calendar.dayEmpty")} />
        ) : (
          <Listy
            items={detailItems}
            rowKey={(item) => item.id}
            styles={{ item: { ...LISTY_ITEM_PADDING_SMALL } }}
            itemRender={(item) => (
              <ListyItem>
                <ListyMeta
                  title={
                    <Space size={6} wrap>
                      <span>{item.title}</span>
                      <Tag>{kindLabel(item.kind)}</Tag>
                      <Tag color={reminderColor(item, now)}>{statusLabel(item.status)}</Tag>
                    </Space>
                  }
                  description={
                    <Space orientation="vertical" size={2} style={{ width: "100%" }}>
                      <Typography.Text type="secondary">
                        {formatDateTime(item.remind_at)}
                      </Typography.Text>
                      {item.note && <Typography.Text type="secondary">{item.note}</Typography.Text>}
                    </Space>
                  }
                />
              </ListyItem>
            )}
          />
        )}
      </Modal>
    </div>
  );
}
