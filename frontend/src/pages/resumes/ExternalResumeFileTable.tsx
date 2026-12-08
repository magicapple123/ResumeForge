// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历列表的表格：**按同岗位收拢 + 默认全部折叠**（2026-12-04 #2，前置改造 #3/T09）。
 *
 * 一行可能是两种东西：
 *
 * - **组头行**（`kind: "group"`）：一个岗位一行，只做汇总与展开。2026-12-04 方案 A 起
 *   它把「文件 + 目标岗位」并成一格（`colSpan: 2`）：展开三角 + 岗位名 + 「N 份简历」徽标，
 *   因为文件列 260px 里只放得下约 60px 的份数短句，右侧会空出 200px、标题被推到第三列，
 *   整行读起来断成两截。时间两列仍是组内**最早**上传与组内最新更新，操作列是「展开 / 收起」。
 *   收藏、选择、删除、详情都**不在**组头上，它们属于具体的文件
 *   （批量操作只作用于明确选中的文件）；
 * - **文件行**（`kind: "file"`）：类型徽标 + 文件名 + 状态副行，时间各自成列。文件行再分两种：
 *   展开组里的**子项**（`child: true`：文件列跨两列、文字缩进 28px、左侧画竖向引导线）
 *   与**独立文件**（不挂在任何组下，原样一行，岗位列照常显示）。
 *
 * ## 展开状态：初次进入与重新进入都折叠，搜索是例外
 *
 * 折叠组的文件行**也在 `dataSource` 里**（2026-12-08 条目 4 起）：行常驻，展开与否只决定
 * 行上的 `is-open` / `is-closed`，高度由 `.rf-expand-cell` 的 `grid-template-rows: 0fr → 1fr`
 * 插值 220ms。旧做法是"折叠就不进 dataSource"，行瞬间插入 / 移除，下方内容被"啪"地推开。
 *
 * 常驻的代价集中在两处，都在这一层兜住：收起行挂 `inert`（Tab 与无障碍树都进不去），
 * 并由 CSS 收掉 `pointer-events`（右键菜单不挂在看不见的行上）。搜索时命中的组自动展开、
 * 只显示命中的文件；清空关键词回到全折叠。展开状态**不落 localStorage**——手册明确要求
 * 重新进入默认折叠，与内部简历"记住展开过哪些岗位"的取舍相反。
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
import { Pagination, Table } from "antd";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { HTMLAttributes } from "react";
import type { ExternalResumeItem, ExternalResumeUnit } from "../../api/externalResumes";
import type { RowActionItem, RowMenuItem } from "../../components/common/RowActions";
import { ExternalResumeGroupToggle } from "../../features/external-resume/ExternalResumeGroupToggle";
import ContextMenuRow from "../../features/external-resume/ExternalResumeUnitRow";
import { buildUnitRows, groupUnitKeys } from "../../features/external-resume/externalResumeUnits";
import type { ExternalUnitRow } from "../../features/external-resume/externalResumeUnits";
import { PAGE_SIZE_OPTIONS } from "../../features/external-resume/useExternalResumes";
import { fitColumns } from "../../features/tables/columnFit";
import type { BatchSelection } from "../../hooks/useBatchSelection";
import { useElementWidth } from "../../hooks/useElementWidth";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { DEFAULT_EXTERNAL_SORT_STATE, SORT_COLUMNS, isSortColumn } from "./externalResumeSort";
import type { ExternalSortState } from "./externalResumeSort";
import { buildRowMenu } from "./externalResumeRowActions";
import { buildSelectionColumn } from "./externalResumeSelectionColumn";
import {
  EXTERNAL_COLUMN_SPECS,
  EXTERNAL_COLUMN_SPECS_WITH_SELECTION,
  EXTERNAL_TABLE_IDEAL_WIDTH,
  EXTERNAL_TABLE_IDEAL_WIDTH_WITH_SELECTION,
  buildExternalColumns,
} from "./externalResumeFileColumns";
import "./externalResumeFiles.css";

// 既有调用方（面板 / 单测）一直从这里取排序契约，转手导出保持不变。
export { DEFAULT_EXTERNAL_SORT_STATE, parseExternalSort } from "./externalResumeSort";
export type { ExternalSortState } from "./externalResumeSort";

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

/**
 * 行渲染器要用的、**每次渲染都会变**的那几样东西。
 *
 * 为什么走 context 而不是 props：antd 把 `components.body.row` 当**元素类型**用——每次渲染
 * 换一个新函数身份，React 就认为类型变了，整表每一行卸载重建。行重建会让条目 4 的高度过渡
 * 直接失效（新 DOM 一挂上来就是终态，没有"从 0 长到 68px"可插值），也让 #36 那套 memo 白做。
 *
 * 所以行组件的身份必须是**模块级常量**，变化的数据从 context 进：context 更新与行渲染在
 * 同一次提交里生效，不存在"慢一拍"（用 ref 在 render 期间回写会被 `react-hooks/refs` 判红，
 * 挪进 effect 又会晚一拍——`selecting` 会读到上一帧的值）。
 */
interface ExternalRowContextValue {
  rowsByKey: Map<string, ExternalUnitRow>;
  selecting: boolean;
  batchActions: RowActionItem[];
  rowMenu: (item: ExternalResumeItem) => RowMenuItem[];
}

const ExternalRowContext = createContext<ExternalRowContextValue | null>(null);

/** antd 的 `components` 常量：引用永不变化，行因此只更新、不重建。 */
const TABLE_COMPONENTS = { body: { row: ExternalBodyRow } };

/** 表格的每一行：从 context 取当次的动作与记录，再交给 `ContextMenuRow` 挂右键菜单。 */
function ExternalBodyRow(props: HTMLAttributes<HTMLTableRowElement>) {
  const context = useContext(ExternalRowContext);
  const rowKey = String((props as { "data-row-key"?: string })["data-row-key"] ?? "");
  if (!context) return <tr {...props} />;
  return (
    <ContextMenuRow
      {...props}
      record={context.rowsByKey.get(rowKey)}
      selecting={context.selecting}
      batchActions={context.batchActions}
      rowMenu={context.rowMenu}
    />
  );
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
  /** Q9：行菜单「修改备注」→ 开详情并自动弹出备注编辑。 */
  onEditNote: (item: ExternalResumeItem) => void;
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
  onEditNote,
}: Props) {
  useLocale(); // 本组件用模块级 t()，必须订阅语言变化（见 i18n/localeSubscription.test.ts）

  // 容器宽驱动的四档伸缩（条目 7）：判据是**这张表自己**能拿到的宽度，不是视口——
  // 侧栏折叠前后同一视口差约 200px，用 @media 会在"视口很宽但表格被挤窄"时误判。
  const hostRef = useRef<HTMLDivElement>(null);
  // 多选态的勾选列并进 specs（`priority 0`，见 `externalResumeFileColumns.tsx`）：这样
  // `scroll.x` 恒为 `fit.tableWidth`，不必在调用点再加一次 40。
  const specs = batch.selecting ? EXTERNAL_COLUMN_SPECS_WITH_SELECTION : EXTERNAL_COLUMN_SPECS;
  const containerWidth = useElementWidth(
    hostRef,
    batch.selecting ? EXTERNAL_TABLE_IDEAL_WIDTH_WITH_SELECTION : EXTERNAL_TABLE_IDEAL_WIDTH,
  );
  const fit = useMemo(() => fitColumns(specs, containerWidth), [specs, containerWidth]);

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

  /** 文件名点击恒落「原件」页（Q4-A）；想看文本走行菜单「查看文本」。 */
  const openByContent = (item: ExternalResumeItem): void => {
    onOpenOriginal(item);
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
    onEditNote,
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

  /** 组头「展开 / 收起」按钮：行点击也能切换，按钮内部会拦下冒泡免得净效果为零。 */
  const toggleButton = (unit: ExternalResumeUnit) => (
    <ExternalResumeGroupToggle
      expanded={expandedKeys.includes(unit.key)}
      onToggle={() => toggleUnit(unit.key)}
    />
  );

  /**
   * 列定义在 `externalResumeFileColumns.tsx`（500 行预算 + 列宽与 priority 同处一文件）。
   * 这里只把当前宽度下可见的列交出去：宽容器全显，窄容器先收 priority 2 再收 1。
   */
  const columns = buildExternalColumns({
    sortState,
    expandedKeys,
    toggleButton,
    openJob,
    openByContent,
    pendingFavoriteIds,
    selecting: batch.selecting,
    onToggleFavorite,
    actionDeps,
    visible: fit.visible,
    widths: fit.widths,
  });

  /**
   * 行样式：组头是分区标题；组内子项用更浅的分隔线，最后一行之后回到常规分隔线。
   *
   * 子行**常驻**（条目 4），所以还要报"开还是关"：`is-open` 让 `.rf-expand-cell` 从
   * `0fr` 走到 `1fr`，`is-closed` 把这一行的内边距与分隔线一起收到 0（见 CSS）。
   */
  const rowClassName = (row: ExternalUnitRow): string => {
    if (row.kind === "group") return "external-resume-group-row";
    if (!row.child) return "";
    const classes = ["external-resume-child-row", row.expanded ? "is-open" : "is-closed"];
    if (row.isLast) classes.push("is-last");
    return classes.join(" ");
  };

  /**
   * 行渲染器要用的数据（条目 4）：随渲染变化，所以只更新 **value**，不换行组件的身份。
   * 详见文件里 `ExternalRowContext` 那段注释——换身份 = 整表行重建 = 过渡失效。
   */
  const rowContextValue = useMemo<ExternalRowContextValue>(
    () => ({
      rowsByKey,
      selecting: batch.selecting,
      batchActions: stableBatchActions,
      rowMenu,
    }),
    [rowsByKey, batch.selecting, stableBatchActions, rowMenu],
  );

  return (
    <ExternalRowContext.Provider value={rowContextValue}>
      <div className="external-resume-files-wrapper" ref={hostRef}>
        {/*
        多选态的勾选列是**自绘**的（不用 antd 的 `rowSelection`）：组头没有勾选框——手册 #2
        明确"组头只做汇总与展开，文件自身承担选择"。具体结构在
        `externalResumeSelectionColumn.tsx`（Q9 拆出，守 500 行预算）。
      */}
        <Table<ExternalUnitRow>
          className={`external-resume-files${batch.selecting ? " is-selecting" : ""}`}
          rowKey="key"
          size="middle"
          columns={
            batch.selecting ? [buildSelectionColumn(pageFileIds, batch), ...columns] : columns
          }
          // 容器宽驱动：`fit.tableWidth` 在放得下时等于容器宽（不横滚），落到第 4 档时
          // 才大于容器（允许横滚）。antd 拿到数值后走 `table-layout: fixed`，不缩字号、
          // 不挤断文件名；多选态的勾选列已算在 specs 里，不再额外相加。
          scroll={{ x: fit.tableWidth }}
          dataSource={rows}
          loading={loading}
          pagination={false}
          rowClassName={rowClassName}
          // 组头整行可点（普通点击 = 展开 / 收起）；组合点击由岗位名自己拦下（#5），
          // 操作列的按钮自己 `stopPropagation()`（否则点一下等于点两下、净效果为零）。
          //
          // 收起的子行挂 `inert`（条目 4，React 19 原生布尔属性 → 渲染成 `<tr inert>`）：
          // 子行常驻 DOM 之后，"不在 DOM 里"这一层天然屏障没有了，`inert` 补上——整棵子树
          // 退出无障碍树与 Tab 序，屏幕阅读器也不会念到看不见的文件名。
          onRow={(row) => {
            if (row.kind === "group") return { onClick: () => toggleUnit(row.key) };
            return row.expanded ? {} : { inert: true };
          }}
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
          components={TABLE_COMPONENTS}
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
    </ExternalRowContext.Provider>
  );
}
