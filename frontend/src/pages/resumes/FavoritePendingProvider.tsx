// SPDX-License-Identifier: Apache-2.0
/**
 * 收藏状态上下文（#04 / #15 / #06）的 Provider。语义与"为什么要有它"见
 * `favoritePendingContext.ts`。
 *
 * 单独成文件是为了让 Fast Refresh 的"一个文件只导出组件"成立。
 */
import { useMemo } from "react";
import type { ReactNode } from "react";
import type { ResumeBrief } from "../../types";
import { FavoritePendingContext, type FavoritePendingApi } from "./favoritePendingContext";

export default function FavoritePendingProvider({
  pendingIds,
  onToggle,
  children,
}: {
  pendingIds: ReadonlySet<number>;
  /** 必须由调用方保持稳定引用（页面 `useCallback`）。 */
  onToggle: (record: ResumeBrief) => void;
  children: ReactNode;
}) {
  /** value 只在在飞集合或回调本身变化时更换：不随选中集合/数据变化而换。 */
  const value = useMemo<FavoritePendingApi>(
    () => ({ pendingIds, toggle: onToggle }),
    [pendingIds, onToggle],
  );

  return (
    <FavoritePendingContext.Provider value={value}>{children}</FavoritePendingContext.Provider>
  );
}
