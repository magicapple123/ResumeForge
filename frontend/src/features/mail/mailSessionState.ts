// SPDX-License-Identifier: Apache-2.0
/**
 * Remember the last mail-center selection across in-app navigation (e.g. open the
 * linked job and come back). Nothing sensitive is stored: account id, folder view and
 * message id go to sessionStorage only, so another tab and a restart start clean.
 */
import type { MailSort, MailView } from "./types";

const STORAGE_KEY = "resumeforge.mail-session.v1";

export interface MailSessionState {
  accountId: number | "all";
  view: MailView;
  sort: MailSort;
  selectedId: number | null;
}

const DEFAULT_STATE: MailSessionState = {
  accountId: "all",
  view: "all",
  sort: "newest",
  selectedId: null,
};
const VIEWS: MailView[] = ["all", "job", "starred", "unread", "sent", "drafts", "spam"];
const SORTS: MailSort[] = ["newest", "oldest", "unread", "sender", "category_priority"];

export function readMailSession(): MailSessionState {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_STATE;
    const parsed = JSON.parse(raw) as Partial<MailSessionState>;
    const accountId =
      parsed.accountId === "all" || typeof parsed.accountId === "number" ? parsed.accountId : "all";
    const view = VIEWS.includes(parsed.view as MailView) ? (parsed.view as MailView) : "all";
    const sort = SORTS.includes(parsed.sort as MailSort) ? (parsed.sort as MailSort) : "newest";
    const selectedId = typeof parsed.selectedId === "number" ? parsed.selectedId : null;
    return { accountId, view, sort, selectedId };
  } catch {
    return DEFAULT_STATE;
  }
}

export function writeMailSession(state: MailSessionState): void {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage may be unavailable (private mode); losing the restore is acceptable.
  }
}
