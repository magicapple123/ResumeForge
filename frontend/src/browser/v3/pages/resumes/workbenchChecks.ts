// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Workbench "check" rules: field completeness plus visible empty sections and empty manual breaks. */
import type {
  BrowserResumeItem,
  BrowserResumeSection,
  ResumeFieldItem,
  ResumeListItem,
  ResumeTextItem,
} from "../../../domain/resumeDocument";
import { contactText, headerText, sectionHidden } from "./workbenchDoc";
import type { Work } from "./workbenchTypes";

export interface CheckItem {
  ok: boolean;
  label: string;
  target: string;
}

/** True only for items that actually print: hidden text/fields/lists never count. */
function itemHasContent(item: BrowserResumeItem): boolean {
  if (item.kind === "text") return !item.hidden && item.text.trim().length > 0;
  if (item.kind === "field") return item.placement !== "hidden" && item.value.trim().length > 0;
  return item.placement !== "hidden" && item.values.some((v) => v.trim().length > 0);
}

function sectionHasContent(section: BrowserResumeSection): boolean {
  return section.entries.some((entry) => !entry.hidden && entry.items.some(itemHasContent));
}

export function buildChecks(work: Work): CheckItem[] {
  const doc = work.doc;
  const visible = doc.sections.filter((s) => !sectionHidden(s));
  const contentSection = visible.find((s) => sectionHasContent(s));
  const checks: CheckItem[] = [
    { ok: Boolean(work.title.trim()), label: V3.s_47dcce86, target: "head" },
    { ok: Boolean(headerText(doc, "name")), label: V3.s_be4c2616, target: "head" },
    { ok: Boolean(contactText(doc)), label: V3.s_60beedc8, target: "head" },
    { ok: Boolean(work.job.trim()), label: V3.s_4e97f195, target: "head" },
    { ok: Boolean(contentSection), label: V3.s_6249e720, target: contentSection?.key ?? "head" },
  ];
  for (const section of visible) {
    const title = section.title.trim();
    const hasBody = sectionHasContent(section);
    if (!title || !hasBody) {
      checks.push({
        ok: false,
        label: V3.t_38d468c3(title || V3.s_dcf65460),
        target: section.key,
      });
    }
  }
  // Manual page break on the last visible section cannot start a meaningful new page.
  const visibleKeys = new Set(visible.map((s) => s.key));
  const lastWithBreak = [...doc.sections]
    .reverse()
    .find((s) => visibleKeys.has(s.key) && s.layout.start_on_new_page);
  if (lastWithBreak && lastWithBreak.key === visible[visible.length - 1]?.key) {
    checks.push({
      ok: false,
      label: V3.t_e1554474(lastWithBreak.title || V3.s_a1e7989c),
      target: lastWithBreak.key,
    });
  }
  return checks;
}

/** Visible text of a section for previews (fill dialog): hidden items are omitted. */
export function plainSection(section: BrowserResumeSection): string[] {
  const lines: string[] = [];
  for (const entry of section.entries) {
    if (entry.hidden) continue;
    for (const item of entry.items) {
      if (item.kind === "text") {
        if (!item.hidden && (item as ResumeTextItem).text.trim()) lines.push(item.text.trim());
      } else if (item.kind === "field") {
        const field = item as ResumeFieldItem;
        if (field.placement !== "hidden" && field.value.trim()) lines.push(field.value.trim());
      } else {
        const list = item as ResumeListItem;
        if (list.placement === "hidden") continue;
        const joined = list.values.join(" ").trim();
        if (joined) lines.push(joined);
      }
    }
  }
  return lines;
}
