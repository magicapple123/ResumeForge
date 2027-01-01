// SPDX-License-Identifier: Apache-2.0
/** In-memory only API key for "do not remember" mode; cleared on page reload, never persisted. */
let transientKey = "";

export function getTransientAiKey(): string {
  return transientKey;
}

export function setTransientAiKey(value: string): void {
  transientKey = value;
}
