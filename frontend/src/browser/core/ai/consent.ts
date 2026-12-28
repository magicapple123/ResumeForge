// SPDX-License-Identifier: Apache-2.0
/** Pure helpers for stored AI consent records (exact scope matches only). */
import type { AiConsentRecord, AiWorkflowId } from "./types";
import { isAiWorkflowId, sameScopeSet } from "./workflows";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Drop malformed records; valid records keep their exact workflow/providerKey/scopes. */
export function sanitizeConsentRecords(raw: unknown): AiConsentRecord[] {
  if (!Array.isArray(raw)) return [];
  const records: AiConsentRecord[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    if (!isAiWorkflowId(item.workflow)) continue;
    if (typeof item.providerKey !== "string" || !item.providerKey.trim()) continue;
    if (!Array.isArray(item.scopes)) continue;
    const scopes = item.scopes.filter((scope): scope is string => typeof scope === "string");
    records.push({
      workflow: item.workflow,
      providerKey: item.providerKey,
      scopes,
      grantedAt: typeof item.grantedAt === "string" ? item.grantedAt : "",
    });
  }
  return records;
}

/** A consent only counts when providerKey and the exact scope set both match. */
export function isConsentGranted(
  records: readonly AiConsentRecord[],
  workflow: AiWorkflowId,
  providerKey: string,
  scopes: readonly string[],
): boolean {
  return records.some(
    (record) =>
      record.workflow === workflow &&
      record.providerKey === providerKey &&
      sameScopeSet(record.scopes, scopes),
  );
}

/** Replace the record for this workflow+providerKey (an expanded scope replaces the old one). */
export function upsertConsent(
  records: readonly AiConsentRecord[],
  next: AiConsentRecord,
): AiConsentRecord[] {
  const kept = records.filter(
    (record) => !(record.workflow === next.workflow && record.providerKey === next.providerKey),
  );
  return [...kept, { ...next, scopes: [...next.scopes] }];
}
