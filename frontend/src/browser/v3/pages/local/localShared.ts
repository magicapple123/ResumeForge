// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Shared helpers for the v3 local pages (knowledge, research, analytics, claims, external). */
import type { ReactNode } from "react";
import type { BrowserDatabasePort } from "../../../platform/contracts";
import { NAV } from "../../shell/nav";

/** SQLite-compatible naive UTC stamp. */
export function utcNow(date: Date = new Date()): string {
  return date.toISOString().slice(0, 19).replace("T", " ");
}

export function todayDate(now: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function navIcon(key: string): ReactNode {
  return NAV.find((item) => item.key === key)?.icon ?? null;
}

function itemLabel(item: unknown): string {
  if (typeof item === "string") return item;
  if (!item || typeof item !== "object") return "";
  const record = item as { label?: unknown; title?: unknown; url?: unknown };
  if (typeof record.label === "string") return record.label;
  if (typeof record.title === "string") return record.title;
  if (typeof record.url === "string") return record.url;
  return "";
}

/** Readable label list from a stored JSON sources column; falls back to the raw text. */
export function sourcesLabel(raw: unknown): string {
  if (Array.isArray(raw)) {
    return raw.map(itemLabel).filter(Boolean).join(V3.s_611e057f);
  }
  if (typeof raw !== "string" || !raw.trim()) return "";
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) return parsed.map(itemLabel).filter(Boolean).join(V3.s_611e057f);
  } catch {
    return raw.trim();
  }
  return raw.trim();
}

export function manualSources(label: string): string {
  return JSON.stringify([{ type: "manual", label: label.trim() || V3.s_380a4876 }]);
}

export async function setClaimVerified(
  db: BrowserDatabasePort,
  id: number,
  verified: boolean,
): Promise<void> {
  await db.mutate(async (tx) => {
    await tx.run(
      "UPDATE claim_record SET verification_status = ?, last_verified = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL",
      [verified ? "verified" : "unverified", todayDate(), utcNow(), id],
    );
  });
}
