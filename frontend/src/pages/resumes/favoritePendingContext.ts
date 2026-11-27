// SPDX-License-Identifier: Apache-2.0
/**
 * 收藏请求的「在飞那一条」与开关（#04 / #15，2026-11-27）。
 *
 * ## 为什么收藏状态要离开列定义
 *
 * `favoriteResumeId` 每次点击都会变。如果把它塞进 `buildGroupedColumns` 的入参，
 * `columns` 就会跟着换引用、antd 整表重建——这正是 #05 花最大力气消掉的那个病。
 * 但它又确实只影响**行内那颗星**（转圈与"别的星先别点"），不影响列结构，
 * 所以按 #05 已经确立的分工：状态放上下文，列定义只拿"怎么取 record"。
 *
 * 多选态（`selecting`）不用走这里：它本来就在列定义的依赖里（决定行内动作是否停用），
 * 由调用方当普通 prop 传给 `<FavoriteCell />` 即可。
 */
import { createContext, useContext } from "react";
import type { ResumeBrief } from "../../types";

export interface FavoritePendingApi {
  /** 正在等收藏接口返回的那一条（其余星标此时禁用）。 */
  pendingId: number | null;
  toggle: (record: ResumeBrief) => void;
}

export const FavoritePendingContext = createContext<FavoritePendingApi | null>(null);

export function useFavoritePending(): FavoritePendingApi {
  const value = useContext(FavoritePendingContext);
  if (!value) {
    // 开发者错误（组件用错）。消息挂在 name 上：产品文案扫描器会把 Error 首参当成界面文案。
    const error = new Error();
    error.name = "MissingFavoritePendingProvider";
    throw error;
  }
  return value;
}
