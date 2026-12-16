// SPDX-License-Identifier: Apache-2.0
/** Usage guide copy (continued): resume / assistant / data backup / quick start / modal chrome — split out of the userGuide pack on 2026-10-28. */
/**
 * User guide: the title, intro, points and action button of each of the eight steps, plus the
 * first-launch “Quick start” cards and the dialog's own buttons.
 *
 * The data files (features/user-guide/*.ts, quickStartPaths.ts) only hold `userGuide.*` keys.
 * The `**emphasis**` markers are kept as written — `UserGuideModal` renders them as bold — and
 * names of on-screen controls are quoted with “ ” to match how the UI labels them.
 */
const userGuideFlow = {
  // ── Step 1 · Build a Resume (resumeSteps.ts) ──
  "userGuideFlow.resume.step1.title": "Build a Resume",
  "userGuideFlow.resume.step1.heading": "Generate for a Job, or write a general one",
  "userGuideFlow.resume.step1.description":
    "Enter the Resume flow from a Job, preview it, change just the spot you clicked or rewrite broadly with “Manual editing”, then keep a history record and export. The same center also holds Resumes made elsewhere: opening one lands on the original preview; you can read the extracted text, Job-tailored suggestions, and recognize text from scanned files into a new version. In-place editing and version history for external resumes are experimental, off by default: enable them in the “Experimental features” settings card, and turning them off hides the entries without deleting existing revisions.",
  "userGuideFlow.resume.step1.point1.lead": "Three ways in",
  "userGuideFlow.resume.step1.point1.text":
    "“AI generate” in this page's header is not tied to a Job and produces a general Resume (it takes the sections in the Current Plan, without filtering by direction); “New Resume” is the hand-written entry pre-filled from the Current Plan, and its tabs show only that Plan's sections; AI generation entered from a Job detail filters the Profile by that Job and lets you choose how much polish to apply.",
  "userGuideFlow.resume.step1.point2.lead": "Long CV",
  "userGuideFlow.resume.step1.point2.text":
    "“Document mode” in the generate dialog offers “Standard Resume” (1–3 pages) or “Long CV” (up to 10). Long CV is only an explicitly chosen page strategy — it never switches on its own; going over the limit is reported honestly, without shrinking the font.",
  "userGuideFlow.resume.step1.point3.lead": "For this generation",
  "userGuideFlow.resume.step1.point3.text":
    "“Career scenario (for this generation)” in the generate dialog is off by default; once you turn it on and pick a scenario, the server sends only the allowed dimensions of expression and freezes a snapshot (no name or contact details; employment status is not sent by default). With it off, the request is exactly the same as in older versions.",
  "userGuideFlow.resume.step1.point4.lead": "General Resume",
  "userGuideFlow.resume.step1.point4.text":
    "For when the direction is not settled yet: it is not tied to a Job — the entry is “New Resume” in this page's header (titled “Write a general Resume from scratch”), pre-filled from the Current Plan; tabs, tab names and visible fields are frozen from the Plan at creation, so later Plan changes do not affect this Resume. Another window changing the Profile or switching Plan refreshes it automatically; unsaved changes trigger a keep-or-overwrite question first. Saving writes only this Resume and leaves the Profile alone.",
  "userGuideFlow.resume.step1.point5.lead": "Fill from the Profile",
  "userGuideFlow.resume.step1.point5.text":
    "At the top of the middle column, the “Fill from my Profile” button only fetches the Current Plan projection when opened: once an entry is selected the menu lists only candidates that can fill it (de-duplicated by source) and the button shows that entry name; with nothing selected it reads “Add from my Profile” and lists everything. Picking one fills only the empty fields of its entry — nothing is duplicated or overwritten. Reopen it after Profile changes or a Plan switch to get fresh candidates.",
  "userGuideFlow.resume.step1.point6.lead": "Generation runs in the background",
  "userGuideFlow.resume.step1.point6.text":
    "The dialog shows a stage bar — “Organize material → Select material → Call the model → Validate and repair → Done” — and a live “N characters received” count. There is no percentage, because the model emits text token by token and the total length is unknown.",
  "userGuideFlow.resume.step1.point7.lead": "You can close the dialog",
  "userGuideFlow.resume.step1.point7.text":
    "Generation continues after you close the dialog. Select the task name in the top task bar or Background tasks to return to its page and view progress. The completion notification opens the result.",
  "userGuideFlow.resume.step1.point8.lead": "Length and font size",
  "userGuideFlow.resume.step1.point8.text":
    "Before generating you can pick a maximum length (1–3 A4 pages) and a font size (5–18px in 0.1px steps; below 8px you are warned it may not print legibly), defaulting to one page at the standard size; “Font” next to it picks a downloaded or imported font for this Resume (the built-in Source Han Sans must be downloaded in Settings first).",
  "userGuideFlow.resume.step1.point9.lead": "Field language",
  "userGuideFlow.resume.step1.point9.text":
    "Before exporting, “Field language” in the typography settings changes only section headings and field names (such as Education / Skills) — it never translates what you wrote (use the bilingual view for that).",
  "userGuideFlow.resume.step1.point10.lead": "Layout diagnosis",
  "userGuideFlow.resume.step1.point10.text":
    "Above the preview you see what percentage of the page the body **takes up**, plus the order in which to fix things; for a multi-page Resume, check whether the last page is too empty.",
  "userGuideFlow.resume.step1.point11.lead": "Fit to one page",
  "userGuideFlow.resume.step1.point11.text":
    "The button only appears when the content does not fit: it tightens step by step — “page margins → block spacing → line height → font size” — and **stops as soon as it fits**, never shrinking the text to the minimum in one go.",
  "userGuideFlow.resume.step1.point12.lead": "How small it goes",
  "userGuideFlow.resume.step1.point12.text":
    "**Fit to one page** shrinks the font to 11px at most (the slider can go smaller, down to 5px); if the typography settings are already at their tightest and it still does not fit, it says so instead of pretending to succeed.",
  "userGuideFlow.resume.step1.point13.lead": "Research Resume",
  "userGuideFlow.resume.step1.point13.text":
    "The middle column of the Workbench has Academic output, Research projects and Intellectual property: title, author order and your own marker, publication status (under review is never written as published), DOI / link. “Document mode” in the left column switches Long CV (up to 10 pages; a standard Resume is 1–3).",
  "userGuideFlow.resume.step1.point14.lead": "Languages are their own section",
  "userGuideFlow.resume.step1.point14.text":
    "Languages are a separate section in the Resume (the Workbench's left column has its own “Languages” tab too), shown per language (level · certificate · score) with the date obtained as a trailing note, no longer folded into Skills; if the model omits it, the backend restores it from the Profile.",
  "userGuideFlow.resume.step1.point15.lead": "Layout optimization",
  "userGuideFlow.resume.step1.point15.text":
    "Below the “Layout diagnosis” card in the preview you can optimize by condition: first set “keep font size / minimum page margin / target length”, then review up to 3 candidate plans (which parameters changed, how much overflow was removed, readability impact); “Apply this plan” writes the values back into the sliders and never quietly shrinks the font.",
  "userGuideFlow.resume.step1.point16.lead": "Content trims",
  "userGuideFlow.resume.step1.point16.text":
    "Besides tightening typography, layout optimization offers content-level candidates: merge duplicate entries, delete duplicate bullets, merge short bullets, and trim low-relevance bullets when there is a Job signal; each candidate lists its changes, you review the diff and only confirm writes it (undoable), and when there is no plan it explains why.",
  "userGuideFlow.resume.step1.point17.lead": "Source and fact lock",
  "userGuideFlow.resume.step1.point17.text":
    "“Source check” in the Workbench's left column shows the source chain, link coverage and whether links are stale; you can also create or remove source links for the selected content, add a manual source, inspect impact and revisions, and “Adopt latest source” writes the updated text back into the Resume (with a revision conflict check). The fact lock still applies: AI rewrites that touch locked values are rejected with the values listed, while manual editing is unrestricted.",
  "userGuideFlow.resume.step1.point18.lead": "Outbound preview and usage",
  "userGuideFlow.resume.step1.point18.text":
    "Settings shows “Preview before sending” (what goes out this time: target service, material categories, attachments, excluded fields and the text) and “Model usage” (calls and tokens per task / model; unknown tokens are not counted as 0); the preview text lives in memory only and never touches disk.",
  "userGuideFlow.resume.step1.point19.lead": "Resume structure",
  "userGuideFlow.resume.step1.point19.text":
    "“Resume structure” in the Workbench's left column groups content by section → entry → placement: drag to reorder, drop a field into another placement group to move it on paper, and copy, hide, lock content or lock layout; the top can search, collapse entries and reorder sections. “Entry field layout” sits below it; the not-included list starts collapsed with its count only and expands to “Add to Resume”. Hidden content goes into no export.",
  "userGuideFlow.resume.step1.point20.lead": "Save conflicts",
  "userGuideFlow.resume.step1.point20.text":
    "When saving in the “Resume Workbench”, if the same Resume has been changed in another window you are first asked to choose “use the newest / compare differences / save a copy” — it **never overwrites** someone else's changes.",
  "userGuideFlow.resume.step1.point21.lead": "Check",
  "userGuideFlow.resume.step1.point21.text":
    "“Check” in the Workbench action bar checks content, typography and the export output on three levels, grades problems and offers a way to fix each, and can re-check afterwards; it also checks key links and export redaction, and verifies before export against the same snapshot digest the server uses.",
  "userGuideFlow.resume.step1.point22.lead": "Pro view",
  "userGuideFlow.resume.step1.point22.text":
    "The canvas toolbar offers full page / fit width / 100% zoom, paging, guides and a grayscale proof; “Commands” or Cmd/Ctrl+Shift+P opens the command palette, and workspace presets only toggle panel visibility; “Photo crop” changes framing only — the original is untouched and can be restored, and the parameters are saved with this Resume; an uncropped photo keeps its aspect ratio instead of being forced into a square.",
  "userGuideFlow.resume.step1.point23.lead": "Undo and redo",
  "userGuideFlow.resume.step1.point23.text":
    "“History” in the Workbench's left column undoes or redoes step by step: content, typography and structural actions each record a step (consecutive typing is merged into one); clicking a step shows its summary, and the actual rollback is “Undo”. ⌘/Ctrl+Z and ⇧⌘/Ctrl+Z work too; dragging a slider only updates the preview and records one step on release, so one “Undo” goes back before the whole drag.",
  "userGuideFlow.resume.step1.point24.lead": "Local typography",
  "userGuideFlow.resume.step1.point24.text":
    "The Workbench's left column is grouped by the v2 model into “Template / Page setup / Styles”: the “Styles” group sets font family and size, letter and line spacing, page margins and appearance colors; properties you never set follow the template and can each be reset to inherit again. Selected body text can use the link button (italic has been removed). Photo size spans 40%–240% (100% is the classic baseline); photo, name size, section-title size and entry gap are absolute sizes independent of the template and stay unchanged across templates; “Skills per row” caps how many tags share a row (1–4) and gives long entries a full row.",
  "userGuideFlow.resume.step1.point45.lead": "Field-level typography",
  "userGuideFlow.resume.step1.point45.text":
    "Right-click any field chip in the middle column and choose “Adjust typography”: the popover groups collapse and show an adjusted count, and a footer button restores the scope to follow the template; indent moves the bullet together with the text in both draft and exact modes. Color, line height, indent, bullet, alignment and letter spacing stay in the popover, while font size, bold and paragraph spacing remain under the left-column “Styles” group.",
  "userGuideFlow.resume.step1.point46.lead": "Entry field positions",
  "userGuideFlow.resume.step1.point46.text":
    "Each entry in the Workbench's middle column is a three-zone card: title and metadata / gray short fields (before and after the body) / body. Drag a field anywhere: Title line, Metadata, Gray fields before body, Gray fields after body, Body, or Hidden (data kept, not printed); you can also pick it from the field position dropdown. The entry head has three layouts: Side by side / Stacked / Metadata first. Gray fields can be tuned per section or per entry with 1–3 columns, alignment and column gap; a field set to “Full row” takes a row of its own. Click a field to open its editor and click it again to close (Esc works too); fields no longer show visible hide/delete buttons—their actions live in the field context menu (Shift+F10); an entry's hide/remove actions live in the entry head's context menu, and a hidden field returns to its previous position when shown again.",
  "userGuideFlow.resume.step1.point25.lead": "Pagination",
  "userGuideFlow.resume.step1.point25.text":
    'Set section-level "Start on new page" in the Layout group; entry-level breaks live in the Structure tab with a summary you can clear. Breaks apply only in exact preview and exports; the pagination report measures real PDF pages.',
  "userGuideFlow.resume.step1.point26.lead": "Expression library",
  "userGuideFlow.resume.step1.point26.text":
    "The Workbench's left column has an “Expression library” tab: save reusable wording, search by keyword / type / language / Job tag, and insert it where you choose (it creates a new object, which is selected automatically so you can keep editing); deleting moves it to Trash with an undo in the Toast.",
  "userGuideFlow.resume.step1.point27.lead": "Named versions",
  "userGuideFlow.resume.step1.point27.text":
    "“Versions” at the top of the Workbench saves immutable named versions: freeze, compare, restore — restoring creates a new current version while history and applied records stay unchanged. “Job variants” are edited independently with optional path syncing; a variant can also keep its own typography and be exported as a variant. To adjust expression for a career scenario, derive a scenario variant on the “Job variants” page first, then generate candidates, review the differences and adopt — the source Resume is never rewritten.",
  "userGuideFlow.resume.step1.point28.lead": "Bilingual versions",
  "userGuideFlow.resume.step1.point28.text":
    "The Workbench's left column has a “Bilingual versions” tab: compare columns, click “Generate translation candidates”, tick and adopt — only that language variant is written, the main Resume is not replaced; fixed renderings go into the “Glossary”. “Open this translation in the workbench” opens a read-only preview with the effective layout; closing it touches neither the main Resume nor unsaved state.",
  "userGuideFlow.resume.step1.point29.lead": "Rewrite a passage",
  "userGuideFlow.resume.step1.point29.text":
    "In “Manual editing”, **select the text to change → right-click → “AI polish”**: write the instruction → generate → the result is shown first, and only “Replace selection” writes it back; only the selected passage is sent to the model. Close it if you do not like the result — the original text stays untouched.",
  "userGuideFlow.resume.step1.point30.lead": "You are told when it's done",
  "userGuideFlow.resume.step1.point30.text":
    "Tasks that wait on a model — Resume generation, Job reading, match analysis, Job improvement suggestions — explain themselves before starting and offer “Continue in background” while running, so closing the window still finishes (suggestions can be cancelled at any time); at the end **a dialog and a chime** tell you (the sound can be turned off in Settings → Notifications).",
  "userGuideFlow.resume.step1.point31.lead": "Writing boost",
  "userGuideFlow.resume.step1.point31.text":
    "While editing a Resume, **select a passage → right-click → “Writing boost”**: STAR quantification, a phrasing generator (Resume / STAR / spoken versions), multi-style polishing and Chinese-English translation. The result **writes back into the passage you selected** (where right-clicking lands on a non-editable spot the action becomes “Copy”); you can also compare any two Resumes with “Version comparison” (purely local, no model call).",
  "userGuideFlow.resume.step1.point32.lead": "Polish the selection",
  "userGuideFlow.resume.step1.point32.text":
    "Right-click after selecting text: the menu offers cut / copy / paste / select all; inside an input, text area or editable region it also offers “Writing boost” and “AI polish”. Write one instruction → review the result → click “Replace selection” to write it back; only the selected passage is sent, never the whole Resume.",
  "userGuideFlow.resume.step1.point33.lead": "Zoom the preview",
  "userGuideFlow.resume.step1.point33.text":
    "Hold **Ctrl** (**Cmd** on macOS) and scroll the wheel to zoom the preview; the toolbar also has zoom in / zoom out / fit page. The “Resume Workbench” below the preview puts parameters, content editing and layout on one screen; **separate page margins exist only in the Workbench** — the “adjust each side separately” switch is gone from both the pre-generation settings page and the preview toolbar. Column width can be dragged and reset in one click.",
  "userGuideFlow.resume.step1.point34.lead": "Exact preview",
  "userGuideFlow.resume.step1.point34.text":
    "The “Draft / Exact” switch on the first toolbar row: **Draft** is browser-side live layout — style-only changes no longer reload the page and show immediately; **Exact** loads the export-engine PDF page by page, identical to what “Export” downloads, and its page count is what you get; loading and re-layout hints stay pinned in view even on multi-page resumes.",
  "userGuideFlow.resume.step1.point35.lead": "Quality check",
  "userGuideFlow.resume.step1.point35.text":
    "“Quality check” runs only after you click “Start scan”: repetition, sensitive words, exaggeration risk, deep-dive risk points, compliance and local ATS checks; a scan can be cancelled, and closing the window still finishes it in the background with a notification. ATS reports sub-scores, coverage and item-by-item advice, and when a Job is linked it loads the JD on open (fills it only; no check runs).",
  "userGuideFlow.resume.step1.point36.lead": "Templates",
  "userGuideFlow.resume.step1.point36.text":
    "The five templates also have layout presets that only change parameters, switchable before generating and in the preview; click a thumbnail in the template overview for a large image; “Try and compare” puts your current content side by side under two templates (showing real page counts and overflow) and takes effect only after you adopt one; “Use template defaults” clears every typography override (size, line height, colors, margins, local typography) and asks for confirmation first — you can undo once before saving. The same toolbar reorders sections and can force line breaks for contact details (each field stays whole, so long URLs are not cut). Technical / editorial / columns no longer appear. Switching templates resets photo offset and crop by default (border width, color and radius are kept); tick “Keep fine-tuning (photo offset / crop)” to keep them.",
  "userGuideFlow.resume.step1.point37.lead": "Export formats",
  "userGuideFlow.resume.step1.point37.text":
    "PDF downloads directly (generated by the server), and browser printing works too (layout matches the preview); Word, HTML, plain text, Markdown and JSON are also available. The four layout-bearing formats — HTML / PDF / Word / Markdown — render from the same server-side layout result, so fields and their order match; JSON outputs the new document structure (including each item's paper placement and layout). Switching the preview to “Exact” shows the same PDF the export engine produced.",
  "userGuideFlow.resume.step1.point38.lead": "Watermark and redaction",
  "userGuideFlow.resume.step1.point38.text":
    "When exporting you can add a custom watermark (**HTML / PDF / Word only** — plain text, Markdown and JSON do not support it, and ticking both together is an error), or run one-click privacy redaction (name / phone / email / company / school and so on).",
  "userGuideFlow.resume.step1.point39.lead": "Delivery package",
  "userGuideFlow.resume.step1.point39.text":
    "The export dialog of a saved Resume can store export settings (format, naming rule, watermark/redaction), and watermark/redaction can be previewed on the real PDF first; you can also export a zip of several files (hashed item by item) and optionally archive the delivered originals (hashes plus font/render version list). The dialog first asks for an **export mode**: *bundle* (the zip flow above) or *separate files* (multi-select formats, exported one by one with “exporting 2/3” progress; a failure reports how many finished).",
  "userGuideFlow.resume.step1.point40.lead": "Sharing",
  "userGuideFlow.resume.step1.point40.text":
    "Use an “Offline share package”: redacted HTML/PDF + a read-only snapshot + a comment return file, read-only or commentable; a commentable package handles “Object annotations” item by item, and annotations on a changed object must be “Re-link”ed rather than attach to another entry. Its resume.html carries one footer line, “Made with ResumeForge · date”; exported PDF and Word carry no logo or footer.",
  "userGuideFlow.resume.step1.point41.lead": "Over the page limit",
  "userGuideFlow.resume.step1.point41.text":
    "The draft preview stacks multiple pages **as a few A4 sheets** (approximate pagination cut at A4 height) and says roughly how many pages are needed and how much overflows; for real pagination switch to “Exact” — the same PDF the export engine produced.",
  "userGuideFlow.resume.step1.point42.lead": "After saving",
  "userGuideFlow.resume.step1.point42.text":
    "You can look back at the linked Job, and add a **note** to each Resume to mark its purpose — notes now have a column of their own in the list (a folded group shows its latest version's note), and right-click or More actions → Edit note changes it in place; the list can also filter by **Job** (the address carries `?job_id=`, so a bookmark goes straight there).",
  "userGuideFlow.resume.step1.point43.lead": "Delivery archive",
  "userGuideFlow.resume.step1.point43.text":
    "Each delivery record can **download its archive**; “Delivery archive” in the Resume center can also find historical records by title, company and source after the original Resume is deleted. Files are regenerated from the frozen content and parameters, so they may differ slightly — the UI says so and shows a historical fingerprint.",
  "userGuideFlow.resume.step1.point44.lead": "Batch selection",
  "userGuideFlow.resume.step1.point44.text":
    "**Right-click** an item in lists such as the Resume center, Candidate Jobs, assistant conversations or messages, past interviews, deep dives, reminders, question banks, fill records, knowledge base, material library, Fact ledger, interview experiences, referrals and Apply record details, and choose “Batch select” to multi-select; one confirmation deletes them all (they go to Trash and can be restored). The Resume center also keeps a “Select several” button above the list; selecting no longer makes the table jump, and favoriting only disables the star you clicked.",
  "userGuideFlow.resume.step1.actionLabel": "Open the Resume center",
  // ── Step 1 · Job assistant (assistantSteps.ts) ──
  "userGuideFlow.assistant.step1.title": "Job assistant",
  "userGuideFlow.assistant.step1.heading": "Let the assistant work on your data",
  "userGuideFlow.assistant.step1.description":
    "Ask it anything about the project, and let it change data directly after telling you exactly what it will do; on any other page, click the Toutou floating ball to open it, or **double-click** it to open the “Toutou clipboard” for snippets you paste often. The assistant page also shows a **daily digest** (worth-applying jobs, applications with no reply for 7 days, interview countdowns, etc.) and a **perspective** switch (default / HR / interviewer / headhunter).",
  "userGuideFlow.assistant.step1.point1.lead": "What it can look up",
  "userGuideFlow.assistant.step1.point1.text":
    "Besides Jobs, Candidate Jobs, the material library, Resume layout presets and the Profile, it can read reminders, referrals, interview experiences, question-bank history, retrospective history, the knowledge base, job-search statistics and share packages; it can also summarize the failure reasons in Apply records to help you diagnose them.",
  "userGuideFlow.assistant.step1.point2.lead": "What it can change",
  "userGuideFlow.assistant.step1.point2.text":
    "It can **add and edit knowledge-base entries, record a reminder, and create or update tracker records**, and also enter interview experiences and referrals, mark reminders done, and favorite or annotate Resumes; structured entries (education / work / projects / skills / awards) can only be **appended**.",
  "userGuideFlow.assistant.step1.point3.lead": "Time awareness",
  "userGuideFlow.assistant.step1.point3.text":
    "Before answering it is given the local date, time and weekday; ask late at night and it first suggests you get some rest.",
  "userGuideFlow.assistant.step1.point4.lead": "It never deletes for you",
  "userGuideFlow.assistant.step1.point4.text":
    "**But it will not delete any of your data**: there are no delete tools, so deleting is something you do yourself on the matching page or in Trash.",
  "userGuideFlow.assistant.step1.point5.lead": "It checks first",
  "userGuideFlow.assistant.step1.point5.text":
    "Conclusions about your data (“how many Jobs / reminders / referrals do I have”) are checked with tools before answering, never guessed; it writes only when you explicitly ask.",
  "userGuideFlow.assistant.step1.point6.lead": "Visible at a glance",
  "userGuideFlow.assistant.step1.point6.text":
    "Every change is recorded under “What the assistant did” in the reply, with the title **stating “changed N items” or “N items failed”** so you know without expanding it.",
  "userGuideFlow.assistant.step1.point7.lead": "What it reads and data permission",
  "userGuideFlow.assistant.step1.point7.text":
    "By default (“View only”) it **automatically includes the Profile from the current dataset**, but strips name, phone, email and photo before sending to the model; Jobs and Resumes are still linked only when you ask. To let it read real data (name / phone / Web form values), switch the data permission next to the input to “Relaxed read” or “Full access” — that content is sent to the provider you configured along with your question. The Settings page stores the global default; the input dropdown only overrides the current conversation and does not sync across devices. Under “Full access” the assistant edits data directly without asking each time (creating or editing Skills still always asks for confirmation).",
  "userGuideFlow.assistant.step1.point8.lead": "Ask with an image",
  "userGuideFlow.assistant.step1.point8.text":
    "You can **paste a screenshot straight into the input** (Ctrl+V) or click “Attachment” to pick a file (up to 4, each ≤ 2 MB); after the question with the image, the image is carried once more in the very next message and not again after that. The floating-ball card works the same way.",
  "userGuideFlow.assistant.step1.point9.lead": "Allow web access",
  "userGuideFlow.assistant.step1.point9.text":
    "When on, the assistant gets a search tool and decides for itself what to search and which keywords to try (5 searches per turn by default, adjustable to 1–50 in Settings, all tool-initiated — nothing is pre-searched for you); when the budget runs out it posts a progress summary and stops so you can decide whether to continue. Sources are collected under “Sources (N)” below the answer, and clicking a title opens the original page.",
  "userGuideFlow.assistant.step1.point10.lead": "Skills per message",
  "userGuideFlow.assistant.step1.point10.text":
    "Skill chips above the composer are **the skills for your next message**: pick them, send, and that message is answered with those skills; the selection clears right after sending. Remove one with the x on its chip, or open the menu from the Skills button. **Skills no longer apply to the whole conversation** - skills enabled in older conversations are no longer injected, and such a conversation shows a one-time notice. Up to 8 skills per message; ones beyond the budget are marked on the chip row.",
  "userGuideFlow.assistant.step1.point11.lead": "New skills",
  "userGuideFlow.assistant.step1.point11.text":
    "To create or edit a prompt, go to “**Workbench → Skills**” in the sidebar; the Skills library no longer has an enable switch — enabling now happens in the conversation input. A skill generated from a conversation starts as “pending validation” and cannot be enabled until you mark it verified.",
  "userGuideFlow.assistant.step1.point12.lead": "Conversations",
  "userGuideFlow.assistant.step1.point12.text":
    "The “⋮” on a conversation in the left list (or a right-click) renames it, pins it, copies a share link, continues it in a new conversation, archives or deletes it, and exports it as Markdown or saves it to the material library.",
  "userGuideFlow.assistant.step1.point13.lead": "Messages",
  "userGuideFlow.assistant.step1.point13.text":
    "Right-click any message for quote, copy, edit, regenerate or delete; a failed answer offers “Retry”. While answering, Enter queues up to 3, stopping keeps the queue.",
  "userGuideFlow.assistant.step1.point14.lead": "Thinking",
  "userGuideFlow.assistant.step1.point14.text":
    "Models with a thinking mode let you set “Thinking effort” on the right of the input; when it is on, a collapsed “Thinking process” appears below the reply. The current **model name (read-only)** is also shown left of the send button: hover it to see the record name and “switch at the top”; use the header dropdown to change models and this label follows.",
  "userGuideFlow.assistant.step1.point15.lead": "Multi-step tasks",
  "userGuideFlow.assistant.step1.point15.text":
    "When it batch-rewrites a resume or reviews a job, it first lists the steps and estimated model calls; before writing it stops at “Waiting for you”, shows each before/after pair, and writes only once after you confirm. Panel reviews stay under “Finished” on the assistant page so you can reopen the report anytime.",
  "userGuideFlow.assistant.step1.point16.lead": "Other runs stop too",
  "userGuideFlow.assistant.step1.point16.text":
    "Every AI run shows “Stop” too: it really halts the server, no more model calls; leave the page and “Background tasks” runs on, results waiting when you return.",
  "userGuideFlow.assistant.step1.actionLabel": "Open the Job assistant",
  // ── Step 2 · Material library, knowledge base and Workbench (assistantSteps.ts) ──
  "userGuideFlow.assistant.step2.title": "Material library, knowledge base and Workbench",
  "userGuideFlow.assistant.step2.heading":
    "Store material and knowledge, and build your own assistant and templates",
  "userGuideFlow.assistant.step2.description":
    "The material library holds loose material, the knowledge base keeps written-up notes, and the Workbench is where you build skills and templates.",
  "userGuideFlow.assistant.step2.point1.lead": "Material library",
  "userGuideFlow.assistant.step2.point1.text":
    "Write a body, paste a link, or upload images and text files — files can be dragged straight in; click a card for details (full body, note and attachment list), and the assistant can read them and help you organize them.",
  "userGuideFlow.assistant.step2.point2.lead": "My files",
  "userGuideFlow.assistant.step2.point2.text":
    "Stored files all appear under the “My files” tab of the material library: images, documents and PDFs are visible at a glance and open any time; they belong to the current dataset, so export/import and upgrades never lose them",
  "userGuideFlow.assistant.step2.point3.lead": "Knowledge base",
  "userGuideFlow.assistant.step2.point3.text":
    "Written-up content — interview summaries, Resume tips, job-search strategy, interview Q&A, industry notes and so on; it has categories and tags, the body supports Markdown, entries can be searched, added, edited and deleted, and clicking a card reads the full text. Each entry can record why it was saved plus a summary and key points, be filtered by company, and be found through semantic search (similar meaning, different wording); a long assistant answer, an interview report, an apply failure and a resume diagnosis can each be saved as an entry in one click, and the job detail and interview pages show “related knowledge / N interview notes for this company”.",
  "userGuideFlow.assistant.step2.point4.lead": "Which one to use",
  "userGuideFlow.assistant.step2.point4.text":
    "The material library holds **loose material that is not organized yet**; the knowledge base holds **notes written up and worth re-reading**.",
  "userGuideFlow.assistant.step2.point5.lead": "Editing shortcuts",
  "userGuideFlow.assistant.step2.point5.text":
    "The edit dialogs in the material library and knowledge base save with **Ctrl / ⌘ + S** or **Ctrl / ⌘ + Enter**; when the title fails validation the body is kept, so you can fix it and save again.",
  "userGuideFlow.assistant.step2.point6.lead": "Save a conversation",
  "userGuideFlow.assistant.step2.point6.text":
    "The “⋮” on the right of an assistant conversation exports it as Markdown or saves the whole conversation to the material library in one click.",
  "userGuideFlow.assistant.step2.point7.lead": "Skills",
  "userGuideFlow.assistant.step2.point7.text":
    "A “Skill” in the Workbench is a prompt plus optional knowledge files; create, edit and import them here. **Enabling moved into the conversation** (it applies to that conversation only; a new conversation starts with none; at most 8). Prompts are capped at 12,000 characters, and knowledge files at 30 files / 20,000 characters each / 60,000 characters in total.",
  "userGuideFlow.assistant.step2.point8.lead": "Layout presets",
  "userGuideFlow.assistant.step2.point8.text":
    "The Workbench's “Layout presets” lists the built-in presets; “Custom preset” only asks for parameters (line height, page margins, block spacing, accent color) — no code; this is the fastest way to squeeze into one page. The entry points for custom templates and importing HTML are gone, and existing templates still render as they are.",
  "userGuideFlow.assistant.step2.point9.lead": "Let the assistant build one",
  "userGuideFlow.assistant.step2.point9.text":
    "The layout preset page has “Ask the Job assistant to build one”, so the assistant can create or edit a **preset** — you still save it in the Workbench; the assistant changes only the parameters you mention and cannot clear ones you already set.",
  "userGuideFlow.assistant.step2.point10.lead": "Overview, quiz, review",
  "userGuideFlow.assistant.step2.point10.text":
    "The header's “Interview overview” sums up research, interview reviews, Q&A and follow-ups per company on one printable page; “Quiz yourself” flips through Q&A cards. The detail dialog marks whether the source still exists (Source to add / Source deleted); the “Review queue” reviews entries one by one as Remember it / Needs rewrite / Skip.",
  "userGuideFlow.assistant.step2.actionLabel": "Open the material library",
  // ── Step 1 · Backup and updates (dataBackupSteps.ts) ──
  // ── Job mail center (2026-12, mailSteps.ts) ──
  "userGuideFlow.mail.step1.title": "Read and reply to job mail",
  "userGuideFlow.mail.step1.heading":
    "Interview invites, assessment deadlines and HR replies all live in your inbox",
  "userGuideFlow.mail.step1.description":
    "Connect your mailboxes and read, reply, attach resumes and link jobs on one page; recognition only suggests and never changes your data.",
  "userGuideFlow.mail.step1.point1.lead": "Connect a mailbox",
  "userGuideFlow.mail.step1.point1.text":
    "QQ/163 use app passwords, generic mailboxes fill in IMAP/SMTP, Gmail and Outlook use OAuth. Credentials stay in the OS secure store and survive restart.",
  "userGuideFlow.mail.step1.point2.lead": "First sync 90 days",
  "userGuideFlow.mail.step1.point2.text":
    "First sync pulls the full 90-day inbox plus Sent / Drafts / Archive / Spam, then runs incrementally; default interval 5 minutes, manual sync always available.",
  "userGuideFlow.mail.step1.point3.lead": "Reading and reconciliation",
  "userGuideFlow.mail.step1.point3.text":
    "Mail bodies keep the original styling (rendered in a sandboxed frame; scripts and remote images stay blocked), and older mail is refetched and re-sanitised when opened; list snippets are plain text. Remote deletion, read, star or reply state reconciles after sync, and local mail is removed only after a complete sync succeeds.",
  "userGuideFlow.mail.step1.point4.lead": "When reply-all appears",
  "userGuideFlow.mail.step1.point4.text":
    "Reply-all is hidden when this account is the only recipient and there is no Cc; otherwise it appears with your own address excluded and duplicates removed.",
  "userGuideFlow.mail.step1.point5.lead": "Mix three attachment sources",
  "userGuideFlow.mail.step1.point5.text":
    "Reply and compose can mix an internal resume (real export), an external resume original, or any device file; a failed send keeps the body and attachments.",
  "userGuideFlow.mail.step1.point6.lead": "Check the evidence",
  "userGuideFlow.mail.step1.point6.text":
    "A “Spam” tab is added (view and move back only — no marking as spam): a misclassified job mail also appears in All / Job mail / Unread / Starred with a source badge, and “Not spam” in the row menu moves it back to the inbox; evidence is shown per mail, and progress or reminders are written only after you confirm.",
  "userGuideFlow.mail.step1.point7.lead": "AI drafts only",
  "userGuideFlow.mail.step1.point7.text":
    "Reply and compose can generate an editable draft with your own tone, length and instructions, behind the outbound preview; a draft is never sent automatically.",
  "userGuideFlow.mail.step1.point8.lead": "Assistant mail access is off",
  "userGuideFlow.mail.step1.point8.text":
    "Mail access is a permission, off by default; enabled, it starts with job mail and may widen to a thread, accounts or all mail, never changing read state.",
  "userGuideFlow.mail.step1.actionLabel": "Go to Mail",
  "userGuideFlow.dataBackup.step1.title": "Backup and updates",
  "userGuideFlow.dataBackup.step1.heading": "Take your data with you, or start a new copy",
  "userGuideFlow.dataBackup.step1.description":
    "All data lives on this computer; export a copy before changing machines.",
  "userGuideFlow.dataBackup.step1.point1.lead": "Delete goes to Trash",
  "userGuideFlow.dataBackup.step1.point1.text":
    "Jobs, Candidate Jobs, Resumes, Apply records, Fact ledger entries, material library items, assistant conversations, referrals, reminders, interview experiences, share packages, and Profile Plans, custom sections/fields and Profile entries all go to “Trash” in the sidebar after deletion.",
  "userGuideFlow.dataBackup.step1.point2.lead": "Restorable",
  "userGuideFlow.dataBackup.step1.point2.text":
    "In Trash you can restore in one click, or restore or permanently delete a multi-selection at once; only “Delete permanently” really erases something, and it asks once more.",
  "userGuideFlow.dataBackup.step1.point3.lead": "Invisible outside Trash",
  "userGuideFlow.dataBackup.step1.point3.text":
    "Anything in Trash stops appearing on other pages (lists, home-page statistics and search all miss it).",
  "userGuideFlow.dataBackup.step1.point4.lead": "Export a backup",
  "userGuideFlow.dataBackup.step1.point4.text":
    "“Datasets” in Settings exports the current (or every) dataset plus attachments, custom fonts and the global model configuration as one archive, and importing it on a new computer restores everything; automatic backups are database snapshots only, without attachments or fonts. When items sit outside the package you are warned that “N items were not included”, with details in the manifest.json inside the package.",
  "userGuideFlow.dataBackup.step1.point5.lead": "Where exports go",
  "userGuideFlow.dataBackup.step1.point5.text":
    "The “Data” tab in Settings sets the folder exports are saved to; a local frontend writes there as well, while remote or cross-site requests never trigger local file access",
  "userGuideFlow.dataBackup.step1.point6.lead": "Several datasets",
  "userGuideFlow.dataBackup.step1.point6.text":
    "Importing creates a new dataset by default and leaves the one you are using alone; you can also **create an empty dataset** and record into it from scratch. Before importing, every attachment in the package is checked (checksums and name clashes) and any problem rejects the whole import without touching a local file; once confirmed you may skip the broken attachments and import the database only.",
  "userGuideFlow.dataBackup.step1.point7.lead": "Storage and backups",
  "userGuideFlow.dataBackup.step1.point7.text":
    "At the bottom of Settings → Data & storage you can see how much disk each part of the data directory uses; database snapshots left in backups/ during a migration are listed too — unwanted ones can be moved, one by one and after confirmation, into a recycle folder inside the local data directory, where the file manager can always find them again. The system never cleans them up automatically.",
  "userGuideFlow.dataBackup.step1.point8.lead": "API keys",
  "userGuideFlow.dataBackup.step1.point8.text":
    "A backup includes model API keys by default; clear “Include model API keys in the backup” before exporting if you do not want them; after restoring, test the connection in the model settings; backups from older versions still import, and a new package with keys / fonts (formats 6 and 7) warns older versions to upgrade — export and import within the same major version when migrating.",
  "userGuideFlow.dataBackup.step1.point9.lead": "Trim the sidebar",
  "userGuideFlow.dataBackup.step1.point9.text":
    "Settings → Appearance & language → “Interface and navigation” turns off sidebar modules you do not use, and “Restore default display” undoes it in one click; hiding only folds the entry away. The same group also holds a “Desktop tray icon” switch (off by default; off follows the in-app theme) and “Start when you sign in” (reads the system startup entry and greys out when it cannot).",
  "userGuideFlow.dataBackup.step1.point10.lead": "Narrow screens and keyboard",
  "userGuideFlow.dataBackup.step1.point10.text":
    "On a narrow window click **“Open navigation”** to switch pages; “My space” stays in the header. Tab reaches “Skip to main content” first, and Enter takes you straight into the body. Common actions have shortcuts: Ctrl/⌘+K search, Ctrl/⌘+S save, Ctrl/⌘+Z undo, Ctrl/⌘+J toggle the assistant; “Settings → Interaction habits → Shortcuts” changes the keys.",
  "userGuideFlow.dataBackup.step1.point11.lead": "Check for updates",
  "userGuideFlow.dataBackup.step1.point11.text":
    "The refresh icon in the header checks for updates; Settings → Updates & help downloads in the background and “Retry reading status” re-reads a failed state; Windows uses “Restart and install” and keeps a native waiting window visible until the updated app opens, macOS / Linux use the update script, and only the program is replaced — data/ and .env stay. At startup the dialog appears only when a new version exists; “Later” stays quiet for 24 hours and “Skip this version” stops prompting for it.",
  "userGuideFlow.dataBackup.step1.point12.lead": "Uninstalling",
  "userGuideFlow.dataBackup.step1.point12.text":
    "On Windows double-click uninstall.cmd in the project folder: by default it removes only the environment and caches the launcher created, keeping data/ and .env; use uninstall.cmd -Purge to delete the data too. macOS needs no uninstall script — deleting the project folder is a clean uninstall.",
  "userGuideFlow.dataBackup.step1.point13.lead": "Start and stop",
  "userGuideFlow.dataBackup.step1.point13.text":
    "On Windows double-click start.cmd / stop.cmd, on macOS start.command / stop.command; both are one-click startup with no extra dependencies. The first launch on macOS may be blocked once — **right-click it → Open** is enough, once. On Linux run bash start.sh / stop.sh in the project folder, or mark the AppImage executable and double-click it.",
  "userGuideFlow.dataBackup.step1.point14.lead": "Source code",
  "userGuideFlow.dataBackup.step1.point14.text":
    "**Left of “Sign out” in the header** is the GitHub icon; clicking it opens the source and issue pages. The chip further left shows the **current dataset** (click it to switch from a menu, and “New dataset…” at the bottom of that menu creates another one right there). **“My space”, left of the avatar**, is the entry to private pages such as “My Profile”, and the avatar itself is the photo currently in use in your Profile.",
  "userGuideFlow.dataBackup.step1.point15.lead": "Open the guide again",
  "userGuideFlow.dataBackup.step1.point15.text":
    "“User guide” at the bottom of the sidebar can be reopened at any time; “Sign out” is in the header and stops the frontend and backend processes together (browsers do not let a script close this tab, so close it yourself afterwards).",
  "userGuideFlow.dataBackup.step1.point16.lead": "Try it online first",
  "userGuideFlow.dataBackup.step1.point16.text":
    "If you have not installed it yet, or want to get a feel for the interface, click through the “Live demo” on the official site; it is a read-only demo, **not connected to a real model** — AI replies are pre-recorded, and nothing you change is saved.",
  "userGuideFlow.dataBackup.step1.actionLabel": "Go to Settings",
  // ── First-launch “Quick start” cards (quickStartPaths.ts) ──
  "userGuideFlow.quickStart.existingResume.lead": "I already have a Resume",
  "userGuideFlow.quickStart.existingResume.text":
    "Paste or upload a pdf/docx and turn it into a Profile draft",
  "userGuideFlow.quickStart.fromScratch.lead": "Start from scratch",
  "userGuideFlow.quickStart.fromScratch.text":
    "Enter your experience by hand — no model needed anywhere",
  // ── Dialog copy and toasts (UserGuideModal.tsx) ──
  "userGuideFlow.modal.title": "Welcome to ResumeForge",
  "userGuideFlow.modal.quickStart.heading": "Start here",
  "userGuideFlow.modal.quickStart.description":
    "Both roads lead to your first deliverable Resume — take whichever feels natural.",
  "userGuideFlow.modal.action.viewFullGuide": "Guide (9 sections)",
  "userGuideFlow.modal.action.later": "Later",
  "userGuideFlow.modal.action.prev": "Back",
  "userGuideFlow.modal.action.next": "Next",
  "userGuideFlow.modal.action.start": "Start using it",
  // ── Job-hunt roadmap (CareerRoadmap.tsx / roadmapStages.ts) ──
  "userGuideFlow.roadmap.heading": "Job-hunt roadmap",
  "userGuideFlow.roadmap.modeAria": "Roadmap view",
  "userGuideFlow.roadmap.modeSteps": "Step view",
  "userGuideFlow.roadmap.modeAll": "All shortcuts",
  "userGuideFlow.roadmap.stagesAria": "Job-search stages",
  "userGuideFlow.roadmap.allAria": "All roadmap shortcuts",
  "userGuideFlow.roadmap.stageTools": "{name} shortcuts",
  "userGuideFlow.roadmap.loading": "Loading recent records…",
  "userGuideFlow.roadmap.countUnavailable": "Unavailable",
  "userGuideFlow.roadmap.count1": "{count} profile items",
  "userGuideFlow.roadmap.count2": "{count} saved",
  "userGuideFlow.roadmap.count3": "{count} resumes",
  "userGuideFlow.roadmap.count4": "{count} ready to apply",
  "userGuideFlow.roadmap.count5.has": "{count} to do",
  "userGuideFlow.roadmap.count5.none": "No reminders",
  "userGuideFlow.roadmap.count6.has": "Interview history",
  "userGuideFlow.roadmap.count6.none": "Ready to prepare",
  "userGuideFlow.roadmap.count7": "{count} records",
  "userGuideFlow.roadmap.loadError": "Some records could not be loaded.",
  "userGuideFlow.roadmap.askAssistant": "Ask the assistant",
  "userGuideFlow.roadmap.analysisPrompt":
    "Which applications received replies, and what should I follow up on?",
  "userGuideFlow.roadmap.nextStage": "Next · {name}",
  "userGuideFlow.roadmap.firstStage": "Back to the first stage",
  "userGuideFlow.roadmap.start1.caption": "Add experience",
  "userGuideFlow.roadmap.start1.label": "Personal profile",
  "userGuideFlow.roadmap.start1.title": "Complete your profile",
  "userGuideFlow.roadmap.start1.detail": "Add your education, work and project experience.",
  "userGuideFlow.roadmap.start1.action": "Fill in your profile",
  "userGuideFlow.roadmap.start2.caption": "Set a target",
  "userGuideFlow.roadmap.start2.title": "Choose a target job",
  "userGuideFlow.roadmap.start2.detail": "Save interesting jobs and review their requirements.",
  "userGuideFlow.roadmap.start2.action": "Browse jobs",
  "userGuideFlow.roadmap.start3.caption": "Prepare materials",
  "userGuideFlow.roadmap.start3.title": "Create your first resume",
  "userGuideFlow.roadmap.start3.detail": "Choose a template or start with your profile details.",
  "userGuideFlow.roadmap.start3.action": "Create a resume",
  "userGuideFlow.roadmap.start4.caption": "Submit applications",
  "userGuideFlow.roadmap.start4.title": "Prepare your first application",
  "userGuideFlow.roadmap.start4.detail": "Choose a job and resume to get your application ready.",
  "userGuideFlow.roadmap.start4.action": "Open the Apply desk",
  "userGuideFlow.roadmap.start5.caption": "Check for replies",
  "userGuideFlow.roadmap.start5.title": "Schedule a follow-up",
  "userGuideFlow.roadmap.start5.detail": "Pick a date to get back in touch with the recruiter.",
  "userGuideFlow.roadmap.start5.action": "Add a reminder",
  "userGuideFlow.roadmap.start6.caption": "Practise interviewing",
  "userGuideFlow.roadmap.start6.title": "Get ready for interviews",
  "userGuideFlow.roadmap.start6.detail": "Create questions for a job and practise your answers.",
  "userGuideFlow.roadmap.start6.action": "Create a question bank",
  "userGuideFlow.roadmap.start7.caption": "Record takeaways",
  "userGuideFlow.roadmap.start7.title": "Review your job search",
  "userGuideFlow.roadmap.start7.detail": "Summarize results and save what you learned.",
  "userGuideFlow.roadmap.start7.action": "Save a takeaway",
  "userGuideFlow.roadmap.record1.detail": "This profile item needs review.",
  "userGuideFlow.roadmap.record1.count": "{count} profile items added",
  "userGuideFlow.roadmap.record1.action": "Review profile items",
  "userGuideFlow.roadmap.record1.profileTitle": "Your profile is underway",
  "userGuideFlow.roadmap.record1.profileDetail":
    "{count} items are filled in. You can add more details.",
  "userGuideFlow.roadmap.record1.profileAction": "Open my profile",
  "userGuideFlow.roadmap.record2.label": "Recently saved",
  "userGuideFlow.roadmap.record2.action": "View saved jobs",
  "userGuideFlow.roadmap.record3.label": "Recently edited",
  "userGuideFlow.roadmap.record3.detail": "No target job is linked to this resume.",
  "userGuideFlow.roadmap.record3.updated": "Updated {time}",
  "userGuideFlow.roadmap.record3.action": "Continue editing",
  "userGuideFlow.roadmap.record4.label": "Applications",
  "userGuideFlow.roadmap.record4.count": "{count} applications pending",
  "userGuideFlow.roadmap.record4.detail": "Check each job and resume version before submitting.",
  "userGuideFlow.roadmap.record5.label": "Upcoming reminder",
  "userGuideFlow.roadmap.record5.detail": "Open the reminder schedule to see its timing.",
  "userGuideFlow.roadmap.record5.action": "View reminder",
  "userGuideFlow.roadmap.record6.label": "Recent interview",
  "userGuideFlow.roadmap.record6.action": "View interview history",
  "userGuideFlow.roadmap.record6.upcoming": "Next interview",
  "userGuideFlow.roadmap.record6.practice": "Start practicing",
  "userGuideFlow.roadmap.record7.label": "Search statistics",
  "userGuideFlow.roadmap.record7.totals": "{applications} applications, {interviews} interviews",
  "userGuideFlow.roadmap.record7.detail": "See results for each resume version.",
  "userGuideFlow.roadmap.record7.action": "View statistics",
  "userGuideFlow.roadmap.tool1.1": "Add education, work and project experience",
  "userGuideFlow.roadmap.tool1.2": "Check outcomes and figures in your profile",
  "userGuideFlow.roadmap.tool1.3": "Organize skills and common terms",
  "userGuideFlow.roadmap.tool2.1": "Browse and manage target jobs",
  "userGuideFlow.roadmap.tool2.2": "Compare saved job requirements",
  "userGuideFlow.roadmap.tool2.3": "Learn about company work and hiring",
  "userGuideFlow.roadmap.tool3.1": "Edit and export resumes",
  "userGuideFlow.roadmap.tool3.2": "Import a resume and review suggestions",
  "userGuideFlow.roadmap.tool3.3": "Organize portfolios, certificates and attachments",
  "userGuideFlow.roadmap.tool4.1": "Review jobs and matching resumes before applying",
  "userGuideFlow.roadmap.tool4.2": "Use saved details to fill out application forms",
  "userGuideFlow.roadmap.tool4.3": "Track application status and progress",
  "userGuideFlow.roadmap.tool5.1": "Keep job and interview emails together",
  "userGuideFlow.roadmap.tool5.2": "Schedule follow-ups, tests and interviews",
  "userGuideFlow.roadmap.tool5.3": "Show only job emails that need a reply",
  "userGuideFlow.roadmap.tool6.1": "Prepare questions for a target job",
  "userGuideFlow.roadmap.tool6.2": "Practise answers and follow-up questions",
  "userGuideFlow.roadmap.tool6.3": "Review answers and note improvements",
  "userGuideFlow.roadmap.tool7.1": "Review applications and interview progress",
  "userGuideFlow.roadmap.tool7.2": "Review your results with the assistant",
  "userGuideFlow.roadmap.tool7.3": "Save interview lessons and suggestions",
  "userGuideFlow.manual.title": "ResumeForge user guide",
  "userGuideFlow.manual.navAria": "Guide sections",
  "userGuideFlow.manual.contentAria": "Guide content",
  "userGuideFlow.manual.searchPlaceholder": "Search the guide",
  "userGuideFlow.manual.clearSearch": "Clear search",
  "userGuideFlow.manual.searchHeading": "Search results",
  "userGuideFlow.manual.searchCount": "{count} matches",
  "userGuideFlow.manual.searchEmpty": "No matching help. Try a different keyword.",
  "userGuideFlow.manual.faqHeading": "Common questions",
  "userGuideFlow.manual.allNotes": "All notes ({count})",
  "userGuideFlow.manual.noteCount": "{count} notes",
  "userGuideFlow.manual.optional": " (optional)",
  "userGuideFlow.manual.backToGuide": "Back to the guide",
  "userGuideFlow.manual.backToSection": "Back to this section",
  "userGuideFlow.manual.sectionPosition": "Section {current} of {total}",
  "userGuideFlow.manual.prevSection": "Previous",
  "userGuideFlow.manual.nextSection": "Next",
  "userGuideFlow.manual.quickSteps": "Quick 9-step tour",
  "userGuideFlow.manual.backToRoadmap": "Back to roadmap",
  "userGuideFlow.roadmap.stage1.title": "Profile",
  "userGuideFlow.roadmap.stage1.step1": "My profile",
  "userGuideFlow.roadmap.stage1.step2": "Fact ledger",
  "userGuideFlow.roadmap.stage1.step3": "Workbench",
  "userGuideFlow.roadmap.stage2.title": "Find jobs",
  "userGuideFlow.roadmap.stage2.step1": "Job board",
  "userGuideFlow.roadmap.stage2.step2": "Favorites",
  "userGuideFlow.roadmap.stage2.step3": "Company research",
  "userGuideFlow.roadmap.stage3.title": "Build resumes",
  "userGuideFlow.roadmap.stage3.step1": "Resume center",
  "userGuideFlow.roadmap.stage3.step2": "External resume",
  "userGuideFlow.roadmap.stage3.step3": "Materials box",
  "userGuideFlow.roadmap.stage4.title": "Apply",
  "userGuideFlow.roadmap.stage4.step1": "Apply desk",
  "userGuideFlow.roadmap.stage4.step2": "Web-form filling",
  "userGuideFlow.roadmap.stage4.step3": "Job tracker",
  "userGuideFlow.roadmap.stage5.title": "Follow up",
  "userGuideFlow.roadmap.stage5.step1": "Job emails",
  "userGuideFlow.roadmap.stage5.step2": "Reminders",
  "userGuideFlow.roadmap.stage5.step3": "Emails to reply",
  "userGuideFlow.roadmap.stage6.title": "Interview",
  "userGuideFlow.roadmap.stage6.step1": "Generate questions",
  "userGuideFlow.roadmap.stage6.step2": "Mock interview",
  "userGuideFlow.roadmap.stage6.step3": "Interview review",
  "userGuideFlow.roadmap.stage7.title": "Review",
  "userGuideFlow.roadmap.stage7.step1": "Job analytics",
  "userGuideFlow.roadmap.stage7.step2": "Assistant analysis",
  "userGuideFlow.roadmap.stage7.step3": "Knowledge base",
} as const;

export default userGuideFlow;
