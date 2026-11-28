// SPDX-License-Identifier: Apache-2.0
/** 求职进度里的提醒行：勾选、完成/忽略、详情与菜单。 */
const reminderItem = {
  "reminderItem.aria.select": "Select the reminder {title}",
  "reminderItem.action.detail": "Details",
  "reminderItem.aria.done": "Mark the reminder {title} as done",
  "reminderItem.action.done": "Done",
  "reminderItem.aria.ignore": "Ignore the reminder {title}",
  "reminderItem.action.ignore": "Ignore",
  "reminderItem.action.edit": "Edit",
  /** CR-28: skip this occurrence (recurring reminders schedule the next one), not the whole plan. */
  "reminderItem.action.skip": "Skip",
  "reminderItem.aria.skip": "Skip this occurrence of the reminder {title}",
  "reminderItem.action.snooze": "Snooze",
  "reminderItem.aria.snooze": "Snooze the reminder {title}",
  "reminderItem.action.delete": "Delete",
  "reminderItem.confirm.delete": "Delete this reminder?",
  /** Overdue tag (T06): only when pending and days_until < 0; `{days}` is the overdue days. */
  "reminderItem.tag.overdue": "{days}d overdue",
  /* #19: consequences of the three actions, matching the backend semantics. */
  "reminderItem.hint.snooze":
    "Postpone this occurrence: 1 hour, tonight 20:00, tomorrow 9:00, or a custom time. It does not mark the reminder done and does not cancel the plan.",
  "reminderItem.hint.skip":
    "Skip this occurrence only; it is not counted as done. Recurring reminders still run their next occurrence; one-off reminders are archived and can be restored.",
  "reminderItem.hint.done":
    "Mark this occurrence as done. Recurring reminders still schedule the next occurrence; one-off reminders are archived after this one.",
} as const;

export default reminderItem;
