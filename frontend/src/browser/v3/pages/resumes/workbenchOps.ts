// SPDX-License-Identifier: Apache-2.0
/** Pure workbench operations kept out of the action hook to respect the file-size budget. */
import type { BrowserResumeDocument } from "../../../domain/resumeDocument";
import { layoutEntry } from "../../../domain/resumeDocumentBuilder";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import { contactText, headerText, withContact, withHeader } from "./workbenchDoc";
import {
  buildResumeHtml,
  buildResumeJson,
  buildResumeMarkdown,
  downloadContent,
  resumeFileName,
} from "./resumeExport";
import { clone, uid, type Work } from "./workbenchTypes";

/** Format epoch milliseconds as a wall clock time for undo labels. */
export function clock(ms: number): string {
  const d = new Date(ms);
  return [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}

/**
 * Patch work-level fields. The job intention shown on the paper, in the PDF
 * and stored as the header subtitle is kept in sync with `work.job`, so editing
 * "求职意向" is visible on the resume and survives a reload.
 */
export function applyWorkFields(
  cur: Work,
  patch: Partial<Pick<Work, "title" | "job" | "company" | "note" | "photo">>,
): Work {
  if (typeof patch.job !== "string") return { ...cur, ...patch };
  if (patch.job === headerText(cur.doc, "subtitle")) return { ...cur, ...patch };
  const doc = withHeader(cur.doc, "subtitle", "job_intention", V3.s_4e97f195, patch.job);
  return { ...cur, ...patch, doc };
}

export function buildFilledWork(cur: Work, fillSource: Work, fillIds: string[]): Work {
  let doc = cur.doc;
  let job = cur.job;
  if (fillIds.includes("head")) {
    const name = headerText(fillSource.doc, "name");
    if (name) doc = withHeader(doc, "name", "name", V3.s_be4c2616, name);
    doc = withContact(doc, contactText(fillSource.doc));
    job = job || fillSource.job;
  }
  let sections = doc.sections.slice();
  for (const source of fillSource.doc.sections) {
    if (!fillIds.includes(source.key)) continue;
    // Copy as-is: hidden entries/items in the source must stay hidden, never
    // become public just because they were filled into this resume.
    const copy = clone(source);
    const index = sections.findIndex((s) => s.key === copy.key);
    if (index >= 0) sections[index] = copy;
    else sections = [...sections, copy];
  }
  if (job) doc = withHeader(doc, "subtitle", "job_intention", V3.s_4e97f195, job);
  return { ...cur, doc: { ...doc, sections }, job };
}

export function appendPhraseDoc(
  doc: BrowserResumeDocument,
  target: string,
  text: string,
): BrowserResumeDocument {
  const section = doc.sections.find((s) => s.key === target);
  if (!section) return doc;
  const entries = section.entries.slice();
  const first = entries[0] ?? {
    id: uid("en"),
    hidden: false,
    lock_content: false,
    lock_layout: false,
    layout: layoutEntry("stacked"),
    items: [],
  };
  const nextEntry = {
    ...first,
    hidden: false,
    items: [
      ...first.items,
      {
        kind: "text" as const,
        id: uid("tx"),
        style: "bullet" as const,
        text,
        hidden: false,
      },
    ],
  };
  return {
    ...doc,
    sections: doc.sections.map((s) =>
      s.key === target ? { ...s, entries: [nextEntry, ...entries.slice(1)] } : s,
    ),
  };
}

export function exportDocument(work: Work, key: "html" | "md" | "json"): void {
  const filename = resumeFileName(work, key);
  if (key === "html") downloadContent(filename, buildResumeHtml(work), "text/html");
  if (key === "md") downloadContent(filename, buildResumeMarkdown(work), "text/markdown");
  if (key === "json") downloadContent(filename, buildResumeJson(work), "application/json");
}
