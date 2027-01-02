<div align="center">

<img src="docs/images/icon.png" width="88" alt="ResumeForge icon" />

# ResumeForge

[![CI](https://github.com/magicapple123/ResumeForge/actions/workflows/ci.yml/badge.svg)](https://github.com/magicapple123/ResumeForge/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/magicapple123/ResumeForge?label=release&color=2f81f7)](https://github.com/magicapple123/ResumeForge/releases)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/magicapple123/ResumeForge?style=flat&logo=github)](https://github.com/magicapple123/ResumeForge/stargazers)
[![Downloads](https://img.shields.io/github/downloads/magicapple123/ResumeForge/total?style=flat&label=downloads&color=2f81f7)](https://github.com/magicapple123/ResumeForge/releases)
[![Python](https://img.shields.io/badge/Python-3.11--3.13-3776AB?logo=python&logoColor=white)](docs/user-guide.md)
[![Node.js](https://img.shields.io/badge/Node.js-20.19%2B-339933?logo=nodedotjs&logoColor=white)](docs/user-guide.md)
[![Tests](https://img.shields.io/badge/tests-11%2C000%2B%20passing-success)](.github/workflows/ci.yml)

**A local-first AI resume workbench: no account, no sign-in, and all data stays on your machine.**

<h3>
<a href="https://magicapple123.github.io/ResumeForge-official/demo.html">Live demo (no install)</a>
 · 
<a href="https://magicapple123.github.io/ResumeForge-official/docs.html">User guide</a>
 · 
<a href="https://magicapple123.github.io/ResumeForge-official/">Website</a>
 · 
<a href="https://magicapple123.github.io/ResumeForge-official/en/faq.html">FAQ (online, searchable)</a>
</h3>

<p align="center"><a href="README.zh-CN.md">简体中文</a> · <b>English</b></p>

Version: `2.6.6` · [Releases](https://github.com/magicapple123/ResumeForge/releases) · [Full user guide](docs/user-guide.md) · [Architecture](docs/architecture.md)

**ResumeForge Lite (browser edition):** <https://magicapple123.github.io/ResumeForge/> — a free, open-source, no-sign-up static PWA on GitHub Pages with exactly seven modules: Home, Job board, Resumes, Profile, Mock interview, AI collaboration and Settings. Data stays in this browser only (IndexedDB + SQLite WASM, **a single dataset**): no account, no cloud sync, and no multi-dataset management, automatic file backup, recovery points or trash. It includes local OCR job import from pasted text or screenshots, a three-pane resume workbench whose only exports are a real searchable PDF (open-source embedded fonts: Noto Sans SC / Noto Serif SC / LXGW WenKai Lite / Tinos) and system print, text-only mock interviews (3–12 rounds or auto 8–12; paused state and drafts survive a reload), and 8 AI tasks (manual Prompt or direct API calls with your own key; saved history re-opens stored results without re-requesting). **Backup and migration are one-way browser → desktop:** export a full backup ZIP that desktop 2.6.6 imports as a new dataset; overwrite restore accepts only a single-library backup exported by Lite itself, and desktop-exported backups are refused. Desktop-only features (apply desk, web forms, mail, assistant, knowledge base, workbench, analytics, claims, trash, voice/camera interviews, AI resume generation, version compare) are not part of Lite. Guide: [docs/browser-edition.md](docs/browser-edition.md) · maintainer map and sync guard: [docs/browser-lite-parity.json](docs/browser-lite-parity.json) / `scripts/update_browser_lite_parity.py`.

<p>
<a href="#-community-and-feedback"><b>QQ group: <code>922830167</code></b></a>
<br>
<sub>Use the group for installation and usage questions, feature requests and bug reports. <b>The installers are also mirrored in the group files</b> for when GitHub downloads are slow or interrupted. <a href="#-community-and-feedback">Group QR code</a></sub>
</p>

</div>

> The live demo is a **read-only build**: the interface is the real one, the data is fictional and the AI output is a pre-recorded replay. To generate, export and apply for real, follow [Installation](#-installation) and run the app locally: on first launch, `start.cmd` on Windows or `start.command` on macOS prepares the environment automatically. The installer or archive for your platform can also be downloaded from the [website](https://magicapple123.github.io/ResumeForge-official/) (Windows installer / macOS dmg / portable archive for both platforms), without going through GitHub.

---

## A look at the interface

All screenshots are taken from the **shipped desktop build**; the content is the **fictional sample data** bundled with it and contains no real user material.

**Home**: a progress checklist, Job and Resume counts and upcoming reminders color-coded by urgency — the current workload on a single screen.

<p align="center">
  <img src="docs/images/home-en.png" alt="ResumeForge home: a from-zero-to-deliverable checklist with step status, counts of total and open Jobs plus generated Resumes, and a list of upcoming reminders color-coded by urgency" width="900">
</p>

**Resume workbench**: typography settings and page overview on the left (page limit, pagination report), Resume content in the middle and the A4 preview on the right in exact mode, rendering the exported PDF itself; any parameter change updates all three.

<p align="center">
  <img src="docs/images/workbench-en.png" alt="Resume workbench: Template set to Classic and Layout preset to Standard on the left with a Page overview showing a single page at 97% full, Resume content editing in the middle with Basic info, Education, Experience, Projects and Skills tabs, and the Resume preview in exact mode (the exported PDF itself, zoomable) on the right" width="900">
</p>

The remaining screens (Job Square, apply desk, Web form, mock interview, Fact ledger), together with preview zoom, layout diagnosis and the export panel, are reachable from the sidebar after [Installation](#-installation). More screenshots are in the [gallery on the website](https://magicapple123.github.io/ResumeForge-official/en/#gallery).

## What ResumeForge does

An end-to-end pipeline from screening a job posting to interview review; the output of each stage can be revised and fed back into earlier stages.

<p align="center">
  <img src="docs/images/what-it-does-en.png" alt="What ResumeForge does: find and understand Jobs → judge the fit → write a Resume that holds up → export and deliver → apply and follow up → interview and review" width="1000">
</p>

It addresses a specific problem: **job-search material is fragmented.** JDs live in browser bookmarks, the resume exists as several “final” files, application progress is kept in notes, interview questions are forgotten afterwards, and after multiple revisions it is hard to tell which version went to which company.

A second problem matters more: **generative models polish wording and also fabricate.** The greatest risk in a resume tool is not poor typography but writing content that never happened, which surfaces at the first follow-up question. ResumeForge therefore separates **facts** from **wording** and manages them independently: school, company and project names in generated output are compared entry by entry against the Profile library, and any mismatch raises an **anti-fabrication warning**; if the body still contains unfilled 【待补】 (“to fill”) markers, the export is blocked with the exact positions listed.

## ✨ Features

<details>
<summary><b>All features at a glance (89 items, click to expand)</b></summary>

<p>Every feature name below links to its section in the official docs; the sections that were missing have been written in this pass.</p>

<br>

| Area | Description |
| --- | --- |
| [📋 Job management](https://magicapple123.github.io/ResumeForge-official/en/docs.html#jobs-manual) | Paste a posting and it is parsed into a draft; **paste several at once and each is split out and confirmed one by one**; skill tags and their sources are labeled automatically. The filter bar also has **“only missing company / missing salary / no source link”**, which lists the rows that look broken and shows how many there are; tick them and delete through the usual batch flow, and a wrong deletion can be restored from the trash |
| [🗂 Candidate jobs](https://magicapple123.github.io/ResumeForge-official/en/docs.html#jobs-pool) | Park postings you have not vetted yet, then import them into Jobs in one click (the assistant can import them for you too) |
| [📥 Drag and drop](https://magicapple123.github.io/ResumeForge-official/en/docs.html#jobs-drag) | Job parsing, attachments, photos and dataset backups can all be dragged in from your file manager; drop anywhere in the window and the extension routes it: `.zip` imports a dataset, `.csv` imports a job sheet, `.json` starts a hand-written Resume |
| [🖱 Batch status changes](https://magicapple123.github.io/ResumeForge-official/en/docs.html#jobs-batch) | Right-click a row in Job Square and choose “Batch select” to enter multi-select, then use the batch toolbar to **set the status** of the ticked Jobs in one go, or delete them |
| [💡 JD breakdown](https://magicapple123.github.io/ResumeForge-official/en/docs.html#match-reading) | Generates a structured summary of the requirements, the supporting quotes from the original posting, and general preparation advice |
| [🎯 Match analysis](https://magicapple123.github.io/ResumeForge-official/en/docs.html#match-five) | Compares your Profile against the JD line by line and returns five verdict types plus an applying recommendation, with quotes and evidence; the verdicts **carry no percentage**, and admission looks only at the verdict |
| [📊 Reference score](https://magicapple123.github.io/ResumeForge-official/en/docs.html#match-score) | A 0–100 score with 5 sub-scores, **display-only and never part of admission**, always shown with a disclaimer |
| [📈 Batch match analysis](https://magicapple123.github.io/ResumeForge-official/en/docs.html#match-batch) | In Job Square, switch to selection mode, tick several Jobs and choose “AI analyse fit”: each Job is analysed **one by one** against your Profile and listed from the highest reference score down; run it now or in the background, and results are saved to Analysis history for later |
| [🤖 AI Job comparison](https://magicapple123.github.io/ResumeForge-official/en/docs.html#match-compare) | Tick 2–12 Jobs in Job Square and the AI first checks each match, then ranks them side by side and explains why; it runs in the background and saves the result to Analysis history |
| [👤 Profile library](https://magicapple123.github.io/ResumeForge-official/en/docs.html#profile-sections) | Thirteen Sections (Basic information / Education / Experience / Projects / Skills / Campus activities / Honors & awards / Summary / Academic achievements / Research Projects / Intellectual Property / Certifications & Qualifications / Language proficiency) unified into one Profile library: **only the Sections in the Current Plan appear**, empty Sections show an empty state; Basic information and Summary are single entries, everything else can be added, removed and drag-reordered; click a heading to **collapse** it (collapsed Fields with values still reach the AI and the paper), and only **Hidden** excludes it, keeps the value and can be restored. You can add Custom Sections (open-source contributions, say) and add Custom Fields to any Section, including the 13 built-in ones: when adding, choose a **Paper placement** (Title line / Metadata / Gray fields before body / Body / Gray fields after body / not on paper; short fields default to gray-after-body, multi-line fields to body) and **Material only** (feeds AI generation and Web form, never printed); a Custom Section prints as its own block and can be laid out the same way. **Every Section can be shown or hidden on the Profile page individually** (hidden = removed from the Current Plan, excluded from generation, export and Web form; Basic information cannot be hidden), and “Hidden Sections” at the top restores them one at a time; Fields are now a responsive multi-column grid rather than one field per row |
| [🗂 Plans and the Current Plan](https://magicapple123.github.io/ResumeForge-official/en/docs.html#profile-plans) | A Plan records only “a name plus which Sections take part” and **copies no Profile data** — any edit inside a Plan is immediately visible in every Plan; the “Current Plan” dropdown and “Manage Plans” sit in the Profile page header, and switching only affects what later creations, generations and Web form runs read: saved Resumes and drafts in progress are untouched. “Profile settings” in the page header opens the same panel, whose **Plan / Sections and fields** tabs manage Plans, Sections and Fields; the per-card gear and “Manage Plans” remain. Generation, creation and Web form all read through the Current Plan, and a Plan can only **remove** material, never add to what may be sent; the default Plan always exists and cannot be deleted, so deleting the current one falls back to it with a notice. **A new Plan starts with every Section hidden** except Basic information; when created outside the editor you are switched to it and can reveal Sections one by one; Custom Sections carry a “Custom” badge next to their heading on the Profile page |
| [🧭 Legacy Profile upgrade notes](https://magicapple123.github.io/ResumeForge-official/en/docs.html#upgrade-legacy) | Upgrading a 1.0 Profile library to 2.0 archives the whole package under `backend/data/legacy-archive/` and starts 2.0 on an empty database; 1.0 releases only warned and never moved data |
| [🌐 Career scenarios](https://magicapple123.github.io/ResumeForge-official/en/docs.html#profile-scenario) | The “Career scenario” menu in the app header combines career stage, target industry and function, employment status and purpose (with built-in shortcuts such as career change, research applications and returning to work, plus your own). **Switching only changes the guidance and suggestions in this window — never your Profile, Jobs, existing Resumes, applying settings or background tasks**; when generating you must explicitly turn on “Use for this generation” (off by default, and employment status is not sent by default), and the server freezes a snapshot of the scenario used for that run |
| [📝 Web form profile](https://magicapple123.github.io/ResumeForge-official/en/docs.html#webform-data) | The **unified Web form supplement** inside My Profile, sitting next to the Resume material: ID and certificates, family, student status, health and availability; Education, Experience, Projects, Academic achievements, Certifications & Qualifications, portfolio and social accounts can all hold several entries. **Text recognition**: paste a whole screen of fields from a Web form (or hand over a screenshot or a PDF/Word file) and anything that maps to an existing field is filled in; fields outside the catalogue are listed as pending items and only added once you tick them, and **recognition results are proofread before they are written, and can be cancelled while running**. Web form filling reads Resume basics and the Web form supplement together; **Resume generation does not read the Web form profile**. Attachment notes are text only — files must be uploaded by hand |
| [🪪 Web form-only material](https://magicapple123.github.io/ResumeForge-official/en/docs.html#webform-data) | The old “Web form-only material” — country and region, ID, date of birth, political affiliation, native place, family details — is folded into the unified Web form profile; old values are still readable and are **used for filling only, never printed in an export** |
| [🖼 Resume photos](https://magicapple123.github.io/ResumeForge-official/en/docs.html#profile-photo) | Up to 8 photos; click a thumbnail to pick which one is used; **they stay on your machine and are never sent to a model** |
| [🧾 Fact ledger](https://magicapple123.github.io/ResumeForge-official/en/docs.html#claims-status) | Every claim records the fact, the wording, how strongly you own it and its boundary; **only “confirmed” entries take part in generation**, and unconfirmed ones are explicitly avoided |
| [📦 Material library](https://magicapple123.github.io/ResumeForge-official/en/docs.html#materials) | Certificates, portfolio items, links and notes in one place, with attachments, and a card view for details; the assistant can read and cite them |
| [🔍 Scanned-document OCR](https://magicapple123.github.io/ResumeForge-official/en/docs.html#materials) | Scanned PDFs and certificate photos with **no text layer** are recognized into text instead of being stored as dead weight: pick the **Recognition engine** in Settings — *Auto* (OCR when a DeepSeek key is set), *OCR only* (fails loudly without a key instead of quietly shipping the file elsewhere) or *Vision only* (**never** sends an OCR request). Text PDFs still go through the local `pypdf` path, so not a byte leaves the machine. OCR pages are read one by one, so long scans report **real page progress**; the panel only offers “stop waiting”, because disconnecting does not stop server-side recognition and is still billed |
| [🔌 MCP servers](https://magicapple123.github.io/ResumeForge-official/en/docs.html#mcp) | Workbench → MCP servers (`/skills?tab=mcp`): attach remote HTTP or local stdio servers, run “Test connection”, then allow tools one by one through a whitelist (**none are exposed by default**); tool names are `mcp__server__tool` and responses are treated as untrusted material and length-capped |
| [🧩 Skill package install](https://magicapple123.github.io/ResumeForge-official/en/docs.html#skills) | Workbench → Skills → Install from link (or drop a `.md` / `.zip`): paste `.md` / `.zip` / `owner/repo`, list candidates first and install only the ones you tick; `scripts/` are stored but never executed, and only public repositories and public URLs are allowed |
| [📎 Attachment formats](https://magicapple123.github.io/ResumeForge-official/en/docs.html#materials) | Material library → Edit → **one “Add attachment” entry** takes images / PDF / Word (docx) / txt / md / json / csv (`.doc` is refused with “save as .docx first”); “Copy” on an image puts the image on the clipboard so you can paste it straight into chat or a document, other formats copy their extracted text, and “Save as” downloads the original file; a scanned PDF with no extracted text warns you but can still be saved |
| [📁 File copy store](https://magicapple123.github.io/ResumeForge-official/en/docs.html#materials-copies) | The “File copies” tab in the Material library shows a copy of every file you stored (images and PDFs preview inline, anything else opens in its system app in one click); copies live in the application data directory and are rebuilt automatically when you switch datasets or migrate; the assistant can list them |
| [🖼 Screenshot and document recognition](https://magicapple123.github.io/ResumeForge-official/en/docs.html#recognition-input) | Job and Profile recognition accept screenshots and pdf / docx (paste an image with Ctrl+V, up to 4 files, ≤2 MB each and ≤5 MB in total) and extract the text locally; **results are listed as a checklist for proofreading and only written after you confirm, and recognition can be cancelled at any point** |
| [🤖 AI-tailored Resume](https://magicapple123.github.io/ResumeForge-official/en/docs.html#generate) | Streams a Resume generated from facts filtered by the JD; you choose the enhancement strength, length (1–3 A4 pages), font size and Template (6 built in); **the font can be the bundled Source Han Sans (about 32 MB, downloaded on demand in Settings) or any font you uploaded before, and only affects preview / HTML / PDF** (Word and Markdown do not follow it); **Section order is adjustable** (in the preview, and PDF / Word / Markdown exports follow); **the contact block can force a line break before any field** (each field stays whole, so long URLs are never truncated) |
| [✍️ Write the Resume yourself](https://magicapple123.github.io/ResumeForge-official/en/docs.html#write-editor) | Pre-fill from your Profile and then edit freely, with the JD's responsibilities and requirements kept alongside for reference; **the tabs and visible Fields follow the Current Plan of My Profile** (frozen at creation), and Custom Sections use the same three-zone card editor as system Sections (title and metadata / gray text before and after the body / body); every Field is an independent draggable block that can sit on the Title line / Metadata / Gray fields before body / Body / Gray fields after body / Hidden; Custom Fields land by Paper placement just like default Fields instead of being written into a carrier as “label: value”; **the “New Resume” dialog now shares the workbench editor** (three-zone cards plus Field placement, with the initial content projected from the Current Plan); Language proficiency is a separate tab; **the “Fill from My Profile” menu at the top of the middle column groups sources and only fills empty Fields**, never overwriting what you typed; open a Field and click again to collapse it, hide or delete Fields and Entries from the context menu, and a Field you reveal returns to where it was; “Resume structure” has a single collapse toggle (it reads “Collapse all” when expanded and “Expand all” when collapsed) and a “Order” panel for moving Sections up and down; new Resumes and AI generation follow the My Profile order by default, which you can adjust by hand or sync in one click, and a general creation can clear everything; the “+” at the end of the tab strip creates a Section **for this Resume only** (it does not appear in the Profile library), and a Custom Section can be deleted from its tab with Ctrl+Z to undo |
| [✍️ Resume writing aids](https://magicapple123.github.io/ResumeForge-official/en/docs.html#write-transforms) | **STAR quantification**, a **phrasing generator**, **multi-style polishing**, **translation between Chinese and English** and **version diffing** (computed locally); in “Adjust resume content” select a passage, right-click “AI polish”, and **only that passage changes** (you see the result before it is written) |
| [⚡ Revise with AI](https://magicapple123.github.io/ResumeForge-official/en/docs.html#generate-revise) | “Revise / regenerate with AI” at the bottom of the preview: give instructions and **only what you asked about changes** (the rest is preserved word for word); leave it empty and the whole Resume is regenerated (same facts, new wording); Job suggestions can be **accepted one by one** and update the current Resume directly |
| [🎓 Research Resume](https://magicapple123.github.io/ResumeForge-official/en/docs.html#write-academic) | Four columns in the middle of the workbench — Academic achievements / Research Projects / Intellectual Property / Certifications & Qualifications — with title, author order and your own position, publication status (**under review is not the same as published**; six values including under review and preprint), DOI or link, and issuer / date / status for credentials; empty rows write nothing. “Document mode” under “Layout” switches between **Standard Resume and Long CV** (standard is 1–3 pages, Long CV allows up to 10, and switching back clamps and warns); the generation dialog can set it explicitly too (it never switches on its own); page breaks can be set per Section or per Entry (see the pagination row) |
| [🌐 General Resume](https://magicapple123.github.io/ResumeForge-official/en/docs.html#generate-general) | “Generate with AI” in the Resume Center header, or a hand-written “New resume”, produces a cross-industry Resume **aimed at no particular Job**: the whole Profile is used, nothing is filtered by direction, experience in every direction is kept, and you can have as many as you like; generation can pick Standard Resume or Long CV. A new Resume's tabs, tab names and each Section's **visible Fields** follow the **Current Plan** (Custom Sections show the name you gave them, Fields hidden in the Profile do not appear, Sections missing from the Current Plan have no inputs, and Sections that already hold body text always stay), and are frozen into that Resume at creation — later Plan changes only affect Resumes created afterwards; changes to the Profile or a Plan switch refresh it automatically |
| [📄 External resume](https://magicapple123.github.io/ResumeForge-official/en/docs.html#generate-center) | Resume Center → “External resumes” uploads a PDF / Word / txt / Markdown resume made elsewhere: the original file and its extracted text stay on this machine; opening one lands on the **original file** preview. In-place editing and version history are **experimental switches, off by default** under Settings → Experimental features (enabling them adds the Beta “Edit” / “Version history” tabs; turning a switch off hides the entries but never deletes existing revisions). You can also run a text-level check (placeholders / numbers / contact details / length / weak wording, plus keyword coverage when a JD is present), read Job-tailored suggestions, recognize text from scanned files, and download the original (choosing the uploaded name / current name / a custom one), and favorite it, and give it a note (**shown as its own column**; right-click the row to edit it). It is **never converted into an editable Resume and never enters the workbench or its export pipeline**, but it can be chosen in Job Tracker, the apply queue, job matching (text level), mock interviews and the assistant; it can be deleted (to the trash) and restored |
| [🗂 Expression library](https://magicapple123.github.io/ResumeForge-official/en/docs.html#write-assets) | “Common phrases” in the Workbench left column: save a bullet with “Save this bullet” from its right-click menu or the panel button, or create one yourself; search and filter by job tag; after “Insert”, check the readable target in the dialog and confirm with “Insert here” to add a **new standalone bullet** below the selected bullet (or at the end of the entry) — existing content stays unchanged, the insert saves immediately and selects the new bullet; unsaved edits block inserting and saving with a prompt to save first; deleting moves to the trash and can be undone |
| [🔗 Source verification and fact locks](https://magicapple123.github.io/ResumeForge-official/en/docs.html#claims-source) | “Source verification” in the left column: **follows the sentence selected in the middle column** and never guesses a source from textual similarity. When unlinked, “Choose source” lets you pick an existing source, or expand “Add manual source” (name only) and finish with “Link to resume” in one go; when linked it shows the source title · kind and “Matches the source”, with “Unlink” (inline confirm, body unchanged). When the source changes, the single primary button “Update from latest source” prefills the latest text for review and writes it with “Update resume”. The status row has a one-tap “Lock this sentence / Locked · Unlock” (**lock protection**, formerly fact locks): an AI rewrite that touches a locked value is rejected with **a value-by-value list of what would change**, and locks constrain the AI only, never your own edits; when locks exist a “Lock protection (N)” fold lists them for review and removal |
| [🛡 Anti-fabrication check](https://magicapple123.github.io/ResumeForge-official/en/docs.html#generate-fabrication) | The school, company and project names in generated output are compared against your Profile library and any mismatch raises a warning |
| [🛡 Quality and compliance checks](https://magicapple123.github.io/ResumeForge-official/en/docs.html#quality) | Duplicate detection, sensitive words, exaggeration risk, deep-dive risk, compliance and ATS checks, all local and all wired to the Fact ledger |
| [🧭 Generation notes](https://magicapple123.github.io/ResumeForge-official/en/docs.html#generate-notes) | A collapsible “why this Resume looks like this” in the preview: Job signals, what the generation was composed of and why things were left out; material that did **not** make it in is listed as a **neutral checklist** grouped by Section (kept apart from “possible fabrication” warnings), and each group offers **“Let AI write this part”**; generation reads the GitHub profile and personal site from your Profile and prints them on the Resume |
| [📚 Resume history](https://magicapple123.github.io/ResumeForge-official/en/docs.html#generate-center) | Every generated and hand-written Resume is kept; favorite it, filter by source, add a Note (**now a column of its own in the list**, editable from the row menu) and export it again |
| [🔗 Job links](https://magicapple123.github.io/ResumeForge-official/en/docs.html#jobs-related) | One Job can link several Resumes, and you can jump between the Job and the Resume in both directions |
| [🧰 Workbench](https://magicapple123.github.io/ResumeForge-official/en/docs.html#skills) | Two pages, “Skills” and “Layout”: fill in the parameters (line height / page margins / accent color and so on) and the Resume is compressed onto one page, or let the assistant do it. Custom-template authoring and HTML import are retired; old templates still render as they are |
| [🎨 Try and compare](https://magicapple123.github.io/ResumeForge-official/en/docs.html#templates-trial) | “Try and compare” in the workbench template gallery: compare two Templates side by side **using my content**, with real page counts and overflow; the layout override can “keep the current layout override” or “adopt the Template default” (which clears font size, line spacing, colors, page margins and local typography and asks for confirmation first, with one undo before saving); leaving the trial does not touch the Plan, and only adopting writes to history |
| [🧭 Resume structure](https://magicapple123.github.io/ResumeForge-official/en/docs.html#write-outline) | “Resume structure” in the left column (formerly “Document outline”) groups content by page / column → Section → Entry → placement (Title line / Metadata / Gray fields before body / Body / Gray fields after body / Hidden): drag to reorder, drag a Field into another placement group to change where it prints, copy it, **hide** it (excluded from the real export), or lock its content or its typography; it supports **structure search** (filter and highlight, keyboard navigation) and hovering a Field on the paper locates it directly, and Fields and bullet points can be hidden or copied individually. While you drag, the tree and the preview on the right **follow in real time** (also when a narrow window tucks the editor into a drawer, where the change still counts as unsaved work), and a single history step is recorded only when you let go; the not-included list under the tree starts collapsed with only its title and count, and each group offers “Add to Resume” (it counts the saved revision, so save your workbench changes first) |
| [🖥 Professional view](https://magicapple123.github.io/ResumeForge-official/en/docs.html#layout-pro) | Preview toolbar: whole page / fit width / 100% zoom, page navigation, guides and a grayscale proof; the action bar's “Commands”, or Cmd/Ctrl+Shift+P, opens the command palette, and a workspace preset only toggles panel visibility; “Crop photo” only changes the framing (**the original is untouched** and can be restored), and all three exports use the same derived crop; **without a crop the photo is shown at its own aspect ratio** and is never forced into a square or stretched |
| [🔠 Local typography](https://magicapple123.github.io/ResumeForge-official/en/docs.html#write-field-layout) | The “Styles” group in the left column sets **global font size, tracking and line spacing, page margins and the appearance colors**; anything you have not overridden follows the Template and is labeled with where it comes from, and can be reset to inherited item by item (type a value or step it, Shift-click for five steps); per-Field and per-role local typography lives in the middle column under **right-click → “Adjust typography”**: the popover has collapsible groups with an adjusted count and a fixed “Restore to template” footer, the scope is inferred from the selected Field, and color, line spacing, indent (bullets move with the text), bullets, alignment and tracking can be changed in place, date and metadata Fields also offer a “Date position” (date on the right / date right after the title, with the draft and the exact PDF agreeing); the text tools above the body input offer **bold** and **links** (clickable in HTML, rendered as the visible text “text (URL)” in PDF and Word) while the italic entry is gone; the three bullet outlets are unified as “· / – / none”; the “Entry field typography” panel sets, per Section or per Entry, the 1–3 columns, alignment, column gap, order and full-row span of the gray fields before and after the body, columns are equal-width by default, and with two or more you can **set each column's width** (as a percentage that must add up to 100 before it applies) and **each gap**; HTML / PDF / Word / Markdown all share the same packing result. “Skills per row” groups skill tags up to 1–4 per row at natural width and gives long entries a full row (draft / exact PDF / Word agree). The “Photo” group holds both the size slider and border controls in one place (only in the last “Photo” group; the upper “Style” group no longer duplicates a photo row): photo size 40%–240% (100% is the classic baseline), and photo / name size / section-title size / entry gap are absolute sizes that stay unchanged across templates (switching resets photo offset and crop by default, with an option to keep them; border width/color/radius are kept); drag the slider for live preview and reset with ↺ after a change. The “+” on the tab bar can add sections from “My Profile” (carry content or add an empty section; already-added ones are disabled), and every section except Basic Info can be deleted from its context menu and undone. With “Preview inline formatting” on, formatted fields open as rich-text preview and formatting commits return to preview immediately; toolbar icons reflect the selection as active / mixed / inactive |
| [📄 Pagination control](https://magicapple123.github.io/ResumeForge-official/en/docs.html#layout-paging) | “Typography settings → Pagination” in the left column: **Sections** can be set to “start on a new page / keep together”, and **Entries** selected in “Resume structure” can be set the same way, saved with the Resume and honoured identically by HTML / PDF / Word. **The page overview and “Get pagination report”** measure page count, last-page usage, overflow and manual breaks through the same pipeline as the real PDF; the page cells are laid out at equal width and “Page limit reached” appears once the limit is used up; the draft preview never fakes pagination and never draws fake page breaks |
| [🎛 Layout optimization](https://magicapple123.github.io/ResumeForge-official/en/docs.html#write-optimize) | “Optimize under constraints” below the layout diagnosis card in the preview: set the constraints first (do not change font size / minimum page margins / target 1–2 pages), then get up to 3 **different** candidates (which parameters changed, how much overflow was removed, the readability cost); applying writes the values back into the sliders; when nothing is feasible it says why and **never shrinks the font size silently**; there are also **content reduction candidates** (merge duplicate entries, deduplicate bullet points, trim low-relevance material) which you confirm item by item |
| [✅ Workbench checks](https://magicapple123.github.io/ResumeForge-official/en/docs.html#write-check) | “Check Resume” in the action bar examines content, typography and the exported artifact together, sorts problems into “must fix / worth checking / typography suggestion”, points at the location and the way to fix it, and can be re-run afterwards |
| [🏷 Save-conflict choice](https://magicapple123.github.io/ResumeForge-official/en/docs.html#write-conflict) | When you save in the Resume workbench and the same Resume was changed in another window, you are asked to “use the latest”, “compare the differences” or “save a copy”; **your changes never silently overwrite someone else's** |
| [↪ Undo and redo](https://magicapple123.github.io/ResumeForge-official/en/docs.html#write-history) | “History” in the left column: every content, typography and structure action can be undone or redone (consecutive typing collapses into one step); **each step spells out what changed** (Sections added, removed or reordered / Entries added, removed or hidden / Fields added, moved or removed / how many passages changed / typography parameters), with name, Entry count and page count on hover, and clicking a step returns you to it; a bad edit is one click away from being undone, and **⌘/Ctrl+Z and ⇧⌘/Ctrl+Z work too**. Dragging a continuous slider only updates the preview and records one step when you let go, so one undo steps back past the whole drag instead of a single tick |
| [🗃 Named versions and Job variants](https://magicapple123.github.io/ResumeForge-official/en/docs.html#write-versions) | “Versions” at the top of the workbench: store the current content and typography as an **immutable snapshot** (create, with an optional name that is generated when left blank / freeze a marker / compare the default and the previous version Field by Field as “old → new” / restore); restoring produces **a new current version** while past versions and records already applied with stay as they are. Job variants are edited independently (create from the current Resume or from a career scenario, then “Create variant”), can **selectively sync** the content paths you tick without overwriting other Job tailoring, and can hold **their own typography** and be exported straight from the variant |
| [🌐 Bilingual versions and glossary](https://magicapple123.github.io/ResumeForge-official/en/docs.html#write-bilingual) | “Bilingual versions” in the workbench: “Generate translation” translates the latest content of the current Resume and **writes the target language variant in one click** without touching the current Resume; the result banner shows how many fields were written, offers “Undo”, and lists the fields kept in the original language by lock protection; “Preview translation” opens the whole translated page in a read-only dialog that leaves the master document untouched and creates no dirty values; “Pinned terms” (formerly glossary) is a dataset-level dialog that pins fixed translations (people, companies, skills and so on; add / edit / lock / delete, restored from the trash); “Restore as original copy” resets an already translated variant; variants share the main layout, and exporting a variant snapshots that variant’s content |
| [📦 Export shape](https://magicapple123.github.io/ResumeForge-official/en/docs.html#export-forms) | The export dialog starts by choosing a **delivery pack** or **individual files**: a delivery pack wraps the chosen formats into one zip (optionally archiving the originals and a hash manifest), while individual files let you multi-select formats and **export them one by one** with a progress indicator showing how many are done, and when one fails it tells you how many already succeeded. Both share the same typography result and export configuration |
| [📄 Multi-format export](https://magicapple123.github.io/ResumeForge-official/en/docs.html#export-formats) | PDF **downloads directly** (rendered on the server); Word / HTML / Markdown / txt / JSON all export; HTML / PDF / Word and Markdown with typography are **rendered from one and the same layout result on the server** — same fields, same order — and JSON emits the new document structure (including each item's paper placement and typography); watermarks and **one-click redaction** are supported. The preview toolbar can switch to **“Exact”**, which shows exactly the PDF the export engine lays out, point for point identical to the file you download; after configuring a watermark or redaction you can **preview the real artifact** before exporting. Past the page limit it **never shrinks the font size**: it truncates at the limit and says so |
| [📦 Delivery pack export](https://magicapple123.github.io/ResumeForge-official/en/docs.html#export-archive) | “Export delivery pack” on the Resume detail: formats and naming rules, watermark / redaction, **a preview of the real artifact configuration**, savable as an export configuration; exports a zip plus a manifest (hashed item by item) and can archive the **delivery originals** (hashes and the font / render versions used, which you can inspect and delete) |
| [💾 Save location](https://magicapple123.github.io/ResumeForge-official/en/docs.html#privacy-save) | Settings → the “Data & storage” tab → the “Save location” card: by default exports only go to the browser's download directory, and once you pick a folder with the native picker, exports from the local front end **also land a copy there**; remote or cross-site exports are refused |
| [📦 Offline share pack](https://magicapple123.github.io/ResumeForge-official/en/docs.html#share) | Packs a redacted HTML / PDF plus a read-only snapshot and a comment-return file, and can be “read-only” or “commentable”; a commentable pack supports **annotations on objects**: import the returned `annotations.json` and mark each annotation resolved or ignored, and annotations whose object changed must be re-linked (annotations never enter any applying artifact). The `resume.html` footer carries a single “Made with ResumeForge · date” line, while **exported PDF and Word files carry no logo and no footer text** |
| [🚀 Automatic apply desk](https://magicapple123.github.io/ResumeForge-official/en/docs.html#apply) | Collect automatically by keyword and city (site filters are carried over wholesale and it runs in the background); confirmed Jobs queue up and drive your local browser to apply, and **only Jobs whose source is inside a recruiting site are accepted** |
| [📮 Submitted & delivery receipt](https://magicapple123.github.io/ResumeForge-official/en/docs.html#apply) | On a **successful** apply record, click “I've submitted”: it adds an “applied” tracker entry (an entry already further along is never downgraded), schedules a follow-up reminder 7 days out and freezes a delivery snapshot — repeated clicks create nothing new. The “delivery receipt” in the same drawer turns that snapshot into an **inspectable record**: which Resume version went out (title + content fingerprint), to whom, export artifact and page count, which fields were filled (exact URL match against Web form fill records; a miss shows as “unknown”), how many fact-ledger doubts remain and which manual steps are still missing. Three states, **waiting on you > has doubts > ready**; “the Resume changed after delivery” is shown as information only and never changes the state |
| [📝 Web form](https://magicapple123.github.io/ResumeForge-official/en/docs.html#webform) | Fills corporate application forms in a **separate dedicated browser**: type a URL to open it in a new tab and manage the URL history without clobbering pages you already have open; each page can be switched between batch and point-and-fill. It reads the whole page and checks each value before filling, or confirms a suggestion next to the input you click; fields the rules cannot recognise can be handed to the AI, which **only receives page text and field names, never your Profile values**. The browser model is shared with the apply desk but runs in its own window; fill records contain real values and stay local. **It fills, it never submits**, and passwords and verification codes are never filled automatically; **it only writes into text-like controls** — dropdowns, radio buttons, checkboxes and date pickers are left alone and honestly listed as “needs your click”; a separate **relaxed mode** can try label and context matching and click dropdown and popover options (see the next row). When filling finishes it shows the **success rate** (fields filled / readable fields on the page) and can export **redacted diagnostics that contain no Resume values**, which makes it easy to report a field it could not recognise. The address bar has no magnifier button (type a URL and press Enter); while the browser runs, “Close browser” is a circle-with-a-slash icon that shows its name on hover; and the toolbar sticks flush to the content area without covering the page header |
| [📧 Job mail center](https://magicapple123.github.io/ResumeForge-official/en/docs.html#mail-center) | Left nav “Mail” (after Web form, before Job tracker): bind QQ/163 app passwords, generic IMAP/SMTP, or Gmail/Outlook OAuth, with multiple accounts and a unified switcher; the first sync pulls the full last-90-days inbox plus Sent/Drafts/Archive/Spam, then runs incrementally and reconciles remote deletion/read/star/reply state (remote replies merge into the thread); snippets are plain text, HTML bodies keep their original styling inside a sandboxed iframe and older mail is refetched when opened; a “Spam” tab shows the spam folder, misclassified job mail also appears in All / Job / Unread / Starred with a source badge, and “Not spam” in the row menu moves it back to the inbox (view and move back only); Read, reply, reply-all (hidden when this account is the only recipient and there is no Cc), forward and compose, mixing internal resume, external resume and device-file attachments. An explainable, manually correctable job-mail smart view shows its evidence and can link jobs/progress — nothing is written until you confirm. AI drafting only produces editable drafts behind the outbound preview. Assistant mail access is **off by default**; once enabled it can search, summarize and extract deadlines within the chosen scope without changing read state |
| [🟢 Relaxed mode](https://magicapple123.github.io/ResumeForge-official/en/docs.html#webform-relaxed) | The Web form's **optional exception, off by default**: once you explicitly switch it on, it tries to match unrecognised text inputs (including Custom Fields) by label and context and clicks dropdown and popover options itself (**strict option matching plus read-back verification**); in relaxed text matching, low-confidence candidates backed only by weak context are left unticked for you to confirm, and repeated experience entries are only filled when the record count and the page order can be paired. Consent and declaration checkboxes still need item-by-item confirmation; date pickers and file uploads are never touched. The Job assistant has no tool to switch it on — do it on the page or in Settings. Relaxed matching can pick wrong, so proofread after filling; a multi-value popover only acts when every value matches |
| [🧠 Learnt while filling](https://magicapple123.github.io/ResumeForge-official/en/docs.html#webform-learned) | When you hit a field **ResumeForge does not know**, **both entry points** can record it: batch mode shows one summary prompt when it finishes (**everything ticked, everything “General” by default**, and you can untick individual items), and point-and-fill puts a “Remember this” next to **every box**, so you can **record it on the spot** — **even a box it recognised but has no value for** (fill it in place without jumping to another page). Once remembered, the same field is **pre-filled automatically** next time. Each entry picks a scope: **General** (true wherever you apply) / **Scenario** (tied to an applying channel) / **This time** (recorded but never auto-filled, for one-off values such as a referral code). Source and scope can be edited or removed in the Web form profile at any time, and **values the AI recognised are labeled “AI recognised”** because it is likelier than the rules to misread a field. **Custom Fields outside the catalogue** (a supervisor's name, a lab, say) can take part in Web form filling too: normal mode accepts only a unique exact match, and relaxed mode matches by label or context and flags low confidence; when something is ambiguous or fails a safety veto it does not guess, so proofread after filling. **There is exactly one destination, the Web form profile**: Resume fields are never learnt (the code that could modify them does not exist), and passwords, verification codes and other people's details are intercepted and cannot be learnt. Everything stays local and **is never read during Resume generation** |
| [🔓 Login status](https://magicapple123.github.io/ResumeForge-official/en/docs.html#apply-login-status) | **Experimental (Beta, off by default)**: enable it in **Settings → Experimental features** to show the **Login status** button with a Beta badge in the Apply header. Logins stay independent per source — one expiring does not affect the others. One row each, with **Check**, **Log in again** (really opens that browser's login page; the cookie row gives you a paste box) and **Check all** (in series — two browsers at once steal focus). Opening the panel **only reads the cache**: a check really opens the browser, so it never runs on its own; when no login signal can be read it says **Unknown** rather than a false Expired; the same source is not probed twice within 60 seconds |
| [🎯 Job tracker](https://magicapple123.github.io/ResumeForge-official/en/docs.html#tracker) | One record per company walks from “applied → screening → assessment / test → interview → offer”: a clickable five-station route map, a parallel schedule timeline (2 / 4 / 6 weeks with panning; **remembers the last span and pan position**), today's to-dos, a progress detail drawer, in-place status change and quick edit; live jobs collected from the Apply desk can be hidden |
| [🗓 Calendar reminders](https://magicapple123.github.io/ResumeForge-official/en/docs.html#reminder) | Set reminders for applications, interviews, referrals and so on, **color-coded by urgency** (overdue / within 24 hours / within 3 days / later), with a list and a month view. **A reminder that comes due writes a record to the header bell** (the notification centre) **regardless of the task-card switch**; unread items are kept for 30 days, with per-item read and “mark all read” |
| [🔔 Follow-up sweep](https://magicapple123.github.io/ResumeForge-official/en/docs.html#tracker) | With **Settings → Assistant & AI behaviour → “Task cards”** switched on (off by default), a background sweep looks at applications that are **still active and have had no update for over 7 days**: 7–21 days produces a **follow-up list card**, over 21 days a **confirm-status card** (the two never overlap); at most 5 companies per card and one card per kind per week. The card only states “N days since you applied, no status change has been recorded since”, and never claims the other side replied; you can mark each company “contacted / they replied / stop following up”, and **only the decision is recorded — the tracker status is never touched** |
| [🤝 Referral management](https://magicapple123.github.io/ResumeForge-official/en/docs.html#referral) | Record the referrer, the referral code and note images, follow up by status and compute a **referral conversion rate** |
| [🧭 Company research](https://magicapple123.github.io/ResumeForge-official/en/docs.html#research) | Enter a company name (role and JD optional) and one run returns two blocks: **source cards** from web search (official site, recent news, company profile, each labeled with its site and authority) and a **web brief with numbered citations** you can expand back to the original pages; the two calls are independent, so **a failed brief never swallows the cards** (it only shows the reason); “Deep research” is off by default (multi-round search; results join the model context and are billed as tokens) and the page reports how many searches ran and how long it took |
| [📈 Job search analytics](https://magicapple123.github.io/ResumeForge-official/en/docs.html#analytics) | Four modules: **stage conversion** (four conversion rings with in-place expandable notes; nothing shifts on hover), **monthly application trend** (3 / 6 / 12 months, smooth curve with gradient area, hover and keyboard arrows), **stage timing** (adjacent stages vs. from application, median days and sample counts) and **application outcome comparison** (channel / internal resume / external resume / multiple roles at one company; sortable, with the repeat filter and no paging); the question mark beside the title opens an in-place definitions bubble, and the right side holds the weekly goal and Export overview (CSV covering all 12 months) |
| [⭐ Favorites](https://magicapple123.github.io/ResumeForge-official/en/docs.html#jobs-favorites) | Browse favorited Jobs and Resumes on pages, jump to a detail view or remove the favorite |
| [🎤 Mock interview](https://magicapple123.github.io/ResumeForge-official/en/docs.html#interview) | Set the Job, the difficulty and the interviewer's style, then answer round by round while the interviewer comments and probes; the session closes with per-dimension scores and improvement advice; **you can keep probing below the report, or stop** (probing does not consume official rounds); material can be picked from records or imported as files (the Job side takes PDF / TXT, the Resume side takes screenshots, and a parse failure says why); **a round can be paused at any time** (the timer stops, the count is greyed out as paused, and paused time never counts toward the duration) |
| [🎙 Realtime voice call](https://magicapple123.github.io/ResumeForge-official/en/docs.html#interview) | A full-screen call view: the interviewer's portrait, a breathing waveform, **the current question and your answer**, and the transcript scrolling on its own (the page itself never scrolls). Spoken answers are transcribed and sent; **the interviewer is read aloud by cloud TTS** (Bailian `qwen3-tts-flash`, default voice Cherry) synthesised sentence by sentence with the next one pre-fetched, and it **falls back to the browser voice with a visible reason** when synthesis fails — never silent. Nine parameters (voice / rate / volume / pause threshold / hold-after-filler / auto-send / barge-in sensitivity / max segment length / read-aloud) are stored on this machine, apply immediately and can be reset; with auto-send off every transcript lands as an **editable bubble** you can fix, re-say (only the latest segment) or discard, and a submitted answer can be **edited and re-asked** |
| [🎯 Personalized question bank](https://magicapple123.github.io/ResumeForge-official/en/docs.html#bank-questions) | Generates three kinds of question per Job — **basics / project deep dive / questions for HR** — with a reference answer available for any single question; real interview questions can be used to reverse-engineer edits to the Resume |
| [🔎 Interview deep dive](https://magicapple123.github.io/ResumeForge-official/en/docs.html#drill) | Stress-tests the Fact ledger entry by entry, with **the criteria fixed before you ever see the question**; instead of a score it reports “verified / partly verified / unverified / contradictory” |
| [🧠 Interview notes base](https://magicapple123.github.io/ResumeForge-official/en/docs.html#bank-exp) | Captures real interview experience (questions / retrospective; the company and Job are filled in from the linked Job, no separate input) and makes it searchable, with cards that open the full text |
| [📖 Knowledge base](https://magicapple123.github.io/ResumeForge-official/en/docs.html#materials) | Written material such as interview summaries, Resume tips and search strategy, with category tags and Markdown previews; it offers an interview overview, quiz-yourself cards, source-evidence marking and a review queue; the assistant can search, add and edit it |
| [💬 AI Job assistant](https://magicapple123.github.io/ResumeForge-official/en/docs.html#assistant) | Streaming chat that can be linked to a Job / Resume / Profile and to web search; it can look up reminders, referrals, interview notes and analytics and **only writes data when you explicitly ask**; before answering it is given the local time and weekday (late at night it suggests going to bed); its tool set covers applying-failure diagnosis, typography queries, and recording interview notes and referrals; open it from the Toutou bubble on any page; the sidebar and the floating chat keep separate histories, and the floating one only exposes web search and reasoning effort. **It can also hand you real files**: ask it to export a Resume (html / pdf / docx / md / txt / json — the same render pipeline as the Resume Center's own export button), to write a md / csv / txt / json text file, or to lay a Markdown document out as a PDF (headings, paragraphs, lists, tables, code and quotes only; anything else degrades to a paragraph). Each artifact lands in the Material library's “My files” tab, the reply carries the download link, and it counts as a reversible write: you see a before / after preview first, and deleting it goes to the trash. **Every AI run in the app can be stopped**: each generation (polish, question bank, JD parsing, Profile / Web-form parsing, external-resume recognition, company research, mail writing and classification, fact-ledger drafts, progress parsing, interview rounds) shows **Stop**, which really halts the server side instead of only closing the panel; switching pages or closing the panel never interrupts a run, the header **Background tasks** entry shows what is still running and its progress, and the result is waiting when you come back |
| [🎛 Job preferences](https://magicapple123.github.io/ResumeForge-official/en/docs.html#assistant) | Settings → “Assistant & AI behaviour” → “Job preferences” keeps the constraints you keep repeating (target role family, cities, salary floor, work mode, employment type, excluded companies and industries, overtime, banned words, length, tone, availability, this-conversation-only, 13 kinds in all) so a new conversation does not start from zero. **One entry = one confirmed value**; the assistant saying “noted” does not count — you pick “always” or “this conversation only” on the confirmation card. Every entry can be edited, sent to the trash, or rolled back one version, and preferences **only constrain the assistant: they never reach Resume content or the fact ledger** |
| [🔓 Assistant relaxed mode](https://magicapple123.github.io/ResumeForge-official/en/docs.html#assistant-relaxed) | Settings → the “Assistant & AI behaviour” tab → the “Assistant relaxed mode” card: off by default; once on and **announced in advance**, the assistant may read the full Profile (including sensitive fields such as name and phone number, Web form values and past conversations), while credentials such as API keys are never sent in any mode |
| [🧩 Skills](https://magicapple123.github.io/ResumeForge-official/en/docs.html#skills) | Create, import and edit skills (a prompt plus knowledge files); enable them in a conversation to shape how the assistant answers there |
| [🗒 Conversation management](https://magicapple123.github.io/ResumeForge-official/en/docs.html#assistant-sessions) | Rename, pin, favorite, group and archive conversations, and export them as Markdown or save them to the Material library. Renaming preserves the conversation's position in history |
| [📌 Toutou clipboard](https://magicapple123.github.io/ResumeForge-official/en/docs.html#assistant-clipboard) | **Double-click the Toutou bubble** to open it: store snippets you paste repeatedly and copy them in one click; they only live in your local browser and are never uploaded (a single click still opens the assistant) |
| [🏠 Home](https://magicapple123.github.io/ResumeForge-official/en/docs.html#home) | Quick entries in the order you use them, across 7 destinations; the upcoming-reminders card embeds a compact month calendar, and its **“View all” deep-links to the reminder panel** (`/tracker?reminders=1`). Task cards are split into **“Waiting for you”** and **“Tasks”** (assistant-created multi-step work only), both showing unfinished items only; the header **bell** collects unread notifications (reminder due / task finished / batch finished) for 30 days |
| [🖱 Interface details](https://magicapple123.github.io/ResumeForge-official/en/docs.html#shortcuts) | Row actions collapse into “More actions”; lists and cards **open their detail view on a single click** (Enter works too); dates are picked from a calendar; **modules you do not use can be switched off in Settings → “Appearance & language” → “Interface and navigation”** (only the entry is hidden, no data is deleted, and Home and Settings always remain). Light/dark switching now expands the new theme in a circle from the toggle (about 380 ms going light, 280 ms going dark, skipped entirely under “reduce motion”), the brand icon cross-fades between star and moon, and the browser tab favicon follows the theme. In the desktop build the same settings group holds **“Desktop tray icon”** (a single switch, off by default: off follows the in-app theme, on follows the system theme) and **“Start when you sign in”** (read from the system startup entry; greyed out with a Task Manager hint when it cannot be read). The in-app **User guide** opens on the seven-stage job-hunt roadmap and can switch between a **step-by-step view** and an **all-shortcuts view**; it shows the saved jobs, applications pending and recent records for the current dataset. Clicking a stage or shortcut opens the matching page, tab or form. The nine-section guide adds a fixed directory, curated questions, full notes and cross-section search, and new-resume, new-reminder and new-knowledge shortcuts open their forms directly |
| [🔍 Global search](https://magicapple123.github.io/ResumeForge-official/en/docs.html#search) | One box that searches Jobs, Resumes, referrals, reminders, interview notes, the Fact ledger, the Material library and Skills at once |
| [📤 Outbound preview and usage](https://magicapple123.github.io/ResumeForge-official/en/docs.html#privacy-outbound) | Settings page: before you send Profile material to a model or another service, see **what is about to go out** (target service, categories of material, attachments, excluded fields, whether page text is fetched and the text itself); “Model usage” lists calls and tokens per task / model — **an unknown token count is never shown as 0**, and no cost is estimated without a configured price. The preview text exists in memory only and is never written to disk; usage can be broken down per task / model / dataset with **end reasons and retries**, and cost is only estimated when a unit price is configured |
| [✅ Batch select and delete](https://magicapple123.github.io/ResumeForge-official/en/docs.html#shortcuts-batch) | Resume Center, assistant conversation history, past interviews, deep-dive history, calendar reminders, question bank history and Web form fill records all support **batch selection**: “Batch select” → tick → “Delete selected” with one confirmation (everything goes to the trash and can be restored) |
| [🔄 Check and update](https://magicapple123.github.io/ResumeForge-official/en/docs.html#upgrade-check) | Settings can check for a new version and create, export and import datasets; a dataset backup **includes the model API key by default** (you can untick it; on Windows it is carried DPAPI-encrypted) **and, since format 7, the voice / semantic-search / web-search / proxy settings as well** (keys follow the same tick; old versions refuse the package instead of silently dropping them); **on Windows double-click `start.cmd` / `stop.cmd` / `update.cmd`, on macOS double-click `start.command` / `stop.command` / `update.command`** — all zero-dependency one-click scripts — and `uninstall.cmd` cleans up the local environment. **An update dialog appears at startup only when a newer version really exists** — current vs latest version, package size, release notes, download progress and a SHA-256 check before “Restart and install”; “Later” stays quiet for 24 hours and “Skip this version” stops prompting for that release, and nothing pops at all when you are up to date |
| [♻️ Trash](https://magicapple123.github.io/ResumeForge-official/en/docs.html#trash) | 24 kinds of content go to the trash first and can be restored or destroyed in bulk; only a second confirmation really destroys anything. Since 2026-10 the four kinds “Plans / Custom Sections / Custom Fields / Profile entries” are included, and since 2026-11 “Job preferences” |
| [🔑 Your key, your call](https://magicapple123.github.io/ResumeForge-official/en/docs.html#model-presets) | 16 built-in service presets (DeepSeek / Claude / Doubao / OpenAI / Ollama …) with model discovery, advanced parameters and a switchable API protocol. The **“Key map”** at the top of **Settings → External connections** says, for every credential, where it is configured, which features use it, and what an empty value means; each key shows only its first/last 4 characters and has a **“Copy key”** action that writes to the clipboard from the backend (the plaintext never appears in a response or a log). The DeepSeek search key has a **“Test key”** button (zero-cost request, never blocks saving), a **“Custom”** search source accepts your own Kimi-style or generic endpoint, and an empty search key **reuses the DeepSeek model key** when the model points at `api.deepseek.com` |

</details>

## 📦 Installation

**The release build is the recommended option**: no repository clone and no Python or Node.js to install. All packages are on the [Release page](https://github.com/magicapple123/ResumeForge/releases), each with a matching `.sha256`; they can also be downloaded from the [website](https://magicapple123.github.io/ResumeForge-official/) if GitHub is slow.

Supported: **Windows 10/11 (x64)**, **macOS 14+ (Apple Silicon native; Intel Macs download their own `x64.dmg` — publishing resumed in 2.5.0 — but the optional local semantic-retrieval model still needs Apple Silicon)**, and **Linux (x86_64 / aarch64, glibc ≥ 2.31 — Ubuntu 22.04+, Debian 12+, Fedora 38+ and similar)**.

### Choosing a build

| Build | Form | Use case |
| --- | --- | --- |
| `ResumeForge-Setup-<version>.exe` | Windows installer: installs and adds a shortcut | Most Windows users |
| `ResumeForge-<version>-x64.dmg` / `-arm64.dmg` | macOS installer: drag “简历通” into Applications (Intel and Apple Silicon each get a native build; both are published again since 2.5.0) | Most macOS users |
| `ResumeForge-<version>-windows.zip` / `-macos.zip` / `-linux.zip` | Portable archive: unzip and run, writes nothing outside its folder | No installation; easy to carry on a USB drive |
| `ResumeForge-<version>-x86_64.AppImage` / `-arm64.AppImage` | Linux single-file app: mark executable and run, nothing installed system-wide | Most Linux users |
| `ResumeForge-<version>-all.zip` | All three portable archives in one file | One machine per platform |
| Source (`git clone`) | Run it yourself; needs Python and Node.js | Reading or modifying the source |

> The installers are **unsigned and not notarised**, so the first launch is blocked once — the way out differs per platform:
> - **Windows (`.exe`)**: SmartScreen says “Windows protected your PC” → click **More info** → **Run anyway**;
> - **macOS (`.dmg`)**: “Apple could not verify…” → in Applications, **right-click the app → Open**.
>
> Do not disable your security software or change system security settings for this. The cause and how to verify a download are covered in the [FAQ](#-faq).

### Let an AI assistant install it

If you would rather not pick a package yourself, hand the prompt below to **Codex, Claude Code, DeepSeek or another AI assistant that can run commands**: it detects the OS, picks the matching build, verifies it and starts the app. An archive you have already downloaded works too — give the assistant its path. Expand it, copy the whole prompt and paste it to the assistant.

<details>
<summary><b>Copy this prompt (click to expand)</b></summary>

<br>

```text
Install ResumeForge on this machine. It is a local-first resume tool.

Repository: https://github.com/magicapple123/ResumeForge
Releases: https://github.com/magicapple123/ResumeForge/releases/latest

Work through the steps below and report the result of each one:
1. Identify the OS and architecture (Windows 10/11 x64; macOS 14+ on Apple Silicon or Intel — on Intel Macs download `x64.dmg`; the app runs, but the optional local semantic-search model is unavailable) and pick the matching build:
   Windows → ResumeForge-Setup-<version>.exe (installer) or ResumeForge-<version>-windows.zip (portable)
   macOS → ResumeForge-<version>-x64.dmg / -arm64.dmg (installer) or -macos.zip (portable)
2. Download it and verify it against the matching .sha256 from the same page; stop and tell me if they differ.
3. Install it in the default location, or unpack the portable archive to a sensible directory (tell me the path).
4. Start it: the installer from the Start menu / Applications; the portable build via start.cmd (Windows), start.command (macOS) or `bash start.sh` (Linux).
5. Confirm that http://127.0.0.1:8005 loads in the browser, then report the install path, version and checksum result.

Note: the packages are unsigned. On Windows the installer trips SmartScreen on first launch — click More info → Run anyway; on macOS, if it says it cannot verify the developer, right-click the app in Applications and choose Open. Do not disable security software or change system security settings for this.
```

</details>

### Starting the app

| Install form | Start | Stop |
| --- | --- | --- |
| Windows installer (`.exe`) | Start menu → “ResumeForge” | Closing the window sends it to the tray; choose “Exit” from the tray menu to quit completely |
| macOS installer (`.dmg`) | Applications → “ResumeForge” | Same: closing the window leaves it in the menu bar — quit from there |
| Portable archive / source | Double-click `start.cmd` (Windows) / `start.command` (macOS) / `bash start.sh` (Linux) | Double-click `stop.cmd` / `stop.command` / `bash stop.sh` |

**The desktop installers** open a native window with the back end built in: no shell commands and no address to remember.

**Portable archives and source checkouts** create the virtual environment and install dependencies on first run, then open the back-end address in your browser (a release build already contains the compiled front end in `frontend/dist`, served same-origin, so Node is not needed at runtime):

```text
http://127.0.0.1:8005
```

After that, use the start / stop scripts; **Exit** in the page header stops both processes.

### Running from source

```powershell
git clone https://github.com/magicapple123/ResumeForge.git
cd ResumeForge
```

Requirements (Python 3.11 – 3.13, Node.js ≥ 20.19; the launcher installs them if missing), handling a blocked first launch on macOS, changing ports and uninstalling are documented in the [user guide](docs/user-guide.md) under “Startup and platforms” and “Uninstall”; the development loop, tests and smoke commands are in the [maintenance handbook](docs/maintenance.md).

### Configure a model (optional)

Open **Settings → “AI models”** in the sidebar, choose a built-in preset (which fills in the endpoint and model name) or “Custom model (OpenAI-compatible)”, enter the API key and click “Test connection”. The **23** built-in presets cover DeepSeek, Qwen, Doubao, Zhipu GLM, SiliconFlow, Kimi, Tencent Hunyuan, OpenAI, Claude (Anthropic native), Google Gemini, Baidu Qianfan, iFlytek Spark, MiniMax, OpenRouter, StepFun, Ollama, xAI Grok, Mistral, LM Studio, Groq, Together AI, Perplexity and AI API.

The API protocol has three options: **OpenAI-compatible (Chat Completions, default) / Anthropic native (Messages) / OpenAI Responses (experimental)**. Responses is off by default and saved configurations are unaffected; when unsure, expand the “provider protocol support” matrix on the Settings page (its footer carries the verification date).

> **A model is optional**: Job parsing, Profile parsing, the five match verdicts, version diffing in the writing aids, quality and compliance checks and every export format are **local rules** and work offline. Only generation actions (AI-tailored Resume, JD breakdown, mock interview, Job assistant, interview deep dive) require a model; with a local model such as Ollama or LM Studio, even generation stays on your machine.

### Configure voice transcription (optional)

In **Settings → “Voice & interview” → “Voice transcription”**, fill in an OpenAI-compatible transcription service (OpenAI, Groq, SiliconFlow and the like; DeepSeek has no transcription capability, so configure a separate provider. Endpoint such as `https://api.openai.com/v1`, model such as `whisper-1`, and that service's API key). Then the assistant input, the mock-interview answer box and the interview-review follow-up box all support **dictation**: recognised text is **placed in the input first**, and you review (and may edit) it before sending it yourself — it is **never sent automatically**, and a follow-up is only filled in, never submitted. Limits per clip: 3 minutes for the assistant and the answer box, 1 minute for review follow-ups (audio over 10 MB is rejected too). **Audio is sent to the transcription provider you configured; the app does not store audio files.**

Mock interviews also have a **dedicated realtime voice-call view**: complete spoken answers are submitted automatically after endpoint detection, and the interviewer replies through the browser's built-in speech synthesis (available voices depend on the browser and operating system). An optional camera preview is off by default and stays local; it is not uploaded or recorded.

### Configure semantic search (optional)

Resume generation can optionally use **semantic retrieval** to recall Profile entries that keyword matching misses (design and boundaries: [Architecture](docs/architecture.md); field reference: [User guide](docs/user-guide.md)). It is **off by default**; enable it under **Settings → “AI models” → “Semantic search”**, which offers two modes. **Enabling a provider is all it takes** — no environment variable is needed (`RAG_RETRIEVAL_ENABLED` remains a developer/evaluation master switch).

- **Local model (recommended; one-off download of about 110–126 MB depending on platform — Windows 111 MB, macOS 110 MB, Linux 122–126 MB, the zip transfer sizes recorded in the asset manifest; the Settings card shows the exact figure for your machine; Windows x64, macOS 14+ on Apple Silicon, Linux x86_64 / aarch64).** Click “Download local model” once: the packed embedding model (about 74.6 MB zip) and an isolated ONNX runtime (35–51 MB zip depending on platform) are verified against a pinned SHA-256 and unpacked into `backend/data/rag-model/` and `backend/data/rag-runtime/` (unpacked on disk, model plus runtime take about 237–280 MB depending on platform), then “Enable local model” turns it on. Neither the weights nor the runtime are part of the installer, the release archive or a backup package, and **Profile text never leaves your machine**. Only the first download needs a network connection; “Delete downloaded files” returns to not-downloaded.
- **Remote service (0 download; any 64-bit platform, including Intel Macs).** Choose a provider preset (Alibaba Cloud Bailian, OpenAI, Zhipu AI, SiliconFlow, local Ollama) or “Custom”, fill in an OpenAI-compatible endpoint address, model name and API key, click “Test connection” (the dimension is probed automatically — there is no dimension field) and then “Enable remote search”. The first enable for a host shows a one-time **privacy confirmation** — “Item texts will be sent to <host>”, “Name, phone and email are never sent” — and a changed host asks again. The request carries **only the whitelisted text of Profile entries**; a separate option under “Advanced” allows loopback/RFC1918 hosts for a local Ollama or LM Studio.

**Any failure falls back automatically to the keyword path** — download error, checksum mismatch, offline, invalid key, HTTP 401/429/5xx, dimension mismatch. Enabling it therefore cannot break Resume generation, and “Turn off semantic search” (or “Clear API key”) restores the previous behaviour exactly. Intel Macs have **no onnxruntime wheel for the local model**, so the local option is unavailable there; the remote option works normally.

For the full field reference, privacy boundaries, upgrades and rollback, and AI troubleshooting, see the [official user docs](https://magicapple123.github.io/ResumeForge-official/docs.html).

## 🔐 Data, privacy and boundaries

The app handles ID and phone numbers, company names and Resume text, so the boundaries are stated first:

- **Everything stays on your machine by default.** Resumes, Jobs, the Fact ledger, settings, attachments and photos all live in the local data directory (the main database is `backend/data/resume_forge.db`; the desktop build uses `%APPDATA%\ResumeForge\data`); exporting, rendering and PDF generation also happen locally, with no third party involved.
- **Semantic search follows the same boundary.** The local model stays on your machine; the remote option sends only whitelisted Profile-entry text (no name, phone, email or private links) to the host you configure, after a one-time confirmation per host.
- **Requests only leave when you configure a target and trigger the action yourself.** The target is a model provider whose endpoint and key you entered, and the content is limited to the minimum this generation needs; **photos are never sent to a model**.
- **No recruiting-site password, cookie, token or verification code is stored.** Applying and Web form connect over CDP to a browser you signed into yourself, and you complete any QR-code sign-in.
- **No hard-coded keys.** `.env`, the database, photos and export files are all ignored by `.gitignore`; on Windows the API key is stored DPAPI-encrypted.
- **Interview camera footage stays on this machine.** The camera is off by default and never requested until you enable it in Settings → Interview camera (a one-time explanation comes first). Recordings are video only (no audio), live in the local data directory, are **excluded from backups**, expire after 7 days by default, and are deleted together with the interview; sampled frames are sent to the model you configured for presence feedback and are never written to disk.
- **One-click redaction when sharing**: an offline share pack contains only redacted HTML/PDF plus a read-only snapshot.
- **It listens on the loopback address only.** This is a single-user local deployment with no account system; exposing it to the internet is equivalent to publishing the local database.

If you believe you have found a security problem, please follow [SECURITY.md](SECURITY.md).

## 🔄 Updating without losing data

In the Windows desktop app, open **Settings → Updates & help → Check for updates**. The release notes follow the app language. Select **Update now** to download, verify and install the update. While the app is closed, a native **Installing update** window remains visible; the updated app then opens automatically and keeps your resumes and settings. If you hide the download, select **View update progress** in Settings to reopen it.

Jobs, Profile, Resumes, assistant history and model configuration are stored in `backend/data/resume_forge.db`; server environment variables are stored in `backend/.env`. Both are ignored by Git, so `git pull` never overwrites them.

- **Mail credentials never enter a backup.** Mailbox app passwords and OAuth refresh/access tokens are stored through the OS secure store (DPAPI / Keychain / Secret Service) and are stripped from every export — even when you tick “include API keys”, which only covers model API keys. Restored mail accounts are kept but marked as needing re-authorisation; remote-attachment caches are re-downloadable and stay out of the package, while progress/reminders/delivery records you confirmed are kept even after the source mail is deleted remotely.

- **Backup**: **Settings → “Data & storage” → Datasets → Export current dataset**. The package holds a full database snapshot of that dataset, its attachments, fonts and the global model configuration (**the model API key is included by default and you can untick it**) but no login state; on a new computer, “Import backup as new dataset” restores it — details in [docs/upgrading.md](docs/upgrading.md).
- **Migrate between versions, not across them**: format 5 and later carry the global model configuration, format 6 and later also carry fonts, and format 7 also carries the voice / semantic-search / web-search / proxy settings; older versions (≤1.0.2) refuse the package and ask you to upgrade. **The other direction is limited too: 2.0 will not import a 1.x backup package** — a database inside the package without `app_schema_epoch` is refused outright, with a pointer to open it in ResumeForge 1.0.2; packages exported by 2.0 itself import normally.
- **Delivery archive**: after the original Resume is deleted you can still find past deliveries by title, company, Job and source; what you download is a replayed snapshot and is not guaranteed to be byte-identical to the original file.
- **One-click update**: double-click `update.cmd` on Windows or `update.command` on macOS; only program files are replaced, and `data/`, `.env` and `runtime/` stay as they are.
- **An update within the same major version never touches the database**: migrations run on the next start and are backed up to `backend/data/backups/` beforehand. **1.x → 2.0 is the exception**: the old database is archived wholesale into `legacy-archive/<timestamp>/` and a new empty one is created, starting from blank (the archive keeps all the old data and can be opened with 1.0.2; **nothing is migrated across**). **Settings → “Updates & help” → Software updates** checks, downloads and shows progress; the update package is verified against its `.sha256`, and **success is determined by the version actually running**.

Do not use `git clean -fdx`, and do not delete the whole project directory and copy a new one over the top. The full procedure is in [docs/upgrading.md](docs/upgrading.md).

## ❓ FAQ

<details>
<summary><b>Do I need an internet connection?</b></summary>

No. Apart from the apply desk's collection and applying, the Web form — the only two paths that visit recruiting sites — and the AI generation you trigger yourself (including the assistant's web search), every feature works offline; with a local model such as Ollama or LM Studio, even AI generation never leaves your machine. The optional **local** semantic search needs a one-time download of about 111 MB (Windows; zip transfer size); after that it runs offline too.

</details>

<details>
<summary><b>Which Jobs are supported? Technical roles only?</b></summary>

Every kind of Job. The sample data deliberately uses marketing operations, and the skill vocabulary has 10 categories and over 200 terms covering, besides programming / front end / back end / databases / cloud native, office and business tools, cross-industry professional skills (financial analysis, HR, user operations…), certifications and qualifications, and general abilities — so non-technical roles get skill tags just as well.

</details>

<details>
<summary><b>Can the AI fabricate content in my Resume?</b></summary>

Three safeguards apply: only entries marked “confirmed” in the Fact ledger participate as facts; unconfirmed claims are explicitly avoided; and the school, company and project names in the output are compared against your Profile library, with a warning on any mismatch. If the body still holds unfilled 【待补】 (“to fill”) placeholders, the export is blocked outright and the locations are named.

</details>

<details>
<summary><b>How is the match calculated, and why is it only a reference?</b></summary>

Because a score makes people believe it can predict the outcome of an application. The five verdicts explain the “why” and tell you directly what to change in the Resume; the 0–100 **reference score** is display-only, **never feeds into admission**, and carries a disclaimer.

</details>

<details>
<summary><b>How are multiple Jobs and Resumes organised?</b></summary>

One Job can link several Resumes, and a Resume shows the Job it targets; the Resume Center filters by source (AI-generated / written by you), by keyword and by “has a Job or not”, Favorites keeps the important ones together, and the trash catches accidental deletions. **Multiple versions of the same Job are folded into one row** (“Job · N versions”) showing the last update and how many times it was sent; expand it to pick a specific version — favourites, preview, export and delete act on that one version only, and folded rows are excluded from batch selection.

</details>

<details>
<summary><b>Where do I see the “Tasks” card, and what does turning it off do?</b></summary>

On the **Home** page, split into “Waiting for you” (decisions) and “Tasks” (multi-step work the assistant created; follow-up sweep cards are no longer mixed in). Both show only unfinished items — waiting first, then in progress, at most 3 in total; finished tasks leave Home and can be reviewed from the tracker or the assistant. A reminder that comes due is now its own row (“From: reminder · type · due · company/Job”) with “Got it” and “Go to tracker”, and its finished state is hidden here too. The master switch is **Settings → “Memory & skills” → “Task cards”**: turning it off stops creating new cards and hides them from Home, while existing records are kept and come back when you turn it on again. **A reminder still notifies you when it is due even with this switch off** — that is the separate “Notifications” group in Settings.

</details>

<details>
<summary><b>How does voice input work? Does it send anything automatically?</b></summary>

First configure an OpenAI-compatible transcription service in **Settings → “Voice & interview” → “Voice transcription”** (endpoint / model / key). Then click the microphone in the assistant input, the mock-interview answer box or the review follow-up box: the recognised text only fills the input, and **you send it yourself** — nothing is submitted automatically. Audio goes to the provider you configured and the app does not store it; per-clip limit is 3 minutes (1 minute for follow-ups).

</details>

<details>
<summary><b>Where is the data stored, and how do I move it to another computer?</b></summary>

All of it in the local data directory: the main database is `backend/data/resume_forge.db` (the desktop build uses `%APPDATA%\ResumeForge\data`), and attachments, photos, custom fonts and backups sit in the same directory, with no third party involved. To move, use “Settings → Data & storage → Export current dataset”, then “Import backup as new dataset” on the new machine; details in [Updating without losing data](#-updating-without-losing-data).

</details>

<details>
<summary><b>Which operating systems are supported?</b></summary>

Officially there are launchers for Windows 10/11, **macOS 14+** and Linux (`start.cmd` / `start.command` / `start.sh`) and installers (a Windows installer, a macOS dmg and Linux AppImages). **macOS 13 and earlier are no longer officially supported**: this release raised the floor to macOS 14 for the optional local semantic-retrieval runtime (the app may still start on older systems, but they are untested and get no support). Intel Macs get a native `x64.dmg` (publishing resumed in 2.5.0) and can use **remote** semantic retrieval, but not the local model. Linux is accepted on **x86_64 / aarch64 with glibc ≥ 2.31** (Ubuntu 22.04+, Debian 12+, Fedora 38+ and similar); older distributions and other architectures are untested. Python and Node do not need to be installed: the first start prepares portable runtimes.

</details>

<details>
<summary><b>What should I do if security software blocks the download?</b></summary>

**First, check which build you downloaded** — the paragraph below only applies to the **portable source archive**:

- **Portable archive** (`ResumeForge-<version>-windows.zip` / `-macos.zip` / `-linux.zip`) and a `git clone`: the package contains **no executable files** — it unpacks to source code, launcher scripts (`.cmd` / `.command` / `.ps1`) and documentation, with no `.exe` / `.msi` / `.dll`, so static scanning rarely flags it; Windows' “unknown publisher / SmartScreen” warning applies only to `.exe` / `.msi`, not to the archive itself.
- **Installer** (`ResumeForge-Setup-<version>.exe`, `.dmg`, `.AppImage`): this *is* a binary, so security software scans it like any other program, and because it is unsigned the first launch is blocked — on Windows click **More info → Run anyway**, on macOS right-click the app in Applications and choose **Open**.

What can genuinely be intercepted is **the first launch**: it downloads portable Python and Node from python.org / nodejs.org into the project's own `runtime/` (nothing is installed system-wide, and macOS needs no Homebrew) — and downloading then executing a runtime is a pattern heuristic scanning examines closely. The download runs over HTTPS and is **verified against the official SHA256** before anything is unpacked; if Python and Node are already installed, those are used as they are and nothing is downloaded twice.

To verify that a file has not been altered: every release ships a matching `.sha256` — on Windows use `Get-FileHash .\ResumeForge-<version>-windows.zip -Algorithm SHA256`, on macOS / Linux use `shasum -a 256 …`, and compare it with the value in the file.

**Disabling security software or adding an exclusion is not recommended.** If the hash matches and the file is still blocked, report the blocked file name and the log via [Issues](https://github.com/magicapple123/ResumeForge/issues) or the group; this indicates a problem that needs fixing.

</details>

<details>
<summary><b>Why is local-only operation required?</b></summary>

The app has no account system or permission model, and business data (including personal details such as ID and phone numbers) is not encrypted at rest. Multi-user access would require authentication, TLS and auditing first, which is outside the scope of this release.

</details>

## 💬 Community and feedback

- **QQ group `922830167`**: for usage questions, feature requests and bug reports.
  **The installers are also mirrored in the group files**, for when GitHub downloads are slow or interrupted.

<p align="center">
  <img src="docs/images/qq-group-en.png" alt="QR code for the ResumeForge QQ group 922830167" width="300">
</p>

- **Bugs and feature requests**: file them through the [issue templates](.github/ISSUE_TEMPLATE) with the version number, your system and the steps to reproduce.
- **Security issues**: please use a private channel (see [SECURITY.md](SECURITY.md)) and do not disclose exploitable details in a public issue.

## ☕ Support the project

ResumeForge is **free and open source, permanently**, and donations do not affect any feature. If the project has been useful, voluntary support is welcome:

<details>
<summary><b>Support options (WeChat Pay / Alipay)</b></summary>

<br>

<p align="center">
  <img src="docs/images/appreciate-card-en.png" alt="Donation codes: WeChat Pay and Alipay, any amount; not donating affects nothing, and a Star supports the author just as much" width="640">
</p>

<p align="center">
  <sub>Any amount is appreciated; a <b>Star</b> above is equally welcome.</sub>
</p>

</details>

## 📖 Documentation

End users should begin with the [user guide on the website](https://magicapple123.github.io/ResumeForge-official/docs.html) (well formatted and searchable); developers should refer to the source documentation in this repository:

| Document | Contents |
| ---- | ---- |
| [User guide](docs/user-guide.md) |
| [Document index](docs/README.md) | **Start here**: which docs are current, which are only history, and how often each must be re-reviewed | Field reference, step-by-step instructions and privacy boundaries (the most complete document) |
| [Project map](docs/PROJECT_MAP.md) | Index from a feature to its implementation |
| [Architecture](docs/architecture.md) | Layering, data model, decision records, extension points |
| [Agent-native roadmap](docs/agent-native-roadmap.md) | Existing foundations, phased roadmap, open-source frameworks and safety boundaries |
| [Resume document model](docs/resume-document-model.md) | The v2 contract for Resume objects and fields, placement and layout planning, and the front-end contract |
| [Interview guide](docs/INTERVIEW_GUIDE.md) | Talking points and likely follow-up questions |
| [Maintenance handbook](docs/maintenance.md) | The six-step development loop, guards and red lines, manual start and smoke, known local pitfalls |
| [Copy style guide](docs/ui-copy-guide.md) | Canonical names and banned aliases; consult before changing UI copy |
| [UI quality spec](docs/ui-quality.md) | Design tokens, narrow-window interactions, keyboard and accessibility acceptance criteria |
| [Upgrade and rollback](docs/upgrading.md) | Version upgrades, archive updates, data backup and rollback |
| [AI troubleshooting](docs/ai-troubleshooting.md) | Model connection, timeouts, odd output and common errors |
| [Prompt tuning](docs/prompt-tuning.md) | The prompts used by each generation path and how to adjust them |
| [Verification playbook](docs/verification-playbook.md) | Evidence levels, counterproof and false-green detection: how to prove a change really took effect |
| [Collaboration SOP](docs/ai-collaboration-sop.md) | Task-brief skeleton, file ownership, hand-off and delivery-report structure |
| [Defect patterns](docs/defect-patterns.md) | 31 recurring defect patterns: how to spot them, why they are missed, and how to guard them |
| [Stale-build troubleshooting](docs/troubleshooting-stale-build.md) | The “my change did nothing” decision chain: process, artefact, cache, address family |
| [Operations handbook](docs/operations.md) | Release, signing, SBOM, backup drills, performance and stress scripts |
| [macOS build handoff](docs/mac-build-handoff.md) | End-to-end steps and a verification checklist for building the dmg on someone else's Mac |
| [Security self-check list](docs/security-agent-checklist.md) | Line-by-line audit of the assistant tool surface, paths, logs and network boundaries |
| [Quality specs](docs/quality/resume-quality-standard.md) | Acceptance criteria for Resume output (layout / content / export) plus three companion documents |
| [Architecture decision records](docs/adr/README.md) | Index, status and 「2.0 re-review」 conclusions for the five ADRs |

> Three **historical** documents are kept as process records, not as current state: `docs/system_design.md`, `docs/job-search-agent-plan.md`, `docs/tech-debt-plan-2026-11-14.md`.
| [Task brief and report templates](docs/templates/) | Copy-ready skeletons for task briefs and delivery reports |
| [Changelog](CHANGELOG.md) | What changed in every version |
| [Contributing](CONTRIBUTING.md) | Development environment, commit conventions, testing requirements |

## 🤝 Contributing

Issues and pull requests are welcome. Before starting, read [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md); the latter defines the repository's long-term maintenance rules, including conventions such as “one implementation per piece of logic” and “a new migration must update the tests”, which directly determine whether a pull request can be merged.

- For a bug fix, add a test that reproduces it first, then change the implementation;
- A user-visible behaviour change should update the README, `docs/user-guide.md`, the in-app user guide and `CHANGELOG.md` together;
- A new table or column requires an Alembic migration and a downgrade script, plus an assertion that “the set of tables is unchanged before and after”;
- Commit messages follow Conventional Commits (`feat:` / `fix:` / `docs:` …).

## 📄 License

Licensed under the [Apache License 2.0](LICENSE), © 2026 magicapple123.

- You may use it commercially, modify it, distribute it closed-source or relicense it, as long as you keep the copyright and license notices, mark the changes in modified files, and ship a copy of the license when distributing.
- The software is provided “as is”, without warranty of any kind, express or implied.
- **The code license does not include a trademark license**: the name “ResumeForge”, the icon and the logo are not licensed with it — use your own name and marks when redistributing.
- Versions 1.0.2 and earlier were released under MIT, and that license remains valid and irrevocable for those versions; Apache-2.0 applies to later versions.
- **Third-party components**: the optional semantic-retrieval model weights and isolated runtime are **not shipped** with the app — they are downloaded on first use and verified against pinned SHA-256 checksums. Their licenses (IBM Granite embedding model: Apache-2.0; onnxruntime: MIT; tokenizers: Apache-2.0; numpy: BSD-3-Clause) are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
- The Windows installer is built and signed in CI through the [SignPath Foundation](https://signpath.org) free code signing program for open source projects, so once the certificate is issued Windows will show the publisher as **SignPath Foundation** rather than the repository owner. As of this writing the test-signing pipeline is wired up and the production certificate is still pending, so the packages currently on the releases page remain unsigned (see the download section above). What is signed, where a signing request comes from and who approves it are documented in the [code signing policy](https://magicapple123.github.io/ResumeForge-official/en/code-signing.html).

## ⭐ Star history

If this project has been useful, a Star supports continued maintenance.

[![Star History Chart](https://api.star-history.com/svg?repos=magicapple123/ResumeForge&type=Date)](https://star-history.com/#magicapple123/ResumeForge&Date)

## Acknowledgements

Thanks to the [Linux.do](https://linux.do) community.
