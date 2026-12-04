// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历列表的表格：**按同岗位收拢 + 默认全部折叠**（2026-12-04 #2，前置改造 #3/T09）。
 *
 * 一行可能是两种东西：
 *
 * - **组头行**（`kind: "group"`）：一个岗位一行，只做汇总与展开。它**不跨列**——每一列
 *   只放自己的内容（2026-12-04 002 修订）：收藏列是只读聚合星标、文件列是「N 份简历」、
 *   目标岗位列是展开三角 + 岗位名、上传时间是组内**最早**上传、最近更新是组内最新的那一个、
 *   操作列是「展开 / 收起」。收藏、选择、删除、详情都**不在**组头上，它们属于具体的文件
 *   （批量操作只作用于明确选中的文件）；
 * - **文件行**（`kind: "file"`）：类型徽标 + 文件名 + 状态副行，时间各自成列。文件行再分两种：
 *   展开组里的**子项**（`child: true`：文件列跨两列、文字缩进 28px、左侧画竖向引导线）
 *   与**独立文件**（不挂在任何组下，原样一行，岗位列照常显示）。
 *
 * ## 展开状态：初次进入与重新进入都折叠，搜索是例外
 *
 * 折叠组的文件行根本**不进 `dataSource`**（不是"渲染了再隐藏"）：折叠着还能被 Tab 聚焦、
 * 还能被勾选，是这类列表最常见的一族 bug。搜索时命中的组自动展开、只显示命中的文件；
 * 清空关键词回到全折叠。展开状态**不落 localStorage**——手册明确要求重新进入默认折叠，
 * 与内部简历"记住展开过哪些岗位"的取舍相反。
 *
 * ## 排序：组的排序键 = 组头展示的那一个值
 *
 * 排序**下推服务端**（`sort`/`order`，状态在 URL 里）。服务端按"组内最近更新的那一份"给出
 * 组头摘要，所以文件名列排的是**组头摘要文件名**、时间列排的是组内最新的那个时间——
 * 与组头上看到的一致（见 `backend/app/services/external_resume_queries.py`）。
 *
 * ## 分页：顶层条目
 *
 * 分页器按「组 + 独立文件」的**顶层条目**翻页（`paging.total`），文案里的「共 N 份」是命中
 * **文件**数（`paging.fileTotal`）。两个数字刻意分开：混用会让用户对着 3 个组头看到「共 3 份」。
 *
 * ## 行高与分界
 *
 * 组行 14px 纵向内边距、白底 + 上分隔线（靠结构分区，不靠底色）；组内相邻行用更浅的
 * 分隔线，组与下一个顶层条目回到常规分隔线。**不改整表的 `size`**：`large` 会连独立文件行一起撑高。
 *
 * 组件只负责呈现与事件转发：选择态、删除确认、取数、URL 都在 `ExternalResumePanel`。
 */
import { Button, Checkbox, Pagination, Table } from "antd";
import type { TableColumnsType } from "antd";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { HTMLAttributes } from "react";
import type { ExternalResumeItem, ExternalResumeUnit } from "../../api/externalResumes";
import { RowActions } from "../../components/common/RowActions";
import type { RowActionItem } from "../../components/common/RowActions";
import ResumeFavoriteButton from "../../components/common/ResumeFavoriteButton";
import { ExternalResumeFileCell } from "../../features/external-resume/ExternalResumeFileCell";
import { ExternalResumeGroupCell } from "../../features/external-resume/ExternalResumeGroupCell";
import { ExternalResumeGroupFileCell } from "../../features/external-resume/ExternalResumeGroupFileCell";
import ContextMenuRow from "../../features/external-resume/ExternalResumeUnitRow";
import { buildUnitRows, groupUnitKeys } from "../../features/external-resume/externalResumeUnits";
import type { ExternalUnitRow } from "../../features/external-resume/externalResumeUnits";
import { PAGE_SIZE_OPTIONS } from "../../features/external-resume/useExternalResumes";
import type { BatchSelection } from "../../hooks/useBatchSelection";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { mqMax } from "../../theme/breakpoints";
import { formatDateTime } from "../../utils/format";
import {
  DEFAULT_EXTERNAL_SORT_STATE,
  SORT_COLUMNS,
  isSortColumn,
  sortDirectionsFor,
  sortOrderFor,
} from "./externalResumeSort";
import type { ExternalSortState } from "./externalResumeSort";
import { buildPrimaryActions, buildRowMenu, jobCell } from "./externalResumeRowActions";
import { defaultDetailTab } from "./useExternalResumeDetail";
import { FAVORITE_COLUMN_WIDTH } from "./resumeFavoriteColumn";
import GroupFavoriteBadge from "./GroupFavoriteBadge";
import "./externalResumeFiles.css";

// 既有调用方（面板 / 单测）一直从这里取排序契约，转手导出保持不变。
export { DEFAULT_EXTERNAL_SORT_STATE, parseExternalSort } from "./externalResumeSort";
export type { ExternalSortState } from "./externalResumeSort";

/** 六列宽度（2026-12-04 006）：48 + 260 + 232 + 128 + 128 + 180 = 976。 */
const FILE_COL_WIDTH = 260;
const JOB_COL_WIDTH = 232;
const TIME_COL_WIDTH = 128;
const ACTIONS_COL_WIDTH = 180;
/** 宽档内容区宽度 = 六列之和；`scroll.x` 用它，antd 因此走 `table-layout: fixed`。 */
const TABLE_WIDTH =
  FAVORITE_COLUMN_WIDTH + FILE_COL_WIDTH + JOB_COL_WIDTH + TIME_COL_WIDTH * 2 + ACTIONS_COL_WIDTH;
/**
 * 分页状态与回调（服务端、顶层条目分页）。
 *
 * 五个值合成一个对象只为一件事：面板透传时不必逐个展开（`ExternalResumePanel` 贴着
 * 500 行硬线）。`onChange` 一次给两个值——antd 的 `Pagination` 切每页条数时也走它，
 * 分页器分不清"翻页"和"换条数"，所以**面板**按 `nextSize !== pageSize` 分流。
 */
export interface ExternalPaging {
  page: number;
  pageSize: number;
  /** 顶层条目总数（组 + 独立文件）：分页器按它翻页。 */
  total: number;
  /** 命中文件总数：「共 N 份」用它，与 `total` 不是同一个量。 */
  fileTotal: number;
  onChange: (page: number, pageSize: number) => void;
}

interface Props {
  /** 本页的顶层条目（组头 + 独立文件），顺序由服务端给定。 */
  units: ExternalResumeUnit[];
  loading: boolean;
  batch: BatchSelection<number>;
  /** 多选态的整行右键菜单（目前只有「删除所选」）。 */
  batchActions: RowActionItem[];
  /** 跳转实现留在面板（`useNavigate` 不进到这个纯呈现组件里）。 */
  navigate: (path: string) => void;
  /** 当前排序（受控；面板从 URL 解析后传下来）。 */
  sortState: ExternalSortState;
  onSortChange: (next: ExternalSortState) => void;
  /** 服务端分页：页码 / 条数 / 两个总数 / 回调都由面板与 hook 决定，这里只渲染分页器。 */
  paging: ExternalPaging;
  /** 关键词搜索进行中：命中的组自动展开（清空关键词回到默认全折叠）。 */
  searchActive: boolean;
  onOpenText: (item: ExternalResumeItem) => void;
  onOpenOriginal: (item: ExternalResumeItem) => void;
  onOpenCheck: (item: ExternalResumeItem) => void;
  onUseForInterview: (item: ExternalResumeItem) => void;
  onDelete: (item: ExternalResumeItem) => void;
  /** 切换收藏（T28）：写作与刷新列表都在面板，表格只报"哪一行被点了"。 */
  onToggleFavorite: (item: ExternalResumeItem) => void;
  /** 正在等收藏接口返回的那一条（其余星标禁用）。 */
  pendingFavoriteIds: ReadonlySet<number>;
  /** 打开重命名弹窗（#23）。 */
  onRename: (item: ExternalResumeItem) => void;
  /** #21：行菜单「设置目标岗位」→ 开详情并自动展开岗位弹层。 */
  onOpenJobLink: (item: ExternalResumeItem) => void;
}

export default function ExternalResumeFileTable({
  units,
  loading,
  batch,
  batchActions,
  navigate,
  sortState,
  onSortChange,
  paging,
  searchActive,
  onOpenText,
  onOpenOriginal,
  onOpenCheck,
  onUseForInterview,
  onDelete,
  onToggleFavorite,
  pendingFavoriteIds,
  onRename,
  onOpenJobLink,
}: Props) {
  useLocale(); // 本组件用模块级 t()，必须订阅语言变化（见 i18n/localeSubscription.test.ts）

  // 窄档（#34）：「最近更新」列收掉，避免表格在窄视口被压成竖条；宽屏照旧并列两列时间。
  const narrow = useMediaQuery(mqMax("narrow"));
  // 数值 x 让 antd 走 `table-layout: fixed`：列宽按上面的常量精确分配，文件名的
  // min-content 不会把「操作」列顶出可视区（窄档少一列，滚动宽度同步减该列宽）。
  const tableWidth = narrow ? TABLE_WIDTH - TIME_COL_WIDTH : TABLE_WIDTH;

  /** 展开的组 key。**不落 localStorage**：重新进入页面必须回到全折叠（手册 #2）。 */
  const [expandedKeys, setExpandedKeys] = useState<string[]>([]);
  const groupKeys = useMemo(() => groupUnitKeys(units), [units]);
  const groupSignature = groupKeys.join("|");
  useEffect(() => {
    // 搜索是唯一例外：命中的组自动展开（此时只显示命中的文件）；清空关键词回到全折叠。
    setExpandedKeys(searchActive ? groupSignature.split("|").filter(Boolean) : []);
  }, [searchActive, groupSignature]);
  const toggleUnit = useCallback((key: string) => {
    setExpandedKeys((current) =>
      current.includes(key) ? current.filter((item) => item !== key) : [...current, key],
    );
  }, []);

  const rows = useMemo(() => buildUnitRows(units, expandedKeys), [units, expandedKeys]);
  /** rowKey → 行：行渲染 O(1) 取值，避免对 rows 逐条 find（O(n²)）。 */
  const rowsByKey = useMemo(() => {
    const map = new Map<string, ExternalUnitRow>();
    for (const row of rows) map.set(row.key, row);
    return map;
  }, [rows]);
  const pageFileIds = useMemo(
    () => units.flatMap((unit) => unit.files.map((file) => file.id)),
    [units],
  );

  const openJob = useCallback((jobId: number) => navigate(`/jobs?job_id=${jobId}`), [navigate]);

  /** 有文字看文本、没文字看原件（没有文字层时"查看文本"必然一片空白）；默认页签判断与行菜单共用。 */
  const openByContent = (item: ExternalResumeItem): void => {
    if (defaultDetailTab(item) === "text") onOpenText(item);
    else onOpenOriginal(item);
  };

  /** 动作回调打包：行菜单 / 平铺主操作都从 `externalResumeRowActions` 构造。 */
  const actionDeps = {
    onOpenText,
    onOpenOriginal,
    onOpenCheck,
    onUseForInterview,
    onDelete,
    onToggleFavorite,
    onRename,
    onOpenJobLink,
    enterSelecting: batch.enterSelecting,
  };
  // #36 memo 稳定化：面板每次渲染都会换新的回调对象/菜单数组，直接传给 memo 化的
  // `ContextMenuRow` 会打掉浅比较。这里把最新动作收进 ref，对外只暴露跨渲染稳定的
  // `rowMenu` 与批量动作数组；点击时再经 ref 取到当次回调，闭包不留旧状态。
  const actionDepsRef = useRef(actionDeps);
  const batchActionsRef = useRef(batchActions);
  useEffect(() => {
    actionDepsRef.current = actionDeps;
    batchActionsRef.current = batchActions;
  });
  const rowMenu = useCallback(
    (item: ExternalResumeItem) => buildRowMenu(item, actionDepsRef.current),
    [],
  );
  const stableBatchActions = useMemo(
    () =>
      batchActions.map((entry) => ({
        ...entry,
        onClick: () => {
          batchActionsRef.current.find((latest) => latest.key === entry.key)?.onClick?.();
        },
      })),
    // 数组内容经 ref 取最新，memo 本身只需建一次。
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  /** 组头「展开 / 收起」按钮：行点击也能切换，这里拦下冒泡免得净效果为零。 */
  const toggleButton = (unit: ExternalResumeUnit) => {
    const expanded = expandedKeys.includes(unit.key);
    return (
      <Button
        type="link"
        className="external-resume-group-action"
        aria-expanded={expanded}
        // 无障碍名用完整句子（"展开这个岗位的简历"），看得见的文字只写「展开 / 收起」。
        aria-label={t(
          expanded ? "resumesPage.external.group.collapse" : "resumesPage.external.group.expand",
        )}
        onClick={(event) => {
          event.stopPropagation();
          toggleUnit(unit.key);
        }}
      >
        {t(
          expanded
            ? "resumesPage.external.group.collapseLabel"
            : "resumesPage.external.group.expandLabel",
        )}
      </Button>
    );
  };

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
            disabled={pendingFavoriteIds.has(row.file.id) || batch.selecting || undefined}
            onToggle={() => onToggleFavorite(row.file)}
          />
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
      // 组内文件行吃掉「目标岗位」列（不重复岗位信息）；组头与独立文件各占各的列。
      onCell: (row) => (row.kind === "file" && row.child ? { colSpan: 2 } : {}),
      render: (_, row) =>
        row.kind === "group" ? (
          <ExternalResumeGroupFileCell unit={row.unit} />
        ) : (
          <ExternalResumeFileCell item={row.file} onOpen={openByContent} nested={row.child} />
        ),
    },
    {
      title: t("resumesPage.external.column.job"),
      key: "job",
      width: JOB_COL_WIDTH,
      sorter: true,
      sortOrder: sortOrderFor("job", sortState),
      sortDirections: sortDirectionsFor("job"),
      // 组内文件行已经在上一格跨了两列，这一格让位（colSpan: 0）。
      onCell: (row) => (row.kind === "file" && row.child ? { colSpan: 0 } : {}),
      render: (_, row) =>
        row.kind === "group" ? (
          <ExternalResumeGroupCell
            unit={row.unit}
            expanded={expandedKeys.includes(row.unit.key)}
            onOpenJob={openJob}
          />
        ) : row.child ? null : (
          jobCell(row.file, openJob)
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
        row.kind === "group"
          ? formatDateTime(row.unit.earliest_created_at ?? undefined)
          : formatDateTime(row.file.created_at),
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
        row.kind === "group"
          ? formatDateTime(row.unit.latest_updated_at ?? undefined)
          : formatDateTime(row.file.updated_at),
    },
    {
      title: t("resumesPage.external.column.actions"),
      key: "actions",
      width: ACTIONS_COL_WIDTH,
      align: "right",
      // 组头只有「展开 / 收起」这一颗文字按钮（不带份数）；文件行给主操作 + 「⋯」。
      render: (_, row) =>
        row.kind === "group" ? (
          toggleButton(row.unit)
        ) : (
          // 「⋯」= 菜单里除已平铺的主操作之外的部分；选择模式下整列禁用，
          // 避免"勾着这一批、又点了单条动作"的语义冲突。
          <RowActions
            primary={buildPrimaryActions(row.file, actionDeps)}
            more={buildRowMenu(row.file, actionDeps).filter(
              (entry) =>
                entry.type === "divider" || (entry.key !== "text" && entry.key !== "preview"),
            )}
            disabled={batch.selecting}
          />
        ),
    },
  ];

  /**
   * 多选态的勾选列（自绘，不用 antd 的 `rowSelection`）：**组头没有勾选框**——手册 #2
   * 明确"组头只做汇总与展开，文件自身承担选择"。表头那颗按「本页」勾选（与批量条上的
   * 「全选本页」同一口径），只列本页文件的 id。
   */
  const selectionColumn: TableColumnsType<ExternalUnitRow>[number] = {
    key: "select",
    width: 40,
    align: "center",
    title: (
      <Checkbox
        aria-label={t("resumesPage.external.selectPage")}
        checked={pageFileIds.length > 0 && pageFileIds.every((id) => batch.isSelected(id))}
        indeterminate={
          batch.selectedCount > 0 &&
          !pageFileIds.every((id) => batch.isSelected(id)) &&
          pageFileIds.some((id) => batch.isSelected(id))
        }
        onChange={(event) => batch.selectPage(pageFileIds, event.target.checked)}
      />
    ),
    render: (_, row) =>
      row.kind === "group" ? null : (
        <Checkbox
          aria-label={row.file.name}
          checked={batch.isSelected(row.file.id)}
          onChange={() => batch.toggle(row.file.id)}
        />
      ),
  };

  // 窄档隐藏「最近更新」列（#34）：列宽让给文件名与岗位，时间仍可在宽屏排到。
  const visibleColumns = narrow ? columns.filter((column) => column.key !== "updated") : columns;

  /** 行样式：组头是分区标题；组内子项用更浅的分隔线，最后一行之后回到常规分隔线。 */
  const rowClassName = (row: ExternalUnitRow): string => {
    if (row.kind === "group") return "external-resume-group-row";
    if (!row.child) return "";
    return row.isLast ? "external-resume-child-row is-last" : "external-resume-child-row";
  };

  return (
    <div className="external-resume-files-wrapper">
      <Table<ExternalUnitRow>
        className={`external-resume-files${batch.selecting ? " is-selecting" : ""}`}
        rowKey="key"
        size="middle"
        columns={batch.selecting ? [selectionColumn, ...visibleColumns] : visibleColumns}
        // 窄视口不压列：内容超出时整表横向滚动（#34），不缩字号、不挤断文件名。
        scroll={{ x: tableWidth + (batch.selecting ? 40 : 0) }}
        dataSource={rows}
        loading={loading}
        pagination={false}
        rowClassName={rowClassName}
        // 组头整行可点（普通点击 = 展开 / 收起）；组合点击由岗位名自己拦下（#5），
        // 操作列的按钮自己 `stopPropagation()`（否则点一下等于点两下、净效果为零）。
        onRow={(row) => (row.kind === "group" ? { onClick: () => toggleUnit(row.key) } : {})}
        // 排序状态由面板（URL）持有；这里只报告"点了哪一列、什么方向"。
        // 第三次点击（`order` 为空）回到默认排序——服务端默认值就是 `created_at desc`。
        //
        // 取消排序必须**先于** `columnKey` 判断：antd 6 取消排序时把 `columnKey` 也一并
        // 置成 `undefined`（`generateSorterInfo` 的 legacy 兼容分支），先查 `columnKey`
        // 会让"第三次点击"直接 return ——用户看到的是一次点了没反应、也回不到默认顺序。
        onChange={(_pagination, _filters, sorter, extra) => {
          if (extra.action !== "sort") return;
          const active = Array.isArray(sorter) ? sorter[0] : sorter;
          const direction = active?.order ?? null;
          if (!direction) {
            onSortChange(DEFAULT_EXTERNAL_SORT_STATE);
            return;
          }
          const columnKey = String(active?.columnKey ?? "");
          if (!isSortColumn(columnKey)) return;
          onSortChange({
            field: SORT_COLUMNS[columnKey].field,
            order: direction === "ascend" ? "asc" : "desc",
            explicit: true,
          });
        }}
        components={{
          body: {
            row: (props: HTMLAttributes<HTMLTableRowElement>) => {
              const rowKey = String((props as { "data-row-key"?: string })["data-row-key"] ?? "");
              return (
                <ContextMenuRow
                  {...props}
                  record={rowsByKey.get(rowKey)}
                  selecting={batch.selecting}
                  batchActions={stableBatchActions}
                  rowMenu={rowMenu}
                />
              );
            },
          },
        }}
      />
      {/* 服务端分页**常驻**（与内部简历列表同口径）：几份简历时也给出「共 N 份」与每页
          条数，用户才知道列表是完整的、也能自己调密度。用独立的 `Pagination` 而不是
          Table 自带分页：`dataSource` 只是**当前页**，交给 Table 再切一次会把当页切空。 */}
      <div className="external-resume-pagination">
        <Pagination
          size="small"
          current={paging.page}
          pageSize={paging.pageSize}
          total={paging.total}
          showSizeChanger
          pageSizeOptions={[...PAGE_SIZE_OPTIONS]}
          // 「共 N 份」是**命中文件数**；翻页按顶层条目算（见文件头注释）。
          showTotal={() => t("resumesPage.external.total", { count: paging.fileTotal })}
          onChange={paging.onChange}
        />
      </div>
    </div>
  );
}
