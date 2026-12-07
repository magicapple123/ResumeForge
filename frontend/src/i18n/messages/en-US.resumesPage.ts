// SPDX-License-Identifier: Apache-2.0
/**
 * Resume Center page (`pages/ResumesPage.tsx`) and its controlled dialogs: the filter
 * toolbar, the sort reset, batch deletion, the select-all-resumes toasts and the rename /
 * note / version-compare dialogs.
 *
 * The table and card views keep their own copy in `en-US.resumes.ts` /
 * `en-US.responsive.ts`; the batch action bar (`BatchActionBar`) belongs to another
 * batch. The batch-delete body references `common.note.trashRecovery` through the
 * `{note}` placeholder instead of restating it.
 */
const resumesPage = {
  "resumesPage.page.newResume": "New resume",
  "resumesPage.page.deliveryArchive": "Delivery archive",
  "resumesPage.filter.jobRelation": "Job association",
  "resumesPage.filter.jobRelationAria": "Filter by job association",
  "resumesPage.filter.hasJob": "Has a target job",
  "resumesPage.filter.general": "General Resume",

  "resumesPage.jobFilter.label": "Filter by job",
  /** Accessible name of the select when a job is picked: carries the **full** name for screen readers. */
  "resumesPage.jobFilter.selectedAria": "Filter by job: {job}",
  /** The only clear entry for the job filter (#4). */
  "resumesPage.jobFilter.clear": "Clear job filter",

  "resumesPage.companyFilter.label": "Filter by company",
  "resumesPage.companyFilter.placeholder": "Search companies",
  "resumesPage.companyFilter.selectedAria": "Filter by company: {company}",
  "resumesPage.companyFilter.clear": "Clear company filter",
  "resumesPage.companyFilter.noneOption": "No company",
  "resumesPage.companyFilter.count": "{count} resumes",
  "resumesPage.companyFilter.loadFailed": "Could not load the company list",
  "resumesPage.companyFilter.retry": "Retry",
  "resumesPage.jobFilter.tag": "Job: {job}",

  "resumesPage.sort.reset": "Restore default sort",

  // Grouped view (by job, CR-33 / 2026-11-26).
  "resumesPage.list.column.titleJob": "Job / Resume",
  "resumesPage.list.group.versionCount": "{count} versions",
  "resumesPage.list.group.latestVersion": "latest {title}",
  "resumesPage.list.group.deliveryCount": "{count} times",
  "resumesPage.list.group.expandVersions": "Expand {count} versions",
  "resumesPage.list.group.collapseVersions": "Collapse versions",
  "resumesPage.list.group.openJob": "Open in Job Board",
  "resumesPage.list.group.selectWhole": "Select all {count} resumes in this job",
  "resumesPage.list.group.selectVersion": "Select version {index}: {title}",
  // Multi-version group favorite aggregate badge (L-04): none / partial / all; read-only, not tabbable.
  "resumesPage.list.group.favoriteBadge.none": "No favorites yet",
  "resumesPage.list.group.favoriteBadge.all": "All favorited ({count}/{total})",
  "resumesPage.list.group.favoriteBadge.partial":
    "{count} / {total} · {count} of {total} versions favorited · expand to favorite individually",
  "resumesPage.list.group.selectionSummary":
    "{count} resumes selected ({groups} whole jobs included)",
  "resumesPage.list.group.selectionSummaryPlain": "{count} resumes selected",
  "resumesPage.list.totalGroups": "{groups} jobs · {resumes} resumes",
  "resumesPage.list.sort.company": "Sort by company",
  "resumesPage.list.sort.updated": "Sort by the latest update in each group",
  "resumesPage.list.sort.delivery": "Sort by how many times this job was applied to",

  "resumesPage.selectAll.tooltip":
    "Select all {count} matching resumes in one click (across pages, not just this page)",
  "resumesPage.selectAll.button": "Select all resumes ({count} total)",
  "resumesPage.selectAll.empty": "No Resumes match the current filter",
  "resumesPage.selectAll.tooMany":
    "The current filter matches {count} Resumes, above the 5000-per-batch limit; narrow the filter or search first",
  "resumesPage.selectAll.done":
    "Selected all {count} Resumes matching the current filter (all pages)",
  "resumesPage.batch.actions": "Bulk actions",
  "resumesPage.batch.selected": "{count} selected",
  "resumesPage.batch.export": "Export selected",
  "resumesPage.batchDelete.button": "Delete selected",
  "resumesPage.batchDelete.title": "Delete the selected resumes?",
  "resumesPage.batchDelete.body": "Delete these {count} resumes. {note}",
  "resumesPage.batchDelete.done": "Deleted {count} resumes — restore them from the Trash",

  "resumesPage.rename.title": "Rename Resume",
  "resumesPage.rename.namePlaceholder": "Resume title",
  "resumesPage.note.title": "Edit note",
  "resumesPage.note.placeholder": "The note appears in the Resume list (optional)",
  "resumesPage.diff.title": "Compare versions",
  "resumesPage.diff.baseLabel": "Base version:",
  "resumesPage.diff.againstLabel": "Compare:",
  "resumesPage.diff.againstPlaceholder": "Select a version to compare",
  "resumesPage.diff.emptyHint": "Select another Resume to see what changed.",

  "resumesPage.toast.movedToTrash": "Moved to the Trash — you can restore it there",
  "resumesPage.error.deleteFailed": "Delete failed",
  "resumesPage.error.favoriteUpdateFailed": "Could not update the favorite status",
  "resumesPage.error.batchDeleteFailed": "Batch delete failed, try again",
  "resumesPage.error.listFetchFailed": "Could not load the Resume list",
  "resumesPage.rename.required": "The resume name cannot be empty",
  "resumesPage.rename.done": "Renamed",
  "resumesPage.rename.failed": "Rename failed",
  "resumesPage.diff.failed": "Could not compare the versions",
  "resumesPage.note.saved": "Note saved",
  "resumesPage.note.saveFailed": "Could not save the note",

  // ── External resumes (item 21: read-only snapshots) ──────
  "resumesPage.external.title": "External resumes",
  "resumesPage.external.back": "Back to resume center",
  "resumesPage.external.entry": "External resumes",
  "resumesPage.external.entryWithCount": "External resumes {count}",
  "resumesPage.external.subtitle":
    "The original file and its text stay on this machine; edit it in place (each change saves a new version) and use it in the apply queue, job matching and mock interviews",
  "resumesPage.external.tag": "External",
  "resumesPage.external.upload": "Upload external resume",
  "resumesPage.external.addFromJob": "Add external resume",
  "resumesPage.external.addedToJob": "Added “{name}” and linked it to “{job}”",
  "resumesPage.external.addedToJobNoText":
    "Added “{name}” and linked it to “{job}”, but no text was extracted",
  "resumesPage.external.openList": "View",
  "resumesPage.external.empty": "No external resumes yet",
  "resumesPage.external.emptyHint":
    "Upload a PDF / Word / TXT / Markdown resume you created elsewhere: preview and edit it (each change saves a new version), run text checks, and use it for applying, job matching and mock interviews",
  "resumesPage.external.chars": "{count} chars",
  "resumesPage.external.noText": "No text extracted",
  "resumesPage.external.extractedChars": "{count} characters extracted",
  "resumesPage.external.scanStatus": "No text extracted · scanned or image-only PDF",
  "resumesPage.external.kindOther": "Other",
  "resumesPage.external.column.file": "File",
  "resumesPage.external.column.job": "Target job",
  "resumesPage.external.column.note": "Note",
  "resumesPage.external.jobMissing": "Job deleted",
  "resumesPage.external.associateJob": "Set target job",
  "resumesPage.external.jobLink.fallbackTitle": "Target job #{id} (may have been deleted)",
  "resumesPage.external.jobLink.unlink": "Unlink",
  "resumesPage.external.jobLink.set": "+ Set target job",
  "resumesPage.external.jobLink.popoverTitle": "Set target job",
  "resumesPage.external.jobLink.popoverHint":
    "Suggestions and text checks compare against the job JD",
  "resumesPage.external.jobLink.singleValueHint":
    "A resume targets one job; picking a new one replaces the current",
  "resumesPage.external.jobLink.searchPlaceholder": "Search job title / company",
  "resumesPage.external.jobLink.empty": "No matching jobs",
  "resumesPage.external.jobLink.goJobs": "Go to job board",
  "resumesPage.external.jobLink.failed": "Could not save the target job, please try again",
  /** #9: guide block on the suggestions tab when no job is linked (no request is sent). */
  "resumesPage.external.suggestions.noJobDescription":
    "Pick a target job first; suggestions compare against its JD",
  "resumesPage.external.suggestions.noJobAction": "Set target job",
  "resumesPage.external.column.created": "Uploaded",
  "resumesPage.external.column.updated": "Last updated",
  "resumesPage.external.column.actions": "Actions",
  "resumesPage.external.favorite": "Favorite",
  "resumesPage.external.unfavorite": "Remove from favorites",
  "resumesPage.external.favoriteFailed": "Could not save the favorite state, please try again",
  "resumesPage.external.note.label": "Note",
  "resumesPage.external.note.display": "Note: {note}",
  "resumesPage.external.note.add": "Add a note",
  "resumesPage.external.note.edit": "Edit note",
  "resumesPage.external.note.placeholder":
    'What this file is for, e.g. "the version sent to the client"',
  "resumesPage.external.note.saved": "Note saved",
  "resumesPage.external.note.failed": "Could not save the note, please try again",
  "resumesPage.external.note.tooLong": "A note can be at most {max} characters",
  "resumesPage.external.rename.action": "Rename",
  "resumesPage.external.rename.title": "Rename external resume",
  "resumesPage.external.rename.label": "File name",
  "resumesPage.external.rename.empty": "The name cannot be empty",
  "resumesPage.external.rename.invalidChars": 'The name cannot contain / \\ : * ? " < > |',
  "resumesPage.external.rename.tooLong": "A name can be at most {max} characters",
  "resumesPage.external.rename.done": 'Renamed to "{name}"',
  "resumesPage.external.rename.failed": "Could not rename, please try again",
  "resumesPage.external.exportOriginal": "Export original",
  /** Q5：export modal（choose the file name; bytes never change）. */
  "resumesPage.external.export.title": "Export original",
  "resumesPage.external.export.hint":
    "Only the downloaded file name changes; the file itself stays the same.",
  "resumesPage.external.export.modeOriginal": "Uploaded name",
  "resumesPage.external.export.modeCurrent": "Current name",
  "resumesPage.external.export.modeCustom": "Custom name",
  "resumesPage.external.export.originalFallback": "Name used at upload",
  "resumesPage.external.export.customPlaceholder": "Enter a name; the extension is added",
  "resumesPage.external.export.customEmpty": "The file name cannot be empty",
  "resumesPage.external.export.customInvalid": 'The file name cannot contain / \\ : * ? " < > |',
  "resumesPage.external.export.customTooLong": "A file name can be at most {max} characters",
  "resumesPage.external.export.action": "Export",
  "resumesPage.external.batchDelete.title": "Delete the {count} selected external resumes?",
  "resumesPage.external.batchDelete.done": "Deleted {count} external resumes",
  "resumesPage.external.batchDelete.partial": "Deleted {done}; {failed} could not be deleted",
  "resumesPage.external.batchDelete.failed": "Bulk delete failed, try again",
  "resumesPage.external.preview": "Preview original",
  "resumesPage.external.open": "View",
  "resumesPage.external.viewText": "View text",
  "resumesPage.external.check": "Text check",
  "resumesPage.external.useForInterview": "Use for interview",
  "resumesPage.external.noTextForInterview":
    "No text was extracted from this resume, so it cannot be reused directly; upload the original on the interview page to let the recognition pipeline handle it",
  "resumesPage.external.delete": "Delete",
  "resumesPage.external.deleted": "Deleted “{name}”",
  "resumesPage.external.deleteFailed": "Could not delete it, try again",
  "resumesPage.external.restored": "Restored “{name}”",
  "resumesPage.external.restoreFailed": "Could not restore it; restore it from the Trash manually",
  "resumesPage.external.loadFailed": "Could not load external resumes",
  // Deep link `?resume=<id>` that cannot be opened (missing / trashed / malformed):
  // one dismissible notice telling the user what to do next.
  "resumesPage.external.deepLinkMissing": "This external resume can't be opened",
  "resumesPage.external.deepLinkMissingHint":
    "It may have been deleted or moved to the Trash. Pick another one from the list below.",
  "resumesPage.external.uploadTitle": "Upload external resume",
  "resumesPage.external.uploadName": "Display name",
  "resumesPage.external.uploadNamePlaceholder": "Defaults to the file name",
  "resumesPage.external.uploadJob": "Target job (optional)",
  "resumesPage.external.uploadJobPlaceholder": "Pick the target job",
  "resumesPage.external.uploadDrop": "Drop a file here or click to choose",
  "resumesPage.external.uploadHint": "PDF / Word / TXT / Markdown / images, up to 10 MB each",
  "resumesPage.external.uploadRequired": "Choose a resume file first",
  "resumesPage.external.uploadUnsupported":
    "This file type is not supported; use PDF / Word / TXT / Markdown / image",
  "resumesPage.external.uploading": "Uploading and extracting text…",
  "resumesPage.external.uploaded": "Uploaded “{name}”",
  "resumesPage.external.uploadedNoText": "Saved “{name}” but no text was extracted",
  "resumesPage.external.uploadFailed": "Upload failed, try again",
  "resumesPage.external.detailTitle": "External resume",
  "resumesPage.external.tabOriginal": "Original",
  "resumesPage.external.tabText": "Text",
  "resumesPage.external.tabCheck": "Quality check",
  "resumesPage.external.originalUnsupported":
    "This format cannot be previewed in the browser; download it and open it locally",
  "resumesPage.external.downloadOriginal": "Download original",
  "resumesPage.external.openInNewWindow": "Open in new window",
  "resumesPage.external.textEmpty": "No text was extracted from this file",
  "resumesPage.external.textTruncated": "Only the first part of the text is stored",
  "resumesPage.external.checkHint":
    "Text-level checks only; layout and field completeness are not checked and there is no total score",
  "resumesPage.external.checkStatusOk": "OK",
  "resumesPage.external.checkStatusWarn": "Needs attention",
  "resumesPage.external.checkStatusInfo": "FYI",
  "resumesPage.external.checkNoText": "No text was extracted, so there is nothing to check",
  "resumesPage.external.revisionCheckNotice":
    "Viewing a historical revision; the check report is based on the current version",
  "resumesPage.external.checkLoading": "Checking…",
  "resumesPage.external.checkFailed": "Text check failed",
  "resumesPage.external.checkPlaceholder": "Unfinished placeholders",
  "resumesPage.external.checkQuantification": "Quantified lines",
  "resumesPage.external.checkContact": "Contact details",
  "resumesPage.external.checkLength": "Length",
  "resumesPage.external.checkWeakWording": "Weak wording",
  "resumesPage.external.checkKeywords": "Keyword coverage",
  "resumesPage.external.checkPlaceholderDetail": "{count} unfinished markers found",
  "resumesPage.external.checkPlaceholderOk": "No unfinished markers found",
  "resumesPage.external.checkQuantificationDetail":
    "{count} of {total} lines contain numbers or percentages ({ratio}%)",
  "resumesPage.external.checkContactDetail": "{count} contact details found",
  "resumesPage.external.checkContactMissing": "No phone number or email found",
  "resumesPage.external.checkLengthDetail": "{chars} chars in {lines} lines (~{pages} pages)",
  "resumesPage.external.checkWeakWordingDetail":
    "{count} of {total} lines start with weak wording such as “was responsible for” ({ratio}%)",
  "resumesPage.external.checkWeakWordingOk": "No weak wording found",
  "resumesPage.external.checkKeywordsDetail":
    "{matched} of {target} target keywords covered ({ratio}%)",
  "resumesPage.external.checkKeywordsMissing": "Missing: {words}",
  "resumesPage.external.lineWithText": "Line {line}: {text}",
  "resumesPage.external.searchPlaceholder": "Search file name, job or body text",
  "resumesPage.external.total": "{count} resumes",
  "resumesPage.external.filteredTotal": "{count} matching resumes",
  "resumesPage.external.sortFallbackCreated":
    "The last-updated column is hidden on narrow screens; sorted by upload time",
  "resumesPage.external.noMatches": "No matching external resumes",
  "resumesPage.external.clearFilters": "Clear filters",
  "resumesPage.external.uploadFiltersCleared": "Filters cleared to show the uploaded resume",
  "resumesPage.external.group.count": "{count} resumes",
  "resumesPage.external.group.matched": "{matched} matched / {total} total",
  "resumesPage.external.group.latest": "Updated · {name}",
  "resumesPage.external.group.latestWithTime": "Updated · {name} · {time}",
  "resumesPage.external.group.expand": "Expand the resumes for this job",
  "resumesPage.external.group.collapse": "Collapse the resumes for this job",
  "resumesPage.external.group.expandLabel": "Expand",
  "resumesPage.external.group.collapseLabel": "Collapse",
  "resumesPage.external.group.favoriteBadge.none": "No favorites out of {total}",
  "resumesPage.external.group.favoriteBadge.partial": "{count} of {total} favorited",
  "resumesPage.external.group.favoriteBadge.all": "All {total} favorited",
  "resumesPage.external.selectPage": "Select every external resume on this page",
} as const;

export default resumesPage;
