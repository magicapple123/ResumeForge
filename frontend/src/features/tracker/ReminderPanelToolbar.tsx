// SPDX-License-Identifier: Apache-2.0
/**
 * 提醒面板工具栏（#02 拆分）：状态 / 类型 / 时间范围筛选 + 新建入口 + 列表/日历切换。
 *
 * 纯展示组件：状态与数据都留在 `ReminderPanel`，这里只接受控回调。拆出去是为了把面板
 * 压回单文件 500 行预算内；本组件不持有任何列表状态。
 */
import { PlusOutlined } from "@ant-design/icons";
import { Button, Card, Segmented, Select, Space } from "antd";
import { REMINDER_KINDS } from "../../types";
import type { ReminderTimeRange } from "./reminderTimeRange";
import { REMINDER_TIME_RANGES, REMINDER_TIME_RANGE_LABEL_KEYS } from "./reminderTimeRange";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { REMINDER_KIND_LABEL_KEYS } from "../../i18n/enum/reminder";

export interface ReminderPanelToolbarProps {
  /** 计划状态筛选（#02）：启用中 / 已归档。 */
  planStatus: "active" | "archived";
  onPlanStatusChange: (value: "active" | "archived") => void;
  kind?: string;
  onKindChange: (value?: string) => void;
  range: ReminderTimeRange;
  onRangeChange: (value: ReminderTimeRange) => void;
  view: "list" | "calendar";
  onViewChange: (value: "list" | "calendar") => void;
  onCreate: () => void;
}

export default function ReminderPanelToolbar({
  planStatus,
  onPlanStatusChange,
  kind,
  onKindChange,
  range,
  onRangeChange,
  view,
  onViewChange,
  onCreate,
}: ReminderPanelToolbarProps) {
  useLocale();
  return (
    <Card size="small" styles={{ body: { padding: 12 } }}>
      <div className="rf-reminder-toolbar">
        {/* 组 1：筛选。只有这一组允许内部折行。 */}
        <Space wrap>
          <Segmented
            value={planStatus}
            onChange={(value) => onPlanStatusChange(value as "active" | "archived")}
            options={[
              { label: t("reminder.filter.status.active"), value: "active" },
              { label: t("reminder.filter.status.archived"), value: "archived" },
            ]}
          />
          <Select
            allowClear
            placeholder={t("reminder.filter.placeholder")}
            style={{ minWidth: 150 }}
            value={kind}
            onChange={onKindChange}
            options={REMINDER_KINDS.map((value) => ({
              value,
              label: t(REMINDER_KIND_LABEL_KEYS[value]),
            }))}
          />
          <Select
            aria-label={t("reminder.filter.range.placeholder")}
            style={{ minWidth: 120 }}
            value={range}
            onChange={(value) => onRangeChange(value)}
            options={REMINDER_TIME_RANGES.map((value) => ({
              value,
              label: t(REMINDER_TIME_RANGE_LABEL_KEYS[value]),
            }))}
          />
        </Space>
        {/* 组 2：视图切换 + 主操作。nowrap，任何语言/宽度都不会只剩一个掉下来。 */}
        <div className="rf-reminder-toolbar-actions">
          <Segmented
            value={view}
            onChange={(value) => onViewChange(value as "list" | "calendar")}
            options={[
              { label: t("reminder.view.list"), value: "list" },
              { label: t("reminder.view.calendar"), value: "calendar" },
            ]}
          />
          <Button type="primary" icon={<PlusOutlined />} onClick={onCreate}>
            {t("reminder.action.create")}
          </Button>
          {/* 批量选择入口已收进提醒条目的右键菜单（R8）。 */}
        </div>
      </div>
    </Card>
  );
}
