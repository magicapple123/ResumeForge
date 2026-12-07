// SPDX-License-Identifier: Apache-2.0
/**
 * Page-level assistant preferences: web search + reasoning effort.
 *
 * Both are remembered per device. They used to live as two useState pairs plus
 * two persistence effects directly in AssistantPage; moving them here keeps the
 * page under the 500-line budget and gives the "remember what the user picked"
 * rule a single home.
 */
import { useEffect, useState } from "react";
import type { ReasoningEffort } from "../../../types";
import { readStoredReasoningEffort } from "../readStoredReasoningEffort";
import { readStoredWebSearch, writeStoredWebSearch } from "../webSearchPref";

export interface AssistantPagePreferences {
  webSearch: boolean;
  setWebSearch: (value: boolean) => void;
  reasoningEffort: ReasoningEffort;
  setReasoningEffort: (value: ReasoningEffort) => void;
}

export function useAssistantPagePreferences(): AssistantPagePreferences {
  // Lazy initial read: the first frame already has the stored choice (no flash).
  const [webSearch, setWebSearch] = useState(readStoredWebSearch);
  const [reasoningEffort, setReasoningEffort] =
    useState<ReasoningEffort>(readStoredReasoningEffort);

  // Remember each choice so the next visit starts from the same state.
  useEffect(() => {
    window.localStorage.setItem("resumeforge.assistant.reasoning_effort", reasoningEffort);
  }, [reasoningEffort]);

  // Through webSearchPref (not localStorage directly): disabled storage must not
  // throw and blank the whole page.
  useEffect(() => {
    writeStoredWebSearch(webSearch);
  }, [webSearch]);

  return { webSearch, setWebSearch, reasoningEffort, setReasoningEffort };
}
