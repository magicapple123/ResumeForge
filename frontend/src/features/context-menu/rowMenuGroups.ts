// SPDX-License-Identifier: Apache-2.0
/**
 * 岗位广场 / 简历中心的语义子菜单预设（2026-12-03）。
 *
 * 只在这两个页面的行菜单"紧凑行高也放不下"时才生效（见 `rowMenuLayout.chooseRowMenuLayout`），
 * 正常窗口完全走原来的平铺首层——这里只是矮窗口的兜底结构，不是新的一级菜单。
 *
 * 为什么是函数而不是常量：标题必须**渲染期**取 `t()`，切语言时菜单标题才会跟着变；
 * 模块级常量会把首次渲染的语言固化下来（本仓的既有坑）。
 *
 * 键名与各页 action builder 里的 `key` 一一对应；对不上的键会被 `applyRowMenuGroups`
 * 静默丢弃，所以批量模式那套动作（`bulkActions`）在矮窗口里仍是平铺，不会出现空子菜单。
 */

import { t } from "../../i18n";
import type { RowMenuGroupSpec } from "./rowMenuLayout";

/**
 * 岗位广场整行右键（`JobTable.contextActions`）。
 *
 * 「简历操作」收 5 项：从岗位出发产生/查看材料是一类动作；「编辑信息」收 2 项：
 * 复制与编辑都是对这条岗位记录本身动手。留下的平铺项是「批量选择」「详情」
 * 「添加到求职进度」与红色的「删除」——最高频与最危险的两端不该藏进子菜单。
 */
export function jobRowMenuGroups(): RowMenuGroupSpec[] {
  return [
    {
      key: "resume-actions",
      label: t("jobTable.menuGroup.resume"),
      keys: ["generate", "write", "external-resume", "resumes", "resume-graph"],
    },
    {
      key: "edit-info",
      label: t("jobTable.menuGroup.edit"),
      keys: ["copy", "note", "edit"],
    },
  ];
}

/**
 * 简历中心单条行右键（平铺表行 / 卡片 / 单版本组行 / 版本行共用 `resumeRowMenuItems`）。
 *
 * 「简历操作」= 预览、对比、收藏；「编辑信息」= 重命名、备注。「复制」「在岗位广场
 * 打开」留在平铺层：它们在原次序里夹在两组之间，`applyRowMenuGroups` 会让它们原地不动。
 */
export function resumeRowMenuGroups(): RowMenuGroupSpec[] {
  return [
    {
      key: "resume-actions",
      label: t("resumes.list.menuGroup.resume"),
      keys: ["preview", "diff", "favorite"],
    },
    {
      key: "edit-info",
      label: t("resumes.list.menuGroup.edit"),
      keys: ["rename", "note"],
    },
  ];
}
