// SPDX-License-Identifier: Apache-2.0
/**
 * Job tracker page: header copy, summary readings, funnel, filters, empty states, pagination.
 *
 * The funnel and filter dropdowns do not carry their status names here. Those seven names map
 * a protocol value (`applied` / `screening` …) to a display name in `types/tracker.ts` and are
 * shared with the tracker entry form, so `TRACK_STATUS_LABEL_KEYS` in `TrackerPage.tsx` points
 * straight at `trackerForm.status.*`: one protocol value must read the same in both places.
 */
const trackerPage = {
  "trackerPage.title": "Job tracker",
  "trackerPage.subtitle":
    "One record per company and role. Jobs sent from the apply console are recorded automatically, and you can add or update progress manually.",
  "trackerPage.action.reminders": "Reminders",
  "trackerPage.action.export": "Export",
  "trackerPage.action.create": "Add entry",
  "trackerPage.action.clearJobFilter": "Clear the Job filter",
  "trackerPage.action.viewDetail": "View details",
  "trackerPage.action.viewJob": "Open linked Job",
  "trackerPage.action.quickEdit": "Quick edit",
  "trackerPage.export.csv": "Export CSV (opens directly in Excel)",
  "trackerPage.export.json": "Export JSON",
  "trackerPage.error.deleteFailed": "Delete failed",
  "trackerPage.error.exportFailed": "Export failed",
  "trackerPage.stats.error": "Could not load the summary: {error}",
  "trackerPage.stat.total": "Total",
  "trackerPage.stat.active": "In progress",
  "trackerPage.stat.month": "Applied this month",
  "trackerPage.stat.closed": "Closed",
  /** 12.2 composition bar: one 100% stacked bar replaces five relative-length bars. */
  "trackerPage.composition.headline": "{count} in progress · {closed} closed",
  "trackerPage.composition.stepAria": "{label}: {count} entries, {percent}%",
  "trackerPage.filter.statusAria": "Tracker status filter",
  "trackerPage.filter.allStatuses": "All statuses",
  "trackerPage.filter.searchPlaceholder": "Search company, role, notes or next step",
  "trackerPage.filter.hideCollectedJobs": "Hide roles collected from the apply console",
  /** R13 sort menu: field + direction; "stage first" is a fixed order with no direction. */
  "trackerPage.sort.stage": "Stage first",
  "trackerPage.sort.fixed": "fixed",
  "trackerPage.sort.updated": "Recently updated",
  "trackerPage.sort.nextActionDate": "Next step date",
  "trackerPage.sort.appliedAt": "Applied date",
  "trackerPage.sort.company": "Company",
  "trackerPage.sort.asc": "ascending",
  "trackerPage.sort.desc": "descending",
  "trackerPage.sort.earliestFirst": "Earliest first",
  "trackerPage.sort.latestFirst": "Latest first",
  "trackerPage.sort.latestDueFirst": "Latest due first",
  "trackerPage.sort.aToZ": "A to Z",
  "trackerPage.sort.zToA": "Z to A",
  "trackerPage.sort.ariaField": "Sort by {field}, {direction}",
  "trackerPage.sort.ariaFixed": "Sort by {field} (fixed order)",
  "trackerPage.linkedJob.prefix": "Only applications for this Job: {label}",
  "trackerPage.linkedJob.unknownName": "Job #{id}",
  "trackerPage.linkedJob.deleted": "This Job may have been deleted",
  /** #18 `?track=N` deep link: the record is gone (404) - keep the view, just drop the param. */
  "trackerPage.trackFocus.missing": "That progress entry is gone (it may have been deleted)",
  "trackerPage.empty.filtered": "No entry matches the filters",
  "trackerPage.empty.initial":
    "No tracker entries yet. Jobs sent from the apply console show up here automatically; you can also add one manually with Add entry.",
  "trackerPage.pagination.total": "{count} in total",
  "trackerPage.modal.reminderTitle": "Calendar reminders",
  /** Deep link `?reminder=N` points at a reminder that is no longer in the list. */
  "trackerPage.reminder.notFound": "That reminder is gone - it may be deleted",

  /** Detail drawer (015-05). */
  "trackerPage.detail.title": "Entry details",
  "trackerPage.detail.edit": "Edit",
  "trackerPage.detail.nextAction": "Next step",
  "trackerPage.detail.datesTitle": "Key dates",
  "trackerPage.detail.dateApplied": "Applied date",
  "trackerPage.detail.dateStatus": "Status updated",
  "trackerPage.detail.dateNextAction": "Next step due",
  "trackerPage.detail.dateAppliedShort": "Applied",
  "trackerPage.detail.statusUpdated": "Updated to {status}",
  "trackerPage.detail.nextFallback": "Follow up",
  "trackerPage.detail.dateEmpty": "No date",
  "trackerPage.detail.resume": "Resume used",
  "trackerPage.detail.followup": "Latest follow-up",
  "trackerPage.detail.link": "Linked URL",
  "trackerPage.detail.note": "Notes",
  "trackerPage.detail.evidence": "Evidence",
  "trackerPage.detail.linkedOutside": "Not shown in the current schedule",
  "trackerPage.detail.loading": "Loading entry details…",
  "trackerPage.detail.error": "Could not load the details. Please retry.",
  "trackerPage.detail.resumeExternal": " (external)",
  "trackerPage.detail.resumeHistorical": " (historical)",
  /** Today's to-do drawer (015-05). */
  "trackerPage.today.title": "Today's to-dos",
  "trackerPage.today.empty": "No follow-ups due today",
  "trackerPage.today.count": "{count} in total",
  "trackerPage.today.viewAll": "View all",

  /** Parallel schedule timeline (015-04): title, count, legend, span and header. */
  "trackerPage.agenda.title": "Parallel schedule",
  "trackerPage.agenda.totals": "{count} jobs",
  "trackerPage.agenda.legend.applied": "Applied",
  "trackerPage.agenda.legend.status": "Status update",
  "trackerPage.agenda.legend.next": "Next step",
  "trackerPage.agenda.span2": "2 weeks",
  "trackerPage.agenda.span4": "4 weeks",
  "trackerPage.agenda.span6": "6 weeks",
  "trackerPage.agenda.spanAria": "Schedule span",
  "trackerPage.agenda.moveEarlier": "View earlier dates",
  "trackerPage.agenda.moveLater": "View later dates",
  "trackerPage.agenda.today": "Today",
  "trackerPage.agenda.head.company": "Company / Role",
  "trackerPage.agenda.head.stage": "Stage",
  "trackerPage.agenda.head.next": "Next step",
  "trackerPage.agenda.foot":
    "A double ring means application and status updated on the same day; arrows mark dates outside the current range.",

  /** Schedule row (015-04): date short labels and entry aria. */
  "trackerPage.row.today": "Today",
  "trackerPage.row.tomorrow": "Tomorrow",
  "trackerPage.row.yesterday": "Yesterday",
  "trackerPage.row.addAction": "+ Next step",
  "trackerPage.row.detailAria": "View progress details for {name}",
  "trackerPage.row.plotAria": "{company} schedule {dates}",

  /** Job route map (015-03): region, counts, sample jobs, today's to-do entry. */
  "trackerPage.route.regionAria": "Job route map",
  "trackerPage.route.overallLabel": "Main-line jobs",
  "trackerPage.route.overallLabelScoped": "Matching main-line jobs",
  "trackerPage.route.emptySample": "No job yet",
  "trackerPage.route.caption": "Stations show current counts · click to filter the schedule below",
  "trackerPage.route.stationAria": "{stage}: {count} jobs",
  "trackerPage.route.todayAria": "{count} today's to-dos",
  "trackerPage.route.todayMore": "View all {count} today's to-dos",
  "trackerPage.route.tooltipNext": "{date}: {action}",
  "trackerPage.route.collapse": "Collapse route map",
  "trackerPage.route.expand": "Expand route map",
} as const;

export default trackerPage;
