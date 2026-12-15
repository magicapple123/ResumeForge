// SPDX-License-Identifier: Apache-2.0
/**
 * 行内格式工具条的单枚图标按钮（ISSUE-007：三态 + 徽标 / 色点 + tooltip 带当前值）。
 *
 * 抽成独立子组件只为守住 500 行预算与把"按钮怎么画"从"状态从哪来"分开：状态模型在
 * `inlineMarkToolbarView.ts`，点击行为仍在 `InlineMarkButtons.tsx`。
 */
import { Button, Tooltip } from "antd";
import type { ReactNode } from "react";
import { stateToPressed, type ButtonState } from "./inlineMarkToolbarView";

export default function MarkButton({
  tooltip,
  ariaLabel,
  icon,
  onClick,
  disabled,
  state = "inactive",
  children,
}: {
  tooltip: string;
  ariaLabel: string;
  icon: ReactNode;
  onClick?: () => void;
  disabled: boolean;
  state?: ButtonState;
  children?: ReactNode;
}) {
  return (
    <Tooltip title={tooltip}>
      <Button
        size="small"
        type="text"
        className="rf-inline-mark-btn"
        icon={icon}
        aria-label={ariaLabel}
        aria-pressed={stateToPressed(state)}
        data-state={state}
        disabled={disabled}
        onClick={onClick}
        onMouseDown={(event) => event.preventDefault()}
      >
        {children}
      </Button>
    </Tooltip>
  );
}
