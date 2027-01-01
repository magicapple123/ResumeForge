// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Browser resume workbench: shared types, style defaults and blank document factory. */
import type { BrowserResumeDocument } from "../../../domain/resumeDocument";
import { layoutEntry, layoutSection } from "../../../domain/resumeDocumentBuilder";
import type { TemplateKey } from "../../ui/resumeLabels";
export type { TemplateKey } from "../../ui/resumeLabels";

export interface ResumeStyle {
  font: string;
  size: number;
  heading: number;
  nameSize: number;
  line: number;
  gap: number;
  entry: number;
  top: number;
  bottom: number;
  left: number;
  right: number;
  accent: string;
  body: string;
  align: string;
}

export const DEFAULT_STYLE: ResumeStyle = {
  font: V3.s_1add95d5,
  size: 15,
  heading: 18,
  nameSize: 32,
  line: 1.7,
  gap: 20,
  entry: 8,
  top: 17,
  bottom: 17,
  left: 18,
  right: 18,
  accent: "",
  body: V3.s_color_body,
  align: V3.s_8d62c013,
};

export const FONT_OPTIONS = [V3.s_1add95d5, V3.s_927122dc, V3.s_348fef8d, V3.s_83feb082];
export const ALIGN_OPTIONS = [V3.s_8d62c013, V3.s_413f8db6, V3.s_50093247];
export const SWATCHES = ["#222222", "#414956", "#193f67", "#007864", "#833349"];
export const TEMPLATE_COLOR = ["#193f67", "#2874aa", "#38485c", "#8d5243", "#222222", "#24374e"];
export const TEMPLATE_ORDER: TemplateKey[] = [
  "classic",
  "modern",
  "compact",
  "elegant",
  "minimal",
  "scholar",
];
export const SECTION_PRESETS = [
  V3.s_43255c4b,
  V3.s_3deab76c,
  V3.s_b5c7c336,
  V3.s_d4e6f770,
  V3.s_fdf4c211,
  V3.s_5abab84c,
  V3.s_ee364a57,
  V3.s_3908795c,
  V3.s_2f86e597,
  V3.s_b62194b1,
  V3.s_b468187f,
  V3.s_5849bf26,
];

export const STYLE_RANGES: {
  key: keyof ResumeStyle;
  label: string;
  min: number;
  max: number;
  step: number;
}[] = [
  { key: "size", label: V3.s_76cbea4d, min: 12, max: 19, step: 0.5 },
  { key: "line", label: V3.s_514b541a, min: 1.2, max: 2, step: 0.05 },
  { key: "gap", label: V3.s_0e9222d7, min: 4, max: 36, step: 1 },
  { key: "entry", label: V3.s_a47953a2, min: 0, max: 20, step: 1 },
  { key: "nameSize", label: V3.s_84e09ac1, min: 24, max: 42, step: 1 },
  { key: "heading", label: V3.s_6a8acd3a, min: 15, max: 24, step: 1 },
];

export const MARGIN_FIELDS: { key: "top" | "bottom" | "left" | "right"; label: string }[] = [
  { key: "top", label: V3.s_c2b2faa5 },
  { key: "bottom", label: V3.s_0d9189e5 },
  { key: "left", label: V3.s_c22a3ffa },
  { key: "right", label: V3.s_a78c05fb },
];

export interface Work {
  title: string;
  job: string;
  company: string;
  note: string;
  template: TemplateKey;
  style: ResumeStyle;
  photo: string;
  doc: BrowserResumeDocument;
}

/** Minimal header item factory used when a header field is missing. */
export function headerField(key: string, label: string, value: string, placement: string) {
  return {
    kind: "field" as const,
    id: uid("hd"),
    key,
    label,
    value,
    placement: placement as "name" | "name_meta" | "subtitle" | "contact" | "photo" | "hidden",
    format: "text" as const,
    show_label: false,
    label_mode: "auto" as const,
    hidden_from: null,
  };
}

let seq = 0;
export function uid(prefix: string): string {
  seq += 1;
  return `${prefix}_${Date.now().toString(36)}_${seq.toString(36)}`;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function sanitizeStyle(raw: unknown): ResumeStyle {
  const style = { ...DEFAULT_STYLE };
  if (!raw || typeof raw !== "object") return style;
  const r = raw as Record<string, unknown>;
  for (const key of Object.keys(style) as (keyof ResumeStyle)[]) {
    const value = r[key];
    if (key === "font" || key === "align" || key === "accent" || key === "body") {
      if (typeof value === "string") (style as unknown as Record<string, unknown>)[key] = value;
    } else if (typeof value === "number" && Number.isFinite(value)) {
      (style as unknown as Record<string, unknown>)[key] = value;
    }
  }
  return style;
}

export function emptyWork(
  title = V3.s_044e9c23,
  fromProfile = false,
  language: "zh-CN" | "en-US" = "zh-CN",
): Work {
  void fromProfile;
  const blanks: { key: string; title: string }[] = [
    { key: "summary", title: V3.s_43255c4b },
    { key: "educations", title: V3.s_3deab76c },
    { key: "experiences", title: V3.s_b5c7c336 },
    { key: "projects", title: V3.s_d4e6f770 },
    { key: "skills", title: V3.s_fdf4c211 },
  ];
  const doc: BrowserResumeDocument = {
    version: 2,
    language,
    header: { items: [], contact_breaks: [] },
    sections: blanks.map((b) => ({
      key: b.key,
      title: b.title,
      kind: b.key === "summary" ? ("text" as const) : ("entries" as const),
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
    })),
  };
  return {
    title,
    job: "",
    company: "",
    note: "",
    template: "classic",
    style: { ...DEFAULT_STYLE },
    photo: "",
    doc,
  };
}

export { clone };
