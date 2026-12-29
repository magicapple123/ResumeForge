// SPDX-License-Identifier: Apache-2.0
/** Build and edit desktop-compatible v2 resume documents from profile entries / AI output. */
import { PROFILE_SECTIONS, PROFILE_SECTION_BY_KEY } from "../core/contract";
import type { ResumeGenerationResult } from "../core/ai/types";
import { entriesBySection, fieldLabel, type ProfileEntryRow } from "./profileEntries";
import {
  CONTACT_KEYS,
  HIDDEN_KEYS,
  addEntrySection,
  buildHeader,
  fieldItem,
  layoutEntry,
  layoutSection,
  nextId,
  textItem,
} from "./resumeDocumentBuilder";

type JsonRecord = Record<string, unknown>;

export interface ResumeHeaderItem {
  kind: "field";
  id: string;
  key: string;
  label: string;
  value: string;
  placement: "name" | "name_meta" | "subtitle" | "contact" | "photo" | "hidden";
  format: "text";
  show_label: boolean;
  label_mode: "auto";
  hidden_from: null;
}

export interface ResumeFieldItem {
  kind: "field";
  id: string;
  key: string;
  label: string;
  value: string;
  placement: "title" | "meta" | "lead" | "trail" | "body" | "hidden";
  format: "text" | "date" | "date_range" | "list" | "enum" | "url" | "authors" | "number";
  wrap: "none" | "paren";
  body_style: "bullet" | "paragraph";
  show_label: boolean;
  solo: boolean;
  source: null;
}

export interface ResumeTextItem {
  kind: "text";
  id: string;
  style: "bullet" | "paragraph";
  text: string;
  hidden: boolean;
}

export interface ResumeListItem {
  kind: "list";
  id: string;
  key: string;
  label: string;
  values: string[];
  join: "comma" | "semicolon" | "dot" | "inline";
  body_style: "bullet" | "paragraph";
  placement: "title" | "meta" | "lead" | "trail" | "body" | "hidden";
  show_label: boolean;
  solo: boolean;
  hidden_from: null;
}

export type BrowserResumeItem = ResumeFieldItem | ResumeTextItem | ResumeListItem;

export interface BrowserResumeEntry {
  id: string;
  hidden: boolean;
  lock_content: boolean;
  lock_layout: boolean;
  layout: JsonRecord;
  items: BrowserResumeItem[];
}

export interface BrowserResumeSection {
  key: string;
  title: string;
  kind: "entries" | "inline" | "text";
  layout: JsonRecord;
  entries: BrowserResumeEntry[];
}

export interface BrowserResumeDocument {
  version: 2;
  language: "zh-CN" | "en-US";
  header: { items: ResumeHeaderItem[]; contact_breaks: string[] };
  sections: BrowserResumeSection[];
}

export interface ResumeFieldRef {
  sectionIndex: number;
  entryIndex: number;
  itemIndex: number;
  kind: "field" | "text" | "list";
  label: string;
  value: string;
}

export interface BuildResumeOptions {
  entries: ProfileEntryRow[];
  title?: string;
  language?: "zh-CN" | "en-US";
  generated?: ResumeGenerationResult | null;
}

/** Build a normalised v2 document from profile entries (custom sections included). */
export function buildResumeDocumentFromProfile(options: BuildResumeOptions): BrowserResumeDocument {
  const grouped = entriesBySection(options.entries);
  const counter = { value: 0 };
  const basic = grouped.basic_info?.[0]?.values ?? {};
  const header = buildHeader(basic, counter);
  const sections: BrowserResumeSection[] = [];
  const summaryText = (grouped.summary ?? [])
    .map((entry) => (entry.values["summary.content"] ?? "").trim())
    .filter(Boolean)
    .join("\n\n");
  if (summaryText) {
    sections.push({
      key: "summary",
      title: PROFILE_SECTION_BY_KEY.get("summary")?.name ?? "",
      kind: "text",
      layout: layoutSection(),
      entries: [
        {
          id: nextId("en_", counter),
          hidden: false,
          lock_content: false,
          lock_layout: false,
          layout: layoutEntry("stacked"),
          items: [textItem(counter, summaryText, "paragraph")],
        },
      ],
    });
  }
  for (const section of PROFILE_SECTIONS) {
    if (section.key === "basic_info" || section.key === "summary") continue;
    const built = addEntrySection(section.key, section.name, grouped[section.key] ?? [], counter);
    if (built) sections.push(built);
  }
  const builtInKeys = new Set(PROFILE_SECTIONS.map((section) => section.key));
  for (const [key, rows] of Object.entries(grouped)) {
    if (builtInKeys.has(key)) continue;
    const built = addEntrySection(key, key, rows, counter);
    if (built) sections.push(built);
  }
  const doc: BrowserResumeDocument = {
    version: 2,
    language: options.language ?? "zh-CN",
    header,
    sections,
  };
  return options.generated ? applyGeneratedResume(doc, options.generated) : doc;
}

function findSection(doc: BrowserResumeDocument, key: string): BrowserResumeSection | undefined {
  return doc.sections.find((section) => section.key === key);
}

function fieldValue(entry: BrowserResumeEntry, key: string): string {
  const item = entry.items.find(
    (candidate): candidate is ResumeFieldItem =>
      candidate.kind === "field" && candidate.key === key,
  );
  return item?.value ?? "";
}

/** Patch a built v2 document with structured AI resume-generation output. */
export function applyGeneratedResume(
  doc: BrowserResumeDocument,
  generated: ResumeGenerationResult,
): BrowserResumeDocument {
  const next = JSON.parse(JSON.stringify(doc)) as BrowserResumeDocument;
  const counter = { value: 900000 };
  if (generated.summary.trim()) {
    let section = findSection(next, "summary");
    if (!section) {
      section = {
        key: "summary",
        title: PROFILE_SECTION_BY_KEY.get("summary")?.name ?? "",
        kind: "text",
        layout: layoutSection(),
        entries: [],
      };
      next.sections.unshift(section);
    }
    section.entries = [
      {
        id: nextId("en_", counter),
        hidden: false,
        lock_content: false,
        lock_layout: false,
        layout: layoutEntry("stacked"),
        items: [textItem(counter, generated.summary.trim(), "paragraph")],
      },
    ];
  }
  const patchBullets = (
    sectionKey: string,
    labelField: string,
    values: { name: string; bullets: string[] }[],
  ) => {
    if (!values.length) return;
    let section = findSection(next, sectionKey);
    if (!section) {
      section = {
        key: sectionKey,
        title: PROFILE_SECTION_BY_KEY.get(sectionKey)?.name ?? sectionKey,
        kind: "entries",
        layout: layoutSection(),
        entries: [],
      };
      next.sections.push(section);
    }
    for (const value of values) {
      const bullets = value.bullets.map((line) => line.trim()).filter(Boolean);
      if (!bullets.length) continue;
      let entry = section.entries.find(
        (candidate) => fieldValue(candidate, labelField).trim() === value.name.trim(),
      );
      if (!entry) {
        const label = fieldLabel(sectionKey, `${sectionKey}.${labelField}`);
        const roleLabel =
          sectionKey === "experiences" ? fieldLabel(sectionKey, "experiences.title") : "";
        const newItems: BrowserResumeItem[] = [
          fieldItem(counter, labelField, label, value.name.trim(), "title"),
        ];
        const role =
          sectionKey === "experiences"
            ? (generated.experience.find((item) => item.company === value.name)?.role ?? "")
            : "";
        if (role && roleLabel) newItems.push(fieldItem(counter, "title", roleLabel, role, "title"));
        for (const bullet of bullets) newItems.push(textItem(counter, bullet, "bullet"));
        entry = {
          id: nextId("en_", counter),
          hidden: false,
          lock_content: false,
          lock_layout: false,
          layout: layoutEntry(),
          items: newItems,
        };
        section.entries.push(entry);
      } else {
        entry.items = [
          ...entry.items.filter((item) => item.kind !== "text"),
          ...bullets.map((bullet) => textItem(counter, bullet, "bullet")),
        ];
      }
    }
  };
  patchBullets(
    "experiences",
    "company",
    generated.experience.map((item) => ({ name: item.company, bullets: item.bullets })),
  );
  patchBullets(
    "projects",
    "name",
    generated.projects.map((item) => ({ name: item.name, bullets: item.bullets })),
  );
  if (generated.skills.length) {
    let section = findSection(next, "skills");
    if (!section) {
      section = {
        key: "skills",
        title: PROFILE_SECTION_BY_KEY.get("skills")?.name ?? "",
        kind: "inline",
        layout: layoutSection(),
        entries: [],
      };
      next.sections.push(section);
    }
    const existing = new Set(
      section.entries.map((entry) => fieldValue(entry, "name").trim().toLowerCase()),
    );
    for (const name of generated.skills.map((item) => item.trim()).filter(Boolean)) {
      if (existing.has(name.toLowerCase())) continue;
      existing.add(name.toLowerCase());
      section.entries.push({
        id: nextId("en_", counter),
        hidden: false,
        lock_content: false,
        lock_layout: false,
        layout: layoutEntry(),
        items: [fieldItem(counter, "name", fieldLabel("skills", "skills.name"), name, "body")],
      });
    }
  }
  return next;
}

function isContactItem(item: ResumeFieldItem): boolean {
  return (
    CONTACT_KEYS.has(item.key) || item.format === "url" || item.value.startsWith("data:image/")
  );
}

/** Privacy-safe plain text for model prompts (no header identity/contact/photo). */
export function resumeAiText(doc: BrowserResumeDocument): string {
  const blocks: string[] = [];
  for (const section of doc.sections) {
    const entries = section.entries.filter((e) => !e.hidden);
    // A section whose every entry is hidden is hidden as a whole (RF-02/RF-12).
    if (section.entries.length > 0 && entries.length === 0) continue;
    const lines: string[] = [];
    for (const entry of entries) {
      const parts: string[] = [];
      for (const item of entry.items) {
        if (item.kind === "field") {
          if (item.placement === "hidden") continue;
          if (!item.value.trim() || isContactItem(item)) continue;
          parts.push(
            item.show_label && item.label
              ? `${item.label}: ${item.value.trim()}`
              : item.value.trim(),
          );
        } else if (item.kind === "list") {
          if (item.placement === "hidden") continue;
          if (item.values.length) parts.push(item.values.join(", "));
        } else if (!item.hidden && item.text.trim()) {
          parts.push(item.text.trim());
        }
      }
      if (parts.length) lines.push(`- ${parts.join(" | ")}`);
    }
    if (lines.length) blocks.push(`## ${section.title || section.key}\n${lines.join("\n")}`);
  }
  return blocks.join("\n\n");
}

/** Extract text-bearing body items for polish selection / targeted editing. */
export function collectResumeEditableFields(doc: BrowserResumeDocument): ResumeFieldRef[] {
  const result: ResumeFieldRef[] = [];
  doc.sections.forEach((section, sectionIndex) => {
    const anyVisible = section.entries.some((entry) => !entry.hidden);
    if (section.entries.length > 0 && !anyVisible) return;
    section.entries.forEach((entry, entryIndex) => {
      if (entry.hidden) return;
      entry.items.forEach((item, itemIndex) => {
        if (item.kind === "field") {
          if (item.placement === "hidden") return;
          if (!item.value.trim() || isContactItem(item) || HIDDEN_KEYS.has(item.key)) return;
          result.push({
            sectionIndex,
            entryIndex,
            itemIndex,
            kind: "field",
            label: `${section.title} · ${item.label || item.key}`,
            value: item.value,
          });
        } else if (item.kind === "list") {
          if (item.placement === "hidden" || !item.values.length) return;
          result.push({
            sectionIndex,
            entryIndex,
            itemIndex,
            kind: "list",
            label: `${section.title} · ${item.label || item.key}`,
            value: item.values.join("\n"),
          });
        } else if (!item.hidden && item.text.trim()) {
          result.push({
            sectionIndex,
            entryIndex,
            itemIndex,
            kind: "text",
            label: section.title,
            value: item.text,
          });
        }
      });
    });
  });
  return result;
}

/** Replace one editable body item; returns a deep-cloned document. */
export function updateResumeField(
  doc: BrowserResumeDocument,
  ref: Pick<ResumeFieldRef, "sectionIndex" | "entryIndex" | "itemIndex">,
  value: string,
): BrowserResumeDocument {
  const next = JSON.parse(JSON.stringify(doc)) as BrowserResumeDocument;
  const item = next.sections[ref.sectionIndex]?.entries[ref.entryIndex]?.items[ref.itemIndex];
  if (!item) throw new Error("resume.fieldPathOutOfRange");
  if (item.kind === "field") item.value = value;
  else if (item.kind === "text") item.text = value;
  else if (item.kind === "list")
    item.values = value
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  return next;
}

/** Parse stored resume content into a v2 document; returns null for non-v2 data. */
export function parseResumeDocument(raw: unknown): BrowserResumeDocument | null {
  let candidate: unknown = raw;
  if (typeof raw === "string") {
    try {
      candidate = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return null;
  const value = candidate as Partial<BrowserResumeDocument>;
  if (
    value.version !== 2 ||
    !Array.isArray(value.sections) ||
    !value.header ||
    !Array.isArray(value.header.items)
  )
    return null;
  return value as BrowserResumeDocument;
}

/** Safe AI text for any stored content (falls back to empty for unknown legacy shapes). */
export function resumeAiTextFromContent(raw: unknown): string {
  const doc = parseResumeDocument(raw);
  if (doc) return resumeAiText(doc);
  if (raw && typeof raw === "object") {
    // Legacy v1 content: serialize a conservative subset without contact/photo fields.
    const copy = JSON.parse(JSON.stringify(raw)) as Record<string, unknown>;
    for (const key of [
      "photo",
      "phone",
      "email",
      "name",
      "wechat",
      "id_number",
      "personal_website",
      "github",
    ])
      delete copy[key];
    return JSON.stringify(copy);
  }
  return "";
}
