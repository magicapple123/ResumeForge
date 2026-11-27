// SPDX-License-Identifier: Apache-2.0
/**
 * 批量选择的纯状态逻辑：入口/退出、勾选、全选本页（跨页保留已选）。
 *
 * ## 返回值必须是稳定对象（#05，2026-11-27）
 *
 * 这里曾经每次渲染都返回一个新的字面量。调用方把它塞进 antd 的 `columns` 依赖里，
 * 于是**任何一次页面重渲染**（打开详情、展开另一组、改个弹窗 state）都会让 `columns`
 * 换引用，antd 收到新列定义就重建整张表——表现是整页抽动、横向滚动位置被重置。
 *
 * 所以返回值用 `useMemo` 固定：只有 `selecting` / `selectedIds` 或回调本身变化时才换新
 * 对象。回调全部是 `useCallback([])`（或只依赖 `selectedIds`），引用跨渲染稳定。
 */
import { useCallback, useMemo, useState } from "react";

export interface BatchSelection<TId extends string | number> {
  selecting: boolean;
  selectedIds: ReadonlySet<TId>;
  selectedCount: number;
  isSelected: (id: TId) => boolean;
  /** 单条勾选/取消勾选。 */
  toggle: (id: TId) => void;
  /** 对当前可见的一批条目整体勾选/取消勾选（卡片网格"全选本页"用）；跨页保留其他已选。 */
  toggleAll: (ids: TId[]) => void;
  /** 用一份完整 id 列表替换当前已选（Table rowSelection 的 onChange 语义）。 */
  setSelected: (ids: TId[]) => void;
  /** 全选/取消全选当前页：勾上时跨页保留其他已选，取消时只清当前页。 */
  selectPage: (ids: TId[], checked: boolean) => void;
  enterSelecting: () => void;
  /** 退出并清空已选——切换筛选/翻页不自动退出，避免用户辛苦勾好的选区被误清。 */
  exitSelecting: () => void;
}

export function useBatchSelection<TId extends string | number>(): BatchSelection<TId> {
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<TId>>(new Set());

  const toggle = useCallback((id: TId) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const toggleAll = useCallback((ids: TId[]) => {
    setSelectedIds((current) => {
      const allSelected = ids.length > 0 && ids.every((id) => current.has(id));
      const next = new Set(current);
      for (const id of ids) {
        if (allSelected) {
          next.delete(id);
        } else {
          next.add(id);
        }
      }
      return next;
    });
  }, []);

  const setSelected = useCallback((ids: TId[]) => {
    setSelectedIds(new Set(ids));
  }, []);

  const selectPage = useCallback((ids: TId[], checked: boolean) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }, []);

  const isSelected = useCallback((id: TId) => selectedIds.has(id), [selectedIds]);

  const enterSelecting = useCallback(() => setSelecting(true), []);

  const exitSelecting = useCallback(() => {
    setSelecting(false);
    setSelectedIds(new Set());
  }, []);

  return useMemo<BatchSelection<TId>>(
    () => ({
      selecting,
      selectedIds,
      selectedCount: selectedIds.size,
      isSelected,
      toggle,
      toggleAll,
      setSelected,
      selectPage,
      enterSelecting,
      exitSelecting,
    }),
    [
      selecting,
      selectedIds,
      isSelected,
      toggle,
      toggleAll,
      setSelected,
      selectPage,
      enterSelecting,
      exitSelecting,
    ],
  );
}
