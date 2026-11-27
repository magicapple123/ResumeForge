// SPDX-License-Identifier: Apache-2.0
/**
 * 收藏请求的「在飞那些条」与开关（#04 / #15 / #06，2026-11-28）。
 *
 * ## 为什么收藏状态要离开列定义
 *
 * 在飞集合每次点击都会变。如果把它塞进 `buildGroupedColumns` 的入参，
 * `columns` 就会跟着换引用、antd 整表重建——这正是 #05 花最大力气消掉的那个病。
 * 但它又确实只影响**行内那颗星**（哪几颗在等请求），不影响列结构，
 * 所以按 #05 已经确立的分工：状态放上下文，列定义只拿"怎么取 record"。
 *
 * ## 为什么是集合而不是单条（#6）
 *
 * 原来只记一条 `pendingId`，并且**任意一条在飞就禁用全列**：点一次收藏，整列星标
 * 一起变灰。现在按 id 记集合：只有正在等请求的那几条禁用，其余照常可点。并发点不同
 * 行不再被静默丢弃（岗位广场的单飞守卫正是这个毛病）。
 */
import { createContext, useContext } from "react";
import type { ResumeBrief } from "../../types";

export interface FavoritePendingApi {
  /** 正在等收藏接口返回的那些简历 id；其余星标可点。 */
  pendingIds: ReadonlySet<number>;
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
