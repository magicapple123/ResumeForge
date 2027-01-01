// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Browser resume workbench: v2 document read/edit helpers (header, sections, entries, inline runs). */
import type {
  BrowserResumeDocument,
  BrowserResumeEntry,
  BrowserResumeItem,
  BrowserResumeSection,
  ResumeFieldItem,
  ResumeTextItem,
} from "../../../domain/resumeDocument";
import { layoutEntry, layoutSection } from "../../../domain/resumeDocumentBuilder";
import { headerField, uid } from "./workbenchTypes";

/* ------------------------------ header / meta ------------------------------ */

export function headerText(doc: BrowserResumeDocument, placement: string): string {
  const item = doc.header.items.find((i) => i.placement === placement && i.value.trim());
  return item?.value.trim() ?? "";
}

export function contactText(doc: BrowserResumeDocument): string {
  return doc.header.items
    .filter((i) => i.placement === "contact" && i.value.trim())
    .map((i) => i.value.trim())
    .join(" · ");
}

export function withHeader(
  doc: BrowserResumeDocument,
  placement: "name" | "subtitle",
  key: string,
  label: string,
  value: string,
): BrowserResumeDocument {
  const items = doc.header.items.slice();
  const index = items.findIndex((i) => i.placement === placement);
  if (index >= 0) items[index] = { ...items[index], value };
  else if (value) items.push(headerField(key, label, value, placement));
  return { ...doc, header: { ...doc.header, items } };
}

const CONTACT_KEYS = ["city", "phone", "email", "homepage", "github", "portfolio_url"];

export function withContact(doc: BrowserResumeDocument, text: string): BrowserResumeDocument {
  const existing = doc.header.items.filter((i) => i.placement === "contact");
  const others = doc.header.items.filter((i) => i.placement !== "contact");
  const parts = text
    .split(/\s*(?:·|\||\n)\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
  const items = parts.map((value, index) => {
    const prev = existing[index];
    if (prev) return { ...prev, value };
    const key = CONTACT_KEYS[index] ?? `contact_${index + 1}`;
    return headerField(key, key, value, "contact");
  });
  return { ...doc, header: { ...doc.header, items: [...others, ...items] } };
}

/* ------------------------------ document edits ------------------------------ */

export function sectionHidden(section: BrowserResumeSection): boolean {
  return section.entries.length > 0 && section.entries.every((e) => e.hidden);
}

function mapSection(
  doc: BrowserResumeDocument,
  key: string,
  fn: (s: BrowserResumeSection) => BrowserResumeSection,
): BrowserResumeDocument {
  return { ...doc, sections: doc.sections.map((s) => (s.key === key ? fn(s) : s)) };
}

export function renameSection(
  doc: BrowserResumeDocument,
  key: string,
  title: string,
): BrowserResumeDocument {
  return mapSection(doc, key, (s) => ({ ...s, title }));
}

export function setSectionHidden(
  doc: BrowserResumeDocument,
  key: string,
  hidden: boolean,
): BrowserResumeDocument {
  return mapSection(doc, key, (s) => ({ ...s, entries: s.entries.map((e) => ({ ...e, hidden })) }));
}

export function setSectionBreak(
  doc: BrowserResumeDocument,
  key: string,
  value: boolean,
): BrowserResumeDocument {
  return mapSection(doc, key, (s) => ({ ...s, layout: { ...s.layout, start_on_new_page: value } }));
}

export function sectionBreak(doc: BrowserResumeDocument, key: string): boolean {
  return Boolean(doc.sections.find((s) => s.key === key)?.layout.start_on_new_page);
}

export function moveSection(
  doc: BrowserResumeDocument,
  key: string,
  dir: -1 | 1,
): BrowserResumeDocument {
  const index = doc.sections.findIndex((s) => s.key === key);
  const target = index + dir;
  if (index < 0 || target < 0 || target >= doc.sections.length) return doc;
  const next = doc.sections.slice();
  const [item] = next.splice(index, 1);
  next.splice(target, 0, item);
  return { ...doc, sections: next };
}

export function removeSection(doc: BrowserResumeDocument, key: string): BrowserResumeDocument {
  if (!doc.sections.some((s) => s.key === key)) return doc;
  return { ...doc, sections: doc.sections.filter((s) => s.key !== key) };
}

export function addSection(
  doc: BrowserResumeDocument,
  title: string,
): { doc: BrowserResumeDocument; key: string } {
  const key = `custom_${Date.now().toString(36)}_${Math.floor(Math.random() * 1000)}`;
  const section: BrowserResumeSection = {
    key,
    title,
    kind: "entries",
    layout: layoutSection(),
    entries: [
      {
        id: uid("en"),
        hidden: false,
        lock_content: false,
        lock_layout: false,
        layout: layoutEntry("stacked"),
        items: [],
      },
    ],
  };
  return { doc: { ...doc, sections: [...doc.sections, section] }, key };
}

function mapEntry(
  doc: BrowserResumeDocument,
  secKey: string,
  entryId: string,
  fn: (entry: BrowserResumeEntry) => BrowserResumeEntry,
): BrowserResumeDocument {
  return mapSection(doc, secKey, (s) => ({
    ...s,
    entries: s.entries.map((e) => (e.id === entryId ? fn(e) : e)),
  }));
}

export function updateEntryItem(
  doc: BrowserResumeDocument,
  secKey: string,
  entryId: string,
  itemId: string,
  patch: Partial<ResumeFieldItem> & Partial<ResumeTextItem>,
): BrowserResumeDocument {
  return mapEntry(doc, secKey, entryId, (entry) => ({
    ...entry,
    items: entry.items.map((item) =>
      item.id === itemId ? ({ ...item, ...patch } as BrowserResumeItem) : item,
    ),
  }));
}

/** Ensure a synthetic field (title/meta) exists on an entry, returning the id to update. */
export function ensureEntryField(
  doc: BrowserResumeDocument,
  secKey: string,
  entryId: string,
  placement: "title" | "meta",
): { doc: BrowserResumeDocument; itemId: string } {
  const section = doc.sections.find((s) => s.key === secKey);
  const entry = section?.entries.find((e) => e.id === entryId);
  const existing = entry?.items.find(
    (i): i is ResumeFieldItem => i.kind === "field" && i.placement === placement,
  );
  if (existing) return { doc, itemId: existing.id };
  const item: ResumeFieldItem = {
    kind: "field",
    id: uid("ob"),
    key: placement === "title" ? "title" : "period",
    label: placement === "title" ? V3.s_791ae01c : V3.s_89b4aa63,
    value: "",
    placement,
    format: "text",
    wrap: "none",
    body_style: "bullet",
    show_label: false,
    solo: false,
    source: null,
  };
  const next = mapEntry(doc, secKey, entryId, (e) => ({ ...e, items: [...e.items, item] }));
  return { doc: next, itemId: item.id };
}

export function removeEntryItem(
  doc: BrowserResumeDocument,
  secKey: string,
  entryId: string,
  itemId: string,
): BrowserResumeDocument {
  return mapEntry(doc, secKey, entryId, (e) => ({
    ...e,
    items: e.items.filter((i) => i.id !== itemId),
  }));
}

export function addEntryField(
  doc: BrowserResumeDocument,
  secKey: string,
  entryId: string,
  label: string,
): BrowserResumeDocument {
  const item: ResumeFieldItem = {
    kind: "field",
    id: uid("ob"),
    key: uid("k"),
    label: label || V3.s_af0bee42,
    value: "",
    placement: "trail",
    format: "text",
    wrap: "none",
    body_style: "bullet",
    show_label: false,
    solo: false,
    source: null,
  };
  return mapEntry(doc, secKey, entryId, (e) => ({ ...e, items: [...e.items, item] }));
}

/**
 * Parse the editor's plain body text into semantic text items (bullets start
 * with "• "). Hidden text items are not part of the editable body: they stay in
 * the entry untouched so editing never turns hidden text public.
 */
export function bodyFromText(entry: BrowserResumeEntry, text: string): BrowserResumeItem[] {
  const nonText = entry.items.filter((i) => i.kind !== "text" || i.hidden);
  const oldText = entry.items.filter((i): i is ResumeTextItem => i.kind === "text" && !i.hidden);
  const lines = text.split("\n");
  const nextText: ResumeTextItem[] = [];
  lines.forEach((raw, index) => {
    const line = raw.replace(/\s+$/, "");
    if (!line.trim()) return;
    const bullet = /^\s*(?:•|-)\s+/.test(line);
    const body = bullet ? line.replace(/^\s*(?:•|-)\s+/, "") : line.trim();
    if (!body) return;
    const prev = oldText[index];
    const sameText = prev && prev.text === body;
    nextText.push({
      kind: "text",
      id: prev?.id ?? uid("tx"),
      style: bullet ? "bullet" : "paragraph",
      text: body,
      hidden: false,
      ...(sameText && (prev as TextWithRuns).runs ? { runs: (prev as TextWithRuns).runs } : {}),
    } as ResumeTextItem);
  });
  return [...nonText, ...nextText];
}

export function setEntryBody(
  doc: BrowserResumeDocument,
  secKey: string,
  entryId: string,
  text: string,
): BrowserResumeDocument {
  return mapEntry(doc, secKey, entryId, (e) => ({ ...e, items: bodyFromText(e, text) }));
}

export function bodyText(entry: BrowserResumeEntry): string {
  return entry.items
    .filter((i): i is ResumeTextItem => i.kind === "text" && !i.hidden)
    .map((i) => {
      const lines = i.text.split("\n").map((l) => (i.style === "bullet" ? `• ${l}` : l));
      return lines.join("\n");
    })
    .join("\n");
}

export function addEntry(
  doc: BrowserResumeDocument,
  secKey: string,
): { doc: BrowserResumeDocument; entryId: string } {
  const entry: BrowserResumeEntry = {
    id: uid("en"),
    hidden: false,
    lock_content: false,
    lock_layout: false,
    layout: layoutEntry("split"),
    items: [],
  };
  const next = mapSection(doc, secKey, (s) => ({ ...s, entries: [...s.entries, entry] }));
  return { doc: next, entryId: entry.id };
}

export function removeEntry(
  doc: BrowserResumeDocument,
  secKey: string,
  entryId: string,
): BrowserResumeDocument {
  return mapSection(doc, secKey, (s) => ({
    ...s,
    entries: s.entries.filter((e) => e.id !== entryId),
  }));
}

export function moveEntry(
  doc: BrowserResumeDocument,
  secKey: string,
  entryId: string,
  dir: -1 | 1,
): BrowserResumeDocument {
  return mapSection(doc, secKey, (s) => {
    const index = s.entries.findIndex((e) => e.id === entryId);
    const target = index + dir;
    if (index < 0 || target < 0 || target >= s.entries.length) return s;
    const entries = s.entries.slice();
    const [item] = entries.splice(index, 1);
    entries.splice(target, 0, item);
    return { ...s, entries };
  });
}

export function moveEntryItem(
  doc: BrowserResumeDocument,
  secKey: string,
  entryId: string,
  itemId: string,
  dir: -1 | 1,
): BrowserResumeDocument {
  return mapEntry(doc, secKey, entryId, (entry) => {
    const index = entry.items.findIndex((i) => i.id === itemId);
    const target = index + dir;
    if (index < 0 || target < 0 || target >= entry.items.length) return entry;
    const items = entry.items.slice();
    const [item] = items.splice(index, 1);
    items.splice(target, 0, item);
    return { ...entry, items };
  });
}

/* ------------------------------ inline runs ------------------------------ */

export interface RichRun {
  t: string;
  b?: boolean;
  i?: boolean;
  u?: boolean;
}

type TextWithRuns = ResumeTextItem & { runs?: RichRun[] };

export function runsOf(item: ResumeTextItem): RichRun[] {
  const runs = (item as TextWithRuns).runs;
  if (Array.isArray(runs) && runs.length) {
    const joined = runs.map((r) => r.t).join("");
    if (joined === item.text) return runs;
  }
  return [{ t: item.text }];
}

function mergeRuns(runs: RichRun[]): RichRun[] {
  const out: RichRun[] = [];
  for (const run of runs) {
    if (!run.t) continue;
    const last = out[out.length - 1];
    if (
      last &&
      Boolean(last.b) === Boolean(run.b) &&
      Boolean(last.i) === Boolean(run.i) &&
      Boolean(last.u) === Boolean(run.u)
    ) {
      last.t += run.t;
    } else {
      out.push({ ...run });
    }
  }
  return out;
}

export function applyMarkToRuns(
  runs: RichRun[],
  start: number,
  end: number,
  mark: "b" | "i" | "u",
): RichRun[] {
  const out: RichRun[] = [];
  let pos = 0;
  for (const run of runs) {
    const runStart = pos;
    const runEnd = pos + run.t.length;
    pos = runEnd;
    if (runEnd <= start || runStart >= end) {
      out.push({ ...run });
      continue;
    }
    const a = Math.max(start, runStart) - runStart;
    const b = Math.min(end, runEnd) - runStart;
    if (a > 0) out.push({ ...run, t: run.t.slice(0, a) });
    const mid = { ...run, t: run.t.slice(a, b) };
    // Toggle: if whole selected segment already has the mark, remove it; else add it.
    const target: RichRun = { ...mid };
    if (mark === "b") target.b = !mid.b || undefined;
    if (mark === "i") target.i = !mid.i || undefined;
    if (mark === "u") target.u = !mid.u || undefined;
    out.push(target);
    if (b < run.t.length) out.push({ ...run, t: run.t.slice(b) });
  }
  return mergeRuns(out);
}

export function sliceRuns(runs: RichRun[], start: number, end: number): RichRun[] {
  const out: RichRun[] = [];
  let pos = 0;
  for (const run of runs) {
    const rs = pos;
    const re = pos + run.t.length;
    pos = re;
    if (re <= start || rs >= end) continue;
    const a = Math.max(start, rs) - rs;
    const b = Math.min(end, re) - rs;
    if (b > a) out.push({ ...run, t: run.t.slice(a, b) });
  }
  return out;
}

/** Return text items per body offset map for selection formatting. */
export function bodyItemsLayout(entry: BrowserResumeEntry) {
  const texts = entry.items.filter((i): i is TextWithRuns => i.kind === "text" && !i.hidden);
  const parts: { item: TextWithRuns; start: number; end: number }[] = [];
  let cursor = 0;
  for (const item of texts) {
    const line = (item.style === "bullet" ? "• " : "") + item.text;
    parts.push({ item, start: cursor, end: cursor + line.length });
    cursor += line.length + 1;
  }
  return { fullText: bodyText(entry), parts };
}

export function toggleMarkOnEntry(
  doc: BrowserResumeDocument,
  secKey: string,
  entryId: string,
  start: number,
  end: number,
  mark: "b" | "i" | "u",
): BrowserResumeDocument {
  return mapEntry(doc, secKey, entryId, (entry) => {
    const { parts } = bodyItemsLayout(entry);
    const hits = parts.filter((p) => p.end > start && p.start < end);
    const ids = new Set(hits.map((h) => h.item.id));
    if (!ids.size) return entry;
    return {
      ...entry,
      items: entry.items.map((item) => {
        if (item.kind !== "text" || !ids.has(item.id)) return item;
        const part = hits.find((h) => h.item.id === item.id);
        if (!part) return item;
        const prefix = item.style === "bullet" ? 2 : 0;
        const localStart = Math.max(0, start - part.start - prefix);
        const localEnd = Math.min(item.text.length, end - part.start - prefix);
        if (localEnd <= localStart) return item;
        const next = applyMarkToRuns(runsOf(item), localStart, localEnd, mark);
        return { ...item, runs: next } as BrowserResumeItem;
      }),
    };
  });
}
