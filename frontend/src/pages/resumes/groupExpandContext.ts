// SPDX-License-Identifier: Apache-2.0
/**
 * 折叠视图的「展开状态」上下文（#05，2026-11-27）。
 *
 * ## 为什么把展开状态从列定义里搬出来
 *
 * 原来 `buildGroupedColumns` 的入参里带着 `isExpanded(key)`：它闭包着 `expandedKeys`
 * 的 Set。于是每次展开/收起都会让 `columns` 换引用，antd 收到新列定义 → 整表重建 →
 * 页面抽动、横向滚动位置被重置。更糟的是同一份 `menuCtx` 里也塞了 `isExpanded`，
 * 于是"打开详情 / 重命名 / 备注"这些**根本不碰展开状态**的操作也通过 `toggleGroup`
 * 的依赖链把 `columns` 一起换掉。
 *
 * 现在的分工：
 * - 列定义只依赖 `narrow / groupSortState / batch.selecting` 等真正影响**列结构**的东西；
 * - 展开按钮、「展开/收起」动作、组行右键菜单各自是一个小组件（`groupRowInteraction.tsx`），
 *   用 `useGroupExpand()` 订阅本上下文。展开状态变化时只有它们重渲染，`columns` 引用不变。
 *
 * `toggleGroup` 必须由表格保持稳定引用（用 ref 读最新的 `expandedKeys`），否则 Provider
 * 的 value 每次都会变，订阅者虽然仍然正确，但这条链路上"稳定引用"是硬约束。
 *
 * Provider 组件单独放在 `GroupExpandProvider.tsx`：Fast Refresh 只允许"一个文件只导出
 * 组件"，把 hook 与常量留在本文件才能让两者都干净。
 */
import { createContext, useContext } from "react";

export interface GroupExpandApi {
  /** 该组当前是否展开（自绘展开按钮要 `aria-expanded`）。 */
  isExpanded: (key: string) => boolean;
  toggleGroup: (key: string) => void;
}

export const GroupExpandContext = createContext<GroupExpandApi | null>(null);

/**
 * 展开区域（版本清单）的 DOM id：自绘按钮的 `aria-controls` 必须指到它。
 *
 * 写在这里而不是列定义文件：按钮（`GroupExpandButton`）与容器（`ResumeGroupedTable`）
 * 分属两个模块，id 只能有一份拼法。组 key 里只有 `job:12` / `resume:7` 这种字符，
 * 直接拼进 id 是安全的。
 */
export function groupVersionsRegionId(groupKey: string): string {
  return `rf-group-versions-${groupKey.replace(":", "-")}`;
}

export function useGroupExpand(): GroupExpandApi {
  const value = useContext(GroupExpandContext);
  if (!value) {
    // 开发者错误（组件用错）。消息挂在 name 上：产品文案扫描器会把 Error 首参当成界面文案。
    const error = new Error();
    error.name = "MissingGroupExpandProvider";
    throw error;
  }
  return value;
}
