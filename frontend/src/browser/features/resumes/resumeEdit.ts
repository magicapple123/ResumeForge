// SPDX-License-Identifier: Apache-2.0
/** Pure immutable edits for the structured resume body editor. */
import type {
  BrowserResumeDocument,
  BrowserResumeEntry,
  BrowserResumeItem,
  ResumeTextItem,
} from "../../domain/resumeDocument";

export function cloneResumeDocument(doc: BrowserResumeDocument): BrowserResumeDocument {
  return JSON.parse(JSON.stringify(doc)) as BrowserResumeDocument;
}

export function updateSectionTitle(
  doc: BrowserResumeDocument,
  sectionIndex: number,
  title: string,
): BrowserResumeDocument {
  const next = cloneResumeDocument(doc);
  const section = next.sections[sectionIndex];
  if (section) section.title = title;
  return next;
}

/** Update one field value, text item or list item (list values are split on newlines). */
export function updateItemValue(
  doc: BrowserResumeDocument,
  sectionIndex: number,
  entryIndex: number,
  itemIndex: number,
  value: string,
): BrowserResumeDocument {
  const next = cloneResumeDocument(doc);
  const item = next.sections[sectionIndex]?.entries[entryIndex]?.items[itemIndex];
  if (!item) return next;
  if (item.kind === "field") item.value = value;
  else if (item.kind === "text") item.text = value;
  else if (item.kind === "list") item.values = value.split(/\r?\n/);
  return next;
}

function collectIds(doc: BrowserResumeDocument): Set<string> {
  const ids = new Set<string>();
  for (const section of doc.sections) {
    for (const entry of section.entries) {
      for (const item of entry.items) {
        if (item.id) ids.add(item.id);
      }
    }
  }
  return ids;
}

/** Stable, collision-free id for a newly appended bullet. */
export function nextTextItemId(doc: BrowserResumeDocument): string {
  const ids = collectIds(doc);
  let index = 1;
  while (ids.has(`tx_edit_${index}`)) index += 1;
  return `tx_edit_${index}`;
}

/** Append an empty bullet text item; other fields on the entry are untouched. */
export function appendTextItem(
  doc: BrowserResumeDocument,
  sectionIndex: number,
  entryIndex: number,
): BrowserResumeDocument {
  const next = cloneResumeDocument(doc);
  const entry: BrowserResumeEntry | undefined = next.sections[sectionIndex]?.entries[entryIndex];
  if (!entry) return next;
  const item: ResumeTextItem = {
    kind: "text",
    id: nextTextItemId(next),
    style: "bullet",
    text: "",
    hidden: false,
  };
  entry.items.push(item);
  return next;
}

/** Remove a text item; field and list items cannot be removed here. */
export function removeTextItem(
  doc: BrowserResumeDocument,
  sectionIndex: number,
  entryIndex: number,
  itemIndex: number,
): BrowserResumeDocument {
  const next = cloneResumeDocument(doc);
  const entry: BrowserResumeEntry | undefined = next.sections[sectionIndex]?.entries[entryIndex];
  if (!entry) return next;
  const item: BrowserResumeItem | undefined = entry.items[itemIndex];
  if (!item || item.kind !== "text") return next;
  entry.items.splice(itemIndex, 1);
  return next;
}
