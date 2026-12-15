// SPDX-License-Identifier: Apache-2.0
/**
 * 行内格式工具条的颜色控件（从 `InlineMarkButtons.tsx` 拆出，守住 500 行预算）。
 *
 * DF-5 → ISSUE-007：触发器仍是中性自绘图标（不再恒显红块）；只有选区确有统一自定义色时
 * 才在按钮里加一枚真实 hex 小色点，无选区/混合时保持中性 `currentColor`。
 * `defaultValue` 只决定取色面板的初值。
 */
import { Button, ColorPicker, Tooltip } from "antd";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import { COLOR_PRESETS } from "./inlineMarks";
import PaletteGlyph from "./PaletteGlyph";
import type { ToolbarView } from "./inlineMarkToolbarView";

interface InlineMarkColorControlProps {
  view: ToolbarView["color"];
  disabled: boolean;
  onChange: (color: { toHexString(): string }) => void;
  onClear: () => void;
}

export default function InlineMarkColorControl({
  view,
  disabled,
  onChange,
  onClear,
}: InlineMarkColorControlProps) {
  useLocale();
  return (
    <Tooltip title={view.tooltip}>
      <span>
        <ColorPicker
          size="small"
          disabled={disabled || undefined}
          defaultValue="#111111"
          allowClear
          disabledAlpha
          presets={[{ label: t("typography.inline.colorPresets"), colors: [...COLOR_PRESETS] }]}
          onChange={onChange}
          onClear={onClear}
        >
          <Button
            size="small"
            type="text"
            className="rf-inline-mark-btn"
            icon={<PaletteGlyph />}
            aria-label={view.ariaLabel}
            aria-pressed={
              view.state === "active" ? "true" : view.state === "mixed" ? "mixed" : "false"
            }
            data-state={view.state}
            disabled={disabled}
            onMouseDown={(event) => event.preventDefault()}
          >
            {view.colorHex ? (
              <span
                className="rf-inline-mark-color-dot"
                data-color={view.colorHex}
                style={{ background: view.colorHex }}
                aria-hidden="true"
              />
            ) : null}
          </Button>
        </ColorPicker>
      </span>
    </Tooltip>
  );
}
