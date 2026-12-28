// SPDX-License-Identifier: Apache-2.0
/** Resume v2 document builders: header, header/section/entry/item factories and profile mapping. */
import { PROFILE_SECTION_BY_KEY } from "../core/contract";
import { fieldLabel, type ProfileEntryView } from "./profileEntries";
import type {
  BrowserResumeEntry,
  BrowserResumeItem,
  BrowserResumeSection,
  ResumeFieldItem,
  ResumeHeaderItem,
  ResumeTextItem,
} from "./resumeDocument";

type JsonRecord = Record<string, unknown>;

const TITLE_KEYS = new Set([
  "school",
  "company",
  "name",
  "organization",
  "title",
  "language",
  "credential_type",
  "institution",
]);
export const HIDDEN_KEYS = new Set(["reference_file_name", "reference_content", "photo"]);
export const CONTACT_KEYS = new Set([
  "phone",
  "email",
  "wechat",
  "qq",
  "id_number",
  "photo",
  "address",
  "homepage",
  "github",
  "portfolio_url",
]);

export function layoutSection(): JsonRecord {
  return {
    columns: 1,
    align: "equal",
    gap: null,
    justify: "start",
    column_widths: null,
    column_gaps: null,
    lead: null,
    trail: null,
    hide_title: false,
    keep_together: false,
    start_on_new_page: false,
    title_override: "",
  };
}

export function layoutEntry(head: "split" | "stacked" | "meta_first" = "split"): JsonRecord {
  return {
    head,
    columns: null,
    align: null,
    justify: null,
    gap: null,
    column_widths: null,
    column_gaps: null,
    lead: null,
    trail: null,
    start_on_new_page: false,
    keep_together: false,
  };
}

export function nextId(prefix: string, counter: { value: number }): string {
  counter.value += 1;
  return `${prefix}${String(counter.value).padStart(6, "0")}`;
}

export function fieldItem(
  counter: { value: number },
  key: string,
  label: string,
  value: string,
  placement: ResumeFieldItem["placement"],
  options: {
    format?: ResumeFieldItem["format"];
    wrap?: "none" | "paren";
    showLabel?: boolean;
  } = {},
): ResumeFieldItem {
  return {
    kind: "field",
    id: nextId("ob_", counter),
    key,
    label,
    value,
    placement,
    format: options.format ?? "text",
    wrap: options.wrap ?? "none",
    body_style: "bullet",
    show_label: options.showLabel ?? false,
    solo: false,
    source: null,
  };
}

export function textItem(
  counter: { value: number },
  text: string,
  style: "bullet" | "paragraph" = "bullet",
): ResumeTextItem {
  return { kind: "text", id: nextId("tx_", counter), style, text, hidden: false };
}

export function linesOf(value: string): string[] {
  return value
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*[-*•]\s*/, "").trim())
    .filter(Boolean);
}

export function buildHeader(
  values: Record<string, string>,
  counter: { value: number },
): { items: ResumeHeaderItem[]; contact_breaks: string[] } {
  const items: ResumeHeaderItem[] = [];
  const placements: [string, ResumeHeaderItem["placement"]][] = [
    ["basic_info.name", "name"],
    ["basic_info.job_intention", "subtitle"],
    ["basic_info.phone", "contact"],
    ["basic_info.email", "contact"],
    ["basic_info.city", "contact"],
    ["basic_info.homepage", "contact"],
    ["basic_info.github", "contact"],
    ["basic_info.photo", "photo"],
  ];
  for (const [fieldId, placement] of placements) {
    const value = (values[fieldId] ?? "").trim();
    if (!value) continue;
    items.push({
      kind: "field",
      id: nextId("hd_", counter),
      key: fieldId.split(".")[1],
      label: fieldLabel("basic_info", fieldId),
      value,
      placement,
      format: "text",
      show_label: false,
      label_mode: "auto",
      hidden_from: null,
    });
  }
  return { items, contact_breaks: [] };
}

export function addEntrySection(
  sectionKey: string,
  title: string,
  entries: ProfileEntryView[],
  counter: { value: number },
): BrowserResumeSection | null {
  if (!entries.length) return null;
  if (sectionKey === "skills") {
    const skillEntries: BrowserResumeEntry[] = [];
    for (const entry of entries) {
      const items: BrowserResumeItem[] = [];
      for (const [fieldId, raw] of Object.entries(entry.values)) {
        const value = raw.trim();
        if (!value) continue;
        const key = fieldId.split(".")[1] ?? fieldId;
        if (key === "name")
          items.push(
            fieldItem(counter, key, fieldLabel(sectionKey, fieldId), value, "body", {
              showLabel: false,
            }),
          );
        else if (key === "level")
          items.push(
            fieldItem(counter, key, fieldLabel(sectionKey, fieldId), value, "trail", {
              wrap: "paren",
            }),
          );
        else items.push(fieldItem(counter, key, fieldLabel(sectionKey, fieldId), value, "trail"));
      }
      if (items.length)
        skillEntries.push({
          id: nextId("en_", counter),
          hidden: false,
          lock_content: false,
          lock_layout: false,
          layout: layoutEntry(),
          items,
        });
    }
    return skillEntries.length
      ? { key: sectionKey, title, kind: "inline", layout: layoutSection(), entries: skillEntries }
      : null;
  }
  const resumeEntries: BrowserResumeEntry[] = [];
  const catalogFields = PROFILE_SECTION_BY_KEY.get(sectionKey)?.fields ?? [];
  for (const entry of entries) {
    const items: BrowserResumeItem[] = [];
    const nonEmpty = Object.entries(entry.values)
      .map(([fieldId, value]) => ({
        fieldId,
        key: fieldId.split(".")[1] ?? fieldId,
        value: value.trim(),
      }))
      .filter((item) => item.value && !HIDDEN_KEYS.has(item.key));
    const dateStart = nonEmpty.find((item) => item.key === "start_date")?.value ?? "";
    const dateEnd = nonEmpty.find((item) => item.key === "end_date")?.value ?? "";
    const dateKeys = new Set(["start_date", "end_date"]);
    let titleSlots = 0;
    let dateDone = false;
    for (const item of nonEmpty) {
      const meta = catalogFields.find((field) => field.fieldId === item.fieldId);
      const label = meta?.label ?? fieldLabel(sectionKey, item.fieldId);
      const fieldType = meta?.fieldType ?? "single_line";
      if (dateKeys.has(item.key)) {
        if (!dateDone) {
          dateDone = true;
          if (dateStart || dateEnd) {
            const value = dateStart && dateEnd ? `${dateStart} - ${dateEnd}` : dateStart || dateEnd;
            items.push(
              fieldItem(counter, "period", label, value, "meta", {
                format: dateStart && dateEnd ? "date_range" : "date",
              }),
            );
          }
        }
        continue;
      }
      if (fieldType === "multi_line") {
        for (const line of linesOf(item.value)) items.push(textItem(counter, line, "bullet"));
        continue;
      }
      if (fieldType === "date_text") {
        items.push(fieldItem(counter, item.key, label, item.value, "meta", { format: "date" }));
        continue;
      }
      if (titleSlots < 2 && TITLE_KEYS.has(item.key)) {
        items.push(fieldItem(counter, item.key, label, item.value, "title"));
        titleSlots += 1;
      } else if (titleSlots === 0) {
        items.push(fieldItem(counter, item.key, label, item.value, "title"));
        titleSlots += 1;
      } else {
        items.push(fieldItem(counter, item.key, label, item.value, "trail"));
      }
    }
    if (items.length)
      resumeEntries.push({
        id: nextId("en_", counter),
        hidden: false,
        lock_content: false,
        lock_layout: false,
        layout: layoutEntry(),
        items,
      });
  }
  return resumeEntries.length
    ? { key: sectionKey, title, kind: "entries", layout: layoutSection(), entries: resumeEntries }
    : null;
}
