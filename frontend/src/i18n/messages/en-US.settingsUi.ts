// SPDX-License-Identifier: Apache-2.0
/**
 * Settings page cards that are not the software update card: the Toutou orb,
 * the assistant and Web form relaxed modes, the export save location, help and
 * diagnostics, privacy, reminders and the read-only assistant skills summary.
 *
 * The software update card keeps using `update.*` (see en-US.update.ts).
 */
const settingsUi = {
  // ── Shared switch labels ────────────────────────────────────
  "settingsUi.switch.on": "On",
  "settingsUi.switch.off": "Off",
  "settingsUi.switch.defaultOnHint": "On by default; you can turn it off here at any time.",

  // ── Toutou orb card ─────────────────────────────────────────
  "settingsUi.orb.title": "Toutou orb",
  "settingsUi.orb.intro":
    "Keeps a lightweight Job assistant entry on every page. Click it to open the assistant; when left alone it tucks itself against the edge and never covers the main content.",
  "settingsUi.orb.enableAria": "Turn on the Toutou orb",
  "settingsUi.orb.enableToast": "Toutou orb turned on",
  "settingsUi.orb.disableToast": "Toutou orb turned off",
  "settingsUi.orb.tipsAria": "Turn on Toutou tips",
  "settingsUi.orb.tipsOnToast": "Toutou will keep showing tips",
  "settingsUi.orb.tipsOffToast": "Toutou will no longer show tips",
  "settingsUi.orb.tipsHint":
    "When off, the orb stops showing tips and no longer suggests improving your Profile on the My Profile page; everything else keeps working.",
  "settingsUi.orb.selectionAria": "Turn on Toutou selection toolbar",
  "settingsUi.orb.selectionOnToast": "The Toutou selection toolbar will show over selected text",
  "settingsUi.orb.selectionOffToast":
    "The selection toolbar will no longer show over selected text",
  "settingsUi.orb.selectionHint":
    "When off, selecting text on a page no longer brings up the action bar (rewrite, copy, save as material); opening the assistant from the orb and the long-press action panel keep working.",
  "settingsUi.orb.loadFailed": "Could not load the Toutou orb setting",
  "settingsUi.orb.saveFailed": "Could not save the Toutou orb setting",

  // ── Selection assistant card (#13) ──────────────────────────
  // The toolbar switch reuses `orb.selection*` above: same switch, moved to this card.
  "settingsUi.selection.title": "Selection assistant",
  "settingsUi.selection.intro":
    "The action bar that appears over selected text: choose which actions it shows and where Ask assistant takes the content.",
  "settingsUi.selection.toggleLabel": "Show selection toolbar",
  "settingsUi.selection.offHint":
    "Toolbar is off. You can still open the assistant from the floating orb.",
  "settingsUi.selection.askTitle": "Ask assistant",
  "settingsUi.selection.askHint":
    "Takes the selected text into a full assistant conversation (with context and tools), unlike the one-shot Explain this passage.",
  "settingsUi.selection.targetLabel": "Open in",
  "settingsUi.selection.targetAria": "Where Ask assistant opens",
  "settingsUi.selection.targetFloating": "Orb panel",
  "settingsUi.selection.targetPage": "Assistant page",
  "settingsUi.selection.autoSendLabel": "Send right away",
  "settingsUi.selection.autoSendHint":
    "Off by default: the text is only filled into the composer so you can edit it before sending.",
  "settingsUi.selection.suffixLabel": "Append after",
  "settingsUi.selection.suffixHint":
    "This line is added after the selected text and sent to the assistant; rephrase it freely.",
  "settingsUi.selection.actionsTitle": "Shown actions",
  "settingsUi.selection.actionsHint":
    "Keep at least one action per region; Add reminder and Translate are off by default and appear as soon as you tick them.",
  "settingsUi.selection.actionsEmpty": "Keep at least one action per region",
  "settingsUi.selection.savedToast": "Selection assistant settings saved",
  "settingsUi.selection.actionsSavedToast": "Toolbar actions saved",
  "settingsUi.selection.loadFailed": "Could not load the selection assistant settings",
  "settingsUi.selection.saveFailed": "Could not save the selection assistant settings",

  // ── Assistant relaxed mode card ─────────────────────────────
  "settingsUi.assistantRelaxed.title": "Job assistant · Relaxed mode",
  "settingsUi.assistantRelaxed.intro":
    "Off by default: the assistant reads a redacted Profile without name, phone or other identity fields, and has no Web form values or conversation history tools.",
  "settingsUi.assistantRelaxed.toggleAria": "Job assistant relaxed mode",
  "settingsUi.assistantRelaxed.enableToast":
    "Relaxed mode on: the assistant can now read your full Profile, sensitive information included",
  "settingsUi.assistantRelaxed.disableToast":
    "Off: the assistant is back to the default redacted view and sensitive tools are withdrawn",
  "settingsUi.assistantRelaxed.saveFailed": "Could not save the assistant relaxed mode setting",
  "settingsUi.assistantRelaxed.stateOn":
    "On: the assistant can read your full Profile — name, phone, email and other identity fields, the real values typed into Web form fields, and your conversation history; all of it is sent to the model provider you configured along with your question. Turn this on only on your own device.",
  "settingsUi.assistantRelaxed.stateOff":
    "Before you turn this on: once on, the assistant can read your full Profile (name, phone and other sensitive information), the real values typed into Web form fields, and your conversation history; all of it is sent to the model provider you configured along with your question.",
  "settingsUi.assistantRelaxed.neverSent":
    "Never sent in any mode: credentials such as the API key or the global configuration, or the image content of Resume photos; the assistant also never has delete tools.",

  // ── Task cards master switch (T04; the agent_task_events key is unchanged) ──
  "settingsUi.agentTaskEvents.title": "Task cards",
  "settingsUi.agentTaskEvents.intro":
    "When on, a due reminder creates a task card titled Prepare: <reminder title>, shown on the Home page. When off, no new cards are created and none are shown; existing records are kept and come back when you turn it on again.",
  "settingsUi.agentTaskEvents.toggleAria": "Task cards",
  "settingsUi.agentTaskEvents.enableToast": "On: task cards appear on Home",
  "settingsUi.agentTaskEvents.disableToast": "Off: task cards are hidden from Home",
  "settingsUi.agentTaskEvents.saveFailed": "Could not save the task card setting",
  /** On-state explanation: due reminders create the card, shown on Home, no write action. */
  "settingsUi.agentTaskEvents.stateOn":
    "On: due reminders create a task card for you to confirm; it is shown on the Home page and never executes a write action.",
  /** Off-state explanation (T04 semantics: no new cards and nothing shown on Home). */
  "settingsUi.agentTaskEvents.stateOff":
    "Off: task cards are hidden from Home and no new ones are created; existing records are kept and come back when you turn it on again.",
  "settingsUi.agentTaskEvents.loadFailed": "Could not load the task card setting. Please retry.",
  /** Confirmation when turning it off while unfinished tasks exist (D8). */
  "settingsUi.agentTaskEvents.confirmTitle": "Turn off task cards",
  "settingsUi.agentTaskEvents.confirmBody":
    "{count} tasks are still unfinished. Turning task cards off hides them from Home; existing records are not deleted.",
  "settingsUi.agentTaskEvents.confirmOk": "Turn off anyway",
  /** CR-20: card-level link to the reminder-card history (finished cards leave Home). */
  "settingsUi.agentTaskEvents.history": "View history",
  "settingsUi.agentTaskEvents.historyTitle": "Reminder history",
  "settingsUi.agentTaskEvents.historyEmpty": "No reminder history yet",
  "settingsUi.agentTaskEvents.historyFailed": "Could not load the history, try again",

  // ── Export save location card ───────────────────────────────
  "settingsUi.exportSave.title": "Generated content save location",
  "settingsUi.exportSave.intro":
    "Saved to the browser's default download folder by default; once you pick a folder from the local frontend, exports are also saved there.",
  "settingsUi.exportSave.browse": "Choose folder",
  "settingsUi.exportSave.reset": "Restore default",
  "settingsUi.exportSave.current": "Current: {path}",
  "settingsUi.exportSave.defaultPath": "Default (browser download folder)",
  "settingsUi.exportSave.footnote":
    "If a file with the same name already exists, a timestamp suffix is added instead of overwriting it; a failed write does not affect the normal download.",
  "settingsUi.exportSave.loadFailed": "Could not load the export save location",
  "settingsUi.exportSave.resetDone": "Restored the default: browser download only",
  "settingsUi.exportSave.saveFailed": "Could not save the export save location",
  "settingsUi.exportSave.cancelled": "Selection cancelled",
  "settingsUi.exportSave.picked":
    "Saved: exports from the local frontend will also be stored in {path}",
  "settingsUi.exportSave.pickerFailed": "Could not open the folder picker; try again",

  // ── Help and diagnostics card ───────────────────────────────
  "settingsUi.help.title": "Help and diagnostics",
  "settingsUi.help.introLead":
    "If something goes wrong, export a diagnostics bundle first: it contains only redacted runtime events, system information and recent logs, ",
  "settingsUi.help.introNoResume": "never your Resume data or keys",
  "settingsUi.help.introTail":
    ". Send it along with a description of the problem and we can skip most of the back-and-forth.",
  "settingsUi.help.export": "Export diagnostics",
  "settingsUi.help.exported": "Diagnostics bundle exported; it contains no Resume data or keys",
  "settingsUi.help.exportFailed": "Could not export the diagnostics bundle",
  "settingsUi.help.reload": "Reload interface",
  "settingsUi.help.reloadHint":
    "Reloads the interface only and changes no data; save any unsaved work first.",
  "settingsUi.help.reloadBlocked":
    "There is unsaved work. Save or discard it before reloading the interface.",
  "settingsUi.help.previewSummary": "About {count} redacted events in the bundle{files}. {note}",
  "settingsUi.help.previewFiles": " ({files})",
  "settingsUi.help.previewSeparator": ", ",
  "settingsUi.help.previewNote":
    "Redacted events, system info and recent logs (desktop logs when shell-launched; tokens scrubbed). No Resume text, form values, cookies or prompts.",
  "settingsUi.help.feedbackLead": "Feedback: ",
  "settingsUi.help.feedbackJoin": " or join our user group ",
  "settingsUi.help.feedbackTail": " (we can help right there).",

  // ── Privacy and data ownership card ─────────────────────────
  "settingsUi.privacy.title": "Privacy and data ownership",
  "settingsUi.privacy.localLead":
    "Your Resumes, Jobs, Profile and reminders all live in a data directory ",
  "settingsUi.privacy.localStrong": "on this machine",
  "settingsUi.privacy.localTail":
    " (an SQLite database). There are no accounts and no analytics, and no Resume data is ever uploaded to any server.",
  "settingsUi.privacy.ai":
    "AI features send only what a task needs to the model provider you configured, and only when you invoke them; the provider key stays on this machine (encrypted with system-level DPAPI on Windows). The diagnostics bundle (see Help and diagnostics under the App tab) contains only redacted runtime events and the tail of the log, never Resume data or keys.",
  "settingsUi.privacy.exportStrong": "Take your data: ",
  "settingsUi.privacy.exportBody":
    "the Datasets card's Export menu has Export all datasets, which packs everything into a .zip — the database, referenced attachments, custom fonts and the global model configuration; if the data directory holds top-level items that neither entered the bundle nor count as rebuildable output, the export explicitly says “N other items were not included in the backup”.",
  "settingsUi.privacy.deleteStrong": "Delete for good: ",
  "settingsUi.privacy.deleteBody":
    "deleting the dataset is enough; to wipe everything, quit the app and then delete the data directory (backend/data) — uninstalling leaves nothing behind.",

  // ── Reminders and sounds card ───────────────────────────────
  "settingsUi.reminderPopup.title": "Reminders and sounds",
  "settingsUi.reminderPopup.intro":
    "When the app opens, whether to pop up a list of recent reminders if any calendar reminders are still open.",
  "settingsUi.reminderPopup.toggleAria": "Show reminders when the app opens",
  "settingsUi.reminderPopup.enableToast": "On: recent reminders pop up when you open the app",
  "settingsUi.reminderPopup.disableToast": "Off: no reminder popup when you open the app",
  "settingsUi.reminderPopup.loadFailed": "Could not load the reminder popup setting",
  "settingsUi.reminderPopup.saveFailed": "Could not save the reminder popup setting",
  "settingsUi.reminderPopup.soundIntro":
    "Whether to play a chime when generation tasks (Resume generation, Job analysis, match analysis and so on) and apply / collect batches **finish**. Popup reminders are not affected by this switch.",
  "settingsUi.reminderPopup.soundAria": "Play a chime when a task finishes",
  "settingsUi.reminderPopup.soundHint":
    "On by default. If the browser blocks autoplay, the sound is skipped silently.",

  // Desktop tray icon (WF-20, desktop shell only).
  "settingsUi.desktopTray.title": "Desktop tray icon",
  "settingsUi.desktopTray.intro":
    "The tray icon follows the app theme by default. Turn this on to follow the system theme instead, e.g. a light taskbar with a dark app.",
  "settingsUi.desktopTray.toggleAria": "Follow the system theme for the tray icon",
  "settingsUi.desktopTray.enableToast": "On: the tray icon follows the system theme",
  "settingsUi.desktopTray.disableToast": "Off: the tray icon follows the app theme",
  "settingsUi.desktopTray.loadFailed": "Could not load the tray icon setting",
  "settingsUi.desktopTray.saveFailed": "Could not save the tray icon setting",
  "settingsUi.desktopTray.defaultHint": "Off by default (follows the app theme). Desktop only.",

  // Start at login (WF-08, desktop shell only). Value comes from Windows itself.
  "settingsUi.launchAtLogin.title": "Start when you sign in",
  "settingsUi.launchAtLogin.intro":
    "ResumeForge can start when you sign in to Windows. This is the same startup entry the installer writes.",
  "settingsUi.launchAtLogin.toggleAria": "Start ResumeForge when you sign in to Windows",
  "settingsUi.launchAtLogin.enableToast": "On: ResumeForge starts when you sign in",
  "settingsUi.launchAtLogin.disableToast": "Off: ResumeForge no longer starts when you sign in",
  "settingsUi.launchAtLogin.loadFailed": "Could not read the startup setting",
  "settingsUi.launchAtLogin.saveFailed": "Could not change the startup setting",
  "settingsUi.launchAtLogin.unsupported":
    "This build cannot manage startup for you. Use Task Manager > Startup instead.",
  "settingsUi.launchAtLogin.hint":
    "Read from Windows itself, so it matches what the installer set.",

  // Browser window docking (#22).
  "settingsUi.browserDock.title": "Browser window docking",
  "settingsUi.browserDock.intro":
    "When you open the dedicated browser for the Apply desk or Web form filling, it docks to the right of the ResumeForge window so both fit side by side.",
  "settingsUi.browserDock.enableAria": "Dock the opened browser to the ResumeForge window",
  "settingsUi.browserDock.widthLabel": "Dock width (480-1600 px)",
  "settingsUi.browserDock.widthRange":
    "Width must be between {min} and {max} px; the previous value is kept.",
  "settingsUi.browserDock.align": "Align now",
  "settingsUi.browserDock.hint":
    "After moving the main window, click Align now; docking never follows the main window automatically.",
  "settingsUi.browserDock.aligned": "Browser window aligned",
  "settingsUi.browserDock.alignFailed": "Could not align: {reason}",
  "settingsUi.browserDock.saved": "Dock setting saved",
  "settingsUi.browserDock.saveFailed": "Could not save the dock setting",
  "settingsUi.browserDock.loadFailed": "Could not load the dock setting",

  // ── Assistant skills summary card (read only) ───────────────
  "settingsUi.skills.title": "Assistant skills",
  "settingsUi.skills.introLead": "A skill is a ",
  "settingsUi.skills.introPrompt": "prompt",
  "settingsUi.skills.introMiddle": ", or bundled with ",
  "settingsUi.skills.introKnowledge": "knowledge files",
  "settingsUi.skills.introTail":
    " (.md / .txt). **Skills are enabled inside a conversation, not globally in the skills library**: tick them in the assistant input's skills menu, and they apply to that conversation only; knowledge files are read on demand instead of being stuffed into the conversation. To create a skill or fine-tune one, ",
  "settingsUi.skills.manageLink": "manage them in the workbench",
  "settingsUi.skills.manageTail": ".",
  "settingsUi.skills.empty": "No skills yet",
  "settingsUi.skills.files": "{count} knowledge files",
  "settingsUi.skills.promptOnly": "Prompt only",
  "settingsUi.skills.noDescription": "No use case described",
  "settingsUi.skills.promptChars": "{count} characters of prompt",
  "settingsUi.skills.updatedAt": "Updated {date}",

  // ── Web form relaxed mode card ──────────────────────────────
  "settingsUi.webFormRelaxed.title": "Web form · Relaxed mode",
  "settingsUi.webFormRelaxed.intro":
    "Off by default: Web form filling only fills, never clicks; dropdowns, checkboxes and dates still need your own click on the page.",
  "settingsUi.webFormRelaxed.toggleAria": "Web form relaxed mode",
  "settingsUi.webFormRelaxed.enableToast": "Relaxed mode on",
  "settingsUi.webFormRelaxed.disableToast": "Off: back to fill-only, the default boundary",
  "settingsUi.webFormRelaxed.saveFailed": "Could not save the relaxed mode setting",
  "settingsUi.webFormRelaxed.warning":
    "Once on, the program tries to click dropdown and popup options for you and to tick the declaration items you confirmed one by one; something can be picked wrong, so check the form afterwards. " +
    "Four categories are never filled for you: date pickers, file uploads, password / verification code / bank card, and read-only radio or checkbox options without a popup - you need to handle these yourself.",
  // ── Outbound network & proxy (T02 / T05) ──────────────────
  "settingsUi.network.title": "Network and proxy",
  "settingsUi.network.intro": "Models, search and updates share this outbound path.",
  "settingsUi.network.instantHint": "Changes apply as soon as you save",
  "settingsUi.network.modeLabel": "Outbound mode",
  "settingsUi.network.mode.system": "Follow system",
  "settingsUi.network.mode.systemHint": "Uses the system proxy and certs",
  "settingsUi.network.mode.direct": "Direct",
  "settingsUi.network.mode.directHint": "Bypasses every proxy",
  "settingsUi.network.mode.custom": "Custom proxy",
  "settingsUi.network.mode.customHint": "Enter an address yourself",
  "settingsUi.network.clean": "No changes",
  "settingsUi.network.dirty": "Unsaved changes",
  "settingsUi.network.probeBlocked": "Save first, then test",
  "settingsUi.network.directWarning":
    "Direct bypasses the system proxy. On proxy-only networks (corporate, some broadband) nothing connects: models, search, updates.",
  "settingsUi.network.urlPlaceholder": "e.g. http://127.0.0.1:7890",
  "settingsUi.network.url": "Proxy address",
  "settingsUi.network.username": "Proxy username",
  "settingsUi.network.usernamePlaceholder": "Username (optional)",
  "settingsUi.network.password": "Proxy password",
  "settingsUi.network.passwordPlaceholder": "Password (optional)",
  "settingsUi.network.passwordKeep": "Leave blank to keep",
  "settingsUi.network.passwordRule":
    "Leave it empty to keep the saved password; use Clear password to remove it.",
  "settingsUi.network.socksHint":
    "Only http:// or https:// proxies are supported. Proxy apps usually expose an http port as well; use that one.",
  "settingsUi.network.trust": "Trust the system certificate store",
  "settingsUi.network.trustHint":
    "Off by default. Turn on only when antivirus or a gateway scans HTTPS with its own certificate; every machine-trusted cert is then accepted.",
  "settingsUi.network.probe": "Test connection",
  "settingsUi.network.probeCurrent": "Current settings",
  "settingsUi.network.probeDirect": "Direct",
  "settingsUi.network.probeOk": "Connected",
  "settingsUi.network.detected": "System proxy detected at {proxy} (source: {source})",
  "settingsUi.network.useDirect": "Switch to Direct",
  "settingsUi.network.saved": "Saved - applies to the next request",
  "settingsUi.network.save": "Save",
  "settingsUi.network.checklist.title":
    "When it cannot connect, check these four (one action each):",
  "settingsUi.network.checklist.proxy":
    "Proxy: make sure the proxy app is running and the port is right; if unsure, switch to Direct and test again.",
  "settingsUi.network.checklist.tls":
    "Certificate: the browser opens the site but this app cannot - usually antivirus or a gateway. Allowlist the app, or trust the system store.",
  "settingsUi.network.checklist.refused":
    "Connection refused: the Base URL has a missing or extra /v1, or the port is wrong; follow the provider docs and end it with /v1.",
  "settingsUi.network.checklist.timeout":
    "Timeout: test Direct once; if Direct also times out it is the line or the provider - switch networks or retry later.",

  // -- External connections: credential row as a card (#8) --
  /** Label of the "used by" line (data comes from key_map.used_by). */
  "settingsUi.connections.usedBy": "Used by",
  /** Group header badge: how many rows in this group are configured. */
  "settingsUi.connections.groupCount": "{configured} of {total} configured",
  /** Value slot of an unconfigured row: the next action, instead of "Not set". */
  "settingsUi.connections.value.emptyHint": 'Click "Set" to fill it in - takes effect immediately',
  /** The session key keeps the saved one when left blank (opposite write semantics). */
  "settingsUi.connections.value.sessionHint": "Leave blank to keep using the saved key",

  // -- External connections: key dependency matrix (#9) --
  "settingsUi.connections.matrix.title": "Key dependency matrix",
  "settingsUi.connections.matrix.hint":
    "Rows are features, columns are keys. Filled = the feature really uses that key; hollow ring = override (the session key wins). Clicking a row or a column only dims unrelated cells - it never lights up an empty one.",
  "settingsUi.connections.matrix.corner": "Feature \\ Key",
  "settingsUi.connections.matrix.group.content": "Content generation",
  "settingsUi.connections.matrix.group.web": "Search and fetch",
  "settingsUi.connections.matrix.group.input": "Input and retrieval",
  "settingsUi.connections.matrix.group.system": "System",
  "settingsUi.connections.matrix.count": "{label}: {count}",
  "settingsUi.connections.matrix.filterAria": "Show only {label} keys ({count})",
  "settingsUi.connections.matrix.clearFilter": "Clear filter",
  "settingsUi.connections.matrix.hintFilter":
    "Click a count above to show only keys in that state; click again (or press Esc) to clear the filter.",
  "settingsUi.connections.matrix.hintFocus":
    "Clicking a key name only focuses that column: the other columns dim because they are irrelevant, not because they are unconfigured — read the state from the small tag in each column header.",
  "settingsUi.connections.matrix.cell.direct": "{feature} uses {key}",
  "settingsUi.connections.matrix.cell.override": "{feature} overrides with {key}",
  "settingsUi.connections.matrix.legend.direct": "Filled = direct dependency",
  "settingsUi.connections.matrix.legend.override": "Hollow ring = override",
  "settingsUi.connections.matrix.legend.focus":
    "Focus only dims unrelated cells; it never lights up empty ones",
  "settingsUi.connections.matrix.gate.title": "Proxy credential (gate)",
  "settingsUi.connections.matrix.gate.hint":
    "Every outgoing request passes through it, so it is not one of the columns.",
  "settingsUi.connections.matrix.gate.actionAria": "Configure {name}",
  "settingsUi.connections.matrix.gate.only": "Features that only go through the proxy: {list}",
  "settingsUi.connections.matrix.detail.title": "Details",
  "settingsUi.connections.matrix.detail.placeholder":
    "Click a column (a key) or a row (a feature) to see details",
  "settingsUi.connections.matrix.detail.feature": "{name} depends on {count} keys: {list}",
  "settingsUi.connections.matrix.detail.featureNone":
    "{name} does not depend on any key - it only goes through the proxy",
  "settingsUi.connections.matrix.detail.configureAt": "Configure at",
  "settingsUi.connections.matrix.detail.usedBy": "Used by",
  "settingsUi.connections.matrix.detail.emptyMeaning": "If left empty",
  "settingsUi.connections.matrix.detail.anchor": "Landing",
  "settingsUi.connections.matrix.detail.goConfigure": "Go configure",
  "settingsUi.connections.matrix.detail.copyAnchor": "Copy landing link",
  "settingsUi.connections.matrix.detail.copied": "Landing link copied",
  "settingsUi.connections.matrix.detail.copyFailed":
    "Copy failed - select the landing link manually",
  "settingsUi.connections.anchor.missing":
    "Could not find where {name} is configured (it may be hidden right now) - scrolled to the top of its section",

  /** T23: name the key and the field on save / test failures. */
  "settingsErrors.namedFailure": "{name} failed: {reason}",
  "settingsErrors.fieldFailure": "{name} failed · field: {fields} · reason: {reason}",
  "settingsErrors.fieldSeparator": ", ",
  "settingsErrors.field.apiKey": "API Key",
  "settingsErrors.field.deepseekApiKey": "DeepSeek API key",
  "settingsErrors.field.tavilyApiKey": "Tavily API key",
  "settingsErrors.field.jinaApiKey": "Jina API key",
  "settingsErrors.field.customApiKey": "Custom search API key",
  "settingsErrors.field.baseUrl": "Base URL",
  "settingsErrors.field.model": "Model",
  "settingsErrors.field.apiStyle": "API protocol",
  "settingsErrors.field.protocol": "API protocol",
  "settingsErrors.field.name": "Name",
  "settingsErrors.field.sources": "Search sources",
  "settingsErrors.field.depth": "Fetch depth",
  "settingsErrors.field.maxResults": "Result cap",
  "settingsErrors.field.searxngUrl": "SearXNG instance URL",
  "settingsErrors.field.customTemplate": "Protocol template",
  "settingsErrors.field.customName": "Custom source name",
  "settingsErrors.field.customBaseUrl": "Custom base URL",
  "settingsErrors.field.customSearchPath": "Custom search endpoint",
  "settingsErrors.field.customFetchPath": "Custom fetch endpoint",
  "settingsErrors.field.customResultsField": "Results field path",
  "settingsErrors.field.proxyUrl": "Proxy URL",
  "settingsErrors.field.proxyPassword": "Proxy password",
  "settingsErrors.field.proxyUsername": "Proxy username",
} as const;

export default settingsUi;
