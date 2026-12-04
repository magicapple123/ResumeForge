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
    // 独立文件就是它自己：收藏看自身（0 / 1）、上传时间取自身。
    favorite_count: item.favorite ? 1 : 0,
    earliest_created_at: item.created_at,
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
 *
 * 文件行额外带两个**层级事实**（2026-12-04 #2 子项层级 003）：
 *
 * - `child`：这一行是展开组里的子项（要缩进 + 画竖引导线），还是独立文件（原样一行）；
 * - `isLast`：是否是组内最后一行（组与下一个顶层条目之间要有更重的分界）。
 *
 * 两个都刻意由这里算好，而不是在 CSS 里用 `:last-of-type` / `:nth-child`：多选态会
 * 条件挂载一列勾选，序号必错位；`<tbody>` 里还可能有度量行与空态行。
 */
export type ExternalUnitRow =
  | { key: string; kind: "group"; unit: ExternalResumeUnit }
  | {
      key: string;
      kind: "file";
      unit: ExternalResumeUnit;
      file: ExternalResumeItem;
      /** 展开组里的子项 = true；独立文件行 = false。 */
      child: boolean;
      /** 组内最后一行（独立文件行恒为 true，但不参与渲染）。 */
      isLast: boolean;
    };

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
      unit.files.forEach((file, index) => {
        rows.push({
          key: `${unit.key}:${file.id}`,
          kind: "file",
          unit,
          file,
          child: true,
          isLast: index === unit.files.length - 1,
        });
      });
      continue;
    }
    const file = unit.files[0];
    if (file) {
      rows.push({ key: unit.key, kind: "file", unit, file, child: false, isLast: true });
    }
  }
  return rows;
}

/** 本页所有组头的 key（搜索时据此自动展开命中组）。 */
export function groupUnitKeys(units: ExternalResumeUnit[]): string[] {
  return units.filter((unit) => unit.kind === "group").map((unit) => unit.key);
}
