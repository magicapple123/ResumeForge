// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历「顶层条目」的小工具（2026-12-04 #2）。
 *
 * 组级分页把列表变成「组头 + 独立文件」两层，很多地方只需要"这一条下面有哪些文件"：
 * 批量全选、详情抽屉定位当前页的那一条、旧后端没下发 `units` 时的兜底。三处用同一份
 * 实现，避免各写一份 `flatMap` 之后对"组头算不算一条"产生两种理解。
 */
import type { ExternalResumeItem, ExternalResumeUnit } from "../../api/externalResumes";

/** 一份没有任何分组的文件 = 一条独立条目（旧响应的兜底，也是单测夹具的便捷构造）。 */
export function fileUnit(item: ExternalResumeItem): ExternalResumeUnit {
  return {
    key: `file:${item.id}`,
    kind: "file",
    job_id: item.job_id,
    job_title: item.job_title,
    total_count: 1,
    matched_count: 1,
    latest_name: item.name,
    latest_updated_at: item.updated_at,
    files: [item],
  };
}

/** 这一条下面的文件 id（批量选择 / 全选本页用）。 */
export function unitFileIds(unit: ExternalResumeUnit): number[] {
  return unit.files.map((file) => file.id);
}

/** 本页所有文件（保持顶层条目顺序与组内顺序）。 */
export function flattenUnits(units: ExternalResumeUnit[]): ExternalResumeItem[] {
  return units.flatMap((unit) => unit.files);
}

/**
 * 表格里真正渲染的一行：组头行，或者某个条目下的一份文件。
 *
 * 折叠的组**只出组头行**——文件行不进 `dataSource`，因此不会出现"折叠着还被 Tab 聚焦"
 * 或"折叠着还能被勾选"的残局（展开状态就是可见性，没有第二套隐藏机制）。
 */
export type ExternalUnitRow =
  | { key: string; kind: "group"; unit: ExternalResumeUnit }
  | { key: string; kind: "file"; unit: ExternalResumeUnit; file: ExternalResumeItem };

/** 顶层条目 + 展开集合 → 表格数据源（组头行永远在，文件行看展开与否）。 */
export function buildUnitRows(
  units: ExternalResumeUnit[],
  expandedKeys: readonly string[],
): ExternalUnitRow[] {
  const expanded = new Set(expandedKeys);
  const rows: ExternalUnitRow[] = [];
  for (const unit of units) {
    if (unit.kind === "group") {
      rows.push({ key: unit.key, kind: "group", unit });
      if (!expanded.has(unit.key)) continue;
      for (const file of unit.files) {
        rows.push({ key: `${unit.key}:${file.id}`, kind: "file", unit, file });
      }
      continue;
    }
    const file = unit.files[0];
    if (file) rows.push({ key: unit.key, kind: "file", unit, file });
  }
  return rows;
}

/** 本页所有组头的 key（搜索时据此自动展开命中组）。 */
export function groupUnitKeys(units: ExternalResumeUnit[]): string[] {
  return units.filter((unit) => unit.kind === "group").map((unit) => unit.key);
}
