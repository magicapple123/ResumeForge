// SPDX-License-Identifier: Apache-2.0
/**
 * Apply-settings dialog: intervals, limits, breaker threshold, default greeting and the
 * dedicated browser port.
 *
 * `defaults.hint` is the template for the "factory default" readout; `defaults.on` /
 * `defaults.off` are the two values a switch field can show, so the sentence order stays
 * in the template instead of being glued together in code.
 *
 * The intro paragraph is one key on purpose: the source emphasised "successful
 * applications" with an inline tag, and splitting around it cannot be reordered for
 * English. One complete sentence per locale wins over keeping the emphasis.
 */
const applySettings = {
  "applySettings.title": "Apply settings",
  "applySettings.intro":
    "These settings decide the rhythm and the safety net of applying: jobs wait a random interval between each other, consecutive failures pause the run automatically, and the daily limit only counts successful applications.",

  "applySettings.defaults.on": "On",
  "applySettings.defaults.off": "Off",
  "applySettings.defaults.hint": "Factory default: {value}",

  "applySettings.interval.label": "Interval between jobs (seconds)",
  "applySettings.interval.required": "Enter the interval between jobs",
  "applySettings.jitter.label": "Random jitter (seconds)",
  "applySettings.dailyLimit.label": "Daily limit (successful applications)",
  "applySettings.dailyLimit.required": "Enter the daily limit",
  "applySettings.perTaskLimit.label": "Per-batch limit",
  "applySettings.breaker.label": "Consecutive-failure threshold",

  "applySettings.greeting.label": "Default greeting",
  "applySettings.greeting.extra":
    "Used when a queue entry has no greeting of its own; you can still preview and edit it job by job before applying.",

  "applySettings.site.label": "Current job site",
  "applySettings.site.extra":
    "Only one job site is supported for now, and more will follow; new sites need no manual configuration from you.",
  "applySettings.site.placeholder": "Use the default site",

  "applySettings.browser.label": "Browser used by the apply console",
  "applySettings.browserPort.label": "Debug port of the apply browser",
  "applySettings.browserPort.effective": "Active: {port}",
  "applySettings.browserPort.placeholder": "Auto (active {port})",
  "applySettings.browserPort.extra":
    "Leave empty to assign a 9000–9299 port from the data directory; if a fixed port is busy, you'll be told when the browser starts.",

  "applySettings.skipSameCompany.label": "Apply to only one job per company",
  "applySettings.skipSameCompany.extra":
    'Applies within one batch only: when a company has several jobs in the same batch, only the first is applied to and the rest are marked "Skipped" with a reason; the same company can still be applied to in a later batch. Matching ignores spaces and letter case in the company name, and a failed attempt also counts as "already applied" (the greeting may already have been sent).',

  "applySettings.realGap.label": 'Allow "real gap" jobs into the queue by default',
  "applySettings.realGap.extra":
    "Off by default: jobs that hit a real gap need your per-job confirmation; when turned on they are still flagged in the records.",

  "applySettings.action.save": "Save settings",
  "applySettings.saved": "Apply settings saved",
  "applySettings.saveFailed": "Could not save the apply settings",

  "applySettings.tab.cadence": "Pacing",
  "applySettings.tab.templates": "Greeting library",
  // T8: images get their own tab (own save button and endpoint, see applySettings.image.*).
  "applySettings.tab.image": "Greeting image",
  "applySettings.tab.blocklist": "Block list",

  "applySettings.blocklist.intro":
    "Matching jobs are stopped at collection, enqueue and apply time. Press Enter to add an entry; leave it empty to block nothing.",
  "applySettings.blocklist.companies": "Blocked companies",
  "applySettings.blocklist.companiesHint":
    'Matched against the full company name, ignoring spaces and case: blocking "Byte" does not catch "ByteDance" - enter the full name.',
  "applySettings.blocklist.keywords": "Blocked keywords",
  "applySettings.blocklist.keywordsHint":
    "Skip a job when its company or job title contains one of these words; at least two characters, so one word cannot block a whole city. For example: outsourcing, on-site vendor",
  "applySettings.blocklist.batchEdit": "Bulk edit",
  "applySettings.blocklist.backToTags": "Done editing",
  "applySettings.blocklist.companyAddAria": "Add a blocked company",
  "applySettings.blocklist.companyAddPlaceholder": "Full company name, then Enter",
  "applySettings.blocklist.keywordAddAria": "Add a blocked keyword",
  "applySettings.blocklist.keywordAddPlaceholder": "Keyword, then Enter",
  "applySettings.blocklist.remove": "Remove this entry",
  "applySettings.blocklist.inactive": "Too broad to take effect",
  "applySettings.blocklist.save": "Save block list",
  "applySettings.blocklist.saved": "Block list saved",
  "applySettings.blocklist.saveFailed": "Could not save the block list",
  "applySettings.blocklist.loadFailed": "Could not load the block list, try again",

  "applySettings.templates.intro":
    "Save greetings you reuse as templates and pick them while editing a queue item. A body may use {company}, {job_title} and {name}.",
  "applySettings.templates.name": "Template name",
  "applySettings.templates.body": "Greeting body",
  "applySettings.templates.namePlaceholder": "For example: general opener",
  "applySettings.templates.bodyPlaceholder":
    "For example: Hello, I am {name}. I saw the {job_title} role and would like to talk.",
  "applySettings.templates.add": "New template",
  "applySettings.templates.edit": "Edit this template",
  "applySettings.templates.collapse": "Collapse editor",
  "applySettings.templates.remove": "Delete this template",
  "applySettings.templates.save": "Save greeting library",
  "applySettings.templates.saved": "Greeting library saved",
  "applySettings.templates.saveFailed": "Could not save the greeting library",
  "applySettings.templates.loadFailed": "Could not load the greeting library, try again",
  "applySettings.templates.empty":
    "No templates yet - click New template to write one, then pick it while editing a queue item.",
  "applySettings.templates.uses": "Used {count} times",
  "applySettings.templates.needName": "Give the template a name first",
  "applySettings.templates.needBody": "Write the greeting body first",

  // ===== T8 greeting images (own tab, own endpoint) =====
  // A separate tab rather than another field in the cadence form: this block saves through
  // `PUT /apply/greeting-image`, while the main form posts to `PUT /apply/config`. Merging
  // them would make one Save button silently write two endpoints.
  "applySettings.image.intro":
    "When enabled, a separate image message is sent after the greeting goes through. Images cannot be unsent, so this stays off by default.",
  "applySettings.image.enabledLabel": "Attach an image to the greeting",
  "applySettings.image.enabledExtra":
    "Off by default. The image is a separate message the recruiter will see; if it fails, the application still counts as delivered.",
  "applySettings.image.pickLabel": "Default image",
  "applySettings.image.pickPlaceholder": "Pick an image",
  "applySettings.image.slotEmpty": "Pick default",
  "applySettings.image.clearAria": "Clear the default image {name}",
  "applySettings.image.libraryHint":
    "This is the image library: only images nothing references can be deleted; the rest are marked as in use.",
  "applySettings.image.pickExtra":
    "Applies only to jobs without their own images. Any job can override it in the queue, and then the default is not attached.",
  "applySettings.image.limits":
    "Each image must be under {single}, up to {count} images; anything larger is rejected before sending.",
  "applySettings.image.empty":
    "No images in My files yet - upload one there first, then come back.",
  "applySettings.image.needImage":
    "The switch is on but no default image is picked - jobs without their own image still send text only.",
  "applySettings.image.loadFailed": "Could not load the image settings, try again",
  "applySettings.image.save": "Save image settings",
  "applySettings.image.saved": "Image settings saved",
  "applySettings.image.saveFailed": "Could not save the image settings",
} as const;

export default applySettings;
