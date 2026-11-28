// SPDX-License-Identifier: Apache-2.0
/**
 * 多版本组行的收藏聚合指示器（L-04，2026-11-28）。
 *
 * 组行不再代表"最新那一版"的一键收藏：组内各版本收藏状态可能不一致，点组行星标只翻
 * `latest` 会造成「组看起来没收藏，收藏夹里却有」。这里改成**只读聚合**：
 *
 * - 0 个已收藏：空心星弱化；
 * - 部分已收藏：实心星、45% 不透明度；
 * - 全部已收藏：实心星全色。
 *
 * 它是 `role="img"` 的静态节点，不是按钮、不进 Tab 序；唯一写入口仍是展开后的版本行星标。
 * 颜色只取 `var(--rf-favorite)`，不写死琥珀 hex（color-regression 守卫）。
 */
import { StarFilled, StarOutlined } from "@ant-design/icons";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";

interface Props {
  /** 组内已收藏的版本数（0 … total）。 */
  count: number;
  /** 组内版本总数。 */
  total: number;
}

export default function GroupFavoriteBadge({ count, total }: Props) {
  // 模块级 `t()` 不会跟着语言切换重渲染：这里订阅一次 locale（同 ResumeFavoriteButton）。
  useLocale();

  const all = count > 0 && count === total;
  const partial = count > 0 && count < total;
  const label = all
    ? t("resumesPage.list.group.favoriteBadge.all", { count, total })
    : partial
      ? t("resumesPage.list.group.favoriteBadge.partial", { count, total })
      : t("resumesPage.list.group.favoriteBadge.none");

  return (
    <span className="rf-group-favorite-badge" role="img" aria-label={label}>
      {all || partial ? (
        <StarFilled
          className={partial ? "rf-group-favorite-badge--partial" : undefined}
          style={{ color: "var(--rf-favorite)" }}
        />
      ) : (
        <StarOutlined className="rf-group-favorite-badge--none" />
      )}
    </span>
  );
}
