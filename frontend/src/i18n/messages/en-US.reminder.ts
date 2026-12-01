// SPDX-License-Identifier: Apache-2.0
/** 提醒面板（与 zh-CN.reminder.ts 一一对应）。 */
const reminder = {
  "reminder.toast.loadFailed": "Could not load reminders",
  "reminder.toast.created": "Reminder created",
  "reminder.toast.updated": "Reminder updated",
  "reminder.toast.saveFailed": "Could not save the reminder",
  "reminder.toast.done": "Marked as done",
  "reminder.toast.ignored": "Dismissed",
  "reminder.toast.updateFailed": "Could not update the reminder",
  "reminder.toast.deleted": "Deleted {count} reminders",
  "reminder.toast.deletedPartial": "Deleted {ok}; {failed} failed — try again",
  "reminder.toast.deletedOne": "Reminder deleted",
  "reminder.toast.deleteFailed": "Could not delete",
  /** Toast after an archived plan is restored to active (#02). */
  "reminder.toast.restored": "This reminder is restored",
  /** Row action on an archived row: reactivate the plan (#02). */
  "reminder.action.restore": "Restore",

  "reminder.confirm.deleteTitle": "Delete the selected reminders?",
  "reminder.confirm.deleteBody":
    "These {count} reminders will move to the Trash, where you can restore them.",
  "reminder.confirm.deleteOneTitle": "Delete this reminder?",
  "reminder.confirm.deleteOneBody":
    "This reminder will move to the Trash, where you can restore it.",

  "reminder.selectMode": "Select",
  "reminder.card.title": "Calendar reminders",
  "reminder.filter.placeholder": "Filter by type",
  /** Time-range filter (T06): All / Overdue / Today / Later. */
  "reminder.filter.range.placeholder": "Time range",
  /** Plan status filter (#02): active = has a pending occurrence; archived = finished/dismissed. */
  "reminder.filter.status.active": "Active",
  "reminder.filter.status.archived": "Archived",
  "reminder.filter.range.all": "All",
  "reminder.filter.range.overdue": "Overdue",
  "reminder.filter.range.today": "Today",
  "reminder.filter.range.future": "Later",
  /** Empty state when the current filter matches nothing (distinct from "no reminders yet"). */
  "reminder.emptyFiltered": "No reminders match the current filters",
  "reminder.action.create": "New reminder",
  "reminder.view.list": "List",
  "reminder.view.calendar": "Month",
  "reminder.empty": "No reminders yet — record interviews and assessment deadlines here",
  "reminder.batch.delete": "Delete selected",
  "reminder.table.total": "{count} total",

  "reminder.modal.edit": "Edit reminder",
  "reminder.modal.save": "Save reminder",
  "reminder.field.content": "Reminder",
  "reminder.required.content": "Enter a reminder",
  "reminder.placeholder.content": "e.g. Second-round interview at Acme",
  "reminder.field.time": "When",
  "reminder.required.time": "Choose a time",
  /** New reminders must be in the future; edits are exempt (fixing notes must not be blocked). */
  "reminder.required.futureTime": "The reminder time must be later than now",
  /** Task-card hint under the time field: switch is on. */
  "reminder.hint.taskCardOn":
    "A task card titled Prepare: <reminder> will appear on the Home page when it is due",
  /** Task-card hint under the time field: switch is off. */
  "reminder.hint.taskCardOff": "Task cards are off — you will be reminded, but no card is created",
  "reminder.field.kind": "Type",
  /** Header of the three link fields (collapsed by default). */
  "reminder.field.linkSection": "Links (optional)",
  /** Count next to the collapsed header; `{count}` is how many links are filled. */
  "reminder.field.linkedCount": "{count} linked",
  "reminder.field.track": "Application progress (optional)",
  "reminder.placeholder.track": "Search application progress by keyword",
  "reminder.field.job": "Job (optional)",
  "reminder.placeholder.job": "Search Jobs by keyword",
  "reminder.field.resume": "Resume (optional)",
  "reminder.placeholder.resume": "Search Resumes by keyword",
  "reminder.field.note": "Notes",
  "reminder.placeholder.note": "Optional notes",

  "reminder.detail.title": "Reminder details",
  "reminder.detail.track": "Application progress",
  "reminder.detail.job": "Job",
  /** Source tag for a linked resume (R14): an uploaded resume renders as "External · file". */
  "reminder.resume.externalTag": "External",
  "reminder.detail.resume": "Resume",
  "reminder.detail.createdAt": "Created",
  "reminder.detail.updatedAt": "Updated",
  "reminder.action.markDone": "Mark as done",
  "reminder.action.edit": "Edit",
  /** #18: the only entry that deliberately opens the panel from the deep-link drawer. */
  "reminder.action.viewAll": "View all reminders",

  /** Plan status after CR-28 (`status` narrowed to active/archived). */
  "reminder.status.active": "To do",
  "reminder.status.archived": "Ended",

  /** Recurrence: none = one-off; empty until means it repeats forever. */
  "reminder.field.recurrence": "Repeat",
  "reminder.recurrence.none": "Does not repeat",
  "reminder.recurrence.daily": "Daily",
  "reminder.recurrence.weekly": "Weekly",
  "reminder.recurrence.monthly": "Monthly",
  "reminder.field.recurrenceUntil": "Repeat until (optional)",
  "reminder.hint.recurrenceUntil":
    "Leave empty to repeat forever; no further occurrences after this date",
  "reminder.required.recurrenceUntil": "The end date must be after this reminder time",

  /** Snooze: presets are resolved in the user's local time zone by the backend. */
  "reminder.snooze.action": "Snooze",
  "reminder.snooze.fifteenMinutes": "In 15 minutes",
  "reminder.snooze.oneHour": "In 1 hour",
  "reminder.snooze.thisMorning": "Today at 09:00",
  "reminder.snooze.tomorrowMorning": "Tomorrow at 09:00",
  "reminder.snooze.tonight": "Tonight at 20:00",
  "reminder.snooze.tomorrowEvening": "Tomorrow at 20:00",
  "reminder.snooze.custom": "Custom time…",
  "reminder.snooze.customTitle": "Snooze until",
  "reminder.snooze.toast": "Snoozed until {time}",
  "reminder.snooze.failed": "Could not snooze",

  /** Toast after marking done: one-off ends, recurring schedules the next one. */
  "reminder.toast.doneNext": "Done. Next one: {time}",
} as const;

export default reminder;
