// SPDX-License-Identifier: Apache-2.0
export default {
  "browserHome.namespace": "Home",
  "browserHome.title": "Workbench",
  "browserHome.description":
    "A local-first job-search workbench: profile, jobs, resumes, applications and interviews stay in this browser and can be exported as a full backup at any time.",
  "browserHome.searchPlaceholder": "Search jobs, resumes, profile, applications…",
  "browserHome.searchAria": "Search everything",
  "browserHome.localOnlyTitle": "Data stays in this browser only",
  "browserHome.localOnlyBody":
    "No account or cloud sync. Auto-save is not an external backup: clearing site data, private browsing, device failure or long disuse can lose local data.",
  "browserHome.reviewRisks": "Read the first-use notice",
  "browserHome.quickTitle": "Get started",
  "browserHome.statsTitle": "Workspace overview",
  "browserHome.stats.profile": "Profile entries",
  "browserHome.stats.jobs": "Active jobs",
  "browserHome.stats.resumes": "Active resumes",
  "browserHome.stats.tracks": "Applications",
  "browserHome.stats.reminders": "Open reminders",
  "browserHome.stats.attachments": "Attachments",
  "browserHome.stats.unit": "items",
  "browserHome.remindersTitle": "Upcoming reminders",
  "browserHome.remindersEmpty":
    "No open reminders yet. Record next steps in Applications & reminders.",
  "browserHome.remindersOpen": "Open applications & reminders",
  "browserHome.reminderOverdue": "Overdue",
  "browserHome.reminderToday": "Today",
  "browserHome.reminderUpcoming": "Upcoming",
  "browserHome.backupTitle": "Backup & data safety",
  "browserHome.backupNever": "No backup has been saved to an external file yet.",
  "browserHome.backupPending": "There are changes not covered by an external backup.",
  "browserHome.backupUpToDate": "No changes since the last external backup.",
  "browserHome.backupLast": "Last successful backup: {time} ({method})",
  "browserHome.backupMethodManual": "manual download",
  "browserHome.backupMethodAuto": "automatic file write",
  "browserHome.backupNow": "Export full backup now",
  "browserHome.backupOpen": "Manage backups & recovery points",
  "browserHome.backupLocalNote":
    "Local auto-save writes only to this browser. Export a full backup regularly and keep a copy on desktop or another location.",
  "browserHome.backupExported": "Full backup exported: {name}",
  "browserHome.backupExportFailed": "Export did not complete. Check the reason in Data & settings.",
  "browserHome.storageTitle": "Browser storage",
  "browserHome.storageUsage": "About {used} used of a browser quota of {quota}",
  "browserHome.storageEstimateUnknown": "Storage usage cannot be estimated right now.",
  "browserHome.storagePersistGranted": "Persistent storage protection granted",
  "browserHome.storagePersistPrompt": "Persistent storage has not been requested yet",
  "browserHome.storagePersistDenied": "The browser did not grant persistent storage",
  "browserHome.storagePersistUnsupported":
    "Persistent storage requests are not supported in this browser",
  "browserHome.storageManage": "Manage local data",
  "browserHome.versionTitle": "Browser preview",
  "browserHome.versionLine": "Build {version} · main {commit}",
  "browserHome.versionRelease": "Latest desktop release: {release}",
  "browserHome.versionReleaseUnknown": "Latest desktop release: not available yet",
  "browserHome.versionOpen": "View version & main differences",
  "browserHome.loading": "Reading the local workspace…",
  "browserHome.loadError": "Could not load the workspace overview. Retry.",
  "browserHome.retry": "Reload",
  "browserHome.onboardingTitle": "Before you start using the browser edition",
  "browserHome.onboardingIntro":
    "Welcome to the ResumeForge browser preview. This is a blank workspace; no sample or real data is imported automatically.",
  "browserHome.onboardingPoint1":
    "All data stays in this browser's IndexedDB. There is no account and no cross-device cloud sync.",
  "browserHome.onboardingPoint2":
    "Clearing site data, private/incognito windows, device damage, browser reinstall or long periods of non-use can permanently lose local data.",
  "browserHome.onboardingPoint3":
    "Auto-save writes only to this browser and is not an external backup. Export full backups regularly and keep them elsewhere.",
  "browserHome.onboardingPoint4":
    "Desktop and browser exchange data via full backups. Imports create a new dataset by default; replacing keeps a recovery point first.",
  "browserHome.onboardingPoint5":
    "Direct AI asks permission for each workflow's data scope once. Keys are not saved by default; ticking Remember stores one in this browser and can be deleted.",
  "browserHome.onboardingPoint6":
    "Both mobile and desktop browsers work. Automatic writes to a chosen file require File System Access support; otherwise download a full backup manually.",
  "browserHome.onboardingCheck":
    "I have read and understood the notice and want to start with the blank workspace",
  "browserHome.onboardingAccept": "Acknowledge and start",
  "browserHome.onboardingAria": "First-use notice",
  "browserHome.onboardingReopen": "Review the notice again",
  "browserHome.unchanged": "No changes yet",
  "browserHome.activation.deliver.title": "Export and log an application",
  "browserHome.activation.deliver.description":
    "Export a resume or log an application in Job tracker, and keep a backup outside the browser",
  "browserHome.activation.deliver.progressEmpty": "No application record or external backup yet",
  "browserHome.activation.deliver.progressBackup":
    "External backup saved; no application record yet",
  "browserHome.activation.deliver.progressTracked": "{count} application(s) recorded",
  "browserHome.activation.deliver.ctaLabel": "Log an application in Job tracker",
  "browserHome.activation.deliver.ctaHint":
    "You can also export a full backup outside the browser first",
  "browserHome.todo.profile.text": "Add your name and contact details to prepare your first resume",
  "browserHome.todo.profile.hint": "Data stays in this browser; export a backup whenever you need",
  "browserHome.todo.reminders.text": "Handle {count} overdue reminder(s)",
  "browserHome.todo.reminders.hint": "Review the schedule in Job tracker and mark it done",
  "browserHome.todosEmpty":
    "Nothing pending right now. Add a few jobs in Job board, or plan the next step in AI workspace.",
  "browserHome.aux.title": "Browser local data",
  "browserHome.aux.note":
    "Autosave only writes to this browser and is not an external backup. Export before clearing site data or switching devices.",
  "browserHome.aux.backupTitle": "Backup and data safety",
  "browserHome.aux.storageTitle": "Storage and version",
  "browserHome.aux.viewGuide": "View first-run notes",
} as const;
