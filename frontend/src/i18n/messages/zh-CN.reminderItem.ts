// SPDX-License-Identifier: Apache-2.0
/** 求职进度里的提醒行：勾选、完成/忽略、详情与菜单。 */
const reminderItem = {
  "reminderItem.aria.select": "选择提醒 {title}",
  "reminderItem.action.detail": "详情",
  "reminderItem.aria.done": "完成提醒 {title}",
  "reminderItem.action.done": "完成",
  "reminderItem.aria.ignore": "忽略提醒 {title}",
  "reminderItem.action.ignore": "忽略",
  "reminderItem.action.edit": "编辑",
  /** CR-28：跳过"这一次"（重复提醒会排下一次），与"删除整条提醒"不同。 */
  "reminderItem.action.skip": "跳过",
  "reminderItem.aria.skip": "跳过这一次提醒 {title}",
  "reminderItem.action.snooze": "稍后",
  "reminderItem.aria.snooze": "稍后提醒 {title}",
  "reminderItem.action.delete": "删除",
  "reminderItem.confirm.delete": "删除这条提醒？",
  /** 逾期红标（T06）：只在 pending 且 days_until < 0 时出现；`{days}` 是逾期天数。 */
  "reminderItem.tag.overdue": "已逾期 {days} 天",
  /* #19：三个动作的后果提示。语义以后端为准（snooze 只改本次时刻；skip/done 都不归档重复提醒）。 */
  "reminderItem.hint.snooze":
    "推迟这一次：1 小时 / 今晚 20:00 / 明早 9:00，或自定义时刻。不会标记完成，也不会取消计划。",
  "reminderItem.hint.skip":
    "这一次不提醒，也不算完成。重复提醒会按计划继续下一次；单次提醒会归档到「已归档」，随时可以恢复。",
  "reminderItem.hint.done":
    "把这一次标记为完成。重复提醒仍会按计划生成下一次；单次提醒完成后归档。",
} as const;

export default reminderItem;
