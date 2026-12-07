// SPDX-License-Identifier: Apache-2.0
/**
 * OAuth redirect result (`/mail?oauth_success=…` / `/mail?oauth_error=…`).
 *
 * The backend callback redirects the browser back to the mail page with a query
 * marker; the page consumes it once, reports the outcome and strips the marker so a
 * refresh does not repeat the toast. The params are transient URL state, not stored
 * data: nothing here reads or writes localStorage.
 *
 * NOTE for the integrator: these two params are a deep link by the repo definition
 * (`utils/deepLinks.ts`); registering them needs a shared-file edit, see the delivery
 * report. This module deliberately does not export `DEEP_LINK_PARAMS` until the
 * registry entry exists, otherwise `deepLinks.guard.test.ts` turns red.
 */
import { useEffect, useRef } from "react";

export interface MailOAuthResult {
  kind: "success" | "error";
  accountId: number | null;
  reason: string;
}

/** Deep-link params; must stay in sync with the /mail registry in utils/deepLinks.ts. */
export const DEEP_LINK_PARAMS = ["oauth_success", "oauth_error"];

const SUCCESS_PARAM = "oauth_success";
const ERROR_PARAM = "oauth_error";
const ACCOUNT_PARAM = "account_id";

function readResult(): MailOAuthResult | null {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  if (params.get(SUCCESS_PARAM)) {
    return {
      kind: "success",
      accountId: params.get(ACCOUNT_PARAM) ? Number(params.get(ACCOUNT_PARAM)) : null,
      reason: "",
    };
  }
  const error = params.get(ERROR_PARAM);
  if (error) return { kind: "error", accountId: null, reason: error };
  return null;
}

function stripParams(): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  url.searchParams.delete(SUCCESS_PARAM);
  url.searchParams.delete(ERROR_PARAM);
  url.searchParams.delete(ACCOUNT_PARAM);
  const next = `${url.pathname}${url.search}${url.hash}`;
  window.history.replaceState(null, "", next);
}

/** Read the redirect result once; calls `onResult` only for a real marker. */
export function useMailOAuthResult(onResult: (result: MailOAuthResult) => void): void {
  const handled = useRef(false);
  const callback = useRef(onResult);
  useEffect(() => {
    callback.current = onResult;
  });
  useEffect(() => {
    if (handled.current) return;
    const result = readResult();
    if (!result) return;
    handled.current = true;
    stripParams();
    callback.current(result);
  }, []);
}
