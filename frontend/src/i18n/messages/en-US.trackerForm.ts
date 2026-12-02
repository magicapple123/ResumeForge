// SPDX-License-Identifier: Apache-2.0
/**
 * The create / edit form for a progress record: field labels, required messages, the
 * status and channel dropdowns, and the date hints.
 *
 * Status and channel values are protocol codes (English, see `types/tracker.ts`, matching
 * the backend verbatim); this file only owns their display names through two
 * `Record<…, MessageKey>` tables resolved with `t()`. `types/tracker.ts` is untouched.
 * `offer` happens to be spelled the same in both languages (Chinese recruiting says
 * "Offer" too), and is registered as a locale-independent word in
 * `guards/equalityExemptions.ts`.
 */
const trackerForm = {
  "trackerForm.title.create": "Add progress",
  "trackerForm.title.edit": "Edit progress",
  "trackerForm.action.save": "Save progress",
  "trackerForm.field.company": "Company",
  "trackerForm.field.title": "Job",
  "trackerForm.field.status": "Current status",
  "trackerForm.field.stageNote": "Stage",
  "trackerForm.field.appliedAt": "Applied on",
  "trackerForm.field.statusDate": "Status updated on",
  "trackerForm.field.nextAction": "Next step",
  "trackerForm.field.nextActionDate": "Next deadline",
  "trackerForm.field.channel": "Channel",
  "trackerForm.field.job": "Linked job",
  "trackerForm.field.link": "Link",
  "trackerForm.field.resume": "Resume used",
  "trackerForm.field.note": "Note",
  "trackerForm.required.company": "Enter the company name",
  "trackerForm.required.title": "Enter the job title",
  "trackerForm.placeholder.company": "e.g. Example Tech",
  "trackerForm.placeholder.title": "e.g. Backend development intern",
  "trackerForm.placeholder.nextAction": "e.g. Confirm the interview time",
  "trackerForm.placeholder.stageNote": 'e.g. "second round" / "HR round"',
  "trackerForm.placeholder.job": "Pick the job to link (type keywords to search)",
  "trackerForm.placeholder.link": "e.g. https://jobs.example.com/apply",
  "trackerForm.placeholder.resume":
    "Pick the resume version used for this application (type to search)",
  "trackerForm.resume.group.internal": "My resumes",
  "trackerForm.resume.group.external": "Uploaded resumes",
  "trackerForm.resume.notInJob": " (not for this job)",
  "trackerForm.resume.deleted": " (deleted)",
  "trackerForm.hint.stageNote": "Which round and in what form",
  "trackerForm.hint.appliedAt": "Leave it empty to keep it out of the application trend",
  "trackerForm.action.fillToday": "Fill in today",
  "trackerForm.hint.statusDate": "The date written on the notification",
  "trackerForm.hint.nextActionDate": "Shown in red once overdue",
  "trackerForm.hint.channel": "Where you saw this role; keep Unknown if unsure",
  "trackerForm.hint.job": "Once linked, this progress shows on the job details page",
  "trackerForm.hint.link": "Optional, http / https only",
  "trackerForm.tooltip.link": "Filled in automatically once you pick a linked job",
  "trackerForm.hint.resume":
    "An internal resume keeps an application snapshot; an uploaded one records only the link and file name (the original is the evidence). Changing a resume does not affect existing records.",
  "trackerForm.status.applied": "Applied",
  "trackerForm.status.screening": "Screening",
  "trackerForm.status.assessment": "Assessment / test",
  "trackerForm.status.interview": "Interview",
  "trackerForm.status.offer": "Offer",
  "trackerForm.status.rejected": "Closed",
  "trackerForm.status.unknown": "To confirm",
  "trackerForm.channel.unknown": "Unknown",
  "trackerForm.channel.referral": "Referral",
  "trackerForm.channel.official_website": "Company website",
  "trackerForm.channel.job_platform": "Job platform",
  "trackerForm.channel.headhunter": "Headhunter / agency",
  "trackerForm.channel.other": "Other",
  "trackerForm.toast.saved": "Saved",
  "trackerForm.toast.added": "Added",
  "trackerForm.error.saveFailed": "Could not save",
  "trackerForm.error.linkInvalid": "Enter a complete URL, e.g. https://example.com/apply",
  "trackerForm.error.linkProtocol": "Only links starting with http:// or https:// are allowed",
  "trackerForm.error.linkTooLong": "A link can be at most {max} characters",
  "trackerForm.toast.existing": "Opened the existing tracking record",
  "trackerForm.existing.count": "This job already has {count} tracker records",
  "trackerForm.existing.view": "View",
} as const;

export default trackerForm;
