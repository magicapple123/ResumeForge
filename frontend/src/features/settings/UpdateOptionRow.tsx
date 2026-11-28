// SPDX-License-Identifier: Apache-2.0
/**
 * 「标签 + 说明在左、控件在右」的偏好行（#4）。
 *
 * 设置页的通行排法是「文字在左、开关在右」（`NotificationsCard` 那一套），而更新卡
 * 原来的「更新提醒」是开关在左、说明另起一行，并且紧贴 32px 主按钮，控件层级很乱。
 * 两颗与更新有关的开关（更新提醒 / 后台下载）统一走这一行，主按钮区与偏好区分开。
 */
import { Typography } from "antd";
import type { ReactNode } from "react";

interface Props {
  /** 开关的名字，同时作为读屏名的唯一来源由调用方传给控件。 */
  label: string;
  /** 可选说明：解释「关掉之后会怎样」，不与名字挤在同一行。 */
  hint?: string;
  control: ReactNode;
}

export default function UpdateOptionRow({ control, hint, label }: Props) {
  return (
    <div className="update-option-row">
      <div className="update-option-row__text">
        <Typography.Text strong>{label}</Typography.Text>
        {hint ? (
          <Typography.Text type="secondary" className="update-option-row__hint">
            {hint}
          </Typography.Text>
        ) : null}
      </div>
      {control}
    </div>
  );
}
