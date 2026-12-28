// SPDX-License-Identifier: Apache-2.0
/** Normalise a stored v2 document into visible header/section items shared by preview and export. */
import type { BrowserResumeDocument, BrowserResumeItem } from "../../domain/resumeDocument";

export type ResumeViewRole = "title" | "meta" | "lead" | "trail" | "body" | "bullet" | "paragraph";

export interface ResumeViewItem {
  id: string;
  role: ResumeViewRole;
  label: string;
  value: string;
  showLabel: boolean;
  wrapParen: boolean;
}

export interface ResumeViewContact {
  id: string;
  label: string;
  value: string;
  showLabel: boolean;
}

export interface ResumeViewHeader {
  name: string;
  subtitle: string;
  meta: string[];
  contacts: ResumeViewContact[];
  photo: string | null;
}

export interface ResumeViewEntry {
  id: string;
  items: ResumeViewItem[];
}

export interface ResumeViewSection {
  key: string;
  title: string;
  hideTitle: boolean;
  inline: boolean;
  entries: ResumeViewEntry[];
}

export interface ResumeView {
  language: "zh-CN" | "en-US";
  header: ResumeViewHeader;
  sections: ResumeViewSection[];
}

const JOIN_SEPARATOR: Record<string, string> = {
  comma: ", ",
  semicolon: "; ",
  dot: " · ",
  inline: " ",
};

const IMAGE_DATA_URL = /^data:image\//i;

function clean(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

function buildHeader(doc: BrowserResumeDocument): ResumeViewHeader {
  const names: string[] = [];
  const subtitles: string[] = [];
  const meta: string[] = [];
  const contacts: ResumeViewContact[] = [];
  let photo: string | null = null;
  const items = Array.isArray(doc.header?.items) ? doc.header.items : [];
  items.forEach((item, index) => {
    if (!item || item.kind !== "field") return;
    const value = clean(item.value);
    if (!value || item.placement === "hidden") return;
    if (item.placement === "photo") {
      if (photo === null && IMAGE_DATA_URL.test(value)) photo = value;
      return;
    }
    if (item.placement === "name") {
      names.push(value);
      return;
    }
    if (item.placement === "subtitle") {
      subtitles.push(value);
      return;
    }
    if (item.placement === "name_meta") {
      meta.push(value);
      return;
    }
    if (item.placement === "contact") {
      const label = clean(item.label);
      contacts.push({
        id: item.id || `contact-${index}`,
        label,
        value,
        showLabel: Boolean(item.show_label) && Boolean(label),
      });
    }
  });
  return { name: names.join(" "), subtitle: subtitles.join(" · "), meta, contacts, photo };
}

function buildItem(
  item: BrowserResumeItem | null | undefined,
  index: number,
  inline: boolean,
): ResumeViewItem | null {
  if (!item || typeof item !== "object") return null;
  if (item.kind === "text") {
    if (item.hidden) return null;
    const value = clean(item.text);
    if (!value) return null;
    return {
      id: item.id || `text-${index}`,
      role: inline ? "paragraph" : item.style === "bullet" ? "bullet" : "paragraph",
      label: "",
      value,
      showLabel: false,
      wrapParen: false,
    };
  }
  if (item.kind === "field") {
    if (item.placement === "hidden") return null;
    const value = clean(item.value);
    if (!value) return null;
    const label = clean(item.label);
    const role: ResumeViewRole =
      item.placement === "body"
        ? inline
          ? "body"
          : item.body_style === "bullet"
            ? "bullet"
            : "paragraph"
        : item.placement;
    return {
      id: item.id || `field-${index}`,
      role,
      label,
      value,
      showLabel: Boolean(item.show_label) && Boolean(label),
      wrapParen: item.wrap === "paren",
    };
  }
  if (item.kind === "list") {
    if (item.placement === "hidden") return null;
    const values = (Array.isArray(item.values) ? item.values : []).map(clean).filter(Boolean);
    if (!values.length) return null;
    const label = clean(item.label);
    const joiner = JOIN_SEPARATOR[item.join] ?? ", ";
    const role: ResumeViewRole =
      item.placement === "body"
        ? inline
          ? "body"
          : item.body_style === "bullet"
            ? "bullet"
            : "paragraph"
        : item.placement;
    return {
      id: item.id || `list-${index}`,
      role,
      label,
      value: values.join(joiner),
      showLabel: Boolean(item.show_label) && Boolean(label),
      wrapParen: false,
    };
  }
  return null;
}

/** Build the visible view model: hidden entries/items and empty sections are omitted. */
export function buildResumeView(doc: BrowserResumeDocument): ResumeView {
  const header = buildHeader(doc);
  const sections: ResumeViewSection[] = [];
  const rawSections = Array.isArray(doc.sections) ? doc.sections : [];
  rawSections.forEach((section, sectionIndex) => {
    if (!section) return;
    const inline = section.kind === "inline";
    const entries: ResumeViewEntry[] = [];
    const rawEntries = Array.isArray(section.entries) ? section.entries : [];
    rawEntries.forEach((entry, entryIndex) => {
      if (!entry || entry.hidden) return;
      const items: ResumeViewItem[] = [];
      const rawItems = Array.isArray(entry.items) ? entry.items : [];
      rawItems.forEach((item, itemIndex) => {
        const built = buildItem(item, itemIndex, inline);
        if (built) items.push(built);
      });
      if (!items.length) return;
      entries.push({ id: entry.id || `entry-${entryIndex}`, items });
    });
    if (!entries.length) return;
    const layout = (section.layout ?? {}) as Record<string, unknown>;
    const override = typeof layout.title_override === "string" ? layout.title_override.trim() : "";
    sections.push({
      key: section.key || `section-${sectionIndex}`,
      title: override || clean(section.title) || clean(section.key),
      hideTitle: layout.hide_title === true,
      inline,
      entries,
    });
  });
  return { language: doc.language === "en-US" ? "en-US" : "zh-CN", header, sections };
}

export function hasHeaderContent(header: ResumeViewHeader): boolean {
  return Boolean(
    header.name || header.subtitle || header.meta.length || header.contacts.length || header.photo,
  );
}
