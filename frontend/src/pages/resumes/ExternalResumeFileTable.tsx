// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历列表的「文件行」表格（2026-11-26 整改 #3 / T09）。
 *
 * 原来的每一行是「文件名 + 外部标签 + N 字 + 关联岗位 + 时间」挤在一行副文案里：
 * 类型只能靠文件名后缀猜，状态（有没有提取到文字）排在中间，岗位与时间没有列、无法
 * 纵向对齐比较。现在按**文件行**重排：
 *
 * - 第一列「收藏」：与简历中心同一颗星、同一 48px 列宽、同一零内边距（#17）；第二列
 *   「文件」：类型徽标（`fileKindOf`，接口本来就返回 `mime`）+ 文件名，
 *   副行**状态排第一**——「已提取 N 字」/「未提取到文字 · 扫描件或图片型 PDF」（警示色）；
 * - 岗位、上传时间各自成列：时间右对齐 + 等宽数字，没有关联岗位显示「—」；
 * - 岗位列可点（#4）：`Tag` 套 `Button type="link"`，跳 `/jobs?job_id=N`；
 *   岗位已被删除（外键 `SET NULL`，所以 `job_id` 为 null）时**不渲染链接**，
 *   避免死链；岗位名为空则文案回落到 `#id`，链接仍然可用。
 * - 每行不再有「外部」标签：整页都是外部简历，这个标签零信息量；
 * - 主操作按内容变：有文字 →「查看文本」，没文字 →「预览原件」；「用于面试」在没有
 *   文字时置灰并附说明（见 `RowActionItem.tooltip`）。
 *
 * ## 批量选择：非多选态**不挂载** `rowSelection`（T09 / R9-1）
 *
 * 旧实现把勾选列常驻 DOM、靠 CSS `visibility: collapse` 折叠，理由是"切多选态时列宽
 * 不跳"。但 Chrome 下 `<col>` 即使 collapse 也仍参与表头背景的绘制宽度——结果是表格
 * 左缘永远多出一条白带（勾选列那 40px 宽的表头背景铺不过去）。现在只有多选态才传
 * `rowSelection`，列根本不渲染：左缘白带从结构上消失，代价只是切进多选时列宽变化
 * 一次（用户刚点了"批量选择"，这一次变化反而是必要的反馈）。
 *
 * ## 点文件名即可打开（T09 / R9-2）
 *
 * 文件名本身就是最自然的入口。按**有没有文字层**分流：有文字 → 详情「文本」页
 * （用户想看的多半是正文），没有文字 → 「原件」页（文本页对他必然是一片空白）。
 *
 * ## 列头排序（T09 / R9-3）
 *
 * 三列可排（文件名 / 岗位 / 时间），三态箭头（升 → 降 → 取消）由 antd 的 `sorter: true`
 * 给出；排序**下推服务端**（`sort` / `order` 参数），状态存在 URL 里、由面板负责读写。
 * 本组件只把"哪一列、什么方向"翻译成 `ExternalSortState` 往上抛。
 *
 * 组件只负责呈现与事件转发：选择态、删除确认、取数、URL 都在 `ExternalResumePanel`。
 */
import { Pagination, Table } from "antd";
import type { TableColumnsType } from "antd";
import type { SortOrder } from "antd/es/table/interface";
import { memo, useCallback, useEffect, useMemo, useRef } from "react";
import type { HTMLAttributes } from "react";
import type {
  ExternalResumeItem,
  ExternalResumeSortKey,
  ExternalResumeSortOrder,
} from "../../api/externalResumes";
import { RowActions, RowContextMenu } from "../../components/common/RowActions";
import type { RowActionItem, RowMenuItem } from "../../components/common/RowActions";
import { ExternalResumeFileCell } from "../../features/external-resume/ExternalResumeFileCell";
import { PAGE_SIZE_OPTIONS } from "../../features/external-resume/useExternalResumes";
import type { BatchSelection } from "../../hooks/useBatchSelection";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { mqMax } from "../../theme/breakpoints";
import { formatDateTime } from "../../utils/format";
import { buildPrimaryActions, buildRowMenu, jobCell } from "./externalResumeRowActions";
import { defaultDetailTab } from "./useExternalResumeDetail";
import { FAVORITE_COLUMN_WIDTH } from "./resumeFavoriteColumn";
import ResumeFavoriteButton from "../../components/common/ResumeFavoriteButton";
import "./externalResumeFiles.css";

/** 当前排序：字段 + 方向 + "用户是否显式点过列头"。 */
export interface ExternalSortState {
  field: ExternalResumeSortKey;
  order: ExternalResumeSortOrder;
  /** false = 默认排序（列头不显示箭头）；URL 里没有合法 `sort` 时就是它。 */
  explicit: boolean;
}

/** 默认排序：最近上传在前（与后端缺省值逐字一致，不显示箭头）。 */
export const DEFAULT_EXTERNAL_SORT_STATE: ExternalSortState = Object.freeze({
  field: "created_at",
  order: "desc",
  explicit: false,
});

/** 可排序字段白名单（其余值一律回落默认：`?sort=xxx` 不该被原样发给后端换 422）。 */
const SORT_KEYS: readonly ExternalResumeSortKey[] = [
  "name",
  "job_title",
  "created_at",
  "updated_at",
  "text_chars",
];

/** 列 key → 排序字段 + 该列的默认方向（决定第一次点击是升还是降）。 */
const SORT_COLUMNS = {
  file: { field: "name", defaultOrder: "asc" },
  job: { field: "job_title", defaultOrder: "asc" },
  created: { field: "created_at", defaultOrder: "desc" },
  // 「最近更新」（T28）：上传 / 改名 / 改正文 / 恢复会换它，**收藏不会**——这条排序
  // 正是"收藏不许刷新 updated_at"这条判据对用户可见的那一半（R2）。
  updated: { field: "updated_at", defaultOrder: "desc" },
} as const satisfies Record<
  string,
  { field: ExternalResumeSortKey; defaultOrder: ExternalResumeSortOrder }
>;

type SortColumnKey = keyof typeof SORT_COLUMNS;

function isSortColumn(key: string): key is SortColumnKey {
  return key in SORT_COLUMNS;
}

/** URL 的 `?sort=&order=` → 排序状态；缺失/非法一律回落默认。 */
export function parseExternalSort(
  sort: string | null | undefined,
  order: string | null | undefined,
): ExternalSortState {
  if (!sort || !SORT_KEYS.includes(sort as ExternalResumeSortKey)) {
    return DEFAULT_EXTERNAL_SORT_STATE;
  }
  if (order !== "asc" && order !== "desc") return DEFAULT_EXTERNAL_SORT_STATE;
  return { field: sort as ExternalResumeSortKey, order, explicit: true };
}

/**
 * 受控 `sortOrder`：只有"用户点过的、且命中的"那一列显示箭头。
 *
 * 默认态一律 `null`：默认排序是接口不带参数时的行为，不是用户的选择；给它加箭头会让
 * 表头永远带高亮，与"取消排序回到默认"这个第三次点击自相矛盾。
 * `text_chars` 没有独立列头，因此它只可能以 URL 深链的形式存在、不显示箭头。
 */
function sortOrderFor(columnKey: string, state: ExternalSortState): SortOrder {
  if (!state.explicit || !isSortColumn(columnKey)) return null;
  if (SORT_COLUMNS[columnKey].field !== state.field) return null;
  return state.order === "asc" ? "ascend" : "descend";
}

/**
 * 该列的点击方向序列。
 *
 * 默认升序的列用 antd 的 `["ascend","descend"]`；默认降序的列（时间）必须反过来，
 * 否则第一次点击会被 antd 当成"取消排序"，而取消又回落到默认降序——用户看到的是
 * "点了没反应"（与内部简历表格同一处踩过的坑）。
 */
function sortDirectionsFor(columnKey: SortColumnKey): SortOrder[] {
  return SORT_COLUMNS[columnKey].defaultOrder === "asc"
    ? ["ascend", "descend"]
    : ["descend", "ascend"];
}

/**
 * 分页状态与回调（服务端分页）。
 *
 * 四个值合成一个对象只为一件事：面板透传时不必逐个展开（`ExternalResumePanel` 贴着
 * 500 行硬线）。`onChange` 一次给两个值——antd 的 `Pagination` 切每页条数时也走它，
 * 分页器分不清"翻页"和"换条数"，所以**面板**按 `nextSize !== pageSize` 分流。
 */
export interface ExternalPaging {
  page: number;
  pageSize: number;
  total: number;
  onChange: (page: number, pageSize: number) => void;
}

interface Props {
  items: ExternalResumeItem[];
  loading: boolean;
  batch: BatchSelection<number>;
  /** 多选态的整行右键菜单（目前只有「删除所选」）。 */
  batchActions: RowActionItem[];
  /** 跳转实现留在面板（`useNavigate` 不进到这个纯呈现组件里）。 */
  navigate: (path: string) => void;
  /** 当前排序（受控；面板从 URL 解析后传下来）。 */
  sortState: ExternalSortState;
  onSortChange: (next: ExternalSortState) => void;
  /** 服务端分页：页码 / 条数 / 总数 / 回调都由面板与 hook 决定，这里只渲染分页器。 */
  paging: ExternalPaging;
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

interface RowProps extends HTMLAttributes<HTMLTableRowElement> {
  record?: ExternalResumeItem;
  selecting: boolean;
  batchActions: RowActionItem[];
  rowMenu: (item: ExternalResumeItem) => RowMenuItem[];
}

/**
 * 带右键菜单的表格行。
 *
 * props 全是稳定引用（antd 的 `<tr>` 属性 + record + 两个稳定回调），memo 化的目的
 * 是让面板里"勾选/取消勾选"这类状态变化不重渲染整表的每一行。
 */
const ContextMenuRow = memo(function ContextMenuRow({
  record,
  selecting,
  batchActions,
  rowMenu,
  ...rest
}: RowProps) {
  if (!record) return <tr {...rest} />;
  // 选择模式：只给批量动作（对所选这批做什么）；否则给单条动作全集。
  return (
    <RowContextMenu items={selecting ? batchActions : rowMenu(record)}>
      <tr {...rest} />
    </RowContextMenu>
  );
});

/**
 * 第一列：类型徽标 + 文件名（可点）+ 状态副行 + 收藏星标 + 备注（T28）。
 *
 * 单元格本身抽到 `features/external-resume/ExternalResumeFileCell.tsx`：这一格里现在有
 * 四段内容，留在表格里会把本文件顶破 500 行，而它又不是"表格结构"的一部分。
 */

export default function ExternalResumeFileTable({
  items,
  loading,
  batch,
  batchActions,
  navigate,
  sortState,
  onSortChange,
  paging,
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
  // 数值 x 让 antd 走 `table-layout: fixed`：六列宽度按上面的常量精确分配，文件名的
  // min-content 不会把「操作」列顶出可视区；窄档少一列，横向滚动宽度同步减 160。
  const tableWidth = narrow ? 816 : 976;

  /** rowKey → record：行渲染 O(1) 取值，避免对 items 逐条 find（O(n²)）。 */
  const itemsByRowKey = useMemo(() => {
    const map = new Map<string, ExternalResumeItem>();
    for (const item of items) map.set(String(item.id), item);
    return map;
  }, [items]);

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

  const columns: TableColumnsType<ExternalResumeItem> = [
    {
      // 收藏列（#17）：与简历中心同一列宽、同一零内边距，星标落在同一条竖线的前面。
      title: t("resumes.list.column.favorite"),
      key: "favorite",
      width: FAVORITE_COLUMN_WIDTH,
      align: "center",
      className: "rf-favorite-cell",
      onHeaderCell: () => ({ className: "rf-favorite-cell" }),
      render: (_, item) => (
        <ResumeFavoriteButton
          favorite={Boolean(item.favorite)}
          loading={pendingFavoriteIds.has(item.id) || undefined}
          disabled={pendingFavoriteIds.has(item.id) || batch.selecting || undefined}
          onToggle={() => onToggleFavorite(item)}
        />
      ),
    },
    {
      title: t("resumesPage.external.column.file"),
      key: "file",
      // #17 六列合计必须回到容器宽度：收藏 48 + 文件 240 + 岗位 168 + 两列时间 160×2
      // + 操作 200 = 976，恰好是 1280 档内容区宽度。文件名超出时走本格既有省略号。
      width: 240,
      ellipsis: true,
      sorter: true,
      sortOrder: sortOrderFor("file", sortState),
      sortDirections: sortDirectionsFor("file"),
      render: (_, item) => <ExternalResumeFileCell item={item} onOpen={openByContent} />,
    },
    {
      title: t("resumesPage.external.column.job"),
      key: "job",
      // #17 新增 48px 收藏列后，岗位列 200→168、两列时间 168→160，文件列固定 240、
      // 操作列 220→200，六列合计 976px，1280 档仍能看见「操作」。
      width: 168,
      ellipsis: true,
      sorter: true,
      sortOrder: sortOrderFor("job", sortState),
      sortDirections: sortDirectionsFor("job"),
      render: (_, item) => jobCell(item, navigate),
    },
    {
      title: t("resumesPage.external.column.created"),
      key: "created",
      dataIndex: "created_at",
      width: 160,
      align: "right",
      sorter: true,
      sortOrder: sortOrderFor("created", sortState),
      sortDirections: sortDirectionsFor("created"),
      // 右对齐 + 等宽数字：时间列纵向能对齐到秒，扫一眼就能比较先后。
      className: "external-resume-time",
      render: (value: string) => formatDateTime(value),
    },
    {
      // 「最近更新」（T28）：与「上传时间」并列存在——改过名 / 改过正文 / 恢复过版本的
      // 行靠它排，收藏**不会**把它换掉（否则点一下星星这行就跳到最前面，R2）。
      title: t("resumesPage.external.column.updated"),
      key: "updated",
      dataIndex: "updated_at",
      width: 160,
      align: "right",
      sorter: true,
      sortOrder: sortOrderFor("updated", sortState),
      sortDirections: sortDirectionsFor("updated"),
      className: "external-resume-time",
      render: (value: string) => formatDateTime(value),
    },
    {
      title: t("resumesPage.external.column.actions"),
      key: "actions",
      width: 200,
      align: "right",
      render: (_, item) => (
        // 「⋯」= 菜单里除已平铺的主操作之外的部分；选择模式下整列禁用，
        // 避免"勾着这一批、又点了单条动作"的语义冲突。
        <RowActions
          primary={buildPrimaryActions(item, actionDeps)}
          more={buildRowMenu(item, actionDeps).filter(
            (entry) =>
              entry.type === "divider" || (entry.key !== "text" && entry.key !== "preview"),
          )}
          disabled={batch.selecting}
        />
      ),
    },
  ];

  // 窄档隐藏「最近更新」列（#34）：列宽让给文件名与岗位，时间仍可在宽屏排到。
  const visibleColumns = narrow ? columns.filter((column) => column.key !== "updated") : columns;

  return (
    <div className="external-resume-files-wrapper">
      <Table<ExternalResumeItem>
        className={`external-resume-files${batch.selecting ? " is-selecting" : ""}`}
        rowKey="id"
        size="middle"
        columns={visibleColumns}
        // 窄视口不压列：内容超出时整表横向滚动（#34），不缩字号、不挤断文件名。
        scroll={{ x: tableWidth }}
        dataSource={items}
        loading={loading}
        pagination={false}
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
        // 勾选列**只在多选态挂载**：常驻 + `visibility: collapse` 会在表格左缘留下一条
        // 表头背景铺不过去的白带（Chrome 下 `<col>` 仍参与表头绘制宽度），见文件头注释。
        rowSelection={
          batch.selecting
            ? {
                selectedRowKeys: [...batch.selectedIds],
                onChange: (keys) => batch.setSelected(keys as number[]),
              }
            : undefined
        }
        components={{
          body: {
            row: (props: HTMLAttributes<HTMLTableRowElement>) => {
              const rowKey = String((props as { "data-row-key"?: string })["data-row-key"] ?? "");
              return (
                <ContextMenuRow
                  {...props}
                  record={itemsByRowKey.get(rowKey)}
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
          // 复用筛选栏那条「共 N 份」：同一句话只留一份译文，两处口径天然一致。
          showTotal={(count) => t("resumesPage.external.total", { count })}
          onChange={paging.onChange}
        />
      </div>
    </div>
  );
}
