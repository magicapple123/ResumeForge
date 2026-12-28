// SPDX-License-Identifier: Apache-2.0
export default {
  "browserMaterials.namespace": "Attachments",
  "browserMaterials.title": "Material library",
  "browserMaterials.description":
    "Keep job-search and interview material here: upload, download or delete attachments and user_file records in this dataset. Everything stays in this browser.",
  "browserMaterials.notice.title": "Only user_file files are managed here",
  "browserMaterials.notice.body":
    "Desktop materials and knowledge cards are not in this edition. Deleting an attachment referenced by desktop records may break the reference on re-import.",
  "browserMaterials.retry": "Retry",
  "browserMaterials.loading": "Loading attachments…",
  "browserMaterials.count": "{count} attachments in total",
  "browserMaterials.countFiltered": "Showing {shown} of {total} attachments",
  "browserMaterials.upload.button": "Upload attachments",
  "browserMaterials.upload.uploading": "Uploading…",
  "browserMaterials.upload.inputAria": "Choose attachments to upload (multiple allowed)",
  "browserMaterials.upload.hint":
    "Each file must be non-empty and no larger than 25 MB. Identical content is stored once; uploading it again reports that the file already exists.",
  "browserMaterials.upload.summaryTitle": "Upload results",
  "browserMaterials.upload.summaryCounts":
    "Uploaded: {uploaded}, already existed: {duplicate}, failed: {failed}",
  "browserMaterials.upload.resultUploaded": "Uploaded: {name}",
  "browserMaterials.upload.resultDuplicate": "File already exists: {name}",
  "browserMaterials.upload.resultFailed": "Upload failed: {name} ({reason})",
  "browserMaterials.upload.unnamed": "Unnamed file",
  "browserMaterials.search.placeholder": "Filter by file name",
  "browserMaterials.search.aria": "Filter attachments by file name",
  "browserMaterials.download.button": "Download",
  "browserMaterials.download.aria": "Download attachment {name}",
  "browserMaterials.delete.button": "Delete",
  "browserMaterials.delete.aria": "Delete attachment {name}",
  "browserMaterials.delete.title": "Delete attachment",
  "browserMaterials.delete.fileLabel": "Attachment to delete: {name}",
  "browserMaterials.delete.scope":
    "Deletes the attachment record and bytes in this browser; this cannot be recovered here. Copies inside earlier backups are not affected.",
  "browserMaterials.delete.shared":
    "{count} other records point to the same stored file, so only this record will be deleted and the stored bytes will remain.",
  "browserMaterials.delete.desktopWarning":
    "If a desktop resume or another record references this attachment, that reference may be missing after you import the data back into the desktop app.",
  "browserMaterials.delete.cancel": "Cancel",
  "browserMaterials.delete.confirm": "Delete attachment and file",
  "browserMaterials.delete.confirmShared": "Delete this record",
  "browserMaterials.empty.description":
    "This dataset has no attachments yet. Uploading a file saves both a user_file record and the stored bytes in this browser.",
  "browserMaterials.empty.action": "Upload attachments",
  "browserMaterials.emptyFiltered.description": "No attachment file name matches “{term}”.",
  "browserMaterials.emptyFiltered.action": "Clear filter",
  "browserMaterials.field.mime": "Type",
  "browserMaterials.field.size": "Size",
  "browserMaterials.field.source": "Source",
  "browserMaterials.field.sha256": "First 12 SHA-256 characters",
  "browserMaterials.field.createdAt": "Created at",
  "browserMaterials.source.material": "Attachments & materials",
  "browserMaterials.source.photo": "Personal photo copy",
  "browserMaterials.source.jobNote": "Job note image",
  "browserMaterials.source.candidateImage": "Candidate-job screenshot",
  "browserMaterials.source.chatAttachment": "Assistant attachment",
  "browserMaterials.source.externalResume": "External resume",
  "browserMaterials.source.greetingImage": "Greeting image",
  "browserMaterials.source.assistantDoc": "Assistant-generated file",
  "browserMaterials.source.unknown": "Unknown source",
  "browserMaterials.actionError.downloadTitle": "Could not download attachment “{name}”",
  "browserMaterials.actionError.deleteTitle": "Could not delete attachment “{name}”",
  "browserMaterials.actionError.orphanTitle": "Could not clean up stored file “{name}”",
  "browserMaterials.actionError.bytesTitle": "Stored file was not removed: {name}",
  "browserMaterials.actionError.bytesBody":
    "The user_file record was deleted, but the stored bytes could not be removed. The file is listed under pending cleanup so you can retry.",
  "browserMaterials.actionError.dismiss": "Dismiss",
  "browserMaterials.orphans.title": "Stored files awaiting cleanup",
  "browserMaterials.orphans.description":
    "Stored files with no matching user_file record (an interrupted delete or failed upload rollback). Clean them up once you are sure they are unused.",
  "browserMaterials.orphans.clean": "Clean up file",
  "browserMaterials.orphans.cleanAria": "Clean up stored file {name}",
  "browserMaterials.orphans.cleanup": "Cleaning…",
  "browserMaterials.orphans.pendingTag": "No matching record",
  "browserMaterials.toast.uploaded": "Uploaded {count} attachments",
  "browserMaterials.toast.uploadPartial":
    "Some attachments were not uploaded; check the upload results",
  "browserMaterials.toast.allDuplicate": "Files already exist",
  "browserMaterials.toast.deleted": "Deleted attachment “{name}”",
  "browserMaterials.toast.removedShared":
    "Removed attachment record “{name}”; stored bytes remain in use",
  "browserMaterials.toast.bytesCleaned": "Cleaned up stored file “{name}”",
  "browserMaterials.toast.recordDeletedBytesFailed":
    "Attachment record “{name}” was deleted, but cleanup of stored bytes failed",
  "browserMaterials.toast.alreadyRemoved":
    "Attachment record “{name}” no longer exists; the list was refreshed",
  "browserMaterials.error.uploadEmpty":
    "File “{name}” is empty and cannot be uploaded. Choose a non-empty file and try again.",
  "browserMaterials.error.uploadTooLarge":
    "File “{name}” exceeds the 25 MB limit and cannot be uploaded. Compress or split it and try again.",
  "browserMaterials.error.missingFile":
    "Stored bytes for “{name}” are missing from this browser, so it cannot be downloaded. The record remains; delete it or re-import the attachment from a backup.",
} as const;
