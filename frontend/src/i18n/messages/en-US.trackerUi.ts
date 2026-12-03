// SPDX-License-Identifier: Apache-2.0
/**
 * Month calendar (CalendarView) and tracker card (TrackCard): month navigation, day-cell
 * accessible names, day details, and the display names for tracker status / record source
 * and reminder type / status.
 *
 * Reminder types / statuses and record sources are protocol values (English codes, see
 * `types/reminder.ts` / `types/tracker.ts`, matching the backend verbatim). The components
 * map them to keys with `Record<…, MessageKey>` tables. Tracker status names reuse
 * `trackerForm.status.*` so one protocol value keeps one name everywhere. The Chinese
 * tables in `types/*.ts` are untouched (the reminder panel and reminder rows still read
 * the reminder type / status tables).
 */
const trackerUi = {
  "trackerUi.calendar.prevMonth": "Previous month",
  "trackerUi.calendar.nextMonth": "Next month",
  "trackerUi.calendar.thisMonth": "Back to this month",
  "trackerUi.calendar.monthTitle": "MMMM YYYY",
  "trackerUi.calendar.dayTitle": "MMMM D, YYYY",
  "trackerUi.calendar.hint": "Click a date to see that day's schedule",
  "trackerUi.calendar.weekday.mon": "Mon",
  "trackerUi.calendar.weekday.tue": "Tue",
  "trackerUi.calendar.weekday.wed": "Wed",
  "trackerUi.calendar.weekday.thu": "Thu",
  "trackerUi.calendar.weekday.fri": "Fri",
  "trackerUi.calendar.weekday.sat": "Sat",
  "trackerUi.calendar.weekday.sun": "Sun",
  "trackerUi.calendar.dayAria": "{date}, {count} reminders, view that day's schedule",
  "trackerUi.calendar.dayAriaEmpty": "{date}, view that day's schedule",
  "trackerUi.calendar.monthEmpty": "No reminders this month",
  "trackerUi.calendar.detailTitle": "{date} · {count} reminders",
  "trackerUi.calendar.dayEmpty": "Nothing scheduled for this day",

  "trackerUi.reminderKind.interview": "Interview",
  "trackerUi.reminderKind.assessmentDeadline": "Assessment / test deadline",
  "trackerUi.reminderKind.hrReply": "Chase HR for a reply",
  "trackerUi.reminderKind.other": "Other",
  "trackerUi.reminderStatus.pending": "To do",
  "trackerUi.reminderStatus.done": "Done",
  "trackerUi.reminderStatus.dismissed": "Dismissed",

  "trackerUi.card.emptyCompany": "(No company)",
  "trackerUi.card.emptyTitle": "(No Job title)",
  "trackerUi.card.openJob": "View job details",
  /** Status pill dropdown (#15): the pinned "advance one step" row, `{stage}` is the next label. */
  "trackerUi.card.advanceTo": "Advance to {stage}",
  "trackerUi.card.statusChanged": "Status is now {status}",
  "trackerUi.card.statusChangeFailed": "Could not change the status, please retry",
  "trackerUi.card.aria.statusMenu": "Change the status of {name} ({status})",
  "trackerUi.card.action.edit": "Edit",
  "trackerUi.card.action.delete": "Delete",
  /** Status submenu title in the row context menu (#08): same actions as the status pill. */
  "trackerUi.card.action.status": "Change status",
  "trackerUi.card.aria.more": "More actions for {name}",
  "trackerUi.card.aria.link": "Open the link for {name} (new window)",
  "trackerUi.card.fallbackName": "this entry",
  "trackerUi.card.appliedAt": "Applied {date}",
  "trackerUi.card.statusDate": "Updated {date}",
  "trackerUi.card.resume": "Resume: {title}",
  "trackerUi.card.resumeHistorical": "(historical link)",
  "trackerUi.card.resumeExternal": " (external)",
  "trackerUi.card.nextStep": "Next step",
  "trackerUi.card.emptyNextAction": "(Nothing entered)",
  "trackerUi.card.overdue": "Overdue",
  "trackerUi.card.overdueDays": "Overdue by {days}d",
  "trackerUi.card.evidence": "Evidence: {evidence}",
  /** CR-19: last "contacted" follow-up (month-day). */
  "trackerUi.card.followup": "Contacted · {date}",

  /** Quick-edit card (#13): edit stage note / next step / due date in place. */
  "trackerUi.quick.action": "Quick edit",
  "trackerUi.quick.addStageNote": "+ Stage note",
  "trackerUi.quick.addNextAction": "+ Add next step (date optional)",
  "trackerUi.quick.field.stageNote": "Stage note",
  "trackerUi.quick.field.nextAction": "Next step",
  "trackerUi.quick.field.date": "Due date",
  "trackerUi.quick.placeholder.stageNote": "One line on where this stands",
  "trackerUi.quick.placeholder.nextAction": "e.g. Confirm the second-round time",
  "trackerUi.quick.placeholder.date": "Pick a date",
  "trackerUi.quick.dialogLabel": "Quick edit stage note and next step for {name}",
  /** Accessible names for the entries: must contain the visible text (`{text}`). */
  "trackerUi.quick.aria.editStage": "Edit stage note: {text}",
  "trackerUi.quick.aria.addStage": "Add a stage note: {name}",
  "trackerUi.quick.aria.editNext": "Edit next step: {text}",
  "trackerUi.quick.aria.addNext": "Add a next step: {name}",
  "trackerUi.quick.aria.editDate": "Edit due date: {text}",
  "trackerUi.quick.save": "Save",
  "trackerUi.quick.cancel": "Cancel",
  "trackerUi.quick.saved": "To-do details updated",
  "trackerUi.quick.undone": "Quick edit undone",
  "trackerUi.quick.saveFailed": "Couldn't save, please retry",
  "trackerUi.quick.undoFailed": "Undo failed — the record keeps the edited values",

  "trackerUi.source.apply": "Auto-logged from the apply console",
  "trackerUi.source.manual": "Added manually",
  "trackerUi.source.recognized": "Imported from messages",
} as const;

export default trackerUi;
