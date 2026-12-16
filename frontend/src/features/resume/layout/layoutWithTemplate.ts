// SPDX-License-Identifier: Apache-2.0
/**
 * 切换模板的纯计算（#7）：默认重置与旧模板画框绑定的微调，保留与模板无关的绝对尺寸。
 *
 * 为什么必须清 `photo_offset_x / photo_offset_y / photo_crop`：偏移与裁剪是相对**旧模板
 * 照片框**设的（elegant 照片在左、其余在右；方框与竖框取景不同），原样带到新模板会直接
 * 偏位或裁错。边框粗细 / 颜色 / 圆角与新的绝对尺寸键（`photo_*_em`、`name_size_em`、
 * `section_title_size_em`、`entry_gap_em`）都与模板无关，保留。
 *
 * 用户若确实想连偏移/裁剪一起保留，走 `{ keepFineTuning: true }`（图库/试用的勾选项）。
 */
import type { ResumeFormatConfig, ResumeLayout } from "../../../types";
import {
  CLASSIC_TEMPLATE_SIZE_DEFAULTS,
  normalizeFormatConfigForTemplate,
  type TemplateSizeDefaults,
} from "../../../utils/resumeAbsoluteSize";

export const TEMPLATE_FINE_TUNING_KEYS = [
  "photo_offset_x",
  "photo_offset_y",
  "photo_crop",
] as const;

export interface TemplateSwitchOptions {
  /** 保留偏移与裁剪（默认 false = 重置）。 */
  keepFineTuning?: boolean;
  /**
   * 切换前模板的基准值（`templateSizeDefaults(旧 template, catalog.template_layouts)`）。
   * 旧数据只有 `photo_scale` / `name_scale` 等系数键时，用它换算成绝对 em 再切，
   * 否则切模板后实际尺寸仍会变。缺省按经典基准（测试/旧调用）。
   */
  templateDefaults?: TemplateSizeDefaults;
}

export function layoutWithTemplate(
  layout: ResumeLayout,
  nextTemplate: string,
  options: TemplateSwitchOptions = {},
): ResumeLayout {
  // 先把旧系数键迁成绝对新键（基于**旧模板**基准），旧数据切模板后尺寸才不变。
  const rest: Record<string, unknown> = {
    ...normalizeFormatConfigForTemplate(
      layout.format_config,
      options.templateDefaults ?? CLASSIC_TEMPLATE_SIZE_DEFAULTS,
    ),
  };
  if (!options.keepFineTuning) {
    for (const key of TEMPLATE_FINE_TUNING_KEYS) delete rest[key];
  }
  return { ...layout, template: nextTemplate, format_config: rest as ResumeFormatConfig };
}
