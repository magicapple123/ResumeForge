// SPDX-License-Identifier: Apache-2.0
/**
 * 「第 N 版」的唯一来源（2026-12-04 #1）：把**当前简历中心组**里的位置换算成版号。
 *
 * ## 为什么不在对比弹窗里按标题/数据库 id/下拉顺序算
 *
 * 版号是"这一组里的第几份"，只有分组结果知道。按标题算会让同名记录互串，按数据库 id
 * 算出来的数字与列表里看到的「第 N 版」不一致，按下拉顺序算更会随筛选变化。
 * 所以这里只认 `ResumeVersionList` 的同一套规则：**组内按更新时间倒序，最新一版编号最大**
 * （`versionCount - index`）。两处算出来必须逐字相等，否则"列表第 3 版"与"对比里第 2 版"
 * 会指向同一份简历。
 *
 * ## 为什么单份简历不给版号
 *
 * 列表里只有展开的多版本组才显示「第 N 版」；给单份简历人工制造一个「第 1 版」，
 * 等于告诉用户"你还有别的版本"，而它本来就没有。这类简历在对比弹窗里按原标题呈现。
 *
 * 入参是**分页前**的全部组（`useResumesPageView` 的 `grouped.groups`）：当前页之外的
 * 版本也可能是对比对象（下拉列的是已加载的全部简历）。
 */
import type { ResumeGroup } from "../../features/resume/list/resumeGroups";

/**
 * 简历 id → 版号（1 起）。只收录 `versionCount > 1` 的组；其余简历不在映射里，
 * 调用方回落到原标题。
 */
export function buildVersionNumbers(groups: readonly ResumeGroup[]): ReadonlyMap<number, number> {
  const numbers = new Map<number, number>();
  for (const group of groups) {
    if (group.versionCount <= 1) continue;
    group.versions.forEach((record, index) => {
      numbers.set(record.id, group.versionCount - index);
    });
  }
  return numbers;
}
