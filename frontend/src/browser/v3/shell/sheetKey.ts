// SPDX-License-Identifier: Apache-2.0
/** Key for the routed outlet wrapper. */
export function sheetKey(path: string, search: string): string {
  // AiPage consumes query deep links and then clears them with replace. Remounting on
  // the search change would discard the pending setup modal or comparison batch state.
  return path === "/ai" ? path : `${path}${search}`;
}
