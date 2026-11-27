// SPDX-License-Identifier: Apache-2.0
/**
 * 历史版本列表的分组与折叠纯函数（#19）。
 *
 * 列表是时间倒序（新的在前），这里只做"把数组切成几段"的纯判断：
 * 组件不重复实现分组键与折叠判定，单测可以直接钉住边界。
 */
import type { MessageKey } from "../../../i18n";
import type { ExternalResumeRevision } from "../../../api/externalResumes";

/** 按相对日期分桶：今天 / 昨天 / 更早（更早再按日期串分组）。 */
export interface RevisionGroup {
  key: string;
  labelKey: MessageKey;
  /** 「更早」桶下再细分的日期串（今天 / 昨天为空串）。 */
  dateLabel: string;
  items: ExternalResumeRevision[];
}

/** 折叠后的一行：`single` 是单条版本，`fold` 是一串无变化版本的合并行。 */
export interface RevisionFoldedRun {
  kind: "single" | "fold";
  revisions: ExternalResumeRevision[];
}

function parseLocalDate(iso: string): Date {
  const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(iso);
  return new Date(hasTimezone ? iso : `${iso}Z`);
}

function dayStamp(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** 今天 / 昨天 / 更早 的分桶键；同桶内保持传入顺序（倒序）。 */
export function groupRevisionsByDate(items: readonly ExternalResumeRevision[]): RevisionGroup[] {
  const today = dayStamp(new Date());
  const yesterdayDate = new Date();
  yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  const yesterday = dayStamp(yesterdayDate);

  const groups: RevisionGroup[] = [];
  const byKey = new Map<string, RevisionGroup>();

  for (const item of items) {
    const stamp = dayStamp(parseLocalDate(item.created_at));
    let entry: RevisionGroup;
    if (stamp === today) {
      entry = byKey.get("today") ?? {
        key: "today",
        labelKey: "externalEdit.revisions.groupToday",
        dateLabel: "",
        items: [],
      };
    } else if (stamp === yesterday) {
      entry = byKey.get("yesterday") ?? {
        key: "yesterday",
        labelKey: "externalEdit.revisions.groupYesterday",
        dateLabel: "",
        items: [],
      };
    } else {
      entry = byKey.get(`earlier:${stamp}`) ?? {
        key: `earlier:${stamp}`,
        labelKey: "externalEdit.revisions.groupEarlier",
        dateLabel: stamp,
        items: [],
      };
    }
    if (!byKey.has(entry.key)) {
      byKey.set(entry.key, entry);
      groups.push(entry);
    }
    entry.items.push(item);
  }
  return groups;
}

/**
 * 折叠连续的"无变化"版本（#19 第 4 条）。
 *
 * 判据：相邻两条 `text_chars` 相等即视为无变化。列表本身不存正文，无法逐字比对，
 * 这里只按字数相等归并；真正的正文一致性由「对比」页签按需拉取后判断。
 */
export function foldUnchangedRuns(items: readonly ExternalResumeRevision[]): RevisionFoldedRun[] {
  const runs: RevisionFoldedRun[] = [];
  let cursor = 0;
  while (cursor < items.length) {
    const first = items[cursor];
    let end = cursor + 1;
    while (end < items.length && items[end].text_chars === first.text_chars) {
      end += 1;
    }
    const run = items.slice(cursor, end);
    runs.push({ kind: run.length > 1 ? "fold" : "single", revisions: run });
    cursor = end;
  }
  return runs;
}
