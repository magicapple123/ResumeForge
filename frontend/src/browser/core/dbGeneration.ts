// SPDX-License-Identifier: Apache-2.0
/** Cross-tab database write generation helpers (stored per dataset in the prefs store). */
export function dbGenerationKey(datasetId: string): string {
  return `dbGeneration.${datasetId}`;
}

export function newDbGeneration(updatedAt: string): string {
  return `${updatedAt}#${Math.random().toString(36).slice(2, 10)}`;
}
