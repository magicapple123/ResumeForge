// SPDX-License-Identifier: Apache-2.0
/**
 * 近期提醒卡：列表 / 月历视图切换 + 提醒列表（点击任一条打开提醒弹窗）。
 * （自 HomePage 拆出：reminderView state、changeReminderView、loadReminderView、
 * REMINDER_VIEW_KEY、URGENCY_DOT_COLORS 随唯一消费者下沉；CalendarView import 随迁。）
 */
import { CalendarOutlined } from "@ant-design/icons";
import { Card, Listy, Segmented, Space } from "antd";
import { ListyItem } from "../../components/common/ListyItem";
import EmptyState from "../../components/common/EmptyState";
import { Link } from "react-router-dom";
import { useState, type ReactNode } from "react";
import type { ReminderUpcoming } from "../../types";
import { formatDateTime } from "../../utils/format";
import { reminderDueLabel } from "../../utils/reminderDueLabel";
import CalendarView from "../../features/tracker/CalendarView";
import { t } from "../../i18n";
import type { MessageKey } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";

const REMINDER_VIEW_KEY = "rf.home.reminderView";

/** 紧急度着色点的实际色值（与 REMINDER_URGENCY_COLORS 的 antd 色名对应）。 */
// 用 token 而不是色值（R18）：深色下 #1677ff 的蓝点与深底几乎同亮度，点会"消失"。
const URGENCY_DOT_COLORS: Record<string, string> = {
  overdue: "var(--rf-danger)",
  soon: "var(--rf-accent-amber)",
  upcoming: "var(--rf-info)",
  later: "var(--rf-border-strong)",
};

/** 紧急度的文字名（RF-12：颜色不能是唯一状态信号——点旁必须带可读的紧急度）。 */
const URGENCY_LABELS: Record<string, MessageKey> = {
  overdue: "homePage.reminders.urgency.overdue",
  soon: "homePage.reminders.urgency.soon",
  upcoming: "homePage.reminders.urgency.upcoming",
  later: "homePage.reminders.urgency.later",
};

/** 紧急度的显示名；后端给了未知取值时回落到「未知」。 */
function urgencyLabel(urgency: string): string {
  return t(URGENCY_LABELS[urgency] ?? "homePage.reminders.urgency.unknown");
}

/**
 * 行尾日期文案（#03）：逾期 = 「已逾期 N 分钟/小时/天 · MM-DD HH:mm」；
 * 今天/明天只说倒计时；其余只说时刻。整段拼成**单个文本节点**——拆成多个嵌套 span
 * 会让按文本查询的用例命中多重匹配。
 */
function reminderWhenText(item: ReminderUpcoming): string {
  const due = reminderDueLabel(item.days_until, item.due_label, item.overdue_minutes);
  const time = formatDateTime(item.remind_at);
  if (item.urgency === "overdue") return `${due} · ${time}`;
  if (item.urgency === "soon") return due;
  return time;
}

/** 行尾胶囊的样式档：逾期走错误色，24 小时内走警示色，其余中性。 */
function reminderWhenClass(urgency: string): string {
  if (urgency === "overdue") return "rf-home-reminder-when is-overdue";
  if (urgency === "soon") return "rf-home-reminder-when is-soon";
  return "rf-home-reminder-when";
}

/** 从 localStorage 读取近期提醒视图偏好；缺省为列表。 */
function loadReminderView(): "list" | "calendar" {
  try {
    return localStorage.getItem(REMINDER_VIEW_KEY) === "calendar" ? "calendar" : "list";
  } catch {
    return "list";
  }
}

export function RemindersCard({
  reminders,
  remindersLoading,
  onOpenPopup,
  renderCalendar,
}: {
  reminders: ReminderUpcoming[] | undefined;
  remindersLoading: boolean;
  onOpenPopup: () => void;
  /** Browser preview injects its local-data month calendar; desktop defaults to the API-backed one. */
  renderCalendar?: () => ReactNode;
}) {
  // 本组件用模块级 t()，必须订阅语言变化。
  useLocale();
  // 近期提醒卡片视图：列表 / 月历，缺省列表。
  const [reminderView, setReminderView] = useState<"list" | "calendar">(() => loadReminderView());

  const changeReminderView = (value: "list" | "calendar") => {
    setReminderView(value);
    localStorage.setItem(REMINDER_VIEW_KEY, value);
  };

  return (
    <Card
      style={{ marginTop: 16 }}
      title={
        <Space size={8}>
          <CalendarOutlined />
          <span>{t("homePage.reminders.title")}</span>
        </Space>
      }
      extra={
        <Space size={8}>
          <Segmented
            aria-label={t("homePage.reminders.viewSwitchAria")}
            size="small"
            value={reminderView}
            options={[
              { label: t("homePage.reminders.view.list"), value: "list" },
              { label: t("homePage.reminders.view.calendar"), value: "calendar" },
            ]}
            onChange={(value) => changeReminderView(value as "list" | "calendar")}
          />
          {/* Q-24：带上 `?reminders=1`，落到求职进度页时直接打开全部提醒面板；
              裸 /tracker 只会停在投递进度列表，用户以为跳错了页。 */}
          <Link to="/tracker?reminders=1">{t("homePage.action.viewAll")}</Link>
        </Space>
      }
      loading={remindersLoading}
    >
      {reminderView === "calendar" ? (
        renderCalendar ? (
          renderCalendar()
        ) : (
          <CalendarView compact />
        )
      ) : (reminders ?? []).length === 0 ? (
        <EmptyState inline description={t("homePage.reminders.empty")} />
      ) : (
        <Listy
          items={reminders ?? []}
          rowKey={(item) => item.id}
          itemRender={(item) => (
            <ListyItem
              style={{ cursor: "pointer" }}
              onClick={onOpenPopup}
              ariaLabel={t("homePage.reminders.openAria", { title: item.title })}
            >
              <span className="rf-home-reminder-row">
                <span
                  role="img"
                  aria-label={t("homePage.reminders.urgencyAria", {
                    level: urgencyLabel(item.urgency),
                  })}
                  className="reminder-urgency-dot"
                  style={{
                    display: "inline-block",
                    width: 8,
                    height: 8,
                    borderRadius: "50%",
                    background: URGENCY_DOT_COLORS[item.urgency] ?? "var(--rf-border-strong)",
                    flex: "none",
                  }}
                />
                <span className="rf-home-reminder-title">{item.title}</span>
                <span className={reminderWhenClass(item.urgency)}>{reminderWhenText(item)}</span>
              </span>
            </ListyItem>
          )}
        />
      )}
    </Card>
  );
}
