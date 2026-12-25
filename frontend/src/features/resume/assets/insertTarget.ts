// SPDX-License-Identifier: Apache-2.0
/**
 * 「常用表达」插入目标的纯规则：4 个要点板块 -> 可读条目选项，以及 selectedPath
 * 到「条目 + 要点下标」的解析（与后端 document_phrase_ops.py 同一口径）。
 *
 * 后端 `insert_document_phrase` 的 `texts` 只数 `kind == "text"` 且未隐藏的要点；
 * 选中某条要点时传 `point_index = 下标 + 1` 插在它正下方，否则不传（追加到末尾）。
 */
import type { ResumeDocument, ResumeEntry, TextItem } from "../../../types/resumeDocument";
import { parseDocumentPath } from "../document/paths";
import { entryDisplayLabel } from "../document/summarize";
import { sectionDisplayLabel } from "../outline/sectionLabels";
import { at } from "./i18n";

export const INSERT_SECTIONS = [
  "education",
  "experience",
  "campus_experience",
  "projects",
] as const;

export interface InsertTarget {
  /** Select 的稳定取值：`section::entryId`。 */
  key: string;
  section: string;
  entryId: string;
  label: string;
}

export interface InsertSelection {
  target: InsertTarget;
  /** 1-based 要点位置；null = 追加到该条目末尾。 */
  pointIndex: number | null;
}

export function targetKey(section: string, entryId: string): string {
  return `${section}::${entryId}`;
}

function isInsertSection(key: string): boolean {
  return (INSERT_SECTIONS as readonly string[]).includes(key);
}

function findEntry(document: ResumeDocument, sectionKey: string, entryId: string) {
  const section = document.sections.find((item) => item.key === sectionKey);
  if (!section) return null;
  const index = section.entries.findIndex((entry) => entry.id === entryId && !entry.hidden);
  if (index < 0) return null;
  return { section, entry: section.entries[index], index };
}

/** 收集 4 个要点板块里的全部可见条目；label 用可读板块名 + 条目名，不暴露内部 id。 */
export function collectInsertTargets(document: ResumeDocument): InsertTarget[] {
  const targets: InsertTarget[] = [];
  for (const section of document.sections) {
    if (!isInsertSection(section.key)) continue;
    const sectionLabel = sectionDisplayLabel(section);
    section.entries.forEach((entry, index) => {
      if (entry.hidden || !entry.id) return;
      const entryLabel =
        entryDisplayLabel(entry) || at("assets.insert.entryFallback", { index: index + 1 });
      targets.push({
        key: targetKey(section.key, entry.id),
        section: section.key,
        entryId: entry.id,
        label: `${sectionLabel} · ${entryLabel}`,
      });
    });
  }
  return targets;
}

function textItems(entry: ResumeEntry): TextItem[] {
  return entry.items.filter((item): item is TextItem => item.kind === "text" && !item.hidden);
}

/** 解析中栏选中路径：合法条目的 item/entry 都能落到目标；指向要点时给出其下方插入下标。 */
export function resolveInsertSelection(
  document: ResumeDocument,
  path: string | null | undefined,
): InsertSelection | null {
  const parsed = parseDocumentPath(path);
  if (!parsed || parsed.kind === "header" || parsed.kind === "section") return null;
  if (!isInsertSection(parsed.sectionKey)) return null;
  const found = findEntry(document, parsed.sectionKey, parsed.entryId);
  if (!found) return null;
  const { section, entry } = found;
  const targets = collectInsertTargets(document);
  const key = targetKey(section.key, entry.id as string);
  const target = targets.find((item) => item.key === key);
  if (!target) return null;
  if (parsed.kind !== "item") return { target, pointIndex: null };
  const texts = textItems(entry);
  const textIndex = texts.findIndex((item) => item.id === parsed.itemId);
  return { target, pointIndex: textIndex >= 0 ? textIndex + 1 : null };
}

export function findTargetByKey(targets: InsertTarget[], key: string | null): InsertTarget | null {
  if (!key) return null;
  return targets.find((item) => item.key === key) ?? null;
}
