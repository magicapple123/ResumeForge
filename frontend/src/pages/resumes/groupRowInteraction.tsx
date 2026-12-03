// SPDX-License-Identifier: Apache-2.0
/**
 * 折叠视图里**依赖展开状态**的三处交互（#05，2026-11-27）。
 *
 * 这三处原来都是列定义里的纯函数调用：`isExpanded(key)` 闭包着 `expandedKeys`，于是
 * 展开/收起会让 `columns` 换引用、antd 整表重建。现在它们各自是小组件，只订阅
 * `GroupExpandProvider`：展开状态变化时**只有它们重渲染**，列定义保持同一份引用。
 *
 * 三处分别是：
 * 1. `GroupExpandButton`：身份格里的自绘箭头（`aria-expanded` / `aria-controls`）；
 * 2. `GroupRowActions`：多版本组行操作列里的「展开 / 收起」主按钮 + 组级次级动作；
 * 3. `GroupRowMenu`：整行右键菜单（多版本组给组级三项，单版本组给与平铺行一致的一份）。
 *
 * 文案用模块级 `t()` 替调用方取；各自订阅 `useLocale()`，切换语言时不必等整张表重渲染。
 */
import type { ReactNode } from "react";
import { RowActions, RowContextMenu, type RowActionItem } from "../../components/common/RowActions";
import { resumeRowMenuGroups } from "../../features/context-menu/rowMenuGroups";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import type { ResumeGroup } from "../../features/resume/list/resumeGroups";
import { groupVersionsRegionId, useGroupExpand } from "./groupExpandContext";
import { useSelectionMode } from "./selectionModeContext";
import { copyMenuFor } from "./resumeRowCopyActions";
import {
  batchSelectFor,
  groupRowActions,
  groupSecondaryActions,
  groupToggleAction,
  singleRowActions,
  type GroupMenuContext,
} from "./resumeGroupMenu";
import { primaryActionsFor, secondaryActionsFor } from "./resumeTableActions";

/**
 * 身份格里的展开箭头（R1 第五条：独立展开列已去掉，箭头自绘）。
 *
 * 只对多版本组渲染；单版本组的位置由 `resumeGroupedColumns` 的占位 span 补上，
 * 否则同列里带箭头与不带箭头的岗位名左缘会差 26px。
 *
 * 同一行里还有操作列的「展开 N 个版本」文字按钮，两者都叫「展开 3 个版本」会让
 * `getByRole("button", { name })` 无法唯一定位，所以箭头用「展开版本 / 收起版本」
 * （版本数由紧跟其后的 chip 说明）。
 */
export function GroupExpandButton({ groupKey }: { groupKey: string }) {
  useLocale();
  const { isExpanded, toggleGroup } = useGroupExpand();
  const expanded = isExpanded(groupKey);
  const label = expanded ? t("resumes.list.group.collapse") : t("resumes.list.group.expand");
  return (
    <button
      type="button"
      className="rf-group-expand"
      aria-expanded={expanded}
      aria-controls={groupVersionsRegionId(groupKey)}
      aria-label={label}
      title={label}
      onClick={() => toggleGroup(groupKey)}
    >
      <span className="rf-group-expand-icon" aria-hidden="true" />
    </button>
  );
}

/**
 * 操作列：多版本组 = 展开/收起 + 组级三项；单版本组 = 与平铺行同一份主/次动作。
 *
 * 多版本分支订阅展开状态（按钮文案与动作方向随它变）；单版本分支不订阅——它本来就
 * 与展开无关，多订阅一次只会白白重渲染。
 */
export function GroupRowActions({
  group,
  menuCtx,
}: {
  group: ResumeGroup;
  menuCtx: GroupMenuContext;
}) {
  useLocale();
  // 多选态订阅上下文（#6）：切多选只重渲染动作格，不换列定义。
  const selecting = useSelectionMode();
  return group.versionCount > 1 ? (
    <StackedGroupActions group={group} menuCtx={menuCtx} selecting={selecting} />
  ) : (
    <RowActions
      primary={primaryActionsFor(group.latest, menuCtx.deps)}
      more={[
        // 与整行右键同一份语义（进多选 + 勾上这一行），不是裸的 `enterSelecting`。
        batchSelectFor(group.latest, menuCtx),
        copyMenuFor(group.latest, menuCtx.toast),
        ...secondaryActionsFor(group.latest, menuCtx.deps),
      ]}
      disabled={selecting}
    />
  );
}

/** 多版本组行的操作按钮：拆出来只为了让它成为展开上下文的订阅者（见文件头）。 */
function StackedGroupActions({
  group,
  menuCtx,
  selecting,
}: {
  group: ResumeGroup;
  menuCtx: GroupMenuContext;
  selecting: boolean;
}) {
  const expand = useGroupExpand();
  return (
    <RowActions
      primary={[groupToggleAction(group, expand)]}
      more={groupSecondaryActions(group, menuCtx)}
      disabled={selecting}
    />
  );
}

/**
 * 整行右键菜单。多版本组：组级三项（展开/收起 + 去岗位广场 + 复制）；单版本组与
 * 版本行：与平铺行完全一致的一整份清单。多选态下一律换成批量动作。
 */
export function GroupRowMenu({
  group,
  menuCtx,
  batchActions,
  children,
}: {
  group: ResumeGroup;
  menuCtx: GroupMenuContext;
  batchActions: RowActionItem[];
  children: ReactNode;
}) {
  const selecting = useSelectionMode();
  return group.versionCount > 1 ? (
    <StackedGroupMenu
      group={group}
      menuCtx={menuCtx}
      selecting={selecting}
      batchActions={batchActions}
    >
      {children}
    </StackedGroupMenu>
  ) : (
    <RowContextMenu
      items={selecting ? batchActions : singleRowActions(group.latest, menuCtx)}
      adaptive
      groups={resumeRowMenuGroups()}
      menuClassName="rf-resumes-row-menu"
    >
      {children}
    </RowContextMenu>
  );
}

/** 多版本组行的右键菜单：同样需要订阅展开状态来求值「展开 / 收起」。 */
function StackedGroupMenu({
  group,
  menuCtx,
  selecting,
  batchActions,
  children,
}: {
  group: ResumeGroup;
  menuCtx: GroupMenuContext;
  selecting: boolean;
  batchActions: RowActionItem[];
  children: ReactNode;
}) {
  useLocale();
  const expand = useGroupExpand();
  return (
    <RowContextMenu items={selecting ? batchActions : groupRowActions(group, menuCtx, expand)}>
      {children}
    </RowContextMenu>
  );
}
