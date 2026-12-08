// SPDX-License-Identifier: Apache-2.0
/**
 * Assistant "composer and long replies" settings card (issues #17 + #18).
 *
 * The copy has to say two things: (1) sending again while a reply is streaming queues by
 * default — interrupting is opt-in and stops the current answer; (2) "expand long replies"
 * only affects replies rendered *after* the change, and it states the cost (longer list,
 * more scrolling) that made collapse the default in the first place.
 */
const assistantTurn = {
  "assistantTurn.settings.title": "Assistant · Composer and long replies",
  "assistantTurn.settings.intro":
    "These two settings only control how a message is sent and how a long reply is shown. They never touch the model configuration or the run limits, and apply immediately.",
  "assistantTurn.settings.midTurn.label": "Sending while a reply is streaming",
  "assistantTurn.settings.midTurn.hint":
    "Press Enter or the send button while a reply is still streaming and the message is queued by default until that reply finishes (up to 3 messages).",
  "assistantTurn.settings.midTurn.queue": "Queue it (default)",
  "assistantTurn.settings.midTurn.interrupt":
    "Interrupt and send (jump the queue and stop the current reply first)",
  "assistantTurn.settings.expand.label": "Expand long replies by default",
  "assistantTurn.settings.expand.hint":
    "Only affects replies that appear after this change: replies already on screen keep their current state instead of suddenly expanding or collapsing.",
  "assistantTurn.settings.expand.cost":
    "With this on, long replies are shown in full, the message list gets noticeably longer and you have to scroll further — which is exactly why collapsing is the default.",
  "assistantTurn.settings.saved": "Saved",
  "assistantTurn.settings.saveFailed": "Could not save. Please try again later.",
} as const;

export default assistantTurn;
