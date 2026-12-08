// SPDX-License-Identifier: Apache-2.0
/**
 * 折叠视图的列定义（方案 A「岗位分区列表」，2026-11-26；#13 尺寸 / #15 收藏列 2026-11-27）。
 *
 * 六列：岗位 / 简历（两行身份）｜收藏｜最近更新｜投递｜操作。原来那张表的病根都在这里：
 *
 * - 第一列表头写「简历标题」，多版本组里渲染的却是岗位名 —— 现在列名叫「岗位 / 简历」，
 *   单元格按"这一行是什么"自己决定主身份。
 * - 多版本组的「目标岗位」列是空的（只有 `versionCount === 1` 才给 Tag），一大块白。
 *   现在岗位名就是主身份、公司进副行，不再有空的整列。
 * - 列内重复文案（「最近更新 {time}」上方表头已经叫「最近更新」）—— 现在只渲染时间值，
 *   数字用 `tabular-nums` 纵向对齐；投递 0 次显示 `—` 而不是"投递过 0 次"。
 *
 * 排序是**本地组级**的（`utils/groupSort`）：三态列头、默认态不显示箭头，与岗位广场
 * 同一套交互，但排序对象是"组"而不是"简历"。服务端排序仍由平铺表与数据层使用。
 * 第一列的显式排序键是**公司**（#3，2026-12-04）：按岗位名排会把同一家公司的岗位打散，
 * 而用户看这一列时想的是"这家公司我还有哪些岗位的版本"。列标题仍是「岗位 / 简历」。
 *
 * 岗位名是 `CtrlClickJobLink`（#5）：普通点击留在列表，Ctrl＋单击才去岗位详情，
 * 显式出口仍是行菜单里的「在岗位广场打开」。
 *
 * 文件名小写开头是有意的：本模块导出的是**纯构造函数**（`buildGroupedColumns`），
 * 在里面调 `t()` 是替调用方取文案，由 `ResumeGroupedTable` 的 `useLocale()` 负责订阅
 * 语言变化（见 `src/i18n/localeSubscription.test.ts` 里 `isComponentFile` 的说明）。
 */
import { Button, Tag, Typography } from "antd";
import type { TableColumnsType } from "antd";
import { CtrlClickJobLink } from "../../components/common/CtrlClickJobLink";
import { t } from "../../i18n";
import { formatDateTime } from "../../utils/format";
import { groupSortDirections, groupSortOrderFor, type GroupSortState } from "../../utils/groupSort";
import type { ResumeGroup } from "../../features/resume/list/resumeGroups";
import type { GroupGridLayout } from "./resumeGroupLayout";
import type { GroupMenuContext } from "./resumeGroupMenu";
import { GroupExpandButton, GroupRowActions } from "./groupRowInteraction";
import { buildFavoriteColumn, FavoriteCell } from "./resumeFavoriteColumn";
import GroupFavoriteBadge from "./GroupFavoriteBadge";

/**
 * 列定义入参。
 *
 * **只放会影响列结构的东西**（#05）：`layout`（这一宽度下可见哪些列、每列多宽）与
 * `groupSortState`。展开状态通过 `GroupExpandProvider` 交给 `GroupExpandButton` /
 * `GroupRowActions` 自行订阅；多选态通过 `SelectionModeProvider` 交给动作格与收藏格（#6）——
 * 这里放 `isExpanded` / `selecting` 的话，每次展开或切多选都会让 `columns` 换引用、整表重建。
 */
export interface GroupedColumnArgs {
  menuCtx: GroupMenuContext;
  groupSortState: GroupSortState;
  onGroupSortChange: (next: GroupSortState) => void;
  setPreviewId: (id: number) => void;
  /**
   * 容器宽驱动的列布局（条目 7）：`visible` 决定下发哪些列、`widths` 是每列实际宽度。
   * 父表列宽与版本行栅格共用这一份，改一次不会错位。
   */
  layout: GroupGridLayout;
}

/** 多版本组 / 单版本组 / 通用简历的主身份都是"岗位名或简历标题"，副行各有各的写法。 */
function identityOf(group: ResumeGroup): { primary: string; secondary: string } {
  if (group.jobId === null)
    return { primary: group.latest.title, secondary: group.latest.job_title };
  return { primary: group.jobTitle || `#${group.jobId}`, secondary: group.company };
}

/**
 * 第一列：两行身份 + 自绘展开按钮。
 *
 * 三档渲染：
 * - 多版本组：主行岗位名（**Ctrl＋单击**去岗位详情，#5）+「N 个版本」chip；副行「公司 · 最新版本 {标题}」。
 * - 单版本组：主行岗位名（同上）；副行「公司 · 该版本标题」（→ 详情）。
 * - 通用简历（无 job_id）：主行简历标题（→ 自己的详情）；副行「通用简历」tag + 求职意向。
 *
 * ## 岗位名为什么曾是纯文本、现在又有了点击（R25 → #5，2026-12-04）
 *
 * R25 把岗位名从 `Button type="link"` 降成纯文本，因为"想看清岗位名的人点一下就整页被带走"。
 * #5 恢复了一个**带修饰键**的入口而不是恢复那个缺陷：普通点击仍然什么都不做（可以照旧
 * 冒泡给组头展开），只有 Ctrl／Cmd＋单击才 `navigate('/jobs?job_id=…')`，并挡住默认的
 * "新标签打开"。显式出口（行菜单的「在岗位广场打开」）继续保留，等于多一种更慢但好发现的路。
 *
 * 通用简历的主行仍是按钮：它打开的**就是这一行自己的详情**（不离开上下文），
 * 与"被带走"是两件事。副行里最新版本的标题也保留详情入口。
 */
function groupIdentity(group: ResumeGroup, args: GroupedColumnArgs) {
  const { setPreviewId } = args;
  const { primary, secondary } = identityOf(group);
  const isGeneral = group.jobId === null;
  const stacked = group.versionCount > 1;

  /**
   * 展开按钮占位：单版本组没有"展开"这回事，但箭头位仍要留出来，
   * 否则同列里带箭头与不带箭头的岗位名左缘差 20px，读起来像两级缩进。
   *
   * 按钮本体（`GroupExpandButton`）自行订阅展开上下文：展开状态变化时只重渲染这一个
   * 按钮，不会让 `columns` 换引用（#05）。命名口径见 `groupRowInteraction.tsx`。
   */
  const expandSlot = stacked ? (
    <GroupExpandButton groupKey={group.key} />
  ) : (
    <span className="rf-group-expand-placeholder" aria-hidden="true" />
  );

  const primaryNode = isGeneral ? (
    <Button
      type="link"
      className="table-text-link rf-group-identity-name"
      onClick={() => setPreviewId(group.latest.id)}
    >
      {primary}
    </Button>
  ) : (
    // 有效岗位 id 才给 Ctrl＋单击入口；没有 id 的组（不会走到这里）与岗位已删的情况
    // 一律纯文本，死链比没有链接更糟（#5 的验收口径）。
    <CtrlClickJobLink
      jobId={group.jobId as number}
      className="table-text-link rf-group-identity-name rf-group-job-link"
      onOpen={args.menuCtx.openJob}
    >
      {primary}
    </CtrlClickJobLink>
  );

  return (
    <div className="rf-group-identity">
      <div className="rf-group-identity-main">
        {expandSlot}
        {primaryNode}
        {stacked ? (
          <Tag className="rf-group-count">
            {t("resumesPage.list.group.versionCount", { count: group.versionCount })}
          </Tag>
        ) : null}
      </div>
      <div className="rf-group-identity-sub">
        {isGeneral ? (
          <>
            <Tag color="purple">{t("resumes.list.general")}</Tag>
            {secondary ? <span>{t("resumes.list.intent", { job: secondary })}</span> : null}
          </>
        ) : (
          <>
            {secondary ? (
              <>
                <span>{secondary}</span>
                <span className="rf-group-dot">·</span>
              </>
            ) : null}
            {stacked ? (
              <span>
                {t("resumesPage.list.group.latestVersion", { title: group.latest.title })}
              </span>
            ) : (
              <Button
                type="link"
                className="table-text-link"
                onClick={() => setPreviewId(group.latest.id)}
              >
                {group.latest.title}
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/**
 * 操作列：入参只有 `menuCtx` 与多选态；多版本组的「展开 / 收起」由 `GroupRowActions`
 * 内部订阅展开上下文（#05），这里不再需要 `isExpanded`。
 */
function groupActions(group: ResumeGroup, args: GroupedColumnArgs) {
  return <GroupRowActions group={group} menuCtx={args.menuCtx} />;
}

/** 列定义：可见性与每列宽度都来自 `layout`（`fitColumns` 的结果），顺序固定。 */
export function buildGroupedColumns(args: GroupedColumnArgs): TableColumnsType<ResumeGroup> {
  const { groupSortState, layout } = args;

  /**
   * 三态列头：升 → 降 → 取消回默认。默认态不显示箭头（`groupSortOrderFor` 返回 null），
   * 所以不会出现"表头永远高亮、而「恢复默认排序」按钮却是灰的"这种自相矛盾。
   */
  const sortProps = (
    columnKey: "company" | "updated" | "delivery",
    hintKey:
      | "resumesPage.list.sort.company"
      | "resumesPage.list.sort.updated"
      | "resumesPage.list.sort.delivery",
  ) => ({
    sorter: true as const,
    sortOrder: groupSortOrderFor(columnKey, groupSortState),
    sortDirections: groupSortDirections(columnKey),
    showSorterTooltip: { title: t(hintKey) },
  });

  const columns: TableColumnsType<ResumeGroup> = [];

  /**
   * 收藏列（#15 / #17；L-04）：多版本组行渲染只读聚合徽标（0 / 部分 / 全部），不再一键
   * 收藏 `latest`；单版本组行与平铺表、版本行一样仍是可点的 `FavoriteCell`。展开后每个
   * 版本各有自己的星星（同一列、同一竖线）。
   *
   * 它排在身份列之前（#17）：与岗位广场、平铺表一致，第一列就是收藏。它不参与排序
   * （`sorter` 缺省）：排序是组级的，按"有没有收藏"排队会把组打散成
   * "收藏过的版本最近更新"这种说不清的次序。
   *
   * 极窄容器下它是第一批被收掉的列（`priority 1`）：每行的右键菜单里同样有收藏动作。
   */
  if (layout.visible.has("favorite")) {
    columns.push(
      buildFavoriteColumn<ResumeGroup>(
        (group) => group.latest,
        (group) =>
          group.versionCount > 1 ? (
            <GroupFavoriteBadge count={group.favoriteCount} total={group.versionCount} />
          ) : (
            <FavoriteCell record={group.latest} />
          ),
      ),
    );
  }

  columns.push({
    title: t("resumesPage.list.column.titleJob"),
    // 列 key 用 `company`（#3）：antd 把 `columnKey` 原样回传给 `onChange`，而组级排序
    // 状态按 key 查字段表——key 留在 `identity` 会让这一列的箭头点不动。
    //
    // **不写 width**：身份列是唯一的弹性列，`tableLayout: fixed` 下它吃掉剩余空间，
    // 内部靠省略号收缩（见 `resumeGroupLayout.ts` 文件头）。`layout.widths.identity`
    // 只用于求解"这一宽度下会不会挤掉别的列"，不作为列宽下发。
    key: "company",
    ...sortProps("company", "resumesPage.list.sort.company"),
    render: (_, group) => groupIdentity(group, args),
  });

  if (layout.visible.has("note")) {
    // 组行显示组内**最新版本**的备注（与「最近更新」列的取值版本一致）；空备注给破折号。
    columns.push({
      title: t("resumes.list.column.note"),
      key: "note",
      width: layout.widths.note,
      render: (_, group) =>
        group.latest.note ? (
          <Typography.Text
            type="secondary"
            className="rf-group-note"
            ellipsis={{ tooltip: group.latest.note }}
          >
            {group.latest.note}
          </Typography.Text>
        ) : (
          <span className="rf-group-empty">—</span>
        ),
    });
  }

  columns.push({
    title: t("resumes.list.column.lastUpdated"),
    key: "updated",
    width: layout.widths.updated,
    ...sortProps("updated", "resumesPage.list.sort.updated"),
    render: (_, group) =>
      group.latestUpdatedAt ? (
        <span className="rf-group-num">{formatDateTime(group.latestUpdatedAt)}</span>
      ) : (
        <span className="rf-group-empty">—</span>
      ),
  });

  if (layout.visible.has("delivery")) {
    columns.push({
      title: t("resumes.list.column.delivery"),
      key: "delivery",
      width: layout.widths.delivery,
      ...sortProps("delivery", "resumesPage.list.sort.delivery"),
      render: (_, group) =>
        group.deliveryCount > 0 ? (
          <span className="rf-group-num">
            {t("resumesPage.list.group.deliveryCount", { count: group.deliveryCount })}
          </span>
        ) : (
          <span className="rf-group-empty">—</span>
        ),
    });
  }

  columns.push({
    title: t("resumes.list.column.actions"),
    key: "actions",
    // 操作列可能与身份列同时成为"必显"，它的宽度直接取求解结果（min = ideal，不会被压）。
    width: layout.widths.actions,
    align: "right",
    render: (_, group) => <span className="rf-group-actions">{groupActions(group, args)}</span>,
  });

  return columns;
}
