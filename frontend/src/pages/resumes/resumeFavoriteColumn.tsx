// SPDX-License-Identifier: Apache-2.0
/**
 * 收藏列的唯一定义（#15，2026-11-27）。
 *
 * ## 三处入口以前各写一份
 *
 * 平铺表在列里内联手写了一份星标（64px、自己的 Tooltip / 禁用逻辑），折叠表的多版本
 * 组行只在身份格前缀一颗**不可点**的聚合星标（`GroupFavoriteBadge`），版本行与单版本
 * 组行用的是 `ResumeFavoriteButton`。三处各有一套宽度、禁用条件与颜色，改一处就会漂移
 * 一处。现在列定义、列宽、居中、零内边距与按钮本体都只有这一份，外部简历表由 B2 接入。
 *
 * ## 48px 的理由
 *
 * 星标是行内最小的动作，48 = 一颗 24–32px 的按钮 + 两侧各 8px 呼吸，且刚好是 12px
 * 栅格的整数倍（折叠表 940 视口下身份列仍是唯一吸收剩余空间的列，见 `resumeGroupLayout.ts`）。
 * 列宽写死才能让"平铺表 / 折叠表组行 / 折叠表版本行"的星标落在同一条竖线上。
 *
 * ## 为什么列定义只拿 `recordOf`
 *
 * `pendingIds` / `toggle` 走 `FavoritePendingProvider`，`selecting` 走
 * `SelectionModeProvider`（见 `favoritePendingContext.ts` / `selectionModeContext.ts`）：
 * 把它们放进列定义会让 `columns` 跟着换引用、整表重建（#05）。
 * 折叠表的组行没有"自己这一份简历"，传 `group.latest` 即可。
 */
import type { ReactNode } from "react";
import type { TableColumnType } from "antd";
import { t } from "../../i18n";
import type { ResumeBrief } from "../../types";
import ResumeFavoriteButton from "../../components/common/ResumeFavoriteButton";
import { useFavoritePending } from "./favoritePendingContext";
import { useSelectionMode } from "./selectionModeContext";
import "./resumeFavoriteColumnStyles.css";

/** 收藏列宽：三张表同一份。 */
export const FAVORITE_COLUMN_WIDTH = 48;

/** 一个收藏格：订阅在飞集合与多选态，按钮本体仍是 `ResumeFavoriteButton`。 */
export function FavoriteCell({ record }: { record: ResumeBrief }) {
  const { pendingIds, toggle } = useFavoritePending();
  const selecting = useSelectionMode();
  return (
    <ResumeFavoriteButton
      favorite={record.favorite}
      // 乐观翻转已经即时反馈：在飞只标 aria-busy，不禁用（重复点击由在飞集合拦截，L-03）；
      // 多选态下星标仍停用。
      busy={pendingIds.has(record.id)}
      disabled={selecting}
      onToggle={() => toggle(record)}
    />
  );
}

/**
 * 收藏列定义。`recordOf` 把"这一行"翻译成一份简历：
 * 平铺表/版本行就是它本身，折叠表的单版本组行取 `group.latest`。
 * 多选态不在入参里：`FavoriteCell` 自己订阅 `SelectionModeContext`（#6）。
 *
 * `renderCell` 可选覆盖默认按钮格：多版本组行改用只读聚合徽标（L-04），不再代表
 * `latest` 的一键收藏；不传时仍是 `FavoriteCell`。
 */
export function buildFavoriteColumn<T>(
  recordOf: (record: T) => ResumeBrief,
  renderCell?: (record: T) => ReactNode,
): TableColumnType<T> {
  return {
    title: t("resumes.list.column.favorite"),
    key: "favorite",
    width: FAVORITE_COLUMN_WIDTH,
    align: "center",
    // 表头与表体都要吃同一条零内边距规则，否则表头的「收藏」会比星标偏一格。
    className: "rf-favorite-cell",
    onHeaderCell: () => ({ className: "rf-favorite-cell" }),
    render: (_value, record) =>
      renderCell ? renderCell(record) : <FavoriteCell record={recordOf(record)} />,
  };
}
