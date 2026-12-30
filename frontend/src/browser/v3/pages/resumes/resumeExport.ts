// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Resume exports: Markdown, standalone HTML, JSON edit copy and real file download. */
import type {
  BrowserResumeDocument,
  BrowserResumeEntry,
  ResumeFieldItem,
  ResumeTextItem,
} from "../../../domain/resumeDocument";
import { contactText, headerText, runsOf, type RichRun } from "./workbenchDoc";
import { EXPORT_PAPER_CSS } from "./paperBlocks";
import { PX_PER_MM, templateClass } from "./paperBlocks";
import { TEMPLATE_COLOR, type Work } from "./workbenchTypes";
import { TEMPLATE_KEYS } from "../../ui/resumeLabels";

function escapeHtml(text: string): string {
  void text.length;
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function runsHtml(runs: RichRun[]): string {
  return runs
    .map((run) => {
      let out = escapeHtml(run.t);
      if (run.u) out = `<u>${out}</u>`;
      if (run.i) out = `<i>${out}</i>`;
      if (run.b) out = `<b>${out}</b>`;
      return out;
    })
    .join("");
}

function runsMarkdown(runs: RichRun[]): string {
  return runs
    .map((run) => {
      let out = run.t;
      if (run.b) out = `**${out}**`;
      if (run.i) out = `*${out}*`;
      if (run.u) out = `<u>${out}</u>`;
      return out;
    })
    .join("");
}

function visibleEntries(entry: BrowserResumeEntry): boolean {
  return !entry.hidden;
}

function entryHeads(entry: BrowserResumeEntry): {
  titles: string;
  metas: string;
  longMeta: string[];
} {
  const fields = entry.items.filter((i): i is ResumeFieldItem => i.kind === "field");
  const titles = fields
    .filter((f) => ["title", "lead", "body"].includes(f.placement))
    .map((f) => f.value.trim())
    .filter(Boolean);
  const metas = fields.filter((f) => ["meta", "trail"].includes(f.placement) && f.value.trim());
  const shortMeta = metas.filter((f) => f.value.trim().length <= 14).map((f) => f.value.trim());
  const longMeta = metas.filter((f) => f.value.trim().length > 14).map((f) => f.value.trim());
  return { titles: titles.join(V3.s_a8f48fbd), metas: shortMeta.join(" · "), longMeta };
}

export function buildResumeMarkdown(work: Work): string {
  const doc = work.doc;
  const lines: string[] = [];
  lines.push(`# ${headerText(doc, "name") || V3.s_be4c2616}`);
  const job = headerText(doc, "subtitle");
  if (job) lines.push(job);
  const contact = contactText(doc);
  if (contact) lines.push(contact);
  for (const section of doc.sections) {
    const entries = section.entries.filter(visibleEntries);
    if (section.entries.length > 0 && entries.length === 0) continue;
    lines.push("", `## ${section.title || section.key}`);
    for (const entry of entries) {
      const heads = entryHeads(entry);
      if (heads.titles || heads.metas) {
        lines.push(
          `### ${heads.titles}${heads.metas ? (heads.titles ? V3.s_a8f48fbd : "") + heads.metas : ""}`,
        );
      }
      for (const item of entry.items) {
        if (item.kind === "list") {
          if (item.placement === "hidden") continue;
          const joined = item.values
            .map((v) => v.trim())
            .filter(Boolean)
            .join(" / ");
          if (joined) lines.push(item.body_style === "bullet" ? `- ${joined}` : joined);
          continue;
        }
        // Hidden text items are private: never include them in shareable exports.
        if (item.kind !== "text" || item.hidden || !item.text.trim()) continue;
        if (item.style === "bullet") lines.push(`- ${runsMarkdown(runsOf(item))}`);
        else lines.push(runsMarkdown(runsOf(item)));
      }
      for (const extra of heads.longMeta) lines.push(extra);
    }
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n") + "\n";
}

export function buildResumeHtml(work: Work): string {
  const doc = work.doc;
  const index = Math.max(0, TEMPLATE_KEYS.indexOf(work.template));
  const style = work.style;
  const fontMap: Record<string, string> = {
    [V3.s_927122dc]: "SimSun,serif",
    [V3.s_348fef8d]: "KaiTi,serif",
    [V3.s_83feb082]: "Georgia,SimSun,serif",
  };
  const family =
    fontMap[style.font] ||
    (["elegant", "scholar"].includes(work.template)
      ? "SimSun,serif"
      : '"Microsoft YaHei",sans-serif');
  const centered =
    style.align === V3.s_50093247 ||
    (style.align === V3.s_8d62c013 && ["elegant", "minimal"].includes(work.template));
  const vars = [
    `font-size:${style.size}px`,
    `line-height:${style.line}`,
    `color:${style.body || "#27364a"}`,
    `font-family:${family}`,
    `padding:${[style.top, style.right, style.bottom, style.left].map((x) => `${x * PX_PER_MM}px`).join(" ")}`,
    `--accent:${style.accent || TEMPLATE_COLOR[index]}`,
    `--gapY:${style.gap}px`,
    `--entryY:${style.entry}px`,
    `--nm:${style.nameSize}px`,
    `--hh:${style.heading}px`,
    `--align:${centered ? "center" : "left"}`,
  ].join(";");

  const parts: string[] = [];
  const name = headerText(doc, "name") || V3.s_be4c2616;
  const job = headerText(doc, "subtitle") || V3.s_4e97f195;
  const contact = contactText(doc);
  parts.push(
    `<header>${work.photo ? V3.t_a3769a77(work.photo) : ""}<h1>${escapeHtml(name)}</h1><strong>${escapeHtml(job)}</strong><div>${escapeHtml(contact)}</div></header>`,
  );
  for (const section of doc.sections) {
    const entries = section.entries.filter(visibleEntries);
    if (section.entries.length > 0 && entries.length === 0) continue;
    const brk = section.layout.start_on_new_page ? ' style="break-before:page"' : "";
    parts.push(`<section${brk}><h3>${escapeHtml(section.title || section.key)}</h3>`);
    for (const entry of entries) {
      const heads = entryHeads(entry);
      if (heads.titles || heads.metas) {
        parts.push(
          `<div class="entry"><b>${escapeHtml(heads.titles)}</b>${heads.metas ? `<span>${escapeHtml(heads.metas)}</span>` : ""}</div>`,
        );
      }
      for (const item of entry.items) {
        if (item.kind === "list") {
          if (item.placement === "hidden") continue;
          const joined = item.values
            .map((v) => v.trim())
            .filter(Boolean)
            .join(" / ");
          if (joined) {
            const prefix = item.body_style === "bullet" ? "• " : "";
            parts.push(`<div class="pline">${escapeHtml(prefix + joined)}</div>`);
          }
          continue;
        }
        // Hidden text items are private: never include them in shareable exports.
        if (item.kind !== "text" || item.hidden || !item.text.trim()) continue;
        const prefix = item.style === "bullet" ? "• " : "";
        parts.push(`<div class="pline">${escapeHtml(prefix)}${runsHtml(runsOf(item))}</div>`);
      }
      for (const extra of heads.longMeta)
        parts.push(`<div class="pline">${escapeHtml(extra)}</div>`);
    }
    parts.push("</section>");
  }
  return `<!DOCTYPE html>
<html lang="${doc.language}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(work.title || name)}</title>
<style>${EXPORT_PAPER_CSS}
body{padding:24px 12px}
.rfpaper{height:auto;min-height:auto;overflow:visible}
@media print{body{padding:0}.rfpaper{width:auto;min-height:auto;padding:var(--paper-pad,0)}}
</style>
</head>
<body>
<article class="rfpaper ${templateClass(work)}" style="${vars}">${parts.join("\n")}</article>
</body>
</html>
`;
}

export function buildResumeJson(work: Work): string {
  return JSON.stringify(
    {
      format: "resume-copy",
      version: 2,
      title: work.title,
      job: work.job,
      company: work.company,
      template: work.template,
      style: work.style,
      photo: work.photo,
      note: work.note,
      document: work.doc,
    },
    null,
    2,
  );
}

export function jsonContainsPrivate(input: Work): string[] {
  const warnings: string[] = [];
  if (input.photo) warnings.push(V3.s_48e9e532);
  if (input.note.trim()) warnings.push(V3.s_e0361480);
  if (input.doc.sections.some((s) => s.entries.some((e) => e.hidden))) warnings.push(V3.s_17b3d1f6);
  return warnings;
}

export function resumeFileName(work: Work, ext: string): string {
  const base =
    (work.title || V3.s_8f5d5d9a)
      .trim()
      .replace(/[\\/:*?"<>|]+/g, "_")
      .slice(0, 60) || V3.s_8f5d5d9a;
  return `${base}.${ext}`;
}

export function downloadContent(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export type { BrowserResumeDocument, ResumeTextItem };
