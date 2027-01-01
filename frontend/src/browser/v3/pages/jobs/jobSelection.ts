// SPDX-License-Identifier: Apache-2.0
/** Pure batch-selection rules for the jobs grid: only visible rows ever count as selected. */

export interface SelectableJob {
  id: number;
}

/**
 * Ids of the currently visible rows that are also selected, in grid order.
 * Hidden (filtered-out) ids are dropped so batch AI never receives invisible jobs.
 */
export function visibleSelectedIds(
  list: readonly SelectableJob[],
  selected: readonly number[],
): number[] {
  if (!selected.length) return [];
  const picked = new Set(selected);
  return list.filter((job) => picked.has(job.id)).map((job) => job.id);
}

/** True only when there is at least one visible row and every visible row is selected. */
export function allVisibleSelected(
  list: readonly SelectableJob[],
  selected: readonly number[],
): boolean {
  if (!list.length) return false;
  const picked = new Set(selected);
  return list.every((job) => picked.has(job.id));
}

/** Keep the selection but forget ids that are no longer visible. */
export function pruneSelected(
  list: readonly SelectableJob[],
  selected: readonly number[],
): number[] {
  const visible = visibleSelectedIds(list, selected);
  if (visible.length === selected.length) return [...selected];
  return visible;
}

/** Add or remove one row id without duplicates. */
export function toggleSelected(
  selected: readonly number[],
  id: number,
  checked: boolean,
): number[] {
  if (checked) return selected.includes(id) ? [...selected] : [...selected, id];
  return selected.filter((item) => item !== id);
}
