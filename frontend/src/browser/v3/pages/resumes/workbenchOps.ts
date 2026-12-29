// SPDX-License-Identifier: Apache-2.0
/** Pure workbench operations kept out of the action hook to respect the file-size budget. */
import type { BrowserResumeDocument } from "../../../domain/resumeDocument";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import { contactText, headerText, withContact, withHeader } from "./workbenchDoc";
import {
  buildResumeHtml,
  buildResumeJson,
  buildResumeMarkdown,
  downloadContent,
  resumeFileName,
} from "./resumeExport";
import { clone, type Work } from "./workbenchTypes";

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
    const copy = clone(source);
    copy.entries = copy.entries.map((e) => ({ ...e, hidden: false }));
    const index = sections.findIndex((s) => s.key === copy.key);
    if (index >= 0) sections[index] = copy;
    else sections = [...sections, copy];
  }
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
    id: `en_${Date.now().toString(36)}`,
    hidden: false,
    lock_content: false,
    lock_layout: false,
    layout: { head: "stacked" },
    items: [],
  };
  const nextEntry = {
    ...first,
    hidden: false,
    items: [
      ...first.items,
      {
        kind: "text" as const,
        id: `tx_${Date.now().toString(36)}`,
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
