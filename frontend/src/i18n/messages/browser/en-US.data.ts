// SPDX-License-Identifier: Apache-2.0
export default {
  "browserData.namespace": "Data & settings",
  "browserData.title": "Settings",
  "browserData.description":
    "Manage local data, datasets, full backups, automatic file backups, recovery points and version information for this browser.",
  "browserData.localTitle": "This browser is the only place your data is stored",
  "browserData.localBody":
    "Auto-save writes only to this browser, not an external backup. Clearing site data, private mode, device failure or long gaps can lose data; export backups.",
  "browserData.openAi": "Go to AI collaboration & key management",
  "browserData.storage.title": "Local storage & persistence",
  "browserData.storage.desc":
    "See estimated usage and request persistent storage to reduce automatic eviction (the browser may still delete data after clearing or system events).",
  "browserData.storage.usage": "About {used} used of {quota} quota ({percent}%)",
  "browserData.storage.usageUnknown": "Storage usage cannot be estimated right now.",
  "browserData.storage.estimatedAt": "Estimated at {time}",
  "browserData.storage.granted": "Persistent storage: granted",
  "browserData.storage.denied": "Persistent storage: denied by the browser",
  "browserData.storage.prompt": "Persistent storage: not requested yet",
  "browserData.storage.unsupported": "Persistent storage: unsupported in this browser",
  "browserData.storage.error": "Persistent storage: status check failed",
  "browserData.storage.request": "Request persistent storage",
  "browserData.storage.requesting": "Requesting…",
  "browserData.storage.refresh": "Refresh estimate",
  "browserData.storage.requestedGranted": "Persistent storage protection granted.",
  "browserData.storage.requestedDenied":
    "The browser did not grant persistent storage; export external backups more often.",
  "browserData.storage.requestedUnsupported":
    "This browser cannot grant persistent storage; back up manually and regularly.",
  "browserData.storage.requestedError": "Requesting persistent storage failed; retry.",
  "browserData.storage.saveNow": "Current save status",
  "browserData.datasets.title": "Datasets",
  "browserData.datasets.desc":
    "Each dataset is one complete database; switching never merges data. Deleting creates a recovery point first, and the last dataset cannot be deleted.",
  "browserData.datasets.active": "Current",
  "browserData.datasets.create": "New empty dataset",
  "browserData.datasets.createTitle": "New empty dataset",
  "browserData.datasets.renameTitle": "Rename dataset",
  "browserData.datasets.nameLabel": "Dataset name",
  "browserData.datasets.namePlaceholder": "Up to 64 characters",
  "browserData.datasets.createSubmit": "Create dataset",
  "browserData.datasets.renameSubmit": "Save name",
  "browserData.datasets.activate": "Switch to this dataset",
  "browserData.datasets.rename": "Rename",
  "browserData.datasets.delete": "Delete dataset",
  "browserData.datasets.deleteTitle": "Delete this dataset",
  "browserData.datasets.deleteBody":
    "This deletes the database, attachments and records of “{name}” and first creates a recoverable snapshot. If it is current, another dataset becomes active.",
  "browserData.datasets.deleteConfirm": "Delete dataset and keep recovery point",
  "browserData.datasets.lastHint": "This is the last dataset and cannot be deleted.",
  "browserData.datasets.empty": "No datasets yet.",
  "browserData.datasets.loadError": "Could not load datasets.",
  "browserData.datasets.created": "Dataset “{name}” created.",
  "browserData.datasets.renamed": "Dataset renamed to “{name}”.",
  "browserData.datasets.activated": "Switched to dataset “{name}”.",
  "browserData.datasets.deleted":
    "Dataset “{name}” deleted; its pre-delete snapshot is in recovery points.",
  "browserData.datasets.assets": "{count} attachments",
  "browserData.datasets.updated": "Updated {time}",
  "browserData.datasets.hint":
    "Imports create a new dataset by default; choosing Replace current also saves a recovery point first.",
  "browserData.backup.title": "Full backup & migration",
  "browserData.backup.desc":
    "Export all datasets, attachments, images, history and desktop config for desktop 2.6.6. Imports are validated first; failures never change the workspace.",
  "browserData.backup.export": "Export full backup",
  "browserData.backup.exporting": "Building full backup…",
  "browserData.backup.exportDone": "Full backup exported: {name}",
  "browserData.backup.exportIncomplete":
    "The backup was exported but some referenced attachments are missing or mismatched; see backup history and warnings.",
  "browserData.backup.import": "Import backup",
  "browserData.backup.importingFile": "Validating backup…",
  "browserData.backup.fileHint":
    "Choose a .zip full backup exported by desktop or browser; the file is parsed locally in this browser only.",
  "browserData.backup.fileTooLarge":
    "The backup exceeds the 512 MB browser import limit and was rejected. The current workspace was not changed.",
  "browserData.backup.previewTitle": "Confirm import",
  "browserData.backup.previewFormat": "Backup format",
  "browserData.backup.previewShape": "Package shape",
  "browserData.backup.previewShapeSingle": "Single database package (may include extra datasets)",
  "browserData.backup.previewShapeCollection": "Nested collection (multiple datasets)",
  "browserData.backup.previewSourceVersion": "Source desktop version",
  "browserData.backup.previewMinDesktop": "Suggested minimum desktop version",
  "browserData.backup.previewMinFormat": "Minimum compatible data format",
  "browserData.backup.previewDatasets": "Datasets included",
  "browserData.backup.previewDatasetRow": "{name}: {rows} records, {assets} attachments",
  "browserData.backup.previewGlobals":
    "Global config: {llm} model profiles, {services} service sections, {fonts} fonts",
  "browserData.backup.previewApiKeys":
    "The source package declares API keys; they are stripped before import and re-export and never saved in this browser.",
  "browserData.backup.previewNoApiKeys":
    "The source package does not include API keys; mail and other credentials are stripped per backup rules.",
  "browserData.backup.previewCredentials":
    "Credential handling: {dbSecrets} database secrets, {globalSecrets} global-config secrets and {mailCredentials} mail credentials will be removed.",
  "browserData.backup.previewWarnings": "Processing notes",
  "browserData.backup.previewModeTitle": "Import mode",
  "browserData.backup.modeNew": "Import as new datasets (recommended; existing data is untouched)",
  "browserData.backup.modeNewDesc":
    "All datasets get new internal IDs; the active dataset stays and can be switched later. Duplicate names get a suffix. Global config merges conservatively.",
  "browserData.backup.modeReplace": "Replace current dataset",
  "browserData.backup.modeReplaceDesc":
    "Only for a one-dataset backup. The current dataset, attachments and related config are snapshotted first; validation or import failures change nothing.",
  "browserData.backup.modeReplaceDisabled":
    "This backup contains multiple datasets and cannot replace the current dataset; import it as new datasets instead.",
  "browserData.backup.replaceScope":
    "Scope: database, {assets} attachments and records of current dataset “{name}”; global config is merged conservatively and existing config is not deleted.",
  "browserData.backup.replaceAck":
    "I confirm replacing the current dataset and understand the pre-replacement snapshot is available in recovery points",
  "browserData.backup.nameLabel": "New dataset name (single-dataset packages only)",
  "browserData.backup.namePlaceholder": "Leave empty to use the backup or file name",
  "browserData.backup.confirm": "Confirm import",
  "browserData.backup.cancel": "Cancel",
  "browserData.backup.importDone": "Import finished: {count} dataset(s) created or replaced.",
  "browserData.backup.importResultTitle": "Import result",
  "browserData.backup.importResultNew":
    "Imported as new dataset(s); the current dataset was not changed.",
  "browserData.backup.importResultReplace":
    "Current dataset replaced; the pre-replacement snapshot is in recovery points.",
  "browserData.backup.switchToImported": "Switch to imported dataset",
  "browserData.backup.importedActive": "This is the current dataset",
  "browserData.backup.inspectError":
    "Backup validation failed; the current workspace was not changed.",
  "browserData.backup.emptyPreview": "No importable datasets.",
  "browserData.backup.preservedTitle": "Preservation & compatibility",
  "browserData.backup.preservedBody":
    "Desktop-only records and unknown manifest fields are preserved on re-export, except credentials. Re-export old-revision backups in desktop 2.6.6 first.",
  "browserData.backup.warning.legacy_assets_collected":
    "Legacy attachments were collected using ZIP CRC and size only; the source package has no per-file hashes.",
  "browserData.backup.warning.unknown_members_preserved":
    "Unknown members were preserved and will be written back on re-export.",
  "browserData.backup.warning.collection_without_sha256":
    "Some child package manifests have no SHA-256; only size was verified.",
  "browserData.backup.warning.global_config_merged":
    "Global configuration was merged conservatively; existing browser settings take precedence.",
  "browserData.backup.warning.assets_missing_at_import":
    "The source declared some attachments missing at export time; remaining data was imported.",
  "browserData.backup.warning.assets_missing":
    "Some database-referenced attachments are missing in this browser; the exported manifest marks the backup incomplete.",
  "browserData.backup.warning.assets_mismatched":
    "Some attachments do not match the hash recorded in the database; review them.",
  "browserData.backup.warning.credentials_stripped":
    "Credentials were stripped during import or export.",
  "browserData.backup.warning.unknown": "{code}",
  "browserData.autoBackup.title": "Automatic backup to a chosen file (optional)",
  "browserData.autoBackup.desc":
    "Writes only while the app is open, a target file is chosen and permission is valid; nothing runs after close. On unsupported browsers use Export full backup.",
  "browserData.autoBackup.policyTitle": "Overwrite policy",
  "browserData.autoBackup.policyBody":
    "Each auto write overwrites the target; the previous file is kept as an in-browser recovery point (latest only). Keep other copies too.",
  "browserData.autoBackup.unsupported":
    "This browser does not support automatic writing to a local file. Use Export full backup and keep multiple copies yourself.",
  "browserData.autoBackup.supported":
    "This browser supports choosing a local file for automatic backups.",
  "browserData.autoBackup.choose": "Choose target file & enable auto-backup",
  "browserData.autoBackup.choosing": "Choosing…",
  "browserData.autoBackup.enabled": "Auto-backup enabled",
  "browserData.autoBackup.disabled": "Auto-backup disabled",
  "browserData.autoBackup.target": "Target file: {name}",
  "browserData.autoBackup.noTarget": "No target file selected",
  "browserData.autoBackup.permission": "File write permission",
  "browserData.autoBackup.permGranted": "Granted",
  "browserData.autoBackup.permPrompt":
    "Re-authorization needed (the browser asks again when you click the button)",
  "browserData.autoBackup.permDenied": "Denied",
  "browserData.autoBackup.permUnsupported": "Unsupported",
  "browserData.autoBackup.permError": "Permission check failed",
  "browserData.autoBackup.permNone": "Not enabled",
  "browserData.autoBackup.reauthorize": "Re-authorize",
  "browserData.autoBackup.disable": "Disable auto-backup",
  "browserData.autoBackup.runNow": "Write once now",
  "browserData.autoBackup.lastSuccess": "Last successful write: {time}",
  "browserData.autoBackup.lastAttempt": "Last attempt: {time}",
  "browserData.autoBackup.never": "No successful automatic write yet",
  "browserData.autoBackup.lastError": "Last auto-backup failed: {reason}",
  "browserData.autoBackup.pending": "There are changes not yet covered by an external backup.",
  "browserData.autoBackup.noPending": "No new unbacked changes.",
  "browserData.autoBackup.lastBackup": "Last successful backup: {time} ({method})",
  "browserData.autoBackup.manual": "manual download",
  "browserData.autoBackup.auto": "automatic write",
  "browserData.autoBackup.reauthorizeHint":
    "The browser may require re-authorization after a restart; the target file is not overwritten until permission is granted.",
  "browserData.autoBackup.chooseDone": "Target file selected and one automatic backup completed.",
  "browserData.autoBackup.disableDone":
    "Auto-backup disabled and target file authorization cleared.",
  "browserData.autoBackup.previousLink":
    "The previous automatic backup can be downloaded from recovery points.",
  "browserData.autoBackup.errorGeneric":
    "Auto-backup failed. Check file permission and free space, then retry or choose another target file.",
  "browserData.recovery.title": "Recovery points",
  "browserData.recovery.desc":
    "Snapshots are saved before migrations, replacing or deleting a dataset; the previous auto backup is kept before overwrite. Only you delete recovery points.",
  "browserData.recovery.empty": "No recovery points yet.",
  "browserData.recovery.reason.data-migration": "Pre-migration snapshot",
  "browserData.recovery.reason.import-replace": "Pre-replacement snapshot",
  "browserData.recovery.reason.dataset-delete": "Pre-deletion snapshot",
  "browserData.recovery.reason.auto-backup-previous": "Previous automatic backup",
  "browserData.recovery.reason.manual": "Manual recovery point",
  "browserData.recovery.kindSnapshot": "Restorable snapshot",
  "browserData.recovery.kindBackupFile": "Previous backup file",
  "browserData.recovery.createdAt": "Created {time}",
  "browserData.recovery.restore": "Restore as new dataset",
  "browserData.recovery.restoreTitle": "Restore as new dataset",
  "browserData.recovery.restoreNameLabel": "New dataset name",
  "browserData.recovery.restoreNameDefault": "{name} (restored {date})",
  "browserData.recovery.restoreConfirm": "Restore as new dataset",
  "browserData.recovery.restoreDone":
    "Restored as dataset “{name}”; switch to it in the dataset list.",
  "browserData.recovery.download": "Download previous backup",
  "browserData.recovery.downloadDone": "Previous automatic backup downloaded: {name}",
  "browserData.recovery.delete": "Delete recovery point",
  "browserData.recovery.deleteTitle": "Delete this recovery point",
  "browserData.recovery.deleteScope":
    "Permanently deletes recovery point “{label}” ({size}) and its in-browser data. This cannot be undone; you can no longer restore from it.",
  "browserData.recovery.deleteConfirm": "Permanently delete recovery point",
  "browserData.recovery.deleted": "Recovery point “{label}” deleted.",
  "browserData.recovery.snapshotNote":
    "Database and attachment snapshot of dataset “{name}”; restoring creates a new dataset and never overwrites current data.",
  "browserData.recovery.backupFileNote":
    "Previous generation saved before an automatic backup overwrite; download it and restore via Import backup.",
  "browserData.recovery.loadError": "Could not load recovery points.",
  "browserData.recovery.autoBackupNote":
    "Only the latest previous generation is kept; a new overwrite updates this recovery point.",
  "browserData.history.title": "Backup history",
  "browserData.history.desc":
    "Records successful and failed manual downloads and automatic writes, used to show the last success and unbacked changes.",
  "browserData.history.empty": "No backup records yet.",
  "browserData.history.method": "Method",
  "browserData.history.auto": "Automatic write",
  "browserData.history.manual": "Manual download",
  "browserData.history.success": "Success",
  "browserData.history.failed": "Failed",
  "browserData.history.size": "Size",
  "browserData.history.datasets": "Datasets",
  "browserData.history.error": "Error",
  "browserData.history.loadError": "Could not load backup history.",
  "browserData.history.time": "Time",
  "browserData.history.details": "Details",
  "browserData.version.title": "Version & updates",
  "browserData.version.desc":
    "See the browser build, main commit, latest desktop release, curated differences and minimum compatible data format; also check or apply PWA updates here.",
  "browserData.version.open": "Open version & updates panel",
  "browserData.version.install": "Install browser app",
  "browserData.version.minFormat": "Minimum compatible data format: v{format}",
  "browserData.version.minDesktop": "Minimum compatible desktop version: {version}",
  "browserData.version.release": "Latest desktop release: {release}",
  "browserData.version.releaseUnknown": "Latest desktop release: not available yet",
  "browserData.version.desktopLink": "Desktop downloads & releases",
  "browserData.common.close": "Close",
  "browserData.common.cancel": "Cancel",
  "browserData.common.retry": "Retry",
  "browserData.common.loading": "Loading…",
  "browserData.common.unknown": "Unknown",
  "browserData.common.bytes": "bytes",
  "browserData.common.actions": "Actions",
  "browserData.nav.aria": "Settings section navigation",
  "browserData.nav.group.data": "Data and migration",
  "browserData.nav.group.browser": "Browser edition",
  "browserData.nav.storage": "Local storage",
  "browserData.nav.datasets": "Datasets",
  "browserData.nav.backup": "Full backup",
  "browserData.nav.autoBackup": "Automatic backup",
  "browserData.nav.recovery": "Recovery points",
  "browserData.nav.version": "Version and updates",
} as const;
