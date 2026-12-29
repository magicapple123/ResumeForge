// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** External resume import: TXT/Markdown text, prototype JSON copy and production resume-copy JSON. */
import {
  parseResumeDocument,
  type BrowserResumeDocument,
  type BrowserResumeSection,
  type ResumeHeaderItem,
} from "../../../domain/resumeDocument";
import { layoutEntry, layoutSection } from "../../../domain/resumeDocumentBuilder";

export class ImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImportError";
  }
}

export interface ImportedResume {
  title: string;
  template: string;
  job: string;
  company: string;
  note: string;
  document: BrowserResumeDocument;
  style: Record<string, unknown>;
  photo: string;
}

const TEMPLATE_NAMES: Record<string, string> = {
  [V3.s_c0ca4b88]: "classic",
  [V3.s_78884eaf]: "modern",
  [V3.s_d0e259b0]: "compact",
  [V3.s_63f46c4b]: "elegant",
  [V3.s_4d9492c5]: "minimal",
  [V3.s_38dd307f]: "scholar",
  classic: "classic",
  modern: "modern",
  compact: "compact",
  elegant: "elegant",
  minimal: "minimal",
  scholar: "scholar",
};

const STYLE_NUMBERS: [string, number, number][] = [
  ["size", 12, 19],
  ["heading", 15, 24],
  ["nameSize", 24, 42],
  ["line", 1.2, 2],
  ["gap", 4, 36],
  ["entry", 0, 20],
  ["top", 8, 32],
  ["bottom", 8, 32],
  ["left", 8, 32],
  ["right", 8, 32],
];

const CONTACT_KEYS = ["phone", "email", "homepage", "github", "portfolio_url", "city"];

function textOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function templateFromImport(value: unknown): string | null {
  return typeof value === "string" && TEMPLATE_NAMES[value] ? TEMPLATE_NAMES[value] : null;
}

export function sanitizeImportStyle(raw: unknown): Record<string, unknown> {
  const style: Record<string, unknown> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return style;
  const record = raw as Record<string, unknown>;
  for (const [key, min, max] of STYLE_NUMBERS) {
    const value = record[key];
    if (typeof value === "number" && Number.isFinite(value)) {
      style[key] = Math.max(min, Math.min(max, value));
    }
  }
  for (const key of ["accent", "body"]) {
    const value = record[key];
    if (typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value)) style[key] = value;
  }
  for (const key of ["font", "align"]) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) style[key] = value.trim().slice(0, 40);
  }
  return style;
}

export function sanitizeImportPhoto(raw: unknown): string {
  return typeof raw === "string" && /^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(raw)
    ? raw
    : "";
}

/** JSON config stored in resume_record.format_config so the workbench can read style and photo. */
export function buildFormatConfig(result: ImportedResume): string {
  const config: Record<string, unknown> = { schema: "browser-v3", style: result.style };
  if (result.company) config.company = result.company;
  if (result.photo) config.photo = result.photo;
  return JSON.stringify(config);
}

function headerItem(
  key: string,
  label: string,
  value: string,
  placement: ResumeHeaderItem["placement"],
): ResumeHeaderItem {
  return {
    kind: "field",
    id: `hd_import_${key}`,
    key,
    label,
    value,
    placement,
    format: "text",
    show_label: false,
    label_mode: "auto",
    hidden_from: null,
  };
}

function buildHeader(name: string, job: string, contact: string): BrowserResumeDocument["header"] {
  const items: ResumeHeaderItem[] = [];
  if (name.trim()) items.push(headerItem("name", V3.s_be4c2616, name.trim(), "name"));
  if (job.trim()) items.push(headerItem("job", V3.s_a0176315, job.trim(), "subtitle"));
  const contacts = contact
    .split(/\s*(?:\u00b7|\||\uff5c|\uFF0F|\r?\n)\s*/)
    .map((value) => value.trim())
    .filter(Boolean);
  contacts.forEach((value, index) => {
    const key = CONTACT_KEYS[index] ?? `contact_${index + 1}`;
    items.push(headerItem(key, key, value, "contact"));
  });
  return { items, contact_breaks: [] };
}

interface PrototypePart {
  title: string;
  heading: string;
  date: string;
  body: string;
  hidden: boolean;
  breakBefore: boolean;
}

function buildSectionFromPart(part: PrototypePart, index: number): BrowserResumeSection {
  const heading = part.heading.trim();
  const date = part.date.trim();
  const entryLayout: Record<string, unknown> = { ...layoutEntry("stacked") };
  if (heading) entryLayout.heading = heading;
  if (date) entryLayout.date = date;
  if (part.breakBefore) entryLayout.breakBefore = true;
  const sectionLayout: Record<string, unknown> = { ...layoutSection() };
  if (heading) sectionLayout.heading = heading;
  if (date) sectionLayout.date = date;
  return {
    key: `import_${index + 1}`,
    title: part.title.trim() || V3.t_9eaefb5b(index + 1),
    kind: "text",
    layout: sectionLayout,
    entries: [
      {
        id: `en_import_${index + 1}`,
        hidden: part.hidden,
        lock_content: false,
        lock_layout: false,
        layout: entryLayout,
        items: [
          {
            kind: "text",
            id: `tx_import_${index + 1}`,
            style: "paragraph",
            text: part.body,
            hidden: false,
          },
        ],
      },
    ],
  };
}

function parsePrototypeCopy(record: Record<string, unknown>): ImportedResume {
  const rawParts = record.parts;
  if (!Array.isArray(rawParts) || rawParts.length === 0 || rawParts.length > 80) {
    throw new ImportError(V3.s_08b08284);
  }
  const template = templateFromImport(record.template);
  if (!template) {
    throw new ImportError(V3.s_24a83bd8);
  }
  const parts: PrototypePart[] = rawParts.map((raw, index) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new ImportError(V3.t_5d2b90f5(index + 1));
    }
    const part = raw as Record<string, unknown>;
    return {
      title: textOf(part.title),
      heading: textOf(part.heading),
      date: textOf(part.date),
      body: textOf(part.body),
      hidden: Boolean(part.hidden),
      breakBefore: Boolean(part.breakBefore),
    };
  });
  const name = textOf(record.name);
  const job = textOf(record.job);
  const contact = textOf(record.contact);
  const document: BrowserResumeDocument = {
    version: 2,
    language: "zh-CN",
    header: buildHeader(name, job, contact),
    sections: parts.map((part, index) => buildSectionFromPart(part, index)),
  };
  const baseTitle = textOf(record.title).trim() || V3.s_3c993446;
  return {
    title: V3.t_7d36cad2(baseTitle),
    template,
    job,
    company: textOf(record.company),
    note: textOf(record.note),
    document,
    style: sanitizeImportStyle(record.style),
    photo: sanitizeImportPhoto(record.photo),
  };
}

function parseProductionCopy(record: Record<string, unknown>): ImportedResume {
  const document = parseResumeDocument(record.document);
  if (!document) throw new ImportError(V3.s_bb01904d);
  let template = "classic";
  if (record.template !== undefined && record.template !== null && record.template !== "") {
    const mapped = templateFromImport(record.template);
    if (!mapped) throw new ImportError(V3.s_dfbd1126);
    template = mapped;
  }
  const job = textOf(record.job);
  const company = textOf(record.company);
  const style = sanitizeImportStyle(record.style);
  const photo = sanitizeImportPhoto(record.photo);
  const document_: BrowserResumeDocument = {
    ...document,
    language: document.language === "en-US" ? "en-US" : "zh-CN",
  };
  return {
    title: textOf(record.title).trim() || V3.s_84eb0f2b,
    template,
    job,
    company,
    note: textOf(record.note),
    document: document_,
    style,
    photo,
  };
}

export function buildPasteImport(title: string, text: string): ImportedResume {
  const cleanTitle = title.trim() || V3.s_3c993446;
  const body = text.trim();
  const document: BrowserResumeDocument = {
    version: 2,
    language: "zh-CN",
    header: { items: [], contact_breaks: [] },
    sections: [
      buildSectionFromPart(
        { title: V3.s_01c20a17, heading: "", date: "", body, hidden: false, breakBefore: false },
        0,
      ),
    ],
  };
  return {
    title: cleanTitle,
    template: "classic",
    job: "",
    company: "",
    note: "",
    document,
    style: {},
    photo: "",
  };
}

export function buildTextFileImport(fileName: string, text: string): ImportedResume {
  const base = fileName
    .replace(/^.*[\\/]/, "")
    .replace(/\.[^./\\]+$/, "")
    .trim()
    .slice(0, 200);
  const result = buildPasteImport(base || V3.s_3c993446, text);
  return { ...result, title: base || V3.s_3c993446 };
}

export function parseImportFile(fileName: string, text: string): ImportedResume {
  if (!fileName.toLowerCase().endsWith(".json")) return buildTextFileImport(fileName, text);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ImportError(V3.s_6559ca65);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new ImportError(V3.s_e37c3878);
  }
  const record = parsed as Record<string, unknown>;
  if (record.format === "resume-copy") return parseProductionCopy(record);
  return parsePrototypeCopy(record);
}
