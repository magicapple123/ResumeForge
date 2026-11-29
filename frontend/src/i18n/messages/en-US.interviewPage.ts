// SPDX-License-Identifier: Apache-2.0
/**
 * Mock interview page: the interviewer setup card, the interview history card and
 * the score report card.
 *
 * Enum values are protocol values sent to the backend, so only their display names
 * live here: `SetupTab.tsx` maps each protocol value to a key and renders it with
 * `t()`. The history card shows the raw values returned by the backend (data, not copy).
 *
 * `{time}` in the two round labels is formatted by the caller; `{answered}` and
 * `{total}` are round counts. `history.total` is the pagination total.
 *
 * "Select multiple" reuses `common.action.batchSelect` and is not duplicated here.
 */
const interviewPage = {
  "interviewPage.avatarAlt": "Interviewer Jane",
  // Author name on interviewer bubbles: a given name, not translatable prose.
  "interviewPage.interviewerName": "Jane",
  // Author name shown on interviewer bubbles.

  // ===== Page subtitle, one per tab (the old interview.page.subtitle stays for the session tab) =====
  "interview.page.subtitle.session":
    "An AI interviewer asks questions at the type and difficulty you set, then gives a score report and improvement suggestions.",
  "interview.page.subtitle.bank":
    "Generate three kinds of questions from a job and a resume, and practice the approach and a sample answer for each.",
  "interview.page.subtitle.experiences":
    "Write down the questions you were actually asked, keep them by company and job, and reread them before the next interview.",
  "interview.page.subtitle.review":
    "Log a question you were really asked, analyze the approach, then turn the gaps into resume rewrite suggestions.",

  // ===== Interview history card =====
  "interviewPage.history.cardTitle": "Interview history",
  "interviewPage.history.deleteOne": "Delete this interview",
  "interviewPage.history.deleteOneConfirm": "Delete this interview? It cannot be restored.",
  "interviewPage.history.deleteSelected": "Delete selected",
  "interviewPage.history.empty": "No mock interviews yet",
  "interviewPage.history.selectAria": "Select the interview {title}",
  "interviewPage.history.actionContinue": "Continue",
  "interviewPage.history.actionViewReport": "View report",
  "interviewPage.history.statusActive": "In progress",
  "interviewPage.history.statusFinished": "Finished",
  "interviewPage.history.roundsAuto": "{answered} rounds (auto finish) · {time}",
  "interviewPage.history.roundsProgress": "Round {answered}/{total} · {time}",
  "interviewPage.history.total": "{count} interviews",

  // ===== Score report card =====
  "interviewPage.report.cardTitle": "Score report",
  "interviewPage.report.failedTitle": "The report could not be generated",
  "interviewPage.report.failedBody":
    "This interview's Q&A is in the material library, and you can also take the interview again.",
  "interviewPage.report.score": "{score} pts",
  "interviewPage.report.strengths": "What went well",
  "interviewPage.report.improvements": "What to improve next time",
  "interviewPage.report.saveToMaterial": "Save this interview to the material library",

  // ===== Timer / ready gate =====
  "interviewPage.timer.label": "Duration",
  "interviewPage.thinkingFinishReport": "This interview has ended — generating your report…",
  "interviewPage.ready.title": "Jane is ready — are you?",
  "interviewPage.ready.body":
    "We start when you say so: the timer starts when you click, pauses while you are away, and continues when you come back.",
  "interviewPage.ready.start": "I'm ready",
  "interviewPage.ready.resume": "Continue interview",
  "interviewPage.ready.hint":
    "The timer starts when you click, and the final report includes how long this interview took.",

  // ===== Pausing an interview (Q2) =====
  "interviewPage.paused.action": "Pause interview",
  "interviewPage.paused.badge": "Paused",
  "interviewPage.paused.title": "Interview paused",
  "interviewPage.paused.body":
    "The timer is stopped and the microphone and narration are off. Paused time does not count toward the interview; click below to continue.",
  "interviewPage.paused.resume": "Continue interview",

  // ===== Interviewer setup card =====
  "interviewPage.setup.title": "Interviewer setup",
  "interviewPage.setup.greeting": "Hi, I'm Jane and I'll be interviewing you today.",
  "interviewPage.setup.jobLabel": "Job material",
  "interviewPage.setup.jobPlaceholder": "Questions follow this job's JD (type keywords to search)",
  "interviewPage.setup.jobRequired": "Select the related job",
  /** The job side only picks a saved record now; this is the way out when none fits. */
  "interviewPage.setup.jobFromLink": "No suitable job? Import one from a link in the job board →",
  "interviewPage.setup.resumeLabel": "Resume material",
  "interviewPage.setup.resumePlaceholder":
    "Resumes linked to this job plus general ones (type keywords to search)",
  "interviewPage.setup.resumePlaceholderNoJob": "Pick the job first, then choose a resume",
  "interviewPage.setup.resumeRequired": "Select the related resume",
  "interviewPage.setup.scopeHint":
    "The interviewer only sees the two materials you picked; nothing else enters the interview.",
  "interviewPage.setup.scopeHintAria": "Job material details",
  "interviewPage.setup.typeLabel": "Interview type",
  "interviewPage.setup.difficultyLabel": "Difficulty",
  "interviewPage.setup.styleLabel": "Interviewer style",
  "interviewPage.setup.styleExtraIgnored":
    "A custom persona is filled in, so this item does not take effect.",
  "interviewPage.setup.roundsLabel": "Rounds",
  "interviewPage.setup.roundsAuto": "Auto",
  "interviewPage.setup.roundsModeCustom": "Set rounds",
  "interviewPage.setup.roundsOption": "{round} rounds",
  "interviewPage.setup.roundsUnit": "rounds",
  "interviewPage.setup.roundsRequired": "Rounds must be between 3 and 12",
  "interviewPage.setup.roundsExtra":
    "Auto lets the interviewer decide when to wrap up; Set rounds runs exactly the number you pick (3-12).",
  "interviewPage.setup.roundsHintAria": "Rounds details",
  "interviewPage.setup.focusLabel": "Focus areas (optional)",
  "interviewPage.setup.focusExtra": "e.g. user growth, cross-team collaboration, cost control",
  "interviewPage.setup.focusPlaceholder": "Leave blank for general questions for this type",
  "interviewPage.setup.personaLabel": "a custom persona (optional)",
  "interviewPage.setup.personaOverrideHint": "Overrides the style when filled in",
  "interviewPage.setup.personaExtra":
    "e.g. a business lead at a company who digs into concrete numbers and how things shipped. Once filled in, it overrides the interviewer style.",
  "interviewPage.setup.start": "Start interview",
  "interviewPage.setup.confidenceTip":
    "The interviewer asks from your materials and the job requirements; the more specific your answer (what you did, what the result was), the more useful the feedback.",

  // ===== Material source (#41): each side is "pick a record / import a file" =====
  "interviewPage.setup.material.sourceLabel": "Source",
  "interviewPage.setup.material.fromRecord": "Pick a record",
  "interviewPage.setup.material.fromFile": "Import a file",
  // One hint for both sides (issue 6): the accepted types no longer depend on the side.
  "interviewPage.setup.material.fileHint":
    "Images, PDF, TXT, Word or Markdown; images go through OCR, while text files are faster and more accurate",
  "interviewPage.setup.material.legacyDoc":
    "Legacy .doc from Word 2003 cannot be read - save it as .docx first",
  "interviewPage.setup.material.pickFile": "Choose file",
  "interviewPage.setup.material.repickFile": "Choose another",
  "interviewPage.setup.material.parsing": "Reading the file...",
  "interviewPage.setup.material.parsed": "{chars} characters read",
  "interviewPage.setup.material.recognized": "{chars} characters recognized from the screenshot",
  "interviewPage.setup.material.clear": "Remove this file",
  "interviewPage.setup.material.jobRequired":
    "Job material is required: pick a record or import a job description file",
  "interviewPage.setup.material.resumeRequired":
    "Resume material is required: pick a record or import a resume file",
  "interviewPage.setup.material.parseFailed": "This file could not be read",
  "interviewPage.setup.material.emptyFile": "This file is empty - try another one",
  "interviewPage.setup.material.tooLarge": "The file is over 10 MB and cannot be imported",
  "interviewPage.setup.material.unsupported": "Unsupported file type",
  "interviewPage.setup.material.warningTitle": "This material needs attention",

  // ===== Follow-ups after the interview (#41): they do not use a round =====
  "interviewPage.followUp.cardTitle": "Follow-up questions",
  "interviewPage.followUp.hint":
    "Follow-ups do not use a round and are not part of the score report",
  "interviewPage.followUp.placeholder": "e.g. What did I miss on question 2?",
  "interviewPage.followUp.submit": "Send follow-up",
  "interviewPage.followUp.empty":
    "No follow-ups yet. Ask about a question you found hard, or where you lost points.",
  "interviewPage.followUp.thinking": "The interviewer is answering...",
  "interviewPage.followUp.failed": "This follow-up could not be answered",
  "interviewPage.followUp.role.user": "You",
  "interviewPage.followUp.stop": "Stop follow-ups",
  "interviewPage.followUp.resume": "Resume follow-ups",
  "interviewPage.followUp.closedHint":
    "Follow-ups are stopped. Past questions are still here - click Resume follow-ups to continue.",
  "interviewPage.followUp.stoppedToast": "Follow-ups stopped",
  "interviewPage.followUp.resumedToast": "Follow-ups resumed",
  "interviewPage.followUp.stateFailed": "Could not switch the follow-up state",

  // ===== Decision card after the formal Q&A (req 4): ask before generating the report =====
  "interviewPage.closing.fallback":
    "That's all for today. I've noted your last answer and we'll follow up about next steps; feel free to ask follow-ups about it any time.",
  "interviewPage.decision.title": "The formal Q&A is over",
  "interviewPage.decision.hint":
    "The report has not been generated yet. Ask a few follow-ups first, then generate it whenever you like",
  "interviewPage.decision.continue": "Ask follow-ups",
  "interviewPage.decision.finish": "Finish and generate report",
  "interviewPage.decision.finishing": "Generating the report, one moment",
  "interviewPage.decision.failed": "The report could not be generated",

  // Display names for interview type / difficulty / interviewer style (keys are protocol values).
  "interviewPage.setup.type.technical": "Technical",
  "interviewPage.setup.type.project": "Project deep dive",
  "interviewPage.setup.type.behavioral": "Behavioral (STAR)",
  "interviewPage.setup.type.hr": "HR interview",
  "interviewPage.setup.type.general": "General",
  "interviewPage.setup.type.case": "Case study",
  "interviewPage.setup.type.english": "English interview",
  "interviewPage.setup.type.stress": "Stress interview",
  "interviewPage.setup.difficulty.junior": "Junior",
  "interviewPage.setup.difficulty.mid": "Mid-level",
  "interviewPage.setup.difficulty.senior": "Senior",
  "interviewPage.setup.style.rigorous": "Rigorous and professional",
  "interviewPage.setup.style.gentle": "Warm and guiding",
  "interviewPage.setup.style.probing": "Persistent follow-ups",
  "interviewPage.setup.style.pressure": "Pressure questioning",

  // Resume-material dropdown, two groups (item 25).
  "interviewPage.setup.resumeGroup.internal": "Resumes in this app",
  "interviewPage.setup.resumeGroup.external": "External resumes (uploaded)",
  // External resumes without text are disabled in the dropdown (plan 25C).
  "interviewPage.setup.resumeNoTextBadge": "no text",
  "interviewPage.setup.resumeNoText":
    "No text was extracted here (usually a scan), so it cannot be used for an interview: open it in the resume center, run a text check or add the text, then pick it again",
  // Same reason, but always visible: a disabled option only explains itself on hover, and
  // "why is this one greyed out" is what every scanned file hits.
  "interviewPage.setup.resumeNoTextHelp":
    "Greyed-out resumes have no body text (usually scans): run a text check or add the text in the resume center, and they become usable for mock interviews.",
  "interviewPage.setup.resumeNoTextAria": "Resume material details",
  // Job link is a label only, never a filter (plan 25D).
  "interviewPage.setup.resumeJobTag": "linked to this job",
  // "Current material": after picking an external resume the select is empty (the text lives
  // on the "import a file" side), so the applied material has to be spelled out.
  "interviewPage.setup.currentMaterial.record": "Current material: in-app resume “{name}”",
  "interviewPage.setup.currentMaterial.external": "Current material: external resume “{name}”",
  "interviewPage.setup.currentMaterial.file": "Current material: imported file “{name}”",
  "interviewPage.setup.currentMaterial.empty": "Current material: nothing selected yet",

  // External-resume prefill from the resume center (item 21).
  "interviewPage.setup.external.prefilled": "Loaded external resume “{name}”",
  "interviewPage.setup.jobFileResumeHint": "Choose a resume separately",
  "interviewPage.setup.external.loadFailed":
    "Could not read that external resume; choose or upload one manually",
  "interviewPage.setup.external.noText":
    "That external resume has no extracted text; upload the original as the resume material",
} as const;

export default interviewPage;
