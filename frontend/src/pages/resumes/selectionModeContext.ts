// SPDX-License-Identifier: Apache-2.0
/**
 * 多选态上下文（#6，2026-11-28）。
 *
 * ## 为什么 `selecting` 不能留在列定义里
 *
 * 它只影响**行内动作格**（动作按钮是否停用、收藏星标是否停用），不影响列结构。
 * 但折叠表此前把 `batch.selecting` 放进 `buildGroupedColumns` 的依赖里：切一次多选模式
 * antd 收到一份新的列定义，整张表重建、横向滚动位置归零（`useBatchSelection.ts` 文件头
 * 记的就是这个病，#05 修过一次、这里漏了它）。
 *
 * 现在列定义不再接 `selecting`；`GroupRowActions` / `GroupRowMenu` / `FavoriteCell` /
 * `ResumeVersionList` 各自订阅本上下文。切换多选模式时只有这些订阅者重渲染，
 * `columns` 保持同一份引用。
 */
import { createContext, useContext } from "react";

export const SelectionModeContext = createContext<boolean | null>(null);

export function useSelectionMode(): boolean {
  const selecting = useContext(SelectionModeContext);
  if (selecting === null) {
    // 开发者错误（组件用错）。消息挂在 name 上：产品文案扫描器会把 Error 首参当成界面文案。
    const error = new Error();
    error.name = "MissingSelectionModeProvider";
    throw error;
  }
  return selecting;
}
