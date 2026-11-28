// SPDX-License-Identifier: Apache-2.0
/**
 * Settings · automatic backup status card: the protection label and its explanation,
 * the interval picker, the last successful backup and the automatic snapshot list.
 *
 * Status text is grouped by the backend `state` value: one `label` per state, plus a
 * `hint` for the three states that need one (unreadable folder, missing snapshot,
 * disabled by configuration).
 *
 * The interval sentence is a prefix, the picker, then one whole sentence. English word
 * order puts the number inside the sentence ("Every 7 days, ..."), so the sentence
 * after the picker starts with its own separator and the retention note is part of it
 * instead of a separate fragment.
 */
const backupStatus = {
  "backupStatus.title": "Automatic backups",
  "backupStatus.scope.onlyDatabase": "Database only",
  "backupStatus.refresh.aria": "Refresh the backup status",

  "backupStatus.metric.last": "Last success",
  "backupStatus.metric.count": "Snapshots",
  "backupStatus.metric.size": "Size",
  "backupStatus.metric.none": "None yet",

  "backupStatus.snapshots.toggle": "View {count} snapshots",
  "backupStatus.snapshots.hide": "Hide snapshots",

  "backupStatus.guide.title": "Which backup to use, and when",
  "backupStatus.guide.export.title": "New computer / long-term archive",
  "backupStatus.guide.export.body":
    "Use the Datasets export; it includes attachments, fonts and settings. Import it on the new machine.",
  "backupStatus.guide.export.action": "Open Datasets",
  "backupStatus.guide.snapshot.title": "Roll back a failed upgrade",
  "backupStatus.guide.snapshot.body":
    "Use the database snapshots below; they contain the main database only, not attachments or fonts.",
  "backupStatus.guide.trash.title": "You deleted something by mistake",
  "backupStatus.guide.trash.body":
    "Open the trash and restore it inside the app; no file work needed.",

  "backupStatus.restore.title": "How to restore from this snapshot",
  "backupStatus.restore.warning.noOneClick":
    "One-click restore is not available inside the app; you replace the database file yourself.",
  "backupStatus.restore.warning.loseNew":
    "Restoring loses everything added after this snapshot was taken. Rename the current database first and keep it as a backup.",
  "backupStatus.restore.step1.title": "Quit the app",
  "backupStatus.restore.step1":
    "Quit the app (including the tray icon) and make sure no background process is left.",
  "backupStatus.restore.step2.title": "Rename and keep",
  "backupStatus.restore.step2":
    "Open the data directory and rename the current resume_forge.db together with its -wal / -shm files.",
  "backupStatus.restore.step3.title": "Replace the file",
  "backupStatus.restore.step3":
    "Copy this snapshot into the same directory and rename it to resume_forge.db.",
  "backupStatus.restore.step4.title": "Reopen the app",
  "backupStatus.restore.step4":
    "Reopen the app; once the data looks right, delete the renamed copy.",
  "backupStatus.restore.footerHint":
    "Replace the database file only; attachments and fonts stay in the data directory. Do not touch anything else.",
  "backupStatus.restore.openBackups": "Open backup folder",
  "backupStatus.restore.openDocs": "Read the full guide",
  "backupStatus.restore.openFailed": "Could not open the file manager",

  "backupStatus.state.disabled.label": "Automatic backups disabled",
  "backupStatus.state.disabled.hint":
    "Automatic backups are disabled (controlled by the deployment configuration); you can still export a backup manually.",
  "backupStatus.state.unreadable.label": "Cannot confirm",
  "backupStatus.state.unreadable.hint":
    "Could not read the snapshot folder; check disk permissions. Whether the snapshots exist cannot be confirmed right now.",
  "backupStatus.state.failing.label": "Protection interrupted",
  "backupStatus.state.never.label": "No backups yet",
  "backupStatus.state.empty.label": "Snapshot missing",
  "backupStatus.state.empty.hint":
    "The last success is recorded, but the snapshot file is missing; run a backup again.",
  "backupStatus.state.overdue.label": "Backup overdue",
  "backupStatus.state.protected.label": "Protected",

  "backupStatus.interval.aria": "Automatic backup interval (days)",
  "backupStatus.interval.optionDays": "{count} days",
  "backupStatus.interval.prefix": "Every",
  "backupStatus.interval.suffix": " (database snapshots only), keeping the latest few.",
  "backupStatus.interval.suffixDisabled":
    ", the automatic snapshot count is controlled by the deployment configuration; backups exported by hand still include attachments. Only the latest few are kept; manual backups are unaffected.",
  "backupStatus.interval.saved":
    "Automatic backup interval changed to every {count} days; it takes effect at the next scheduled check",
  "backupStatus.interval.saveFailed": "Could not save the automatic backup interval",

  "backupStatus.lastSuccess": "Last successful backup: {time}",
  "backupStatus.lastSuccess.never": "No automatic backup has succeeded yet.",
  "backupStatus.coverage.databaseOnly":
    "Database snapshots only — attachments and fonts are not included. Use the Datasets export for a full backup.",
  "backupStatus.failures":
    "Backup failed {count} times in a row: {error}. The system retries automatically at a short interval.",
  "backupStatus.snapshots.empty":
    "No automatic snapshots yet; they are listed here after the first successful backup.",
} as const;

export default backupStatus;
