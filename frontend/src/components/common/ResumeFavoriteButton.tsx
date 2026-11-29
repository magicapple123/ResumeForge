// SPDX-License-Identifier: Apache-2.0
/**
 * 收藏星标按钮（CR-33 抽出；#15 再收窄一次 props，2026-11-27；#20 迁到 common）。
 *
 * 全仓**唯一**的星标实现：平铺表、折叠表组行、折叠表版本行、外部简历表都渲染它。
 * 以前它收一整条 `record`，于是调用方各自决定"传哪条、点了怎么翻"；现在只收
 * `favorite` 这一个布尔 + 回调，记录本身由调用方闭包（`<FavoriteCell />` 统一做）。
 */
import { StarFilled, StarOutlined } from "@ant-design/icons";
import { Button, Tooltip } from "antd";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";

interface Props {
  /** 这一条当前是否已收藏（乐观更新后的值）。 */
  favorite: boolean;
  /** 这一条的收藏请求在飞：只标 `aria-busy`，不禁用（重复点击由在飞集合拦截，L-03）。 */
  busy?: boolean;
  /** 这一条的收藏请求在飞（按钮转圈）。 */
  loading?: boolean;
  /** 批量选择态：本按钮禁用。 */
  disabled?: boolean;
  /** 透传给按钮的测试标识（外部简历动作条等需要按 testid 定位）。 */
  dataTestId?: string;
  onToggle: () => void;
}

export default function ResumeFavoriteButton({
  favorite,
  busy = false,
  loading = false,
  disabled = false,
  dataTestId,
  onToggle,
}: Props) {
  // 模块级 `t()` 不会跟着语言切换重渲染：这里订阅一次 locale（本仓其它卡片同做法）。
  useLocale();
  const label = favorite ? t("resumes.list.favoriteRemove") : t("resumes.list.favoriteAdd");
  return (
    <Tooltip title={favorite ? t("resumes.list.unfavorite") : t("resumes.list.favoriteAdd")}>
      <Button
        type="text"
        aria-label={label}
        aria-pressed={favorite}
        aria-busy={busy || undefined}
        loading={loading}
        disabled={disabled || undefined}
        data-testid={dataTestId}
        icon={
          favorite ? (
            <StarFilled
              style={{
                // 禁用态不保留强调色：按钮变灰、星还是金黄色，看着仍然像可以点。
                color: disabled ? undefined : "var(--rf-favorite)",
              }}
            />
          ) : (
            <StarOutlined />
          )
        }
        onClick={onToggle}
      />
    </Tooltip>
  );
}
