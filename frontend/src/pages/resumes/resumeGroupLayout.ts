// SPDX-License-Identifier: Apache-2.0
import { idealWidthOf } from "../../features/tables/columnFit";
import type { ColumnFitSpec } from "../../features/tables/columnFit";

/**
 * 折叠视图的列宽（唯一一份）。
 *
 * 父表（`<Table>` 的列宽）与展开后的版本行（`.resume-version-row` 的栅格）必须对着
 * 同一条竖线，两边各写一套数字的话，改一次列宽就会错位一次。所以数字只在这里定义，
 * 版本行把 `versionGridColumns()` 的返回值直接作为 `grid-template-columns`。
 *
 * ## 栅格为什么"没有间距"也没有自己的内边距（2026-11-26 的 32px 偏差）
 *
 * 上一版版本行是 `column-gap: 8px` + 列表 `padding-left: 16px` + 每列自己定宽：
 * 列宽数字虽与父表同源，但**能用的宽度**不同——展开行的 `td` 先吃掉左右各 8px 内边距，
 * 列表再吃掉 16px，4 个栅格间距又吃掉 32px。父表那一侧是靠 `td` 的 padding 定位文字的。
 * 两种算法叠在一起，尾随三列就整体左移：实测 940 视口「最近更新」列左缘 576 vs 父表 608
 * （−32px），「操作」列左缘 720 vs 728（−16px）。
 *
 * 现在的口径是"一份宽度、一套内边距"：
 * 1. 版本行铺满整行（展开行 `td` 的横向 `padding` 置 0），栅格总宽 == 父表内容宽；
 * 2. 首格 `minmax(0,1fr)` 同时吃掉父表的**展开列 + 身份列**（身份列是父表里唯一不写宽度、
 *    靠剩余空间算出来的列，只有并在一起两边才算出同一个数）；
 * 3. 栅格不再有 `column-gap`，每格的横向内边距取 `--rf-group-cell-pad-x`
 *    （`resumeGroupTable.css` 里同时是 `th`/`td` 的 `padding-inline`）。
 *
 * ## 这些数字是"**上限**"，不是"参考值"（2026-11-26 窄档裁字事故的教训）
 *
 * 父表必须 `tableLayout="fixed"`：`auto` 布局下浏览器会把每一列撑到它的 min-content，
 * 而"岗位名"那一列是 `white-space: nowrap`（要省略号，不要换行），min-content 就是
 * 整串岗位名的宽度。实测 940 视口（内容盒 834）时岗位列被撑到 653，四列合计 968 →
 * 超出容器 134px，「操作」列连同半个「展开」被 `.ant-table-content` 裁掉。
 * 所以：**身份列不写宽度**（`fixed` 布局里它独占剩余空间，由内部省略号负责收缩），
 * 其余列写死，总和必须留得住身份列的最小可用宽度。
 *
 * 窄容器（侧栏展开、窗口变小）不再读视口断点，而是按**容器宽**四档伸缩：先压列宽到
 * `min`，再逐列收掉可牺牲的列，最后只剩必显列时才允许横滚。参数在 `GROUP_COLUMN_SPECS`，
 * 列定义与版本行栅格都从同一份结果（`GroupGridLayout`）取值——为什么不是给 `td` 加
 * `display: none`，见 `resumeGroupedColumns.tsx`。
 */
export const GROUP_COLUMN_WIDTHS = {
  /**
   * 收藏（#15）：星标是行内最小的动作，48 = 24–32px 按钮 + 两侧呼吸，且是 12px 栅格的整数倍。
   * 平铺表 / 折叠表组行 / 折叠表版本行共用这一个数字，星标才落在同一条竖线上。
   */
  favorite: 48,
  /**
   * 最近更新：`2026-11-10 21:40` 的量级，148 够放且不挤。
   *
   * 2026-11-27（#13）：横向内边距 8 → 12，两侧各多 4px。列宽同步 +8 是为了让**内容盒**
   * 保持 132px 不变——只放宽内边距不加宽列宽，16 个等宽字符就会被裁掉末尾的分钟
   * （「按比例缩字号」是被明令禁止的补法，见 AGENTS.md「排版参数即呈现」）。
   */
  updated: 156,
  /**
   * 窄档的时间列。
   *
   * `formatDateTime` 恒为 `YYYY-MM-DD HH:mm`（16 字符，等宽数字约 108px），加上单元格
   * 左右各 8px 内边距 ≈ 124px。原来的 118 是"看着差不多"，实际会被裁掉末尾的分钟；
   * 而 `fixed` 布局不会为它让位，文字会直接压到下一列上——所以这里必须写到 128。
   *
   * 同 `updated`：#13 把内边距提到 12px 后同步 +8（128 → 136），内容盒仍是 112px。
   */
  updatedNarrow: 136,
  /**
   * 投递次数："12 次" 这种 3–4 个字符。
   *
   * **为什么是 88 而不是更"紧凑"的 72**（2026-11-26 实测，改写自上一版"已知问题"注释）：
   * 表头「投递次数」四个汉字占约 53px，列头还带排序箭头与间距约 16px，两侧内边距 16px，
   * 合计 ≈ 85px。原来的 72px 只剩 56px 内容区，标题被压到 40px（3 个字），于是 1440 下
   * 折成「投递次 / 数」两行（实测 `th` 高 63、标题框 40×38）。
   *
   * 代价是 1440 下身份列少 16px（仍是唯一吸收剩余空间的列，岗位名截断点略微前移）。
   * 选它而不是改表头文案，是因为文案变更要中英成对 + 同步 user guide/README/CHANGELOG
   * 四处，代价远大于 16px；而改列宽只动这一个常量（版本行栅格由 `versionGridColumns()`
   * 同源派生，测试按符号引用，不会有第二处要改）。
   *
   * 2026-11-27（#13）：横向内边距 8 → 12（`--rf-group-cell-pad-x`），两侧各多 4px，
   * 88 → 96；「操作」列同样 +8（186 → 194），因为行高放宽到 large 档后主按钮的字号
   * 与内边距也跟着松了一档。
   */
  delivery: 96,
  /** 备注（Q9）：与平铺表、外部简历表同一列宽；只在 ≥1366 的内容区下发。 */
  note: 180,
  /** 操作：两个文字按钮 + 一个「⋯」（#13 随 large 档 +8，见上）。 */
  actions: 194,
  /** 版本行的「第 N 版」标记（栅格首格里的定宽前缀，不参与列宽分配）。 */
  versionIndex: 44,
  /**
   * 父表的展开列（antd 的箭头列）。必须显式给宽度：`tableLayout: fixed` 下没有宽度
   * 的列会去瓜分剩余空间，而身份列也正是"没有宽度"的那一列，两者会各分一半。
   */
  expand: 44,
} as const;

/** 身份列的伸缩区间（唯一弹性列，父表那边不写宽度，独占剩余空间）。 */
export const GROUP_IDENTITY_IDEAL = 420;
export const GROUP_IDENTITY_MIN = 220;

/**
 * 这张表的四档伸缩参数（顺序即列序：同优先级从后往前收）。
 *
 * 判据是**容器宽**而不是视口宽（条目 7）：侧栏折叠前后同一视口差约 200px，用
 * `mqMax("narrow")` 会在"视口很宽但内容盒被挤窄"时误判。阈值就是这里每个数，
 * 改列宽不必再同步改任何断点。
 *
 * - `priority 0`：身份、操作。身份列是"这一行是什么"的唯一出口；「操作」列在 `min` 宽下
 *   刚好放得下两颗主按钮 +「⋯」，压穿它等于让人点不到（所以它连压缩余量都不留）。
 * - `priority 1`：收藏、最近更新、投递。收藏在行菜单里也有；时间与投递次数在详情页能看到。
 * - `priority 2`：备注。它是最"附带"的一列——收列时第一个走，这也与 Q9 引入它时的
 *   "只在够宽时下发"同一个取舍。
 */
export const GROUP_COLUMN_SPECS: ColumnFitSpec[] = [
  {
    key: "favorite",
    ideal: GROUP_COLUMN_WIDTHS.favorite,
    min: GROUP_COLUMN_WIDTHS.favorite,
    priority: 1,
  },
  { key: "identity", ideal: GROUP_IDENTITY_IDEAL, min: GROUP_IDENTITY_MIN, priority: 0 },
  { key: "note", ideal: GROUP_COLUMN_WIDTHS.note, min: 160, priority: 2 },
  {
    key: "updated",
    ideal: GROUP_COLUMN_WIDTHS.updated,
    // 旧窄档的时间列宽（136）正好是"`YYYY-MM-DD HH:mm` 不被裁掉分钟"的下限，
    // 所以它直接当 `min`：压缩只在这里为止，再窄就只能收列。
    min: GROUP_COLUMN_WIDTHS.updatedNarrow,
    priority: 1,
  },
  {
    key: "delivery",
    ideal: GROUP_COLUMN_WIDTHS.delivery,
    min: GROUP_COLUMN_WIDTHS.delivery,
    priority: 1,
  },
  {
    key: "actions",
    ideal: GROUP_COLUMN_WIDTHS.actions,
    min: GROUP_COLUMN_WIDTHS.actions,
    priority: 0,
  },
];

/** 理想总宽：量不到容器宽度时的兜底（宁可全显 + 横滚，也不凭空调走数据列）。 */
export const GROUP_TABLE_IDEAL_WIDTH = idealWidthOf(GROUP_COLUMN_SPECS);

/**
 * 版本行栅格的列宽串（`grid-template-columns`）。
 *
 * 与父表**同一套列**：首格 `minmax(0,1fr)` 吃掉身份列，收藏列排在它前面（#17），
 * 其余列照抄父表这一轮实际用的宽度（四档伸缩算出来的整数，见 `GROUP_COLUMN_SPECS`）；
 * 没有 `column-gap`，横向呼吸由每格的 `--rf-group-cell-pad-x` 提供（详见文件头）。
 * 父表没有独立的展开列（箭头在身份格内），所以这里的跟踪列数量与父表相同。
 *
 * 宽度**从父表传入**而不是这里再算一次：窄档父表会**不下发**投递列、备注列也可能被收掉
 * （`resumeGroupedColumns.tsx`）。留一个 `0px` 的空跟踪列虽然在父表里"看不见"，但它仍然
 * 会跟着后面的列一起参与排布，是"少一列"与"零宽列"两种口径混用的开始
 * （`ResumeGroupedTable.test.tsx` 为此守了一条）。
 */
export interface GroupGridLayout {
  /** 父表这一宽度下可见的列 key（`fitColumns` 的结果）。 */
  visible: ReadonlySet<string>;
  /** 父表这一宽度下每列实际用的宽度（整数 px）。 */
  widths: Record<string, number>;
}

export function versionGridColumns(layout: GroupGridLayout): string {
  const tracks: string[] = [];
  if (layout.visible.has("favorite")) tracks.push(`${layout.widths.favorite}px`);
  // `minmax(0,1fr)` 不写空格，方便用例按空格切分核对（CSS 不要求空格）。
  // 身份列永远是弹性列：父表那一侧也**不写宽度**，两边的"剩余空间"才是同一个数。
  tracks.push("minmax(0,1fr)");
  if (layout.visible.has("note")) tracks.push(`${layout.widths.note}px`);
  tracks.push(`${layout.widths.updated}px`);
  if (layout.visible.has("delivery")) tracks.push(`${layout.widths.delivery}px`);
  tracks.push(`${layout.widths.actions}px`);
  return tracks.join(" ");
}
