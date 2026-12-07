// SPDX-License-Identifier: Apache-2.0
/**
 * Resume suggestions modal: intro card, scanning state, result list.
 *
 * The `instructions` array inside `adopt()` is deliberately absent: those lines are a
 * **model prompt** sent to `reviseResume()`, not UI copy, and translating them would
 * change what the model does. The evidence line in the result list *is* copy, so it
 * lives here; the separator between evidence items travels as `separator.evidence`.
 */
const resumeSuggestions = {
  "resumeSuggestions.modal.title": "Job optimization suggestions",

  "resumeSuggestions.priority.high": "Fix first",
  "resumeSuggestions.priority.medium": "Recommended",
  "resumeSuggestions.priority.low": "Optional polish",

  "resumeSuggestions.adopted": "Suggestion applied and the resume updated",
  "resumeSuggestions.adoptFailed": "Could not apply the suggestion. Try again later",
  "resumeSuggestions.generateFailed": "Could not generate suggestions. Try again later",

  "resumeSuggestions.intro.body":
    "Reads this resume and the job description of the linked job, then makes one model call to produce a suggestion list. It takes about 10–60 seconds; you can close the window while it runs and you will be notified when it finishes.",
  "resumeSuggestions.action.start": "Start generating",

  "resumeSuggestions.scanning.elapsed": "Generating suggestions… {seconds}s elapsed",
  "resumeSuggestions.scanning.hint": "You can close this window; generation continues",
  "resumeSuggestions.action.cancelScan": "Cancel generation",

  "resumeSuggestions.target.company": "Target role: {company} · {job}",
  "resumeSuggestions.target.job": "Target role: {job}",

  "resumeSuggestions.regenerate.confirm": "Regenerating replaces the current suggestions",
  "resumeSuggestions.regenerate.ok": "Regenerate",
  "resumeSuggestions.action.regenerate": "Regenerate suggestions",

  "resumeSuggestions.action.adopt": "Apply and edit",

  "resumeSuggestions.evidence": "Evidence: {evidence}",
  "resumeSuggestions.separator.evidence": "; ",

  "resumeSuggestions.empty":
    "This resume already matches the job requirements well; nothing has to change",

  "resumeSuggestions.budget.overLimitTitle":
    "This resume exceeds the adoption limit for the current model",
  "resumeSuggestions.budget.overLimitBody":
    "The resume is {chars} characters against a limit of {limit}; the largest section is {section}. Trim the resume or switch to a model with a larger context window before applying.",
  "resumeSuggestions.budget.adoptDisabledTooltip":
    "The resume exceeds the current model limit; suggestions cannot be applied yet",

  "resumeSuggestions.history.title": "History",
  "resumeSuggestions.history.open": "History",
  "resumeSuggestions.history.back": "Back",
  "resumeSuggestions.history.empty": "No suggestions have been generated yet",
  "resumeSuggestions.history.generatedAt": "History · generated at {time}",
  "resumeSuggestions.history.readOnly":
    "Generated from the resume version at that time; for reference only",
  "resumeSuggestions.history.loadFailed": "Could not load history. Try again later",
  "resumeSuggestions.history.suggestionCount": "{count} suggestions",
  "resumeSuggestions.history.selectPrompt": "Select an entry on the left to view it",
} as const;

export default resumeSuggestions;
