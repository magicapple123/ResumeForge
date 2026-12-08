// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历表格的列定义（从 `ExternalResumeFileTable.tsx` 抽出）。
 *
 * 两个原因：
 *
 * 1. 表格主文件贴 500 行硬线（`backend/tests/test_file_size_budget.py`），四档伸缩要接线；
 * 2. 列宽与 `priority` 放在一起才看得出"这列为什么可收"——`EXTERNAL_COLUMN_SPECS` 是
 *    这张表窄宽度策略的唯一事实源，`scroll.x` 由它算出来，不再写死。
 *
 * 列宽口径（Q9 加备注后七列，合计 1156）与前一位维护者一致：
 * 48 + 260 + 232 + 180 + 128 + 128 + 180 = 1156。
 */
import type { TableColumnsType } from "antd";
import type { ReactNode } from "react";
import type { ExternalResumeItem, ExternalResumeUnit } from "../../api/externalResumes";
import { RowActions } from "../../components/common/RowActions";
import ResumeFavoriteButton from "../../components/common/ResumeFavoriteButton";
import { ExternalResumeFileCell } from "../../features/external-resume/ExternalResumeFileCell";
import {
  EXTERNAL_NOTE_COL_WIDTH,
  ExternalResumeNoteCell,
} from "../../features/external-resume/ExternalResumeNoteCell";
import { ExternalResumeGroupCell } from "../../features/external-resume/ExternalResumeGroupCell";
import type { ExternalUnitRow } from "../../features/external-resume/externalResumeUnits";
import type { ColumnFitSpec } from "../../features/tables/columnFit";
import { idealWidthOf } from "../../features/tables/columnFit";
import { t } from "../../i18n";
import { formatDateTime } from "../../utils/format";
import { sortDirectionsFor, sortOrderFor } from "./externalResumeSort";
import type { ExternalSortState } from "./externalResumeSort";
import {
  buildPrimaryActions,
  buildRowMenu,
  jobCell,
  type ExternalRowActionDeps,
} from "./externalResumeRowActions";
import { FAVORITE_COLUMN_WIDTH } from "./resumeFavoriteColumn";
import GroupFavoriteBadge from "./GroupFavoriteBadge";

const FILE_COL_WIDTH = 260;
const JOB_COL_WIDTH = 232;
const TIME_COL_WIDTH = 128;
const ACTIONS_COL_WIDTH = 180;

/**
 * 四档伸缩的参数（顺序即列序：同优先级从后往前收）。
 *
 * - `priority 0`：文件、目标岗位、操作。前两列是这张表的存在理由；「操作」列在 `min`
 *   宽下刚好放得下「查看」+「⋯」，再压就点不动了，所以它连压缩余量都不留（min = ideal）。
 * - `priority 1`：上传时间。它是判断"这份是不是新的"的主时间轴，收列时排在备注之后。
 * - `priority 2`：收藏、备注、最近更新。收藏在行菜单里也有同一个动作；备注与「最近更新」
 *   在详情页都能看到——窄容器下先让它们走。
 */
export const EXTERNAL_COLUMN_SPECS: ColumnFitSpec[] = [
  { key: "favorite", ideal: FAVORITE_COLUMN_WIDTH, min: FAVORITE_COLUMN_WIDTH, priority: 2 },
  { key: "file", ideal: FILE_COL_WIDTH, min: 200, priority: 0 },
  { key: "job", ideal: JOB_COL_WIDTH, min: 180, priority: 0 },
  { key: "note", ideal: EXTERNAL_NOTE_COL_WIDTH, min: 148, priority: 2 },
  { key: "created", ideal: TIME_COL_WIDTH, min: TIME_COL_WIDTH, priority: 1 },
  { key: "updated", ideal: TIME_COL_WIDTH, min: TIME_COL_WIDTH, priority: 2 },
  { key: "actions", ideal: ACTIONS_COL_WIDTH, min: 168, priority: 0 },
];

/** 理想总宽：量不到容器宽度时的兜底（宁可全显 + 横滚，也不凭空调走数据列）。 */
export const EXTERNAL_TABLE_IDEAL_WIDTH = idealWidthOf(EXTERNAL_COLUMN_SPECS);

/**
 * 多选态自绘勾选列的宽度（`buildSelectionColumn`）。
 *
 * 它挤占同一块容器宽度，所以并进 specs（`priority 0`：批量操作的唯一入口，不能为省空间
 * 收掉）。并进来之后 `scroll.x` 恒为 `fit.tableWidth`，调用点不必再加一次。
 */
export const EXTERNAL_SELECTION_COL_WIDTH = 40;

/** 多选态的列组：勾选列 + 七列（顺序即列序，勾选列排最前）。 */
export const EXTERNAL_COLUMN_SPECS_WITH_SELECTION: ColumnFitSpec[] = [
  {
    key: "selection",
    ideal: EXTERNAL_SELECTION_COL_WIDTH,
    min: EXTERNAL_SELECTION_COL_WIDTH,
    priority: 0,
  },
  ...EXTERNAL_COLUMN_SPECS,
];

/** 多选态的理想总宽（兜底值要跟着多出来的勾选列增长）。 */
export const EXTERNAL_TABLE_IDEAL_WIDTH_WITH_SELECTION = idealWidthOf(
  EXTERNAL_COLUMN_SPECS_WITH_SELECTION,
);

/**
 * 展开 / 收起的**裁剪容器**（2026-12-08 条目 4）。
 *
 * 子行常驻 DOM 之后，"折叠"不再是"没有这一行"，而是"这一行的内容高度为 0"。
 * 每个数据格里包一层 `display: grid`（`grid-template-rows: 0fr ⇄ 1fr`）：外层是动画
 * 主体，内层 `overflow: hidden` 负责真的裁掉内容。CSS 见 `externalResumeFiles.css`
 * 的 `.rf-expand-cell` 一节——**真假由行上的 `tr.is-open` 决定**，这里只管结构。
 *
 * 之所以每格都包，而不是只包第一格：`<tr>` 的高度是所有单元格里最高的那一格决定的，
 * 只裁一格时行不会塌，动画就变成"字没了、行还在"。
 */
export function CollapseCell({ children }: { children: ReactNode }) {
  return (
    <div className="rf-expand-cell">
      <div className="rf-expand-cell-inner">{children}</div>
    </div>
  );
}

/**
 * 只在"展开组里的子项"外面套 `CollapseCell`。
 *
 * 组头与独立文件行没有折叠态，套上会吃默认的 `0fr`（内容直接不可见）；`render` 里
 * 一个函数同时服务三种行，所以判据写在这里而不是散在每列。
 */
export function withCollapseCell(row: ExternalUnitRow, children: ReactNode): ReactNode {
  return row.kind === "file" && row.child ? <CollapseCell>{children}</CollapseCell> : children;
}

export interface ExternalColumnArgs {
  sortState: ExternalSortState;
  expandedKeys: string[];
  /** 组头「展开 / 收起」按钮（表格里自己构造，带拦截冒泡的语义）。 */
  toggleButton: (unit: ExternalResumeUnit) => ReactNode;
  openJob: (jobId: number) => void;
  /** 文件名点击恒落「原件」页（Q4-A）。 */
  openByContent: (item: ExternalResumeItem) => void;
  pendingFavoriteIds: ReadonlySet<number>;
  /** 多选态：收藏星标与行内动作一并禁用。 */
  selecting: boolean;
  onToggleFavorite: (item: ExternalResumeItem) => void;
  actionDeps: ExternalRowActionDeps;
  /** 本宽度下可见的列 key（`fitColumns` 的结果）；顺序仍按下面的定义走。 */
  visible: ReadonlySet<string>;
  /**
   * 本宽度下每列实际用的宽度（`fitColumns` 的结果）。第 2 档的"按比例压"全靠它：
   * 只过滤列、不改 `width` 的话，`table-layout: fixed` 会按 ideal 把表撑宽，容器照样横滚。
   */
  widths: Record<string, number>;
}

/**
 * 按当前容器宽造列：先全量构造，再按 `visible` 过滤——`fitColumns` 只管"留哪几列"，
 * 列的渲染细节一个都不重复写。
 */
export function buildExternalColumns(args: ExternalColumnArgs): TableColumnsType<ExternalUnitRow> {
  const { sortState, expandedKeys, pendingFavoriteIds, selecting, actionDeps } = args;

  const columns: TableColumnsType<ExternalUnitRow> = [
    {
      // 收藏列（#17）：与简历中心同一列宽、同一零内边距，星标落在同一条竖线的前面。
      // 组头这一格是**只读聚合星标**（三态，`role="img"`，不进 Tab 序）。
      title: t("resumes.list.column.favorite"),
      key: "favorite",
      width: FAVORITE_COLUMN_WIDTH,
      align: "center",
      className: "rf-favorite-cell",
      onHeaderCell: () => ({ className: "rf-favorite-cell" }),
      render: (_, row) =>
        withCollapseCell(
          row,
          row.kind === "group" ? (
            <GroupFavoriteBadge
              count={row.unit.favorite_count ?? 0}
              total={row.unit.total_count}
              namespace="external"
            />
          ) : (
            <ResumeFavoriteButton
              favorite={Boolean(row.file.favorite)}
              loading={pendingFavoriteIds.has(row.file.id) || undefined}
              disabled={pendingFavoriteIds.has(row.file.id) || selecting || undefined}
              onToggle={() => args.onToggleFavorite(row.file)}
            />
          ),
        ),
    },
    {
      title: t("resumesPage.external.column.file"),
      key: "file",
      width: FILE_COL_WIDTH,
      // 不再 `ellipsis`：006 要求长文件名整段换行，省略号会把它压回一行。
      sorter: true,
      sortOrder: sortOrderFor("file", sortState),
      sortDirections: sortDirectionsFor("file"),
      // 组头与组内文件行都吃掉「目标岗位」列：文件行的岗位信息与组头重复，
      // 组头则把「▼ 岗位名 + N 份」放在这一格从左连续读出（2026-12-04 方案 A）。
      onCell: (row) =>
        row.kind === "group" || (row.kind === "file" && row.child) ? { colSpan: 2 } : {},
      render: (_, row) =>
        withCollapseCell(
          row,
          row.kind === "group" ? (
            <ExternalResumeGroupCell
              unit={row.unit}
              expanded={expandedKeys.includes(row.unit.key)}
              onOpenJob={args.openJob}
            />
          ) : (
            <ExternalResumeFileCell
              item={row.file}
              onOpen={args.openByContent}
              nested={row.child}
            />
          ),
        ),
    },
    {
      title: t("resumesPage.external.column.job"),
      key: "job",
      width: JOB_COL_WIDTH,
      sorter: true,
      sortOrder: sortOrderFor("job", sortState),
      sortDirections: sortDirectionsFor("job"),
      // 组头与组内文件行都在上一格跨了两列，这一格让位（colSpan: 0）。
      onCell: (row) =>
        row.kind === "group" || (row.kind === "file" && row.child) ? { colSpan: 0 } : {},
      render: (_, row) =>
        withCollapseCell(
          row,
          row.kind === "group" || row.child ? null : jobCell(row.file, args.openJob),
        ),
    },
    {
      // 备注（Q9）：列成为唯一展示（文件格不再内联）。组头给组内最新文件的备注，
      // 展开后每行给自己的；多文件备注不同时组头只代表最新那一条。
      title: t("resumesPage.external.column.note"),
      key: "note",
      width: EXTERNAL_NOTE_COL_WIDTH,
      render: (_, row) =>
        withCollapseCell(
          row,
          <ExternalResumeNoteCell
            note={row.kind === "group" ? row.unit.files[0]?.note : row.file.note}
          />,
        ),
    },
    {
      title: t("resumesPage.external.column.created"),
      key: "created",
      width: TIME_COL_WIDTH,
      align: "right",
      sorter: true,
      sortOrder: sortOrderFor("created", sortState),
      sortDirections: sortDirectionsFor("created"),
      // 右对齐 + 等宽数字：时间列纵向能对齐到秒，扫一眼就能比较先后。
      className: "external-resume-time",
      // 组头给**组内最早上传**（002 新增的 `earliest_created_at`），不是最新的那一个：
      // 「最近更新」列已经是最新值，两列同值的话这一列就没有存在意义了。
      render: (_, row) =>
        withCollapseCell(
          row,
          row.kind === "group"
            ? formatDateTime(row.unit.earliest_created_at ?? undefined)
            : formatDateTime(row.file.created_at),
        ),
    },
    {
      // 「最近更新」（T28）：与「上传时间」并列存在——改过名 / 改过正文 / 恢复过版本的
      // 行靠它排，收藏**不会**把它换掉（否则点一下星星这行就跳到最前面，R2）。
      title: t("resumesPage.external.column.updated"),
      key: "updated",
      width: TIME_COL_WIDTH,
      align: "right",
      sorter: true,
      sortOrder: sortOrderFor("updated", sortState),
      sortDirections: sortDirectionsFor("updated"),
      className: "external-resume-time",
      // 组头行给"组内最近更新"的那一个时间：与排序键是同一个值。
      render: (_, row) =>
        withCollapseCell(
          row,
          row.kind === "group"
            ? formatDateTime(row.unit.latest_updated_at ?? undefined)
            : formatDateTime(row.file.updated_at),
        ),
    },
    {
      title: t("resumesPage.external.column.actions"),
      key: "actions",
      width: ACTIONS_COL_WIDTH,
      align: "right",
      // 组头只有「展开 / 收起」这一颗文字按钮（不带份数）；文件行给主操作 + 「⋯」。
      render: (_, row) =>
        withCollapseCell(
          row,
          row.kind === "group" ? (
            args.toggleButton(row.unit)
          ) : (
            // 「⋯」= 菜单里除已平铺的主操作之外的部分；选择模式下整列禁用，
            // 避免"勾着这一批、又点了单条动作"的语义冲突。
            <RowActions
              primary={buildPrimaryActions(row.file, actionDeps)}
              more={buildRowMenu(row.file, actionDeps).filter(
                (entry) =>
                  entry.type === "divider" || (entry.key !== "text" && entry.key !== "preview"),
              )}
              disabled={selecting}
            />
          ),
        ),
    },
  ];

  return columns
    .filter((column) => args.visible.has(String(column.key)))
    .map((column) => {
      // 列宽以求解结果为准；求解结果里没有这一列时保留上面写的 ideal（兜底不丢宽度）。
      const width = args.widths[String(column.key)];
      return width === undefined ? column : { ...column, width };
    });
}
