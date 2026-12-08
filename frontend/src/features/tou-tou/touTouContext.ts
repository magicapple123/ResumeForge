// SPDX-License-Identifier: Apache-2.0
/** 投投运行态上下文；与 Provider 分开，避免热更新把非组件导出当成组件模块。 */

import { createContext, useContext } from "react";
import type { SelectionActionOverrides } from "./touTouSelection";
import type { TouTouEdge, TouTouStatus } from "./touTouTypes";

export interface TouTouContextValue {
  enabled: boolean;
  /** 悬浮球是否弹出轮换提示标语；与 `enabled` 分开——关标语不该连助手入口一起关掉。 */
  tipsEnabled: boolean;
  /** 选中文字后是否浮出动作条（Q9）；与 `enabled` 分开——关划词浮条不该连入口一起关。 */
  selectionEnabled: boolean;
  /**
   * 设置里按区域配置的浮条动作（清单 #13B）；`undefined` = 没配过，浮条回落到代码默认表。
   *
   * 放在上下文里而不是让浮条自己取：设置页保存后要**立刻**生效，而浮条是随选区
   * 反复挂载的一次性组件，它没有"重新拉设置"的时机。
   */
  selectionActions: SelectionActionOverrides | undefined;
  edge: TouTouEdge;
  status: TouTouStatus;
  setEdge: (edge: TouTouEdge) => void;
  setStatus: (status: TouTouStatus) => void;
}

export const defaultTouTouContext: TouTouContextValue = {
  enabled: true,
  tipsEnabled: true,
  selectionEnabled: true,
  selectionActions: undefined,
  edge: "right",
  status: "idle",
  setEdge: () => undefined,
  setStatus: () => undefined,
};

export const TouTouContext = createContext<TouTouContextValue>(defaultTouTouContext);

export function useTouTou(): TouTouContextValue {
  return useContext(TouTouContext);
}
