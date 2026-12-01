// SPDX-License-Identifier: Apache-2.0
/** Shared reminder menu. Calendar shortcuts save the same local time their labels describe. */
import { ClockCircleOutlined, EllipsisOutlined } from "@ant-design/icons";
import { Button, DatePicker, Dropdown, Modal, Space, Tooltip } from "antd";
import type { MenuProps } from "antd";
import dayjs, { type Dayjs } from "dayjs";
import { useEffect, useState } from "react";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import type { ReminderSnoozePayload } from "../../types";

/**
 * 追加到同一份菜单尾部的动作项（T25 / R24）。
 *
 * 首页启动弹窗的行内只留「完成」+ `⋯`：稍后与忽略必须在**同一个**菜单里，否则 460px
 * 的卡片上又会长出第二个下拉。这条口子让调用方把「忽略」递进来，而不是在 `⋯` 里
 * 再抄一遍预设——预设只有本组件一份。
 */
export interface ReminderSnoozeExtraItem {
  /** Menu item key, distinct from the shortcut keys and "custom". */
  key: string;
  label: string;
  onSelect: () => void;
}

interface Props {
  /** 执行推迟；返回 promise 以便自定义弹层在成功后关闭。失败由宿主提示。 */
  onSnooze: (payload: ReminderSnoozePayload) => Promise<unknown> | void;
  /** 请求中禁用（同一行连点会发两次）。 */
  disabled?: boolean;
  /** 行内用 small，弹窗/卡片里可用默认尺寸。 */
  size?: "small" | "middle";
  /** 触发按钮只显示「⋯」图标（弹窗行内只留「完成」+ ⋯ 时用）。 */
  iconTrigger?: boolean;
  /** `iconTrigger` 时触发按钮的无障碍名；缺省退回「稍后」。 */
  triggerAriaLabel?: string;
  /** 追加到同一份菜单尾部的动作项（如「忽略」）；空数组等于不追加。 */
  extraItems?: ReminderSnoozeExtraItem[];
  /** 悬停提示：解释「推迟这一次」的后果（#19）；菜单展开时自动让位，避免两层浮层相叠。 */
  tooltip?: string;
  /** 提示方位：列表行在弹窗中部，朝下展示才不会盖住工具栏。 */
  tooltipPlacement?: "top" | "bottom";
}

/** 自定义时刻的默认值：1 小时后（与预设"1 小时后"同一落点，用户只需微调）。 */
function defaultCustomAt(): Dayjs {
  return dayjs().add(1, "hour").startOf("minute");
}

const MINUTE_MS = 60_000;

function nextDailyTime(now: number, hour: number) {
  const target = new Date(now);
  const tomorrow = target.getHours() >= hour;
  if (tomorrow) target.setDate(target.getDate() + 1);
  target.setHours(hour, 0, 0, 0);
  return { target, tomorrow };
}

function delayedTime(minutes: number) {
  return new Date(Date.now() + minutes * MINUTE_MS).toISOString();
}

export default function ReminderSnoozeMenu({
  onSnooze,
  disabled,
  size = "small",
  iconTrigger = false,
  triggerAriaLabel,
  extraItems = [],
  tooltip,
  tooltipPlacement = "top",
}: Props) {
  useLocale();
  const [customOpen, setCustomOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuTime, setMenuTime] = useState(() => Date.now());
  const [customAt, setCustomAt] = useState<Dayjs | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!menuOpen) return;
    let timer: number;
    const refreshClock = () => {
      const now = Date.now();
      setMenuTime(now);
      window.clearTimeout(timer);
      timer = window.setTimeout(refreshClock, MINUTE_MS - (now % MINUTE_MS));
    };
    timer = window.setTimeout(refreshClock, MINUTE_MS - (Date.now() % MINUTE_MS));
    window.addEventListener("focus", refreshClock);
    document.addEventListener("visibilitychange", refreshClock);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", refreshClock);
      document.removeEventListener("visibilitychange", refreshClock);
    };
  }, [menuOpen]);

  const run = async (payload: ReminderSnoozePayload) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await onSnooze(payload);
    } finally {
      setSubmitting(false);
    }
  };

  const morning = nextDailyTime(menuTime, 9);
  const evening = nextDailyTime(menuTime, 20);
  const shortcuts = [
    {
      key: "fifteen_minutes",
      label: t("reminder.snooze.fifteenMinutes"),
      until: () => delayedTime(15),
    },
    { key: "one_hour", label: t("reminder.snooze.oneHour"), until: () => delayedTime(60) },
    {
      key: "morning",
      label: t(
        morning.tomorrow ? "reminder.snooze.tomorrowMorning" : "reminder.snooze.thisMorning",
      ),
      until: () => morning.target.toISOString(),
    },
    {
      key: "evening",
      label: t(evening.tomorrow ? "reminder.snooze.tomorrowEvening" : "reminder.snooze.tonight"),
      until: () => evening.target.toISOString(),
    },
  ];

  const items: MenuProps["items"] = [
    ...shortcuts.map(({ key, label }) => ({ key, label })),
    { type: "divider" as const },
    { key: "custom", label: t("reminder.snooze.custom") },
    // 追加动作与预设之间也有一条分隔线：一面是"推迟到什么时候"，一面是"不推迟了"。
    ...(extraItems.length > 0
      ? [
          { type: "divider" as const },
          ...extraItems.map((item) => ({ key: item.key, label: item.label })),
        ]
      : []),
  ];

  const onClick: MenuProps["onClick"] = ({ key }) => {
    setMenuOpen(false);
    // 追加动作先行：它们不属于预设，直接交给宿主执行。
    const extra = extraItems.find((item) => item.key === key);
    if (extra) {
      extra.onSelect();
      return;
    }
    if (key === "custom") {
      setCustomAt(defaultCustomAt());
      setCustomOpen(true);
      return;
    }
    const shortcut = shortcuts.find((item) => item.key === key);
    if (shortcut) void run({ until: shortcut.until() });
  };

  const confirmCustom = async () => {
    if (!customAt) return;
    setSubmitting(true);
    try {
      // `toISOString()` 给的是带 Z 的绝对时刻，后端与其它写入口径一致。
      await onSnooze({ until: customAt.toDate().toISOString() });
      setCustomOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Dropdown
        menu={{ items, onClick }}
        trigger={["click"]}
        disabled={disabled || undefined}
        open={menuOpen}
        onOpenChange={(open) => {
          if (open) setMenuTime(Date.now());
          setMenuOpen(open);
        }}
      >
        <Tooltip
          title={tooltip}
          placement={tooltipPlacement}
          // 菜单展开时关掉悬停提示：两个浮层叠在一起会互相遮挡。
          open={menuOpen ? false : undefined}
          mouseEnterDelay={0.4}
        >
          <Button
            type="text"
            size={size}
            icon={iconTrigger ? <EllipsisOutlined /> : <ClockCircleOutlined />}
            disabled={disabled || undefined}
            aria-label={triggerAriaLabel ?? t("reminder.snooze.action")}
          >
            {iconTrigger ? null : t("reminder.snooze.action")}
          </Button>
        </Tooltip>
      </Dropdown>
      <Modal
        open={customOpen}
        title={t("reminder.snooze.customTitle")}
        onCancel={() => setCustomOpen(false)}
        onOk={() => void confirmCustom()}
        okText={t("common.action.save")}
        cancelText={t("common.action.cancel")}
        confirmLoading={submitting}
        mask={{ closable: false }}
        keyboard={!submitting}
        closable={!submitting}
        destroyOnHidden
      >
        <Space orientation="vertical" style={{ width: "100%" }}>
          <DatePicker
            showTime={{ format: "HH:mm" }}
            format="YYYY-MM-DD HH:mm"
            value={customAt}
            onChange={(value) => setCustomAt(value)}
            style={{ width: "100%" }}
          />
        </Space>
      </Modal>
    </>
  );
}
