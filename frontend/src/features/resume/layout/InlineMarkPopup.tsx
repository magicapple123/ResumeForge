// SPDX-License-Identifier: Apache-2.0
/**
 * ISSUE-002：行内右键菜单的弹层外壳（菜单列表 + 链接输入行）。
 *
 * 外壳 flex 列布局：列表区单独滚动，链接行固定在底部随菜单一起夹取；
 * `overflow: visible` 保留，避免父级滚动容器裁掉子菜单 boxShadow。
 */
import { Button, Input, Space } from "antd";
import type { RefObject, ReactNode } from "react";
import type { CSSProperties } from "react";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import type { InlineMenuPlacement } from "./inlineMarkMenuMeasure";

interface Props {
  popupRef: RefObject<HTMLDivElement | null>;
  /** linkMode 链接输入行：实测高度供落点从外层可用高里扣除（ISSUE-002）。 */
  linkRowRef: RefObject<HTMLDivElement | null>;
  menu: ReactNode;
  linkMode: boolean;
  url: string;
  placed: boolean;
  placement: InlineMenuPlacement | null;
  onUrlChange: (value: string) => void;
  onConfirmLink: () => void;
}

export function InlineMarkPopup({
  popupRef,
  linkRowRef,
  menu,
  linkMode,
  url,
  placed,
  placement,
  onUrlChange,
  onConfirmLink,
}: Props) {
  useLocale();
  return (
    <div
      ref={popupRef}
      className="rf-inline-mark-popup"
      data-placement={placement?.side ?? "below"}
      style={
        {
          ...(placed ? undefined : { visibility: "hidden" }),
          // 0px 限高会把菜单列表整块塌掉（R7 闪烁窗口）：限高非正时不写变量，交由 CSS 兜底。
          ...(placement && placement.maxHeight > 0
            ? { "--rf-inline-menu-max-h": `${placement.maxHeight}px` }
            : {}),
        } as CSSProperties
      }
    >
      {/* I-25：菜单项 mousedown 会夺走输入框焦点、选区随之消失（点完「加粗」没反应）。
          在菜单容器上拦住默认行为；链接输入框在容器外，不受影响。 */}
      <div onMouseDown={(event) => event.preventDefault()}>{menu}</div>
      {linkMode ? (
        <Space ref={linkRowRef} size={6} style={{ padding: "6px 8px" }}>
          <Input
            size="small"
            autoFocus
            value={url}
            placeholder={t("typography.inline.linkPlaceholder")}
            aria-label={t("typography.inline.linkPlaceholder")}
            onChange={(event) => onUrlChange(event.target.value)}
            onPressEnter={onConfirmLink}
          />
          <Button size="small" type="primary" onClick={onConfirmLink}>
            {t("typography.inline.linkApply")}
          </Button>
        </Space>
      ) : null}
    </div>
  );
}
