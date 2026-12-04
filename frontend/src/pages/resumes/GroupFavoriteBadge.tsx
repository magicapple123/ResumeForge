// SPDX-License-Identifier: Apache-2.0
/**
 * 组行的收藏聚合指示器（L-04，2026-11-28；2026-12-04 起外部简历组头也用它）。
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
 *
 * ## 两个语言包命名空间（2026-12-04 外部简历 002）
 *
 * 内部简历（多版本组）与外部简历（同岗位组）各有自己的文案：内部说「全部已收藏（5/5）」，
 * 外部说「共 5 份，全部已收藏」——外部的组头旁边还写着「N 份简历」，句子要能独立读。
 * `namespace` 只切换**键前缀**，三态判定与 DOM 结构完全一致，样式也共用一份。
 * `none` 在外部那份里带 `{total}`（「暂无收藏（共 5 份）」），所以三个键一律把
 * `count` / `total` 都传过去；内部那份没用到的占位符不会渲染出来。
 */
import { StarFilled, StarOutlined } from "@ant-design/icons";
import { t } from "../../i18n";
import type { MessageKey } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";

interface Props {
  /** 组内已收藏的版本数（0 … total）。 */
  count: number;
  /** 组内版本总数。 */
  total: number;
  /** 语言包前缀：内部简历 `list`（默认），外部简历组头 `external`。 */
  namespace?: "list" | "external";
}

const LIST_KEYS = {
  none: "resumesPage.list.group.favoriteBadge.none",
  partial: "resumesPage.list.group.favoriteBadge.partial",
  all: "resumesPage.list.group.favoriteBadge.all",
} as const satisfies Record<string, MessageKey>;

const EXTERNAL_KEYS = {
  none: "resumesPage.external.group.favoriteBadge.none",
  partial: "resumesPage.external.group.favoriteBadge.partial",
  all: "resumesPage.external.group.favoriteBadge.all",
} as const satisfies Record<string, MessageKey>;

export default function GroupFavoriteBadge({ count, total, namespace = "list" }: Props) {
  // 模块级 `t()` 不会跟着语言切换重渲染：这里订阅一次 locale（同 ResumeFavoriteButton）。
  useLocale();

  const keys = namespace === "external" ? EXTERNAL_KEYS : LIST_KEYS;
  const all = count > 0 && count === total;
  const partial = count > 0 && count < total;
  const label = all
    ? t(keys.all, { count, total })
    : partial
      ? t(keys.partial, { count, total })
      : t(keys.none, { count, total });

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
