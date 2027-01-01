// SPDX-License-Identifier: Apache-2.0
/** Profile-based source work used by "fill from profile" and source comparison. */
import type { BrowserDatabasePort } from "../../../platform/contracts";
import { buildResumeDocumentFromProfile } from "../../../domain/resumeDocument";
import {
  loadHiddenProfileFieldIds,
  stripHiddenProfileFields,
  type ProfileEntryRow,
} from "../../../domain/profileEntries";
import { headerText } from "./workbenchDoc";
import { DEFAULT_STYLE, type Work } from "./workbenchTypes";

export async function loadProfileRows(db: BrowserDatabasePort): Promise<ProfileEntryRow[]> {
  const [rows, hiddenIds] = await Promise.all([
    db.all<{
      id: number;
      entry_id: string;
      section_key: string;
      sort_order: number;
      values: unknown;
    }>(
      'SELECT id, entry_id, section_key, sort_order, "values" AS "values" FROM profile_entry WHERE deleted_at IS NULL ORDER BY section_key ASC, sort_order ASC, id ASC',
    ),
    loadHiddenProfileFieldIds(db),
  ]);
  const mapped = rows.map((row) => ({
    id: row.id,
    entry_id: row.entry_id,
    section_key: row.section_key,
    sort_order: Number(row.sort_order ?? 0),
    values: typeof row.values === "string" ? row.values : JSON.stringify(row.values ?? {}),
  }));
  // Fields hidden in "我的资料" never reach fill candidates, the source document or AI text.
  return stripHiddenProfileFields(mapped, hiddenIds);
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
