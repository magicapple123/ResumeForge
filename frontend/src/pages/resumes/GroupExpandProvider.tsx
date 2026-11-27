// SPDX-License-Identifier: Apache-2.0
/**
 * 折叠视图展开状态的 Provider（#05）。语义与"为什么要有它"见 `groupExpandContext.ts`。
 *
 * 单独成文件是为了让 Fast Refresh 的"一个文件只导出组件"成立：hook 与 id 工厂住在
 * `groupExpandContext.ts`，这里只导出组件。
 */
import { useMemo } from "react";
import type { ReactNode } from "react";
import { GroupExpandContext, type GroupExpandApi } from "./groupExpandContext";

export default function GroupExpandProvider({
  expandedKeys,
  toggleGroup,
  children,
}: {
  expandedKeys: string[];
  /** 必须由调用方保持稳定引用（见上下文文件头）。 */
  toggleGroup: (key: string) => void;
  children: ReactNode;
}) {
  /**
   * value 只在"展开集合"或 toggle 回调变化时更换。`isExpanded` 每次随 value 重建，
   * 但它仍然**不进入** `columns` 的依赖——列定义里不再接收它。
   */
  const value = useMemo<GroupExpandApi>(() => {
    const expanded = new Set(expandedKeys);
    return {
      isExpanded: (key) => expanded.has(key),
      toggleGroup,
    };
  }, [expandedKeys, toggleGroup]);

  return <GroupExpandContext.Provider value={value}>{children}</GroupExpandContext.Provider>;
}
