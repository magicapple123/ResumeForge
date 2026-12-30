// SPDX-License-Identifier: Apache-2.0
/** Cross-tab database write generation helpers (stored per dataset in the prefs store). */
export function dbGenerationKey(datasetId: string): string {
  return `dbGeneration.${datasetId}`;
}

/**
 * Attachment mutations live outside the SQLite snapshot, so they carry their own
 * change token. Overwrite restore binds to both tokens: a preview taken before an
 * attachment was added or removed in another tab must not overwrite that change.
 */
export function assetRevisionKey(datasetId: string): string {
  return `assetRevision.${datasetId}`;
}

export function newChangeToken(at: string): string {
  return `${at}#${Math.random().toString(36).slice(2, 10)}`;
}

export function newDbGeneration(updatedAt: string): string {
  return newChangeToken(updatedAt);
}

/** Library state captured when a restore preview starts; restore must match it exactly. */
export interface RestoreExpectation {
  generation: string | null;
  assetRevision: string | null;
}
