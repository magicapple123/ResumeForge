// SPDX-License-Identifier: Apache-2.0
/**
 * Settings → Assistant behavior → "Data scope" card (issue #4): 10 scopes + 3 presets.
 *
 * Wording follows the backend `data_scope.py`: this is an **egress boundary** (what may
 * enter the model context), **not** a UI filter — turning a scope off hides nothing.
 * Every toggle states the capability lost, because the user should know the cost before
 * flipping it.
 */
const assistantScope = {
  "assistantScope.settings.title": "Assistant · Data scope",
  "assistantScope.settings.intro":
    "Choose what the assistant can read. An off scope keeps its data out of the model: no tools, no injected selection. Your own pages and records stay visible.",
  "assistantScope.settings.boundary":
    "This is not a UI filter: turning a scope off hides no page, button or record. You can still open and edit everything yourself — only the assistant loses access.",
  "assistantScope.settings.presets": "Presets",
  "assistantScope.settings.scopes": "Individual scopes",
  "assistantScope.settings.state": "{on} of {total} scopes enabled",
  "assistantScope.settings.dirty": "Unsaved changes",
  "assistantScope.settings.save": "Save",
  "assistantScope.settings.revert": "Discard changes",
  "assistantScope.settings.saved": "Data scope saved — it applies from the next turn",
  "assistantScope.settings.saveFailed": "Save failed: {message}",
  "assistantScope.settings.loadFailed":
    "Could not load the data scope, so everything is shown as enabled — check before saving, otherwise a scope you disabled may look enabled.",
  "assistantScope.settings.emptyWarn":
    "All 10 scopes are off: the assistant cannot read any project data (it can still search the public web and tell you the scopes are disabled in the overview).",
  "assistantScope.settings.aria": "Data scopes the assistant may read",
  "assistantScope.settings.off": "Off",
  "assistantScope.settings.on": "On",
  "assistantScope.preset.all": "Everything",
  "assistantScope.preset.all.hint":
    "The 9 pre-existing scopes are on (default); job mail must be enabled separately under per-scope ranges",
  "assistantScope.preset.job_loop": "Job loop",
  "assistantScope.preset.job_loop.hint":
    "Jobs, applications, outreach, resumes, external resumes, profile and claims",
  "assistantScope.preset.minimal": "Minimal",
  "assistantScope.preset.minimal.hint": "Only jobs and resume text",
  "assistantScope.preset.custom": "Custom",
  "assistantScope.scope.jobs.label": "Jobs",
  "assistantScope.scope.jobs.loss":
    "Off: no listing of jobs or candidate jobs, no importing jobs from a link, no job match analysis (public web search still works).",
  "assistantScope.scope.applications.label": "Applications and progress",
  "assistantScope.scope.applications.loss":
    "Off: no apply queue, apply records, application tracks or analytics, no auto-apply and no apply-failure diagnosis.",
  "assistantScope.scope.outreach.label": "Referrals and reminders",
  "assistantScope.scope.outreach.loss":
    "Off: no referral records, calendar reminders or generated share packages, and it cannot create or complete reminders.",
  "assistantScope.scope.resumes.label": "Resumes",
  "assistantScope.scope.resumes.loss":
    "Off: cannot read resume text or versions, cannot change layout or fields, cannot run quality or ATS checks.",
  "assistantScope.scope.external_resumes.label": "External resumes",
  "assistantScope.scope.external_resumes.loss":
    "Off: cannot read the text of the PDF/image resumes you uploaded, and cannot quality-check them.",
  "assistantScope.scope.profile_claims.label": "Profile and claims",
  "assistantScope.scope.profile_claims.loss":
    "Off: no profile or fact-claim ledger, no job-preference reads or writes, and your profile is no longer injected into the conversation.",
  "assistantScope.scope.materials.label": "Material box",
  "assistantScope.scope.materials.loss":
    "Off: cannot see material items or the file-copy library (certificates, portfolios, notes) and cannot add materials.",
  "assistantScope.scope.knowledge.label": "Knowledge and skills",
  "assistantScope.scope.knowledge.loss":
    "Off: cannot search or write knowledge notes, and cannot read skills or skill knowledge files (including product-doc search).",
  "assistantScope.scope.interview.label": "Interview records",
  "assistantScope.scope.interview.loss":
    "Off: cannot see interview reports, drill sessions, real interview notes, question banks or reviews, and cannot save a new note.",
  "assistantScope.scope.mail.label": "Job mail",
  "assistantScope.scope.mail.loss":
    "Off: no searching or reading job mail, no reply summaries, no interview/assessment time extraction. Reading never changes read state.",
};

export default assistantScope;
