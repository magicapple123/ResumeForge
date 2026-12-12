// SPDX-License-Identifier: Apache-2.0
/**
 * English copy for in-app editing and version history of an external resume (issue #5).
 *
 * Key set and placeholders mirror `zh-CN.externalEdit.ts` one to one; the suffix of
 * `externalEdit.reason.*` and `externalEdit.revisions.source.*` is the backend protocol
 * value, so those keys are never renamed on this side.
 */

const externalEdit = {
  // ── Tabs ───────────────────────────────────────────────────
  "externalEdit.tab.edit": "Edit",
  "externalEdit.tab.revisions": "Version history",
  "externalEdit.tab.suggestions": "Suggestions",

  // ── Beta badge (Q4: editing / version history are experimental) ──
  "externalEdit.beta.tag": "Beta",
  "externalEdit.beta.tooltip":
    "Experimental: still being tested, may be unstable and results may not be ideal.",
  "externalEdit.beta.editAlert":
    "The original file stays untouched; every edit saves a new version, and the edited result may not look ideal.",
  "externalEdit.beta.revisionsAlert":
    "Version history is still experimental and may be unstable; please confirm the content before restoring.",

  // ── Loading the edit units / capability probe ──────────────
  "externalEdit.blocksLoading": "Checking what can be edited in this file…",
  "externalEdit.blocksFailed": "Could not read the editable units of this file",
  "externalEdit.blocksFailedHint":
    "The network or the service may be temporarily unavailable. The original file is untouched, so you can retry.",
  // 404 gets its own wording: the original file really is gone, and saying
  // "the original file is untouched" there would contradict itself.
  "externalEdit.blocksMissingTitle": "The original file is no longer on this machine",
  "externalEdit.blocksMissingHint":
    "The original file of this resume is gone from this machine (it may have been moved or deleted), so it cannot be edited here. Upload this resume again, or open Version history and download a version that still works.",
  "externalEdit.blocksEmpty": "No editable text was found in this file",
  "externalEdit.unsupported.title": "This file cannot be edited in the app",
  "externalEdit.unsupported.hint":
    "Scanned files, PDFs with outlined (vectorised) text, encrypted PDFs and PDFs with form fields cannot be edited here. Download the original, edit it with a local tool, then upload it again.",
  "externalEdit.download": "Download original",
  "externalEdit.blockWarnings": "Read these notes before editing",
  "externalEdit.previewLoading": "Rendering the original pages…",
  "externalEdit.previewFailed": "The original pages could not be rendered",

  // ── Left side: selection ───────────────────────────────────
  "externalEdit.hint.pdf":
    "The original page is on the left. Click the passage you want to change (dashed blocks cannot be edited; the reason is listed below). Then press Apply on the right.",
  "externalEdit.hint.docx":
    "Click any passage on the left, then edit it on the right. Text inside tables is not supported yet.",
  "externalEdit.hint.text": "The whole document is one editable unit. Edit it on the right.",
  "externalEdit.hint.pick": "Click a passage on the left first, then edit it on the right.",
  "externalEdit.block.label": "Page {page} · passage {index}",
  "externalEdit.block.labelNoPage": "Passage {index}",
  "externalEdit.block.empty": "(this passage has no text)",
  "externalEdit.notEditableTitle": "This block cannot be edited",
  "externalEdit.notEditableList": "These blocks cannot be edited (the reason is shown)",

  // ── Right side: form ──────────────────────────────────────
  "externalEdit.textarea.label": "New text",
  "externalEdit.textarea.placeholder": "Press Apply to save the change as a new version",
  "externalEdit.chars": "{count} characters",
  "externalEdit.fontSize": "{size} pt type",
  "externalEdit.apply": "Apply",
  "externalEdit.unchanged": "No change yet",
  "externalEdit.emptyText": "The text cannot be empty. To remove this passage, use a local tool.",
  "externalEdit.applyFailed": "The change was not applied",
  // #11 save-time budget: three states from the server after a 300ms pause.
  "externalEdit.budget.checking": "Checking how much room this takes…",
  "externalEdit.budget.unknown": "Could not estimate; you can still save",
  "externalEdit.budget.fits": "Fits at the original size",
  "externalEdit.budget.fitsLines": "Fits at the original size · about {lines} more lines",
  "externalEdit.budget.scaled": "Font will shrink to {percent}% to fit",
  "externalEdit.budget.overflow": "Overflows by {delta} pt · content below can move down on save",
  "externalEdit.budget.confirmTitle": "This does not fit",
  "externalEdit.budget.confirmBody": "Move the content below down by {delta} pt",
  "externalEdit.budget.confirmOk": "Move down and save",
  "externalEdit.budget.confirmCancel": "Back to edit",
  "externalEdit.timeout.title": "This request timed out",
  "externalEdit.timeout.hint":
    "The server may already have saved a new version. Check Version history first: if a new entry appeared, that is the result of this attempt; if not, you can retry.",
  "externalEdit.timeout.openHistory": "Open version history",
  "externalEdit.health.damagedTitle": "This version may be damaged",
  "externalEdit.health.damagedHint":
    "The text is split into many single-character blocks, which usually means a failed move left the page broken. Restore the previous version from Version history, then continue editing.",
  "externalEdit.health.restore": "Open version history",
  "externalEdit.keepFormatHint":
    "PDF editing overwrites the text in place: the system Chinese font is used instead of the original one, the block re-wraps to its original width, and the page count and everything else stay the same.",

  // ── Reasons a block is not editable (suffix = backend code) ─
  "externalEdit.reason.pdf_block_not_found": "This block no longer exists. Refresh and try again.",
  "externalEdit.reason.pdf_block_not_editable":
    "This block is not plain text (text inside tables, images or layout elements).",
  "externalEdit.reason.pdf_block_rotated":
    "This block is rotated or skewed; only horizontal text is supported.",
  "externalEdit.reason.pdf_block_missing_glyphs":
    "The font of this block has no glyphs for the new text.",
  "externalEdit.reason.pdf_page_rotated": "This page is rotated, which is not supported yet.",
  "externalEdit.reason.pdf_erase_failed":
    "The old glyphs could not be located inside the file, so the edit was aborted to avoid damaging the page.",
  "externalEdit.reason.pdf_edit_verify_failed":
    "The post-edit self-check failed (content below may have been overwritten), so nothing was saved.",
  "externalEdit.reason.pdf_parse_failed":
    "This PDF could not be parsed, so its text cannot be located.",
  "externalEdit.reason.pdf_encrypted": "This PDF is encrypted.",
  "externalEdit.reason.pdf_form_fields":
    "This PDF contains fillable form fields, which are not supported yet.",
  "externalEdit.reason.pdf_no_text_layer":
    "This PDF has no text layer (it is a scan or a pure image).",
  "externalEdit.reason.pdf_outlined_text":
    "The text of this PDF has been outlined into shapes, so it cannot be edited.",
  "externalEdit.reason.pdf_unsupported":
    "This PDF uses a format that is outside the supported range.",
  "externalEdit.reason.docx_text_in_table":
    "This passage is inside a table; editing it could break the table layout.",
  "externalEdit.reason.docx_paragraph_not_editable":
    "This passage has no editable text (image, blank paragraph or field code).",
  "externalEdit.reason.edit_unsupported_kind": "This file type cannot be edited in the app.",
  "externalEdit.reason.unknown": "This block cannot be edited in the app.",

  // ── Version history ──────────────────────────────────────
  "externalEdit.revisions.loading": "Loading version history…",
  "externalEdit.revisions.failed": "Could not load the version history",
  "externalEdit.revisions.empty": "No earlier versions: this file only has its current version.",
  "externalEdit.revisions.chars": "{count} characters",
  "externalEdit.revisions.hasText": "Text extracted",
  "externalEdit.revisions.noText": "No text extracted",
  "externalEdit.revisions.current": "Current version",
  "externalEdit.revisions.currentActive": "In use · cannot be restored",
  "externalEdit.revisions.suspicious": "May be damaged",
  "externalEdit.revisions.suspiciousHint":
    "This version has far more characters than the previous one (or lost its text layer). The layout may be broken; compare it before restoring the previous version.",
  "externalEdit.revisions.sameFile": "Same content as current",
  "externalEdit.revisions.restore": "Restore this version",
  "externalEdit.revisions.restoreRequest": "Restore…",
  "externalEdit.revisions.restoreFailed": "Restore failed",
  "externalEdit.revisions.restored":
    "This version has been restored as a new version. Older versions are never deleted.",
  "externalEdit.revisions.restoreInitial": "Restore original",
  "externalEdit.revisions.restoreInitialCurrent": "This is the originally uploaded version",
  "externalEdit.revisions.restoreInitialMissing":
    "The originally uploaded version is no longer in history",
  "externalEdit.revisions.restoreInitialConfirmTitle": "Restore the original?",
  "externalEdit.revisions.restoreInitialConfirmBody":
    "The originally uploaded file will be saved as a new version and become the current one. History stays intact; you can go back to this version later.",
  "externalEdit.revisions.restoreInitialOk": "Restore original",
  "externalEdit.revisions.source.upload": "Upload",
  "externalEdit.revisions.source.edit": "Edit",
  "externalEdit.revisions.source.restore": "Restore",
  "externalEdit.revisions.source.recognize": "Recognized",
  "externalEdit.revisions.source.unknown": "Other",
  "externalEdit.revisions.groupToday": "Today",
  "externalEdit.revisions.groupYesterday": "Yesterday",
  "externalEdit.revisions.groupEarlier": "Earlier",
  "externalEdit.revisions.groupCount": "{count} versions",
  "externalEdit.revisions.unchangedRun": "{count} unchanged versions · {from}, {to}",

  // ── #36: version summary and manual cleanup ──────────────
  "externalEdit.revisions.summary": "{count} versions · {size} used",
  "externalEdit.revisions.cleanup": "Clean up",
  "externalEdit.revisions.cleanupSelected": "{count} selected",
  "externalEdit.revisions.cleanupConfirmTitle": "Delete these old versions?",
  "externalEdit.revisions.cleanupConfirmBody":
    "Delete the {count} selected old versions. The current, original and referenced versions are kept.",
  "externalEdit.revisions.cleanupOk": "Delete versions",
  "externalEdit.revisions.cleanupDone": "Deleted {count} old versions",
  "externalEdit.revisions.cleanupFailed": "Could not clean up old versions",
  "externalEdit.revisions.blocked.current": "Current version cannot be deleted",
  "externalEdit.revisions.blocked.original": "Original upload cannot be deleted",
  "externalEdit.revisions.blocked.referenced": "Used by an application, cannot be deleted",
  "externalEdit.revisions.refCount": "Referenced by {count} applications",

  // ── Detail modal (T10) ───────────────────────────────────
  // #15: the old copy ("The original is always kept…") sat right next to the
  // Original tab and read as "this page is the untouched upload". It is not.
  "externalEdit.detail.hint":
    "Editing saves a new version; the first uploaded version stays in Version history, and the Original tab shows the current version.",

  // ── Original viewer toolbar (T10: pdf.js canvas + own toolbar) ─
  "externalEdit.original.loading": "Rendering the original pages…",
  "externalEdit.original.failed": "The original could not be rendered",
  "externalEdit.original.page": "Page {page} / {total}",
  "externalEdit.original.prev": "Previous page",
  "externalEdit.original.next": "Next page",
  "externalEdit.original.zoomIn": "Zoom in",
  "externalEdit.original.zoomOut": "Zoom out",
  "externalEdit.original.fitWidth": "Fit width",
  "externalEdit.original.zoom": "{percent}%",
  "externalEdit.original.scanHint":
    "This scan has no text layer: the page is shown as is, and in dark mode it is only dimmed, not inverted.",
  "externalEdit.original.darkHint":
    "In dark mode pages of text are inverted; photos inside the original keep their colours.",

  // ── Multi-format preview (T10: DOCX / TXT / MD / .doc) ───
  "externalEdit.preview.docxFooter":
    "Structural preview: rebuilt from Word paragraphs. Fonts, columns and charts will differ from the original.",
  "externalEdit.preview.markdownFooter":
    "Light preview: only headings, lists and bold are rendered.",
  "externalEdit.preview.textFooter":
    "The text is shown in a monospace font, keeping line breaks and spaces.",
  "externalEdit.preview.docHint":
    "Legacy .doc files cannot be previewed here. Open the file in Word, save it as .docx and upload it again.",
  "externalEdit.preview.empty": "This file has no paragraphs to show.",
  "externalEdit.preview.failed": "No previewable paragraphs could be read from this file",

  // ── Block-list editing (T11) ─────────────────────────────
  "externalEdit.blocks.count": "{editable} of {total} passages are editable",
  "externalEdit.block.roleTitle": "Heading",
  "externalEdit.block.roleBody": "Body",
  "externalEdit.block.locked": "Locked",
  "externalEdit.panel.original": "Original",
  "externalEdit.panel.newText": "Change to",
  "externalEdit.panel.origChars": "{count} characters originally",
  "externalEdit.panel.tooWide": "May be wider than the original block",
  "externalEdit.reset": "Reset",
  "externalEdit.success.title": "Version {version} created · {chars} characters",
  "externalEdit.success.titleNoVersion": "New version created · {chars} characters",
  "externalEdit.success.hint": "The original is untouched; the change lives in the new version.",
  "externalEdit.success.viewOriginal": "View the updated original",
  "externalEdit.success.viewText": "View the text",

  // ── Version history: preview / diff / confirmation (T12) ──
  "externalEdit.revisions.preview": "Preview",
  "externalEdit.revisions.previewHint":
    "The preview shows the original of that version and does not change the current one.",
  "externalEdit.revisions.previewCurrentHint":
    "The current version is the one on the Original tab.",
  "externalEdit.revisions.previewUnsupported":
    "This version can only be viewed after downloading it (non-PDF history is not previewed in the app).",
  "externalEdit.revisions.diff": "{delta} vs previous",
  "externalEdit.revisions.first": "First version",
  "externalEdit.revisions.confirmTitle": "Restore this version?",
  "externalEdit.revisions.confirmBody":
    "Its content is saved as a new version and becomes the current one. No version is ever deleted.",
  "externalEdit.revisions.confirmOk": "Restore",
  "externalEdit.revisions.confirmCancel": "Cancel",
  "externalEdit.revisions.compare": "Compare",
  "externalEdit.revisions.compareHint":
    "See the text of this version side by side with the current one.",

  // ── Original vs new comparison (T12) ──────────────────────
  "externalEdit.compare.left": "This version · {time}",
  "externalEdit.compare.right": "Current version",
  "externalEdit.compare.added": "{count} line(s) added",
  "externalEdit.compare.removed": "{count} line(s) removed",
  "externalEdit.compare.same": "Both versions have the same text",
  "externalEdit.compare.loading": "Loading the text of this version…",
  "externalEdit.compare.failed": "Could not load the text of this version",
  "externalEdit.compare.noText":
    "This version has no extracted text, so a line-by-line comparison is not possible; try the original preview.",
  "externalEdit.compare.tooLarge":
    "The text is too long (more than {limit} lines on one side), so the line-by-line comparison was skipped; use the original preview or restore directly.",
  "externalEdit.compare.restoreHint":
    "Restoring writes a new version; no earlier version is deleted.",

  // ── Viewing a past version (T12: text and preview follow it) ─
  "externalEdit.versionView.notice":
    "Viewing a past version ({time}). The current version is unchanged.",
  "externalEdit.versionView.noticeNoTime":
    "Viewing a past version. The current version is unchanged.",
  // #15: the notice names the source with the same `revisions.source.*` labels as the
  // version bar, so the two places cannot describe the same version differently.
  "externalEdit.versionView.noticeWithSource":
    "Viewing a past version ({source} · {time}). The current version is unchanged.",
  "externalEdit.versionView.noticeSourceNoTime":
    "Viewing a past version ({source}). The current version is unchanged.",
  "externalEdit.versionView.back": "Back to current version",
  "externalEdit.versionView.textLoading": "Loading the text of this version…",
  "externalEdit.versionView.textFailed": "Could not load the text of this version",
  "externalEdit.versionView.noText": "This version has no extracted text.",
  // Edit tab while viewing a past version: edits always land on the current one.
  "externalEdit.editCurrentVersionHint":
    "You are viewing a past version. Edits here apply to the current version; that version stays unchanged.",

  // ── Version bar on the Original tab (#15: which version is this?) ─
  "externalEdit.versionBar.current": "Current version",
  "externalEdit.versionBar.currentEdited": "Current version · after text edits",
  "externalEdit.versionBar.currentRestored": "Current version · restored from history",
  "externalEdit.versionBar.currentRecognized": "Current version · created by text recognition",
  // The upload branch never says "current": this page *is* the uploaded file.
  "externalEdit.versionBar.uploaded": "The version you uploaded",
  "externalEdit.versionBar.savedAt": "Saved {time}",
  "externalEdit.versionBar.viewUploaded": "View the first uploaded version",
  // Honest wording for when the first upload has already been cleaned up (#36).
  "externalEdit.versionBar.viewEarliest": "View the earliest version",
  "externalEdit.versionBar.viewFailed": "Could not read the version history. Please try again.",

  // ── Edit page: original column (T11) ──────────────────────
  "externalEdit.blockPreview.title": "Original (current passage)",
  "externalEdit.blockPreview.page": "Page {page}",
  "externalEdit.blockPreview.textFoot":
    "This format has no page geometry, so only this passage is outlined here.",
  "externalEdit.blockPreview.zoomHint": "Double-click to fit width",

  // ── Role-fit suggestions (#22: advice only, no auto rewrite) ─
  "externalEdit.suggestions.loading": "Generating suggestions against the role…",
  "externalEdit.suggestions.failed": "Could not generate suggestions",
  "externalEdit.suggestions.empty": "No improvements to suggest for now",
  "externalEdit.suggestions.goEdit": "Edit this",
  "externalEdit.suggestions.editDisabledHint":
    "Editing is off. You can enable it in Settings → Experimental features.",
  "externalEdit.suggestions.locateFailed":
    "Could not locate this passage in the current version; find it manually in the list on the left.",
  "externalEdit.suggestions.priorityHigh": "High",
  "externalEdit.suggestions.priorityMedium": "Medium",
  "externalEdit.suggestions.priorityLow": "Low",
  // Q3: explain first, then start (never auto-run). External resumes have no one-click adopt.
  "externalEdit.suggestions.intro.title": "Generate job-tailored suggestions",
  "externalEdit.suggestions.intro.body":
    "Reads this external resume and the linked job JD and asks the model once for itemized suggestions; takes 10–60 s, and you can close the window meanwhile.",
  "externalEdit.suggestions.action.start": "Start generating",
  "externalEdit.suggestions.scanning.elapsed": "Generating suggestions… {seconds}s elapsed",
  "externalEdit.suggestions.scanning.hint": "You can close this window; generation continues",
  "externalEdit.suggestions.action.cancel": "Cancel generation",
  "externalEdit.suggestions.action.regenerate": "Generate again",
  // Q-29: suggestions can be copied wholesale for other agents; single item and
  // "copy all" share one formatter.
  "externalEdit.suggestions.copy.headerCompany":
    "[Resume suggestions] {title} · Target: {company} · {job}",
  "externalEdit.suggestions.copy.headerJob": "[Resume suggestions] {title} · Target: {job}",
  "externalEdit.suggestions.copy.suggestionLabel": "Suggestion: ",
  "externalEdit.suggestions.copy.evidenceLabel": "Evidence: ",
  "externalEdit.suggestions.copy.single": "Copy this suggestion",
  "externalEdit.suggestions.copy.all": "Copy all",
  "externalEdit.suggestions.copy.success": "Copied",
  "externalEdit.suggestions.copy.failed": "Copy failed — select the text manually",

  // ── Quality check (Q3: text check / risk scan / ATS) ───────
  "externalEdit.quality.tabText": "Text check",
  "externalEdit.quality.tabRisk": "Risk scan",
  "externalEdit.quality.tabAts": "ATS check",
  "externalEdit.quality.atsNotice":
    "An external resume is plain text: only format and keyword checks that text can prove are scored; position and date ranges are not.",

  // ── Scanned / image resume text recognition (#31) ──────────
  "externalEdit.recognize.action": "Recognize text",
  "externalEdit.recognize.busy": "Recognizing text…",
  "externalEdit.recognize.hint":
    "Scanned files and images have no text layer; OCR or a vision model can extract the text, which you should check against the original.",
  "externalEdit.recognize.disabledHint":
    "No recognition model is configured yet. Set up a large model or the DeepSeek Key in Settings first.",
  "externalEdit.recognize.settings": "Go to Settings",
  "externalEdit.recognize.done":
    "Recognized {chars} characters and saved a new version; check it against the original.",
  "externalEdit.recognize.failed": "Text recognition failed",
  "externalEdit.recognize.taskLabel": "Recognize external resume text",
  "externalEdit.recognize.stopNote":
    "Stopping only guarantees no further model step: the OCR stage runs in a third-party engine and cannot be cut mid-flight; anything it already read is discarded.",
  "externalEdit.recognize.caution":
    "Machine recognition, please verify: the text was extracted by OCR or a vision model and may contain errors or omissions. Check it against the original.",
};

export default externalEdit;
