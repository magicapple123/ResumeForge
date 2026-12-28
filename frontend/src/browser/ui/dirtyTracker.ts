// SPDX-License-Identifier: Apache-2.0
/** Coarse unsaved-edit tracker used to block forced PWA reloads while forms are dirty. */
let dirty = false;
let installed = false;
const listeners = new Set<(value: boolean) => void>();

function publish(value: boolean): void {
  if (dirty === value) return;
  dirty = value;
  for (const listener of listeners) listener(dirty);
}

function isSearchLike(target: Element): boolean {
  if (target.closest(".bp-toolbar, [data-dirty-ignore], [role='search']")) return true;
  if (target instanceof HTMLInputElement && target.type === "search") return true;
  return false;
}

function install(): void {
  if (installed || typeof document === "undefined") return;
  installed = true;
  const onEdit = (event: Event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (isSearchLike(target)) return;
    if (target.matches("input, textarea, select, [contenteditable='true']")) publish(true);
  };
  document.addEventListener("input", onEdit, true);
  document.addEventListener("change", onEdit, true);
}

export const dirtyTracker = {
  install,
  isDirty(): boolean {
    return dirty;
  },
  markDirty(): void {
    publish(true);
  },
  clear(): void {
    publish(false);
  },
  subscribe(listener: (value: boolean) => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
