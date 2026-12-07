// SPDX-License-Identifier: Apache-2.0
/**
 * Shared apply-console copy: the record detail drawer, the per-batch record group, the records
 * toolbar, the "controlled browser" fields, the browser settings dialog, the auto-collect
 * panel, the collection records panel and the current-site bar.
 *
 * Two groups are intentionally out of scope (their source files are outside this batch):
 * - Status tags, failure-category names, batch statuses and browser type names still come from
 *   the mapping tables in `types` (protocol value to display name); "Google Chrome" and
 *   "Microsoft Edge" are pure ASCII brand names and would be flagged as English source text by
 *   `messageContract`, so they need a documented equality exception instead of a translation.
 * - The detail drawer's field names (Job / Resume / Greeting / Result / Failure type) and
 *   "(Job deleted)" reuse the keys of `en-US.applyRecords.ts` - same panel, same wording.
 */
const applyUi = {
  "applyUi.recordDetail.title": "Apply record details",
  "applyUi.recordDetail.time": "Time",
  // T30: prefix for "which resume this row/record used" when it is an external one
  // (shared by the queue row, the detail drawer and the records column).
  "applyUi.resume.externalTag": "External",
  "applyUi.recordDetail.taskBatch": "Task / batch",
  "applyUi.recordDetail.defaultGreeting": "(default greeting)",
  "applyUi.recordDetail.failureDetail": "Failure details (page URL and title)",
  "applyUi.recordDetail.batchAttempt": "Batch #{id} · attempt {attempt}",

  // #39: the failure drawer is three sections: what happened / where it stopped / what to do.
  "applyUi.recordDetail.section.what": "What happened",
  "applyUi.recordDetail.section.where": "Where it stopped",
  "applyUi.recordDetail.section.advice": "What to do",
  "applyUi.recordDetail.failureCode": "Failure code",
  "applyUi.recordDetail.step": "Step",
  "applyUi.recordDetail.target": "Target",
  "applyUi.recordDetail.unidentified": "Not identified",
  "applyUi.recordDetail.advice.site_changed":
    "Send this diagnostic to the maintainer; to apply right away, do it manually in the browser.",
  "applyUi.recordDetail.advice.render_timeout":
    "Try again later; if it keeps timing out, check that this site opens normally.",
  "applyUi.recordDetail.advice.page_not_navigated":
    "Check the browser can reach the site and retry; if not, open the job page and apply manually.",
  "applyUi.recordDetail.advice.selector_missing":
    "Retry once; if it fails again, send the diagnostic (the page structure likely changed again).",
  "applyUi.recordDetail.advice.login_required":
    "Sign in once in the apply browser, then click Retry.",
  "applyUi.recordDetail.advice.captcha_required":
    "Finish the CAPTCHA in the apply browser window, then click Resume.",
  "applyUi.recordDetail.advice.greeting_missing":
    "Add a greeting for this job in the queue, or set a default greeting.",
  "applyUi.recordDetail.advice.network_timeout": "Try again later; check your network and proxy.",
  "applyUi.recordDetail.advice.upload_failed":
    "Check that the resume file opens and its format is supported, then retry.",
  "applyUi.recordDetail.advice.site_unsupported":
    "This job source does not support auto-apply; apply manually on the original site.",
  "applyUi.recordDetail.advice.profile_insufficient":
    "Add a usable resume in the resume center first, then retry.",
  "applyUi.recordDetail.advice.unconfirmed":
    "Check in the apply browser whether it was actually sent; do not retry before that.",
  "applyUi.recordDetail.advice.unknown":
    "Retry once; if it still fails, send this diagnostic to the maintainer.",

  "applyUi.batch.selectMode": "Select multiple",
  "applyUi.batch.deleteBatch": "Delete this batch ({count} records)",
  "applyUi.batch.deleteConfirm": "Delete this batch of records?",
  "applyUi.batch.deleteConfirmBody":
    "These {count} apply records move to Trash and can be restored later; the stats and the daily limit drop as well.",
  "applyUi.batch.heading": "Batch #{id}",
  "applyUi.batch.recordCount": "{count} records",
  "applyUi.batch.succeeded": "{count} succeeded",
  "applyUi.batch.failed": "{count} failed",
  "applyUi.batch.skipped": "{count} skipped",

  "applyUi.batch.retryFailed": "Retry just these {count}",
  "applyUi.batch.loadingItems": "Loading records…",
  "applyUi.batch.emptyItems": "No records match in this batch",

  "applyUi.toolbar.searchPlaceholder": "Search Jobs or companies",
  "applyUi.toolbar.resultSuccess": "Succeeded",
  "applyUi.toolbar.resultFailed": "Failed",
  "applyUi.toolbar.resultSkipped": "Skipped",
  "applyUi.toolbar.goTracker": "Follow up in the Job tracker",
  "applyUi.toolbar.groupHint":
    "Grouped by apply batch: Jobs sent in one go share a batch - expand it to see the records",

  "applyUi.browserChoice.label": "Controlled browser",
  "applyUi.browserChoice.pathLabel": "Custom browser path",
  "applyUi.browserChoice.pathExtra":
    "Only used with Custom path; it must be an existing executable file.",
  "applyUi.browserChoice.pathPlaceholder": "e.g. C:\\Program Files\\MyBrowser\\browser.exe",

  "applyUi.browserSettings.title": "Browser settings",
  "applyUi.browserSettings.save": "Save browser settings",
  "applyUi.browserSettings.intro":
    "The apply console and the web-form filler open separate browser windows with separate sign-in state; the browser chosen here applies to both.",
  "applyUi.browserSettings.effectiveHint":
    "After switching, close the browser on the page and start it again for the change to take effect",
  "applyUi.browserSettings.saved": "Browser settings saved",
  "applyUi.browserSettings.saveFailed": "Could not save",

  "applyUi.collect.saved": "Collection conditions saved",
  "applyUi.collect.saveFailed": "Could not save the collection conditions",
  "applyUi.collect.needKeywords": "Fill in at least one keyword or city",
  "applyUi.collect.startedWithSamples":
    "Collection started - track progress in the batch card; the raw site pages are saved and you will be told where when it finishes",
  "applyUi.collect.started": "Collection started - track progress in the batch card",
  "applyUi.collect.startFailed": "Could not start collecting",
  "applyUi.collect.flowTitle": "Two more steps before applying",
  "applyUi.collect.flowStepStage":
    "Collection puts Jobs into “Results of this collection” below; nothing goes to the Job board directly - you filter out the noise.",
  "applyUi.collect.flowStepImport":
    "Tick the Jobs you want to keep, then click “Import selected jobs”.",
  "applyUi.collect.flowStepQueue":
    "Go to “Apply queue”, line them up and start applying explicitly; the results show under “Apply records”.",
  "applyUi.collect.historyLabel": "Saved conditions",
  "applyUi.collect.clearHistory": "Clear history",
  "applyUi.collect.clearHistoryConfirm":
    "Clear the saved conditions? Every saved collection snapshot is deleted and cannot be recovered.",

  "applyUi.collectRecords.conditionKeywords": "Keywords: {keywords}",
  "applyUi.collectRecords.conditionCity": "City: {city}",
  "applyUi.collectRecords.conditionEmpty": "(no collection conditions recorded)",
  "applyUi.collectRecords.keywordSeparator": ", ",
  "applyUi.collectRecords.conditionSeparator": "; ",
  "applyUi.collectRecords.resultSaved": "{count} Jobs staged",
  "applyUi.collectRecords.resultDuplicate": "{count} duplicates",
  "applyUi.collectRecords.resultFiltered": "{count} filtered out",
  "applyUi.collectRecords.resultFailed": "{count} failed",
  "applyUi.collectRecords.resultBackfilled": "{count} descriptions filled in",
  "applyUi.collectRecords.resultSkipped": "{count} skipped",
  "applyUi.collectRecords.resultBackfillFailed": "{count} failed",
  "applyUi.collectRecords.resultSeparator": ", ",
  "applyUi.collectRecords.empty":
    "No collection records yet. Set conditions in the “Auto collect” tab and click “Start collecting”; every run will show up here.",
  "applyUi.collectRecords.nextStep": "After importing:",
  "applyUi.collectRecords.viewJobs": "View Candidate Jobs",
  "applyUi.collectRecords.paginationTotal": "{count} collection runs in total",

  "applyUi.siteBar.currentLabel": "Current job site:",
  "applyUi.siteBar.capabilityCollect": "Collect",
  "applyUi.siteBar.capabilityApply": "Apply",
  "applyUi.siteBar.onlyOne": "Only this job site is supported for now; more will be added later.",
  "applyUi.siteBar.switchHint": "Switch the job site in Apply settings.",
  "applyUi.siteBar.degradedFallback":
    "Recent collections failed - the site may have changed. Retry once; if it keeps failing, report it in the project repository.",
  "applyUi.siteBar.degradedTag": "Site may have changed",
  "applyUi.siteBar.healthAria": "Site health warning: {reason}",

  "applyUi.funnel.applied": "Applied",
  "applyUi.funnel.succeeded": "Succeeded",
  "applyUi.funnel.failed": "Failed",
  "applyUi.funnel.interviewing": "Interviewing",
  "applyUi.funnel.hint": "Last {days} days",

  // T07 "I submitted it": recording action, reminder date and one-time hint.
  "applyUi.recordDetail.submitted.section": "Record the submission",
  "applyUi.recordDetail.submitted.hint":
    "If the application went through, record it here; a follow-up reminder is added and skipping this does not change existing stats.",
  "applyUi.recordDetail.submitted.action": "Mark as submitted",
  "applyUi.recordDetail.submitted.done": "Recorded as submitted",
  "applyUi.recordDetail.submitted.toast": "This apply record is now marked as submitted",
  "applyUi.recordDetail.submitted.reminder": "Follow-up reminder: {date}",
  "applyUi.recordDetail.submitted.error": "This apply record was not saved. Try again.",
  "applyUi.recordDetail.submitted.hintTitle": "How follow-up works after submitting",
  "applyUi.recordDetail.submitted.hintBody":
    "When no status change is recorded for more than 7 days, the home Task cards ask you to follow up. You can switch Task cards off in Settings → Memory & skills.",
  // ===== Login status panel (Q12) =====
  "applyUi.loginStatus.button": "Login status",
  "applyUi.loginStatus.title": "Login status",
  "applyUi.loginStatus.intro":
    "The apply browser and the web-form browser are two independent logins; one can expire without touching the other.",
  "applyUi.loginStatus.probeHint":
    "A check really opens that browser and visits the site, so it only runs when you click.",
  "applyUi.loginStatus.probeAndSiteHint":
    "Each check opens the target page and waits for it to load. Web-form sites are checked one at a time.",
  "applyUi.loginStatus.column.site": "Site",
  "applyUi.loginStatus.column.status": "Status",
  "applyUi.loginStatus.column.checked": "Last checked",
  "applyUi.loginStatus.column.action": "Action",
  "applyUi.loginStatus.status.ok": "OK",
  "applyUi.loginStatus.status.expired": "Expired",
  "applyUi.loginStatus.status.unknown": "Unknown",
  "applyUi.loginStatus.status.unchecked": "Not checked",
  "applyUi.loginStatus.status.logged-out": "Not signed in",
  "applyUi.loginStatus.checkedAt": "Last checked: {time}",
  "applyUi.loginStatus.never": "Never checked",
  "applyUi.loginStatus.action.check": "Check",
  "applyUi.loginStatus.action.relogin": "Log in again",
  "applyUi.loginStatus.action.more": "More source actions",
  "applyUi.loginStatus.action.checkAll": "Check all",
  "applyUi.loginStatus.action.paste": "Paste cookie",
  "applyUi.loginStatus.cookiePlaceholder": "Paste the portal cookie (save empty to clear)",
  "applyUi.loginStatus.cookieSave": "Save and re-check",
  "applyUi.loginStatus.cookieSaved": "Cookie saved and re-checked",
  "applyUi.loginStatus.opened": "Login page opened. Check again after signing in",
  "applyUi.loginStatus.rateLimited": "Checked just now - try again in {seconds}s",
  "applyUi.loginStatus.unknownHint":
    "Unknown means the page shows no account marker, or the site has no page that requires signing in. To confirm, click Log in again, then check once more.",
  "applyUi.loginStatus.localOnlyHint":
    "Login state is stored on this computer only; you need to sign in again on another computer or after reinstalling.",
  "applyUi.loginStatus.keepSessionNotice":
    "Local session cookies renew for up to {days} days; each site sets the real duration. Sign in again on another computer or after reinstalling.",
  // ===== Account note (issue 8, A1) =====
  "applyUi.loginStatus.accountLabel": "Account note",
  "applyUi.loginStatus.accountLabel.empty": "Not set",
  "applyUi.loginStatus.accountLabel.edit": "Edit account note",
  "applyUi.loginStatus.accountLabel.add": "Add note",
  "applyUi.loginStatus.accountLabel.value": "Note: {note}",
  "applyUi.loginStatus.accountLabel.save": "Save",
  "applyUi.loginStatus.accountLabel.saved": "Account note saved",
  "applyUi.loginStatus.accountLabel.hint":
    "Your own note; it does not follow account changes automatically.",
  "applyUi.loginStatus.checkAllHint":
    "Check all runs through the apply browser and the listed web-form sites in order.",
  "applyUi.loginStatus.progress": "Checking {done}/{total}",
  "applyUi.loginStatus.siteHint":
    "The web-form browser is checked per site: one site expiring does not affect the others.",
  "applyUi.loginStatus.siteTruncated":
    "{count} more sites are not listed (the 12 most recent are shown).",
  "applyUi.loginStatus.site.check": "Check",
  "applyUi.loginStatus.site.relogin": "Log in again",
  "applyUi.loginStatus.site.more": "More site actions",
  "applyUi.loginStatus.noProbe.apply": "Pick an apply site first, then check again.",
  "applyUi.loginStatus.noProbe.webform": "Open a URL in web-form filling first, then check again.",
  "applyUi.loginStatus.noProbe.track":
    "Configure the application records page first, then check again.",
  // ===== Q10 login keep-alive (BOSS keep-alive + session cookie renewal) =====
  "applyUi.loginStatus.keepalive.title": "Keep me signed in",
  "applyUi.loginStatus.keepalive.cookie": "Keep sign-in (renew session cookies)",
  "applyUi.loginStatus.keepalive.cookie.hint":
    "Renews temporary cookies in this browser; server-side tokens such as BOSS are not affected.",
  "applyUi.loginStatus.keepalive.daysOption": "{days} days",
  "applyUi.loginStatus.keepalive.boss": "BOSS keep-alive",
  "applyUi.loginStatus.keepalive.autoLaunch": "Launch a hidden browser when due",
  "applyUi.loginStatus.keepalive.lastAt": "Last keep-alive: {time}",
  "applyUi.loginStatus.keepalive.never": "Not run yet",
  "applyUi.loginStatus.keepalive.credential.live":
    "Credential valid for about {days} days (read now)",
  "applyUi.loginStatus.keepalive.credential.stale":
    "Credential valid for about {days} days (recorded at {time})",
  "applyUi.loginStatus.keepalive.credential.unknown": "Credential validity: —",
  "applyUi.loginStatus.keepalive.due": "Next due: {time}",
  "applyUi.loginStatus.keepalive.due.none": "Next due: —",
  "applyUi.loginStatus.keepalive.browser.running": "Browser: running",
  "applyUi.loginStatus.keepalive.browser.stopped": "Browser: not running",
  "applyUi.loginStatus.keepalive.result.none": "Not run",
  "applyUi.loginStatus.keepalive.result.ok": "Succeeded",
  "applyUi.loginStatus.keepalive.result.login_required": "Sign-in required",
  "applyUi.loginStatus.keepalive.result.captcha": "CAPTCHA hit (backing off 3 days)",
  "applyUi.loginStatus.keepalive.result.error": "Failed",
  "applyUi.loginStatus.keepalive.trigger.auto": "Auto",
  "applyUi.loginStatus.keepalive.trigger.manual": "Manual",
  "applyUi.loginStatus.keepalive.history": "Keep-alive history",
  "applyUi.loginStatus.keepalive.history.empty": "No keep-alive records yet",
  "applyUi.loginStatus.keepalive.history.days": "{days} days left",
  "applyUi.loginStatus.keepalive.history.daysUnknown": "Days left unknown",
  "applyUi.loginStatus.keepalive.action.save": "Save sign-in now",
  "applyUi.loginStatus.keepalive.action.run": "Keep alive now",
  "applyUi.loginStatus.keepalive.action.open": "Open BOSS sign-in",
  "applyUi.loginStatus.keepalive.action.refresh": "Refresh status",
  "applyUi.loginStatus.keepalive.saved": "Renewed {promoted} sign-in cookies",
  "applyUi.loginStatus.keepalive.savedNone": "No session cookies to renew",
  "applyUi.loginStatus.keepalive.runOk": "Keep-alive finished",
  "applyUi.loginStatus.keepalive.runOkDays": "Keep-alive finished, about {days} days left",
  "applyUi.loginStatus.keepalive.runLoginRequired": "Sign-in expired, please sign in again",
  "applyUi.loginStatus.keepalive.runCaptcha": "CAPTCHA hit, backing off 3 days",
  "applyUi.loginStatus.keepalive.runError": "Keep-alive failed, please retry",
  "applyUi.loginStatus.keepalive.opened": "Browser opened, please sign in to BOSS",
  "applyUi.loginStatus.keepalive.note":
    "Automatic keep-alive only runs while the app is open: when due, it launches the browser in the background, loads the BOSS homepage only, clicks nothing, then closes it. CAPTCHAs are never bypassed; renewal is best-effort, so sign in manually if it expires. Cookies stay in the local dedicated browser profile: never uploaded, exported, or read for values — only their expiry time.",
} as const;

export default applyUi;
