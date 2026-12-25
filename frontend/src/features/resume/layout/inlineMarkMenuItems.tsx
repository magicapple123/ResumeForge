// SPDX-License-Identifier: Apache-2.0
/**
 * 行内格式右键菜单的**菜项目录**（加粗 / 字号 / 颜色 / 链接 / 清除格式 + 复制 / 全选 + AI）。
 *
 * 从 `InlineMarkContextMenu.tsx` 拆出（ISSUE-010）：菜单接入「AI 润色 / 写作增强」后
 * 组件行数逼近 500 行硬闸门，格式项与 AI 项分开构建，组件只留渲染与事件分发。
 * 这里只声明条目外观，点击行为仍由组件的 `onClick` 按 key 分发。
 */
import type { MenuProps } from "antd";
import { t } from "../../../i18n";
import { COLOR_PRESETS, INLINE_SIZE_STEPS } from "./inlineMarks";

/**
 * 子菜单弹层被 antd portal 到 body、不在 `.rf-inline-mark-menu` 子树内（实测
 * `inside: false`），根菜单的收口选择器够不到。给字号 / 颜色两个子菜单弹层挂同一个
 * `popupClassName`，由 `inline-mark-menu.css` 同源收口紧凑档。
 */
const SUBMENU_POPUP_CLASS = "rf-inline-mark-menu-popup";

function sizeItems(): NonNullable<MenuProps["items"]> {
  const steps = INLINE_SIZE_STEPS.map((step) => ({
    key: `size:${step}`,
    label: `${Math.round(step * 100)}%`,
  }));
  return [
    ...steps.slice(0, 2),
    { key: "size:clear", label: t("typography.inline.sizeClear") },
    ...steps.slice(2),
  ];
}

/** 加粗 / 字号 / 颜色 / 插入链接… / 分隔线 / 清除行内格式。 */
export function buildFormatItems(): NonNullable<MenuProps["items"]> {
  return [
    { key: "bold", label: t("typography.inline.bold") },
    {
      key: "size",
      label: t("typography.inline.size"),
      popupClassName: SUBMENU_POPUP_CLASS,
      children: sizeItems(),
    },
    {
      key: "color",
      label: t("typography.inline.color"),
      popupClassName: SUBMENU_POPUP_CLASS,
      children: [
        ...COLOR_PRESETS.map((hex) => ({
          key: `color:${hex}`,
          label: (
            <span>
              <span
                aria-hidden="true"
                style={{
                  display: "inline-block",
                  width: 10,
                  height: 10,
                  borderRadius: 2,
                  marginRight: 6,
                  background: hex,
                }}
              />
              {hex}
            </span>
          ),
        })),
        { key: "color:clear", label: t("typography.inline.colorClear") },
      ],
    },
    { key: "link", label: t("typography.inline.linkMenu") },
    { type: "divider" as const },
    { key: "clear", label: t("typography.inline.clearMarks") },
  ];
}

/**
 * 整份菜单：复制 / 全选 → 分隔线 → 格式项 → 分隔线 → 写作增强（有简历作用域才出现）→ AI 润色。
 *
 * 文案复用划词菜单既有 key（`writing.contextMenu.copy / selectAll / aiPolish`、
 * `writing.menu.entry`），不新增重复语言包条目。
 */
export function buildMenuItems(hasWritingScope: boolean): NonNullable<MenuProps["items"]> {
  return [
    { key: "copy", label: t("writing.contextMenu.copy") },
    { key: "selectAll", label: t("writing.contextMenu.selectAll") },
    { type: "divider" as const },
    ...buildFormatItems(),
    { type: "divider" as const },
    ...(hasWritingScope ? [{ key: "writing", label: t("writing.menu.entry") }] : []),
    { key: "aiPolish", label: t("writing.contextMenu.aiPolish") },
  ];
}
