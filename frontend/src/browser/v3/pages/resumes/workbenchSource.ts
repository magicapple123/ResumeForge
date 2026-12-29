// SPDX-License-Identifier: Apache-2.0
/** Profile-based source work used by "fill from profile" and source comparison. */
import type { BrowserDatabasePort } from "../../../platform/contracts";
import { buildResumeDocumentFromProfile } from "../../../domain/resumeDocument";
import type { ProfileEntryRow } from "../../../domain/profileEntries";
import { headerText } from "./workbenchDoc";
import { DEFAULT_STYLE, type Work } from "./workbenchTypes";

export async function loadProfileRows(db: BrowserDatabasePort): Promise<ProfileEntryRow[]> {
  const rows = await db.all<{
    id: number;
    entry_id: string;
    section_key: string;
    sort_order: number;
    values: unknown;
  }>(
    'SELECT id, entry_id, section_key, sort_order, "values" AS "values" FROM profile_entry WHERE deleted_at IS NULL ORDER BY section_key ASC, sort_order ASC, id ASC',
  );
  return rows.map((row) => ({
    id: row.id,
    entry_id: row.entry_id,
    section_key: row.section_key,
    sort_order: Number(row.sort_order ?? 0),
    values: typeof row.values === "string" ? row.values : JSON.stringify(row.values ?? {}),
  }));
}

export function sourceWork(rows: ProfileEntryRow[]): Work {
  const doc = buildResumeDocumentFromProfile({ entries: rows, language: "zh-CN" });
  return {
    title: "",
    job: headerText(doc, "subtitle"),
    company: "",
    note: "",
    template: "classic",
    style: { ...DEFAULT_STYLE },
    photo: "",
    doc,
  };
}
