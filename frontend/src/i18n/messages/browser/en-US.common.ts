// SPDX-License-Identifier: Apache-2.0
export default {
  "browserCommon.namespace": "Common",
  "browserCommon.nav.home": "Home",
  "browserCommon.nav.profile": "My Profile",
  "browserCommon.nav.jobs": "Job board",
  "browserCommon.nav.resumes": "Resume Center",
  "browserCommon.nav.tracker": "Job tracker",
  "browserCommon.nav.interview": "Mock interview",
  "browserCommon.nav.ai": "AI collaboration",
  "browserCommon.nav.materials": "Material library",
  "browserCommon.nav.search": "Search",
  "browserCommon.nav.settings": "Settings",
  "browserCommon.previewBadge": "Browser preview",
  "browserCommon.previewTitle": "ResumeForge browser preview",
  "browserCommon.shell.navigation": "Primary navigation",
  "browserCommon.shell.openMenu": "Open navigation",
  "browserCommon.shell.closeMenu": "Close navigation",
  "browserCommon.shell.mobileTitle": "Navigation",
  "browserCommon.shell.skipToContent": "Skip to main content",
  "browserCommon.shell.backToTop": "Back to top",
  "browserCommon.shell.language": "Interface language",
  "browserCommon.shell.version": "Version & updates",
  "browserCommon.shell.offline": "Offline",
  "browserCommon.shell.online": "Online",
  "browserCommon.shell.offlineHint":
    "You are offline: direct AI calls and online services are unavailable, while local data stays editable.",
  "browserCommon.save.idle": "No changes yet",
  "browserCommon.save.saving": "Saving…",
  "browserCommon.save.saved": "Saved in this browser",
  "browserCommon.save.error": "Save failed",
  "browserCommon.save.errorHelp":
    "This change was not saved and was rolled back to the last saved state. Check storage space and retry, or export a backup first.",
  "browserCommon.save.retry": "Retry save",
  "browserCommon.error.generic":
    "The action did not complete. Retry, and if the problem persists export a backup and check the browser console.",
  "browserCommon.error.storageUnsupported":
    "This browser does not support local storage (IndexedDB), so data cannot be saved. Use a current Chrome, Edge, Firefox or Safari.",
  "browserCommon.error.storageOpenFailed":
    "Could not open the local database. Close other tabs and retry; make sure site storage is enabled.",
  "browserCommon.error.storageReadFailed":
    "Could not read local data. Refresh and retry; check browser storage permissions if it continues.",
  "browserCommon.error.storageWriteFailed":
    "Writing to browser storage failed and this change was not applied. Check storage permissions and free space, then retry.",

  "browserCommon.error.storageConcurrentWrite":
    "The data was updated in another tab or window. Reload before saving; your change was not written.",
  "browserCommon.error.storageQuotaExceeded":
    "Browser storage is full, so this save did not complete. Export a backup, remove unused attachments or datasets, then retry.",
  "browserCommon.error.storageMigrationFailed":
    "Local data upgrade failed and the original data was left untouched. Refresh and retry, or restore a recovery point in Data & settings.",
  "browserCommon.error.storageFutureVersion":
    "Local data was created by a newer browser version and cannot be opened safely. Refresh after updating the app.",
  "browserCommon.error.datasetNotFound":
    "The dataset could not be found. It may have been removed or switched. Refresh and retry.",
  "browserCommon.error.datasetLastOne":
    "At least one dataset must remain; the last dataset cannot be deleted.",
  "browserCommon.error.datasetInvalidName": "Dataset names must be 1 to 64 characters.",
  "browserCommon.error.fileTooLarge":
    "The file is too large for the browser to process. Compress or split it and retry.",
  "browserCommon.error.fileInvalid":
    "The file type or contents are not supported. Choose a valid file.",
  "browserCommon.error.backupInvalidArchive":
    "The backup is not a valid ResumeForge ZIP or is corrupted. The current workspace was not changed.",
  "browserCommon.error.backupUnsafePath":
    "The backup contains unsafe paths, duplicate members or invalid file names and was rejected. The current workspace was not changed.",
  "browserCommon.error.backupLimitExceeded":
    "The backup exceeds browser safety limits and was rejected. The current workspace was not changed.",
  "browserCommon.error.backupInvalidManifest":
    "The backup manifest is invalid or incomplete and was rejected. The current workspace was not changed.",
  "browserCommon.error.backupUnsupportedVersion":
    "The backup comes from a newer ResumeForge version and cannot be imported. Upgrade to a version that supports this format.",
  "browserCommon.error.backupUnsupportedSchema":
    "The database schema version in this backup is not supported. Open and re-export it with ResumeForge desktop 2.6.6, or update the browser preview.",
  "browserCommon.error.backupMissingDatabase":
    "The backup is missing a required dataset database and was rejected. The current workspace was not changed.",
  "browserCommon.error.backupIntegrity":
    "The database in this backup is corrupted or failed integrity checks and was rejected. The current workspace was not changed.",
  "browserCommon.error.backupRowMismatch":
    "Database row counts do not match the manifest; the backup may be modified or damaged and was rejected. The current workspace was not changed.",
  "browserCommon.error.backupAssetMismatch":
    "Backup attachments are missing or fail SHA-256 verification and were rejected. The current workspace was not changed.",
  "browserCommon.error.backupSecretResidual":
    "Credentials were still detected before export, so the export was stopped. Remove the credentials and retry.",
  "browserCommon.error.backupUnsupportedCollection":
    "This nested backup structure is unsupported or a child package is invalid and was rejected. Re-export with desktop 2.6.6 and retry.",
  "browserCommon.error.backupImportFailed":
    "The import did not complete and the current workspace was not changed. Check the backup and retry.",
  "browserCommon.error.aiOffline":
    "You are offline, so the model service cannot be reached. Reconnect, or use the offline manual collaboration mode.",
  "browserCommon.error.aiConfigMissing":
    "AI service is not configured yet. Fill in the service URL, model and protocol before running or testing the connection.",
  "browserCommon.error.aiConsentRequired":
    "Your permission is required before sending data. Review the data scope for this request and grant consent first.",
  "browserCommon.error.aiCors":
    "Cannot reach the model service: CORS may block direct browser access or the network is down. Use a CORS-enabled endpoint, local proxy, or manual mode.",
  "browserCommon.error.aiNetwork":
    "Could not reach the model service. Check your network, endpoint and proxy settings and retry.",
  "browserCommon.error.aiHttp":
    "The model service returned an error. Check the endpoint, model name and protocol, then retry.",
  "browserCommon.error.aiAuth":
    "The model service rejected authentication. Check that the API key is valid and matches the current provider.",
  "browserCommon.error.aiRateLimit":
    "The model service is rate-limiting requests or the quota is exhausted. Retry later or check your provider quota.",
  "browserCommon.error.aiTimeout":
    "The model service timed out. Retry later, or shorten the input and use manual collaboration.",
  "browserCommon.error.aiCancelled": "The request was cancelled.",
  "browserCommon.error.aiInvalidResponse":
    "The model output could not be parsed as the expected JSON. The raw text is kept so you can edit it in manual mode and parse again.",
  "browserCommon.error.aiParseError":
    "The result could not be parsed. Check the field structure; the raw text is kept for editing and retrying.",
  "browserCommon.error.updateFailed":
    "Update check failed. Confirm the network is available and retry.",
  "browserCommon.unavailable.title": "This desktop page is not available in the browser preview",
  "browserCommon.unavailable.body":
    "The browser preview covers local job-search workflows and two AI modes. This page needs desktop-only features (files, automation, mail sync or assistant).",
  "browserCommon.unavailable.alternatives": "Available browser alternatives",
  "browserCommon.unavailable.openAi": "Open AI collaboration",
  "browserCommon.unavailable.backHome": "Back to workbench",
  "browserCommon.unavailable.desktopNote":
    "For the full feature set, return to desktop and move the same data with a full backup import/export.",
  "browserCommon.common.cancel": "Cancel",
  "browserCommon.common.close": "Close",
  "browserCommon.common.retry": "Retry",
  "browserCommon.common.refresh": "Refresh",
  "browserCommon.common.loading": "Loading…",
  "browserCommon.common.confirm": "Confirm",
  "browserCommon.common.delete": "Delete",
  "browserCommon.common.edit": "Edit",
  "browserCommon.common.save": "Save",
  "browserCommon.common.back": "Back",
  "browserCommon.version.title": "Version & updates",
  "browserCommon.version.browserVersion": "Browser build version",
  "browserCommon.version.commit": "main commit",
  "browserCommon.version.builtAt": "Built at",
  "browserCommon.version.desktopRelease": "Latest desktop release",
  "browserCommon.version.noRelease": "Release information is not available",
  "browserCommon.version.differences": "Main changes since the desktop release",
  "browserCommon.version.noDifferences": "No curated differences yet",
  "browserCommon.version.minFormat": "Minimum data format",
  "browserCommon.version.minDesktop": "Minimum desktop version",
  "browserCommon.version.desktopLink": "Open release page",
  "browserCommon.version.desktopLinkLabel": "Desktop downloads & releases",
  "browserCommon.version.checkUpdate": "Check for updates",
  "browserCommon.version.checking": "Checking…",
  "browserCommon.version.updateReady": "A new build is available",
  "browserCommon.version.updateNow": "Update now",
  "browserCommon.version.later": "Later",
  "browserCommon.version.upToDate": "You are on the latest build",
  "browserCommon.version.offline": "Update checks and direct AI calls are unavailable offline",
  "browserCommon.version.updateWarn":
    "Updating reloads the page with the new build. Save your edits first; unsaved changes block the update.",
  "browserCommon.version.unsavedBlocked":
    "Unsaved edits or an in-progress save were detected. Save first, then update.",
  "browserCommon.version.install": "Install app",
  "browserCommon.version.previewNotice":
    "This is a browser preview built from the latest main. Use the desktop release for the full feature set.",
  "browserCommon.version.releaseLinkUnavailable":
    "Version metadata does not include a desktop release yet. Check for updates when online.",
  "browserCommon.unavailable.page.apply": "Apply desk",
  "browserCommon.unavailable.page.webform": "Web form filling",
  "browserCommon.unavailable.page.mail": "Job mail center",
  "browserCommon.unavailable.page.analytics": "Job-search analytics",
  "browserCommon.unavailable.page.research": "Company & job research",
  "browserCommon.unavailable.page.assistant": "Job-search assistant",
  "browserCommon.unavailable.page.knowledge": "Knowledge base",
  "browserCommon.unavailable.page.skills": "Skill library",
  "browserCommon.unavailable.page.claims": "Claims ledger",
  "browserCommon.unavailable.page.drill": "Interview drills",
  "browserCommon.unavailable.page.externalResumes": "External resumes",
  "browserCommon.unavailable.alternativeJobs": "Jobs & trash",
  "browserCommon.unavailable.alternativeResumes": "Resume center",
  "browserCommon.unavailable.alternativeTracker": "Applications & reminders",
  "browserCommon.unavailable.alternativeInterview": "Interview prep & reviews",
  "browserCommon.unavailable.alternativeMaterials": "Attachments & files",
  "browserCommon.unavailable.alternativeSettings": "Data & backups",
  "browserCommon.home.quick.ai": "AI collaboration",
  "browserCommon.home.quick.aiDesc":
    "JD analysis, match analysis, resume generation/polish and interview prep; direct API or manual mode.",
  "browserCommon.home.quick.jobs": "Jobs",
  "browserCommon.home.quick.jobsDesc":
    "Create or import jobs, filter, favourite and restore from trash.",
  "browserCommon.home.quick.resumes": "Resumes",
  "browserCommon.home.quick.resumesDesc":
    "Generate from your profile, pick a template, preview and export.",
  "browserCommon.home.quick.profile": "Profile",
  "browserCommon.home.quick.profileDesc": "Maintain 13 profile sections for resumes and AI.",
  "browserCommon.shell.searchPlaceholder": "Search jobs, resumes, profile…",
  "browserCommon.shell.searchAria": "Search everything",
  "browserCommon.shell.localFoot": "Data stays in this browser only",
  "browserCommon.shell.datasetLabel": "Current dataset",
  "browserCommon.shell.homeLink": "ResumeForge workbench home",
  "browserCommon.save.reload": "Reload saved data",
  "browserCommon.save.dismiss": "Dismiss",
  "browserCommon.shell.desktopOnly": "Desktop only",
  "browserCommon.shell.downloadDesktop": "Download desktop app",
  "browserCommon.guide.title": "Browser preview guide",
  "browserCommon.guide.desktopHint":
    "Desktop adds the apply desk, web forms, mail, job assistant, knowledge base, fact ledger and research. Use a download entry on this page or in the header.",
  "browserCommon.guide.close": "Close",
  "browserCommon.unavailable.onlyDesktop": "Desktop only",
  "browserCommon.unavailable.section.purpose": "What it does on desktop",
  "browserCommon.unavailable.section.limitation": "Why the browser preview cannot run it",
  "browserCommon.unavailable.section.alternative": "Available alternatives in the browser",
  "browserCommon.unavailable.dataPreserved":
    "Imported data for these features stays untouched locally. The browser preview never deletes or rewrites it; export a backup or return to desktop to use it.",
  "browserCommon.unavailable.downloadTitle": "Need the full workflow?",
  "browserCommon.unavailable.downloadBody":
    "Download the desktop release for the apply desk, web forms, mail and job assistant, or export a full backup here and import it on desktop.",
  "browserCommon.unavailable.downloadNow": "Download desktop app",
  "browserCommon.unavailable.returnHome": "Back to home",
  "browserCommon.unavailable.purpose.apply":
    "Queue applications, autofill and submit them, and keep delivery records and outcomes — the delivery step of job → resume → apply.",
  "browserCommon.unavailable.limitation.apply":
    "The apply desk needs a local FastAPI backend, an apply queue and browser automation. The browser preview has no backend and cannot drive a local browser.",
  "browserCommon.unavailable.alternative.apply":
    "Track applications, stages and reminders in Job tracker, and manage jobs with AI analysis/matching in Job board. Imported history stays in your backup.",
  "browserCommon.unavailable.purpose.webform":
    "Open application forms on desktop, autofill profile fields in a local browser, preview values and save results.",
  "browserCommon.unavailable.limitation.webform":
    "Web forms depend on local browser automation, backend form services and page scripts. The browser preview cannot control a local browser or call those services.",
  "browserCommon.unavailable.alternative.webform":
    "Maintain fields in My Profile and paste them into external forms, export a resume from Resume Center, and log applications in Job tracker.",
  "browserCommon.unavailable.purpose.mail":
    "Sync a mailbox, read job-related mail, send resume attachments and link messages to jobs and progress.",
  "browserCommon.unavailable.limitation.mail":
    "Mail needs backend sync, mail credentials and a local attachment cache. The browser preview has no backend or credential store and never connects to mailboxes.",
  "browserCommon.unavailable.alternative.mail":
    "Use your mail client directly, download materials from Resume Center and Material library, and log progress and reminders in Job tracker.",
  "browserCommon.unavailable.purpose.analytics":
    "Summarize jobs, applications, interviews and channels on desktop, with funnel conversion and trends.",
  "browserCommon.unavailable.limitation.analytics":
    "Analytics depends on backend aggregation and complete apply/mail data sources. The browser preview has no matching backend and cannot reproduce those metrics.",
  "browserCommon.unavailable.alternative.analytics":
    "See local application counts, stage distribution and reminders in Job tracker, plus job/resume/workspace counts on Home.",
  "browserCommon.unavailable.purpose.research":
    "Generate company and role research briefs with cited sources on desktop to support applications and interviews.",
  "browserCommon.unavailable.limitation.research":
    "Company research depends on backend fetching/search, model calls and web search. The browser preview has no research pipeline or server-side cache.",
  "browserCommon.unavailable.alternative.research":
    "Use AI workspace job analysis/matching, keep research notes in Job board, and prepare company questions in Mock interview.",
  "browserCommon.unavailable.purpose.assistant":
    "Use the multi-step job assistant on desktop: orchestrate tasks, call tools, remember context and run work in the background.",
  "browserCommon.unavailable.limitation.assistant":
    "The job assistant needs a desktop task runner, tool orchestration, memory and model context. The browser preview has no such orchestration services.",
  "browserCommon.unavailable.alternative.assistant":
    "Use the single-step AI workspace workflows (job analysis, matching, resume polish, interview prep) and global search for local records.",
  "browserCommon.unavailable.purpose.knowledge":
    "Maintain knowledge entries on desktop for assistant retrieval, semantic recall and interview preparation.",
  "browserCommon.unavailable.limitation.knowledge":
    "Knowledge depends on backend storage, full-text/semantic indexes and a local embedding model. The browser preview has no equivalent store or retrieval service.",
  "browserCommon.unavailable.alternative.knowledge":
    "Store attachments in Material library and search jobs, resumes, profile and files with global search. Knowledge data remains in backups.",
  "browserCommon.unavailable.purpose.skills":
    "Manage reusable skills/templates and execution settings in the desktop workbench for the job assistant.",
  "browserCommon.unavailable.limitation.skills":
    "The workbench depends on the desktop skill runner, filesystem access and assistant orchestration. The browser preview cannot run those local capabilities.",
  "browserCommon.unavailable.alternative.skills":
    "Use built-in prompts and manual templates in AI workspace, and manage reusable attachments in Material library.",
  "browserCommon.unavailable.purpose.claims":
    "Verify resume claims one by one in the desktop fact ledger, keep evidence and track pending items.",
  "browserCommon.unavailable.limitation.claims":
    "The fact ledger needs backend verification and resume-document linkage. The browser preview has no ledger editing or verification; imported data is untouched.",
  "browserCommon.unavailable.alternative.claims":
    "Review and edit facts directly in My Profile, then generate, edit and proofread resumes in Resume Center. Ledger data stays preserved.",
  "browserCommon.unavailable.purpose.drill":
    "Run interview drills against the fact ledger and target jobs on desktop, with timers and review notes.",
  "browserCommon.unavailable.limitation.drill":
    "Interview drills depend on the desktop drill engine, ledger data and backend session records. The browser preview does not provide that flow.",
  "browserCommon.unavailable.alternative.drill":
    "Record preparation, interviews and reviews in Mock interview, and generate interview prep in AI workspace. Drill data stays in backups.",
  "browserCommon.unavailable.purpose.externalResumes":
    "Upload external resume files on desktop, parse them and manage them centrally for applications and version comparison.",
  "browserCommon.unavailable.limitation.externalResumes":
    "External resumes depend on the desktop parser, file storage and backend indexing. The browser preview does not parse external resume files.",
  "browserCommon.unavailable.alternative.externalResumes":
    "Keep resume attachments in Material library, create and edit local resumes in Resume Center, or continue on desktop through a full backup.",
  "browserCommon.unavailable.pageDescription":
    "This page depends on desktop capabilities. Below are its purpose, browser limits, available alternatives and the desktop download.",
} as const;
