// SPDX-License-Identifier: Apache-2.0
/**
 * 简历中心的「按岗位折叠」视图（CR-33 + 2026-11-26 方案 A 排版重做 + R1 三态整组）。
 *
 * 一行 = 一个岗位（或一份通用简历）。行上给出用户判断"要不要展开"的三个事实：
 * 岗位名 · 版本数、最近更新时间、这个岗位投递过几次。版本本身仍然是一等公民：
 * 展开后的收藏/预览/重命名/备注/对比/删除全都带各自的 `resume_id`。
 *
 * ## 组行勾选 = 整组全部版本（2026-11-26 三态，推翻 CR-33 的"不可勾选"）
 *
 * 勾选框必须有个确定的语义。"勾一行 = 删一组"是这个方案的原罪，所以换了个语义：
 * **勾一行 = 勾上这一组的每一份简历**——批量删除仍然按份数执行、仍走二次确认，
 * 但用户不必先展开才能选中这个岗位的简历。
 *
 * 三态由"组内已选份数"自然推出：
 * - 全选 → 组行打勾（`selectedRowKeys` 命中，antd 自己加 `ant-table-row-selected`）；
 * - 部分 → 组行半选（`getCheckboxProps.indeterminate`），**不加底色**（半选只是过程态，
 *   给底色会与"全选"撞衫——这正是 R1 第三条"组行看着像被选中"的来源）；
 * - 未选 → 空。
 * 版本行的勾选框直接改 `batch`，组行状态随之反推，不需要额外同步。
 *
 * ## 跨页勾选不丢（R4）
 *
 * `preserveSelectedRowKeys: true` 是前提，但**不够**：`rowSelection.onChange` 只回传
 * dataSource 里存在的 key，`setSelected(keys)` 一把替换会把别的页的选区扔掉。
 * 所以这里读 `onSelect` / `onSelectAll` 的**增量**（哪一组、变勾还是变不勾），
 * 用 `batch.selectPage(ids, checked)` 合并——它读的是函数式 `setState`，不受闭包
 * 里的旧 `selectedIds` 影响。
 *
 * ## 展开动画（240ms，自己控制卸载时机）
 *
 * antd 一收起就卸载 `expandedRowRender`，`grid-template-rows: 0fr → 1fr` 的收起动画
 * 永远跑不完。所以传给 antd 的 `expandedRowKeys` 是"展开中 ∪ 正在收起"的
 * `renderedKeys`：收起的 key 先留在里面，等 `transitionend`（兜底 300ms 定时器）
 * 之后再摘掉。`showExpandColumn: false`：44px 的箭头列是首列表头那格空槽的来源，
 * 箭头改由身份格自绘（带 `aria-expanded` / `aria-controls`）。
 *
 * ## 排序：本地组级，与服务端排序并存（别合并）
 *
 * 列头三态只改 `groupSortState`（`utils/groupSort`），**不**改数据层的 fetch sort。
 * 组级排序必须是在已加载数据上再排一层——服务端没有"按组"这个维度。
 */
import { Table } from "antd";
import type { TableColumnsType } from "antd";
import type { SortOrder } from "antd/es/table/interface";
import type { Dispatch, HTMLAttributes, SetStateAction } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_PAGE_SIZE_OPTIONS } from "../../hooks/usePageSizePreference";
import type { RowActionItem } from "../../components/common/RowActions";
import type { BatchSelection } from "../../hooks/useBatchSelection";
import { useElementWidth } from "../../hooks/useElementWidth";
import { useToast } from "../../hooks/useToast";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { fitColumns } from "../../features/tables/columnFit";
import type { ResumeBrief } from "../../types";
import type { DiffViewData } from "../../types/resumeFieldDiff";
import { nextGroupSortState, type GroupSortState } from "../../utils/groupSort";
import type { ResumeGroup } from "../../features/resume/list/resumeGroups";
import { groupResumeIds } from "../../features/resume/list/resumeGroups";
import ResumeVersionList, { GROUP_SELECTION_COLUMN_WIDTH } from "./ResumeVersionList";
import VersionsRegion, { type VersionsRegionState } from "./VersionsRegion";
import type { GroupMenuContext } from "./resumeGroupMenu";
import type { RowActionDeps } from "./resumeTableActions";
import { buildGroupedColumns } from "./resumeGroupedColumns";
import { GROUP_COLUMN_SPECS, GROUP_TABLE_IDEAL_WIDTH } from "./resumeGroupLayout";
import { groupVersionsRegionId } from "./groupExpandContext";
import GroupExpandProvider from "./GroupExpandProvider";
import FavoritePendingProvider from "./FavoritePendingProvider";
import SelectionModeProvider from "./SelectionModeProvider";
import { GroupRowMenu } from "./groupRowInteraction";
import "./resumeGroupTable.css";

/** 展开/收起过渡时长，必须与 `resumeGroupTable.css` 的 `--rf-group-expand-duration` 一致。 */
const EXPAND_DURATION_MS = 240;
/** 兜底清理：`transitionend` 在"元素已不可见/被裁剪"等情况下可能不派发。 */
const EXPAND_FALLBACK_MS = EXPAND_DURATION_MS + 60;
/** 没有传排序回调时的占位：模块常量，避免每次渲染产生新引用（#05）。 */
const noopSortChange = () => undefined;

interface Props {
  /** 平铺视图的入参，由 ResumeResultList 原样透传；折叠视图按组渲染，用不到。 */
  data?: unknown;
  /** 多选态右键菜单的批量动作（批量删除 / 批量导出），与平铺表同一份。 */
  batchActions?: RowActionItem[];
  groups: ResumeGroup[];
  /** 组总数（折叠后的分页 total）。 */
  totalGroups: number;
  /** 已加载的简历条数（≤2000）：分页文案要同时说清"多少个岗位、多少份简历"。 */
  resumeCount?: number;
  loading: boolean;
  batch: BatchSelection<number>;
  pendingFavoriteIds: ReadonlySet<number>;
  page: number;
  setPage: Dispatch<SetStateAction<number>>;
  pageSize: number;
  setPageSize: (pageSize: number) => void;
  /** 每页条数选项（Q1：由页面传模块级常量）。 */
  pageSizeOptions?: readonly number[];
  toggleFavorite: (record: ResumeBrief) => Promise<void>;
  remove: (id: number) => Promise<void>;
  setPreviewId: (id: number | null) => void;
  setRenameTarget: (target: ResumeBrief | null) => void;
  setRenameValue: (value: string) => void;
  setNoteTarget: (target: ResumeBrief | null) => void;
  setNoteValue: (value: string) => void;
  setDiffBase: (target: ResumeBrief | null) => void;
  setDiffAgainstId: (id: number | null) => void;
  setDiffResult: (result: DiffViewData | null) => void;
  /** 组级排序状态（本地，不进 URL）。 */
  groupSortState: GroupSortState;
  onGroupSortChange?: (next: GroupSortState) => void;
  /** 页面持有的 `useNavigate`：岗位名不再是链接，跳转只走右键菜单的 `open_job`。 */
  navigate: (path: string) => void;
  /** 展开的组 key（`job:1` / `resume:2`），由页面持久化到 localStorage。 */
  expandedKeys: string[];
  setExpandedKeys: (keys: string[]) => void;
}

export default function ResumeGroupedTable({
  groups,
  totalGroups,
  resumeCount = 0,
  loading,
  batch,
  batchActions = [],
  pendingFavoriteIds,
  page,
  setPage,
  pageSize,
  setPageSize,
  pageSizeOptions = DEFAULT_PAGE_SIZE_OPTIONS,
  toggleFavorite,
  remove,
  setPreviewId,
  setRenameTarget,
  setRenameValue,
  setNoteTarget,
  setNoteValue,
  setDiffBase,
  setDiffAgainstId,
  setDiffResult,
  groupSortState,
  onGroupSortChange,
  navigate,
  expandedKeys,
  setExpandedKeys,
}: Props) {
  useLocale();
  const toast = useToast();
  /**
   * 窄宽度策略（条目 7）：判据是**这张表自己能拿到的宽度**，不是视口。侧栏折叠前后
   * 同一视口下内容盒能差约 200px，`mqMax("narrow")` / `mqMin("base")` 那种视口判断会
   * 在"视口很宽但表格被挤窄"时误判；阈值也不再是 1366 这种魔法数，而是列宽算出来的。
   */
  const hostRef = useRef<HTMLDivElement>(null);
  const containerWidth = useElementWidth(hostRef, GROUP_TABLE_IDEAL_WIDTH);
  /**
   * 多选态的勾选列**不参与**求解：它只让弹性身份列少 40px 自己吸收。若把它算进来，
   * "切多选"就会改变 `fit` → 换掉 `columns`，打掉 #05 那条"列定义跨渲染稳定"的保证
   * （`ResumeGroupedTable.columns.test.tsx` 守着这一条）。
   */
  const fit = useMemo(() => fitColumns(GROUP_COLUMN_SPECS, containerWidth), [containerWidth]);
  /** 父表列宽与版本行栅格共用的同一份布局（`visible` + `widths`）。 */
  const layout = useMemo(() => ({ visible: fit.visible, widths: fit.widths }), [fit]);

  const deps = useMemo<RowActionDeps>(
    () => ({
      setPreviewId,
      setRenameTarget,
      setRenameValue,
      setNoteTarget,
      setNoteValue,
      setDiffBase,
      setDiffAgainstId,
      setDiffResult,
      toggleFavorite,
      remove,
      // 岗位跳转（R25）：岗位名本身是纯文本，去岗位广场只走菜单。
      openJob: (jobId: number) => navigate(`/jobs?job_id=${jobId}`),
    }),
    [
      setPreviewId,
      setRenameTarget,
      setRenameValue,
      setNoteTarget,
      setNoteValue,
      setDiffBase,
      setDiffAgainstId,
      setDiffResult,
      toggleFavorite,
      remove,
      navigate,
    ],
  );

  const groupByKey = useMemo(() => {
    const map = new Map<string, ResumeGroup>();
    for (const group of groups) map.set(group.key, group);
    return map;
  }, [groups]);

  const expandedSet = useMemo(() => new Set(expandedKeys), [expandedKeys]);

  /**
   * 正在收起的组：已经不在 `expandedKeys` 里，但要多留一会儿让动画跑完。
   * 只增不减的数组会被这里按 `expandedKeys` 过滤，重复展开也不会残留。
   */
  const [closingKeys, setClosingKeys] = useState<string[]>([]);
  const renderedKeys = useMemo(() => {
    const union = new Set(expandedKeys);
    for (const key of closingKeys) if (!union.has(key)) union.add(key);
    return [...union];
  }, [expandedKeys, closingKeys]);

  /**
   * 刚点开、入场动画还没跑完的组 key（L-03）。
   * 只在用户点开时写入，`EXPAND_FALLBACK_MS` 后清除；清掉后区域进入 settled 静态态。
   * 首屏从 localStorage 恢复的展开组不在里面——直接 settled，不会集体播一次入场。
   */
  const [enteringKeys, setEnteringKeys] = useState<string[]>([]);
  const enteringSet = useMemo(() => new Set(enteringKeys), [enteringKeys]);

  // 兜底卸载：`animationend` 不派发（jsdom、动画被禁用、`prefers-reduced-motion`）时
  // 也不能让一行隐藏的内容永久挂在 DOM 里——那会让键盘 Tab 走进收起的内容。
  //
  // 定时器**在点击处登记**，不放在 `useEffect` 里：那张表在动画期间会被父级
  // 重渲染（分组数据每条消息都可能换一个数组引用），effect 的清理函数会把还没到期的
  // 定时器一并取消，于是收起的行永远不卸载（实测：收起后 1.6s 仍在 DOM 里）。
  const scheduleClosing = useCallback((key: string) => {
    window.setTimeout(() => {
      setClosingKeys((current) => current.filter((item) => item !== key));
    }, EXPAND_FALLBACK_MS);
  }, []);

  /**
   * 入场动画跑完后把该组从 `enteringKeys` 摘掉，区域转 settled。
   * 定时器同样在点击处登记（理由同 `scheduleClosing`：effect 的清理函数会把未到期的
   * 定时器一并取消）。
   */
  const scheduleEnteringSettle = useCallback((key: string) => {
    window.setTimeout(() => {
      setEnteringKeys((current) => current.filter((item) => item !== key));
    }, EXPAND_FALLBACK_MS);
  }, []);

  /**
   * 展开状态只在**订阅了上下文的小组件**里读（#05）。`toggleGroup` 因此必须保持稳定
   * 引用：它进了 Provider 的 value，也进了行菜单的依赖链；闭包着 `expandedKeys` 的话，
   * 每次展开都会换一个新函数，把 `columns` 一起带崩（整表重建的直接来源之一）。
   * 用 ref 读最新值，回调本身只依赖稳定的 setter。
   */
  const expandedKeysRef = useRef(expandedKeys);
  useEffect(() => {
    expandedKeysRef.current = expandedKeys;
  });

  const toggleGroup = useCallback(
    (key: string) => {
      const current = expandedKeysRef.current;
      if (current.includes(key)) {
        setClosingKeys((keys) => (keys.includes(key) ? keys : [...keys, key]));
        // 收起时若入场还没跑完，先摘掉入场标记，避免残留到下一次展开。
        setEnteringKeys((keys) => keys.filter((item) => item !== key));
        setExpandedKeys(current.filter((item) => item !== key));
        scheduleClosing(key);
        return;
      }
      setEnteringKeys((keys) => (keys.includes(key) ? keys : [...keys, key]));
      scheduleEnteringSettle(key);
      setExpandedKeys([...current, key]);
    },
    [setExpandedKeys, scheduleClosing, scheduleEnteringSettle],
  );

  const finishClosing = useCallback((key: string) => {
    setClosingKeys((current) => current.filter((item) => item !== key));
  }, []);

  /**
   * 展开区三态（L-03）：`closed` 正在收起；`open` 刚点开跑入场；`settled` 早已展开、
   * 静态钉在 1fr——收藏乐观更新重渲染时不重播入场动画。
   */
  const regionState = (key: string): VersionsRegionState => {
    if (!expandedSet.has(key)) return "closed";
    return enteringSet.has(key) ? "open" : "settled";
  };

  /**
   * 行菜单上下文：组行 / 单版本行 / 版本行三处共用同一份（`resumeGroupMenu` 按行类型
   * 分派）。`openJob` 是岗位跳转的唯一出口（R25）。
   *
   * 这里**不再包含** `isExpanded` / `toggleGroup`（#05）：展开相关的两项由
   * `GroupRowMenu` / `GroupRowActions` 自己订阅上下文，这份上下文因此跨展开动作稳定。
   */
  const { enterSelecting, selectPage } = batch;
  const menuCtx = useMemo<GroupMenuContext>(
    () => ({
      deps,
      toast,
      enterSelecting,
      // 右键「批量选择」= 进多选 + 把这一行勾上（R3 的验收口径）。
      selectResume: (id: number) => selectPage([id], true),
      // 多版本组行「批量选择」= 进多选 + 勾上整组全部版本（L-10-C）。
      selectGroup: (ids: number[]) => selectPage(ids, true),
      openJob: (jobId: number) => navigate(`/jobs?job_id=${jobId}`),
    }),
    [deps, toast, enterSelecting, selectPage, navigate],
  );

  /**
   * 列定义只依赖会影响**列结构**的东西（#05）：`layout`（这一宽度下哪些列可见、多宽）、
   * `groupSortState`（列头箭头）与几个稳定回调。
   * 展开状态、选中集合、数据本身都不在这里——它们变化时 antd 收到的是同一份 `columns`，
   * 不会重建整张表。
   */
  const columns: TableColumnsType<ResumeGroup> = useMemo(
    () =>
      buildGroupedColumns({
        menuCtx,
        groupSortState,
        onGroupSortChange: onGroupSortChange ?? noopSortChange,
        setPreviewId,
        layout,
      }),
    [menuCtx, groupSortState, onGroupSortChange, setPreviewId, layout],
  );

  /**
   * 组行三态（R1）。判据只看**版本 id**：勾选框代表这一组每一份简历，
   * 与"这个组展开没展开"无关。
   */
  const selectionState = useMemo(() => {
    const selected = batch.selectedIds;
    const full: string[] = [];
    const partial = new Set<string>();
    for (const group of groups) {
      const ids = groupResumeIds(group);
      let hit = 0;
      for (const id of ids) if (selected.has(id)) hit += 1;
      if (ids.length > 0 && hit === ids.length) full.push(group.key);
      else if (hit > 0) partial.add(group.key);
    }
    return { full, partial };
  }, [groups, batch.selectedIds]);

  /**
   * 选区摘要已搬到批量栏（#6）：它属于"对所选做什么"，不属于表头。此前放在
   * `title` 里，勾第一行时表头之上凭空长出一条、取消最后一行又消失，一次多选要跳两下。
   * 现在页面用 `pageGroups` + `batch.selectedIds` 算同一句话交给 `ResumeBatchToolbar`。
   */

  return (
    <FavoritePendingProvider pendingIds={pendingFavoriteIds} onToggle={toggleFavorite}>
      <SelectionModeProvider selecting={batch.selecting}>
        <GroupExpandProvider expandedKeys={expandedKeys} toggleGroup={toggleGroup}>
          <div className="resume-group-table" ref={hostRef}>
            <Table
              rowKey="key"
              /*
               * `size="large"`（#13）：行内边距、字号与控件高度整体松一档，组行 / 单版本行
               * 的实测行高从 58/64 提到约 72。原来写死 `height/padding-block !important`
               * 的覆盖已删（见 `resumeGroupTable.css`），行高交给 antd 的密度档决定。
               */
              size="large"
              /**
               * 定宽布局：默认的 `auto` 会把每一列撑到它的 min-content，而身份列是
               * `white-space: nowrap`（要省略号），min-content 就是整串岗位名——940 视口
               * 实测把身份列撑到 653，四列合计 968 > 容器 834，「操作」列被裁掉半截。
               * `fixed` 让它严格按 `layout.widths`（四档伸缩的结果）分配，身份列独占剩余空间。
               */
              tableLayout="fixed"
              /**
               * `scroll.x` 不再是魔法数：放得下时它等于容器宽（不横滚），落到第 4 档时
               * 才大于容器（允许横滚，不把列压到不可读）。多选态的勾选列由身份列让出。
               */
              scroll={{ x: fit.tableWidth }}
              loading={loading}
              columns={columns}
              dataSource={groups}
              /**
               * 分区标题（R1 第三条）：多版本组行 = 白底 + 上分隔线，蓝底与左竖条**只给
               * 选满的行**（由 antd 自己的 `ant-table-row-selected` 提供，见 CSS）。
               */
              rowClassName={(group) =>
                group.versionCount > 1 ? "rf-group-row" : "rf-group-single"
              }
              /**
               * 选区摘要不再挂在表头（#6）：表头会随勾选插入/移除，整表上下跳。
               * 现在由页面算好交给批量栏，槽位常驻、高度不变。
               */
              components={{
                body: {
                  /**
                   * 整行右键：按行 key 分派。多版本组行给组级三项；单版本组行给与平铺行
                   * 完全一致的一整份清单；选择模式下多版本组行也给批量动作的替代——它现在
                   * 可以被勾选，右键菜单里放"对所选做什么"不再自相矛盾。
                   *
                   * 菜单本体在 `GroupRowMenu` 里：它订阅展开上下文，所以展开/收起只重渲染这一行，
                   * 不会让 `columns` 换引用（#05）。
                   */
                  row: (props: HTMLAttributes<HTMLTableRowElement>) => {
                    const rowKey = String(
                      (props as { "data-row-key"?: string })["data-row-key"] ?? "",
                    );
                    const group = groupByKey.get(rowKey);
                    if (!group) return <tr {...props} />;
                    return (
                      <GroupRowMenu group={group} menuCtx={menuCtx} batchActions={batchActions}>
                        <tr {...props} />
                      </GroupRowMenu>
                    );
                  },
                },
              }}
              expandable={{
                /** 独立的 44px 箭头列已去掉：它是首列表头那格空槽的来源（R1 第五条）。 */
                showExpandColumn: false,
                expandedRowKeys: renderedKeys,
                expandedRowRender: (group) => (
                  <VersionsRegion
                    regionId={groupVersionsRegionId(group.key)}
                    state={regionState(group.key)}
                    onClosed={() => finishClosing(group.key)}
                  >
                    <ResumeVersionList
                      group={group}
                      deps={deps}
                      toast={toast}
                      menuCtx={menuCtx}
                      batch={batch}
                      layout={layout}
                    />
                  </VersionsRegion>
                ),
              }}
              rowSelection={
                batch.selecting
                  ? {
                      /**
                       * 跨页保留（R4）：只要这一条，antd 才不会在勾选本页某行时把别的页的
                       * key 从内部状态里清掉。`selectedRowKeys` 仍是我们算的"选满的组"。
                       */
                      preserveSelectedRowKeys: true,
                      /** 勾选列宽写死：版本行的栅格要照着它让出一格（见 `ResumeVersionList`）。 */
                      columnWidth: GROUP_SELECTION_COLUMN_WIDTH,
                      selectedRowKeys: selectionState.full,
                      getCheckboxProps: (group) => ({
                        // 半选只用勾选框自己的半选态，**不加**底色（R1 第六条）。
                        indeterminate: selectionState.partial.has(group.key),
                        title: t("resumesPage.list.group.selectWhole", {
                          count: group.versionCount,
                        }),
                      }),
                      // 增量合并：`onSelect` 告诉我们"哪一组、变勾还是变不勾"，
                      // `selectPage` 在函数式 setState 里改，不受闭包旧值影响。
                      onSelect: (group, selected) => {
                        batch.selectPage(groupResumeIds(group), selected);
                      },
                      onSelectAll: (selected, _rows, changeRows) => {
                        // 取消全选时要清**整页**：半选的组不在 `changeRows` 里，
                        // 只清 changeRows 会留下一堆"取消全选后还勾着几份"的残局。
                        const targets = selected ? changeRows : groups;
                        batch.selectPage(targets.flatMap(groupResumeIds), selected);
                      },
                    }
                  : undefined
              }
              pagination={{
                current: page,
                pageSize,
                total: totalGroups,
                showSizeChanger: true,
                pageSizeOptions: [...pageSizeOptions],
                // `total` 是**组数**：只写"共 N 条记录"会与用户认知（22 份简历）对不上。
                showTotal: (total) =>
                  t("resumesPage.list.totalGroups", { groups: total, resumes: resumeCount }),
                onChange: (nextPage, nextPageSize) => {
                  setPage(nextPage);
                  setPageSize(nextPageSize);
                },
              }}
              // 列头三态：只把"点了哪一列、什么方向"翻译成组级排序状态；分页走 pagination。
              onChange={(_pagination, _filters, sorter, extra) => {
                if (extra.action !== "sort") return;
                const active = Array.isArray(sorter) ? sorter[0] : sorter;
                const columnKey = String(active?.columnKey ?? active?.field ?? "");
                onGroupSortChange?.(
                  nextGroupSortState(columnKey, active?.order as SortOrder | null),
                );
              }}
            />
          </div>
        </GroupExpandProvider>
      </SelectionModeProvider>
    </FavoritePendingProvider>
  );
}
