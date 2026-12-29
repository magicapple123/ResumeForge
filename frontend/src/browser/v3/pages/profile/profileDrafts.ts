// SPDX-License-Identifier: Apache-2.0
/** Pure draft mapping/dirty helpers for the v3 profile page. */
import type { ProfileFieldContract, ProfileSectionContract } from "../../../core/contract";
import type { ProfileEntryRecord } from "../../../features/profile/repository";

export interface ProfileDraft {
  key: string;
  entryId: string | null;
  sortOrder: number;
  values: Record<string, string>;
  baseline: Record<string, string> | null;
  updatedAt: string | null;
}

export function emptyValues(section: ProfileSectionContract): Record<string, string> {
  return Object.fromEntries(section.fields.map((field) => [field.fieldId, ""]));
}

/** Build the editable drafts of one section from the loaded profile entries. */
export function draftsFor(
  section: ProfileSectionContract,
  records: readonly ProfileEntryRecord[],
  seq: { n: number },
): ProfileDraft[] {
  const own = records
    .filter((record) => record.sectionKey === section.key)
    .slice()
    .sort((left, right) => left.sortOrder - right.sortOrder || left.id - right.id);
  if (own.length) {
    return own.map((record) => {
      const values = { ...emptyValues(section), ...record.values };
      return {
        key: `entry-${record.entryId}`,
        entryId: record.entryId,
        sortOrder: record.sortOrder,
        values,
        baseline: { ...values },
        updatedAt: record.updatedAt,
      };
    });
  }
  if (section.form === "singleton") {
    seq.n += 1;
    return [
      {
        key: `new-${seq.n}`,
        entryId: null,
        sortOrder: 0,
        values: emptyValues(section),
        baseline: null,
        updatedAt: null,
      },
    ];
  }
  return [];
}

export function isDraftDirty(
  draft: ProfileDraft,
  fields: readonly ProfileFieldContract[],
): boolean {
  if (draft.entryId === null) {
    return fields.some((field) => (draft.values[field.fieldId] ?? "").trim().length > 0);
  }
  return fields.some(
    (field) => (draft.values[field.fieldId] ?? "") !== (draft.baseline?.[field.fieldId] ?? ""),
  );
}

export function isWideField(field: ProfileFieldContract): boolean {
  if (field.fieldType === "multi_line") return true;
  return /description|content|courses|highlight|outcome|note|achievement|summary/i.test(
    field.fieldId,
  );
}
