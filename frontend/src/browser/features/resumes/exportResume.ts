// SPDX-License-Identifier: Apache-2.0
/** Pure resume export renderers: self-contained HTML, structured Markdown and JSON. */
import type { BrowserResumeDocument } from "../../domain/resumeDocument";
import { templateClassName } from "./resumeTemplates";
import {
  buildResumeView,
  hasHeaderContent,
  type ResumeView,
  type ResumeViewItem,
  type ResumeViewRole,
} from "./resumeViewModel";
import RESUME_TEMPLATE_BASE_CSS from "./resumeTemplate.css?raw";
import RESUME_TEMPLATE_THEMES_CSS from "./resumeTemplateThemes.css?raw";

export type ResumeExportExtension = "html" | "md" | "json";

export interface ResumeHtmlOptions {
  template: string;
  title?: string;
  /** Override the bundled stylesheets; defaults to resumeTemplate.css + resumeTemplateThemes.css. */
  templateCss?: string;
}

const HEAD_ROLES = new Set<ResumeViewRole>(["title", "meta", "lead", "trail"]);

const EXPORT_SHELL_CSS = [
  "html { background: #eef2f7; }",
  "body { margin: 0; padding: 24px 12px; background: #eef2f7; -webkit-print-color-adjust: exact; print-color-adjust: exact; }",
  ".rf-resume-paper { box-shadow: 0 10px 30px rgba(15, 23, 42, 0.14); }",
  "@media print { html, body { background: #fff !important; padding: 0 !important; } .rf-resume-paper { box-shadow: none !important; } }",
].join("\n");

/** Escape text for HTML element content and quoted attributes. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function itemInner(item: ResumeViewItem): string {
  const label =
    item.showLabel && item.label
      ? `<span class="rf-item-label">${escapeHtml(item.label)}</span> `
      : "";
  const text = item.wrapParen ? `(${escapeHtml(item.value)})` : escapeHtml(item.value);
  return `${label}<span class="rf-item-value">${text}</span>`;
}

function renderInlineEntry(items: ResumeViewItem[]): string {
  return `<div class="rf-inline-entry">${items
    .map((item) => `<span class="rf-item rf-item--${item.role}">${itemInner(item)}</span>`)
    .join("")}</div>`;
}

function renderEntry(items: ResumeViewItem[]): string {
  const head = items.filter((item) => HEAD_ROLES.has(item.role));
  const body = items.filter((item) => !HEAD_ROLES.has(item.role));
  const parts: string[] = [];
  if (head.length) {
    parts.push(
      `<div class="rf-entry-head">${head
        .map((item) => `<span class="rf-item rf-item--${item.role}">${itemInner(item)}</span>`)
        .join("")}</div>`,
    );
  }
  for (const item of body) {
    if (item.role === "bullet") parts.push(`<div class="rf-bullet">${itemInner(item)}</div>`);
    else parts.push(`<p class="rf-paragraph">${itemInner(item)}</p>`);
  }
  return `<div class="rf-entry">${parts.join("")}</div>`;
}

function renderBodyHtml(view: ResumeView): string {
  const header: string[] = [];
  if (hasHeaderContent(view.header)) {
    const main: string[] = [];
    if (view.header.name)
      main.push(`<h1 class="rf-resume-name">${escapeHtml(view.header.name)}</h1>`);
    if (view.header.subtitle)
      main.push(`<p class="rf-resume-subtitle">${escapeHtml(view.header.subtitle)}</p>`);
    if (view.header.meta.length) {
      main.push(
        `<div class="rf-header-meta">${view.header.meta.map(escapeHtml).join(" · ")}</div>`,
      );
    }
    if (view.header.contacts.length) {
      main.push(
        `<div class="rf-resume-contacts">${view.header.contacts
          .map(
            (contact) =>
              `<span class="rf-contact">${
                contact.showLabel && contact.label
                  ? `<span class="rf-item-label">${escapeHtml(contact.label)}</span> `
                  : ""
              }<span class="rf-item-value">${escapeHtml(contact.value)}</span></span>`,
          )
          .join("")}</div>`,
      );
    }
    const photo = view.header.photo
      ? `<img class="rf-resume-photo" src="${escapeHtml(view.header.photo)}" alt="${escapeHtml(
          view.header.name || view.header.subtitle,
        )}" />`
      : "";
    header.push(
      `<header class="rf-resume-header"><div class="rf-header-main">${main.join("")}</div>${photo}</header>`,
    );
  }
  const sections = view.sections.map((section) => {
    const title =
      section.hideTitle || !section.title
        ? ""
        : `<h2 class="rf-resume-section-title">${escapeHtml(section.title)}</h2>`;
    const body = section.inline
      ? `<div class="rf-inline-grid">${section.entries.map((entry) => renderInlineEntry(entry.items)).join("")}</div>`
      : `<div class="rf-entry-list">${section.entries.map((entry) => renderEntry(entry.items)).join("")}</div>`;
    return `<section class="rf-resume-section rf-section--${
      section.inline ? "inline" : "entries"
    }">${title}${body}</section>`;
  });
  return `${header.join("")}${sections.join("")}`;
}

/** Render a complete self-contained HTML document with the template CSS inlined. */
export function renderResumeHtml(doc: BrowserResumeDocument, options: ResumeHtmlOptions): string {
  const view = buildResumeView(doc);
  const template = options.template || "classic";
  const tplClass = templateClassName(template);
  const documentTitle = (options.title ?? "").trim() || view.header.name || "Resume";
  const templateCss =
    options.templateCss ??
    [RESUME_TEMPLATE_BASE_CSS, RESUME_TEMPLATE_THEMES_CSS].filter(Boolean).join("\n");
  return [
    "<!doctype html>",
    `<html lang="${view.language}">`,
    "<head>",
    '<meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1" />',
    `<title>${escapeHtml(documentTitle)}</title>`,
    "<style>",
    EXPORT_SHELL_CSS,
    templateCss,
    "</style>",
    "</head>",
    `<body><article class="rf-resume-paper ${tplClass}" data-template="${escapeHtml(template)}">${renderBodyHtml(
      view,
    )}</article></body>`,
    "</html>",
    "",
  ].join("\n");
}

function oneLine(value: string): string {
  return value.replace(/\s*\r?\n\s*/g, " ").trim();
}

function mdValue(item: ResumeViewItem): string {
  return item.wrapParen ? `(${item.value})` : item.value;
}

/** Structured Markdown: name/title headings, section headings, entry headings and bullets. */
export function renderResumeMarkdown(doc: BrowserResumeDocument): string {
  const view = buildResumeView(doc);
  const blocks: string[] = [];
  if (hasHeaderContent(view.header)) {
    const header: string[] = [];
    if (view.header.name) header.push(`# ${oneLine(view.header.name)}`);
    if (view.header.subtitle) header.push(oneLine(view.header.subtitle));
    if (view.header.meta.length) header.push(view.header.meta.map(oneLine).join(" · "));
    if (view.header.contacts.length) {
      header.push(
        view.header.contacts
          .map((contact) =>
            contact.showLabel && contact.label
              ? `${contact.label}: ${contact.value}`
              : contact.value,
          )
          .map(oneLine)
          .join(" · "),
      );
    }
    if (header.length) blocks.push(header.join("\n\n"));
  }
  view.sections.forEach((section) => {
    const lines: string[] = [];
    if (!section.hideTitle && section.title) lines.push(`## ${oneLine(section.title)}`);
    section.entries.forEach((entry) => {
      if (section.inline) {
        const text = entry.items
          .map((item) =>
            item.showLabel && item.label ? `${item.label}: ${mdValue(item)}` : mdValue(item),
          )
          .map(oneLine)
          .join(" · ");
        if (text) {
          lines.push("");
          lines.push(`- ${text}`);
        }
        return;
      }
      const head = entry.items.filter((item) => HEAD_ROLES.has(item.role));
      const body = entry.items.filter((item) => !HEAD_ROLES.has(item.role));
      if (head.length) {
        const text = head
          .map((item) =>
            item.showLabel && item.label ? `${item.label}: ${mdValue(item)}` : mdValue(item),
          )
          .map(oneLine)
          .join(" · ");
        if (text) {
          lines.push("");
          lines.push(`### ${text}`);
        }
      }
      body.forEach((item) => {
        const text =
          item.showLabel && item.label ? `${item.label}: ${mdValue(item)}` : mdValue(item);
        if (item.role === "bullet") {
          lines.push(`- ${oneLine(text)}`);
        } else {
          lines.push("");
          lines.push(text.trim());
          lines.push("");
        }
      });
    });
    blocks.push(
      lines
        .join("\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim(),
    );
  });
  const markdown = blocks.filter(Boolean).join("\n\n").trim();
  return markdown ? `${markdown}\n` : "";
}

/** Pretty JSON for the current v2 document. */
export function renderResumeJson(doc: BrowserResumeDocument): string {
  return `${JSON.stringify(doc, null, 2)}\n`;
}

/** Pretty JSON for legacy/unknown content; unparseable text is returned as-is. */
export function serializeRawResumeJson(raw: unknown): string {
  let value: unknown = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return `${raw}\n`;
    }
  }
  try {
    return `${JSON.stringify(value, null, 2)}\n`;
  } catch {
    return `${String(raw)}\n`;
  }
}

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/** Strip path separators, control characters and reserved names from a file-name part. */
export function sanitizeFileBase(value: string): string {
  const cleaned = Array.from(value.normalize("NFC"))
    .filter((char) => {
      const code = char.codePointAt(0) ?? 0;
      return code >= 32 && code !== 127 && !(code >= 128 && code <= 159);
    })
    .join("")
    .replace(/[<>:"/\\|?*]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\.{2,}/g, ".")
    .replace(/^[.\s]+/, "")
    .replace(/[.\s]+$/, "")
    .slice(0, 64)
    .replace(/[.\s]+$/, "");
  if (!cleaned) return "resume";
  if (WINDOWS_RESERVED.test(cleaned)) return `_${cleaned}`;
  return cleaned;
}

/** Safe download name for an export: `<title>-<template>.<ext>`. */
export function resumeExportFileName(
  title: string,
  template: string,
  extension: ResumeExportExtension,
): string {
  const base = sanitizeFileBase(title);
  const tpl = sanitizeFileBase(template || "classic");
  return `${base}-${tpl}.${extension}`;
}
