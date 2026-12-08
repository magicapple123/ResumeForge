// SPDX-License-Identifier: Apache-2.0
/** Assistant breadth (#18A/#18B/#18C): task strip, daily digest card, persona switcher. */
const assistantBreadth = {
  "assistantBreadth.tasks.title": "Assistant tasks",
  "assistantBreadth.tasks.hint":
    "Long-running batch work created by the assistant runs here. Step progress is saved across restarts; you can pause or cancel it.",
  "assistantBreadth.tasks.show": "Show tasks",
  "assistantBreadth.tasks.hide": "Hide tasks",
  "assistantBreadth.tasks.pause": "Pause",
  "assistantBreadth.tasks.aria": "Tasks created by the assistant",
  "assistantBreadth.tasks.landing.knowledge": "Saved to knowledge base",
  "assistantBreadth.tasks.landing.knowledgeAction": "Open entry",
  "assistantBreadth.tasks.landing.review": "Saved to review history",
  "assistantBreadth.tasks.landing.reviewAction": "Open record",
  "assistantBreadth.tasks.landing.panel": "Review panel",

  "assistantBreadth.digest.title": "Today's brief",
  "assistantBreadth.digest.summary.empty": "No new changes",
  "assistantBreadth.digest.summary.stale": "No reply {count}",
  "assistantBreadth.digest.summary.expired": "Expired {count}",
  "assistantBreadth.digest.summary.expand": "Expand",
  "assistantBreadth.digest.summary.collapse": "Collapse",
  "assistantBreadth.digest.refresh": "Regenerate",
  "assistantBreadth.digest.refreshing": "Regenerating…",
  "assistantBreadth.digest.generatedAt": "Updated {time}",
  "assistantBreadth.digest.error": "Could not build the brief. Please try again.",
  "assistantBreadth.digest.empty": "Nothing needs your attention today.",
  "assistantBreadth.digest.changes": "{count} changes",
  "assistantBreadth.digest.changesDetail": "{jdChanged} JD changes · {stale} silent applications",
  "assistantBreadth.digest.more": "{count} more",
  "assistantBreadth.digest.section.worth_jobs": "New jobs worth applying",
  "assistantBreadth.digest.section.stale_applications": "Silent for 7+ days",
  "assistantBreadth.digest.section.interviews": "Interview countdown",
  "assistantBreadth.digest.section.expired_jobs": "Expired / delisted",
  "assistantBreadth.digest.section.funnel": "This week's funnel",
  "assistantBreadth.digest.score": "Reference score {score}",
  "assistantBreadth.digest.scoreHint":
    "The reference score is estimated by local rules, for ordering only; it does not predict success. Admission still follows the match verdict.",
  "assistantBreadth.digest.staleDays": "No reply for {days} days",
  "assistantBreadth.digest.daysUntil": "In {days} days",
  "assistantBreadth.digest.today": "Today",
  "assistantBreadth.digest.interviewToday": "{count} interviews today",
  "assistantBreadth.digest.funnel.applied": "Applied {count}",
  "assistantBreadth.digest.funnel.succeeded": "Succeeded {count}",
  "assistantBreadth.digest.funnel.failed": "Failed {count}",
  "assistantBreadth.digest.funnel.interviewing": "Interviewing {count}",
  "assistantBreadth.digest.hint":
    "The brief reads existing data only (match analyses, application records, tracker, job status); it never fetches job pages.",

  "assistantBreadth.persona.label": "Perspective",
  "assistantBreadth.persona.default": "General",
  "assistantBreadth.persona.hr_scan": "HR 6-second scan",
  "assistantBreadth.persona.interviewer": "Interviewer follow-ups",
  "assistantBreadth.persona.headhunter": "Headhunter call",
  "assistantBreadth.persona.offer_negotiate": "Pay / offer review",
  "assistantBreadth.persona.pipeline_coach": "Application pacing coach",
  "assistantBreadth.persona.overseas": "English / overseas",
  "assistantBreadth.persona.reword": "Resume rewrite",
  "assistantBreadth.persona.group.resume": "Read the resume",
  "assistantBreadth.persona.group.interview": "Interview prep",
  "assistantBreadth.persona.group.decide": "Decisions and pacing",
  "assistantBreadth.persona.hint":
    "A perspective only changes how the assistant reads the problem and structures its answer; tools and permissions stay the same.",
  "assistantBreadth.persona.switched": "Perspective switched to {name}",
  "assistantBreadth.persona.error": "The perspective is unavailable right now. Please try again.",
  "assistantBreadth.persona.aria": "Assistant perspective",
  "assistantBreadth.persona.trigger": "Perspective · {name}",
  "assistantBreadth.persona.desc.default":
    "No preset stance: answers what you ask, and asks for your goal before judging.",
  "assistantBreadth.persona.desc.hr_scan":
    "Simulates a recruiter's 6-second screen: which 3 keywords land in the first third, what is missing, one-line verdict.",
  "assistantBreadth.persona.desc.interviewer":
    "10 must-ask questions from the JD and resume, 3 you probably cannot answer, and what each one probes.",
  "assistantBreadth.persona.desc.headhunter":
    "Apply or skip, plus effort versus payoff (what to fill, in what order); does not restate match scores.",
  "assistantBreadth.persona.desc.offer_negotiate":
    "Three numbers (floor, target, anchor), negotiable items ranked, and a script you can say out loud; no invented market percentiles.",
  "assistantBreadth.persona.desc.pipeline_coach":
    "Three things this week tied to specific records, what to follow up, and the weakest funnel step; says so when data is missing.",
  "assistantBreadth.persona.desc.overseas":
    "English resume conventions, JD keyword mapping, and line-by-line rewrites without changing facts or numbers.",
  "assistantBreadth.persona.desc.reword":
    "One section at a time: original, rewrite, the JD words behind it, word-count change, then asks whether to continue.",
} as const;

export default assistantBreadth;
