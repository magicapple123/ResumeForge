// SPDX-License-Identifier: Apache-2.0
/**
 * 岗位广场表格的列宽与伸缩参数（条目 6 + 条目 7）。
 *
 * 列宽与 `scroll.x` 曾经各写各的：9 列宽度和 1364，`scroll.x` 却是 1350——改列宽忘了同步，
 * 于是 1928×1308 下"操作"列被切掉半个。现在数字只有这一份：`JOB_COL_WIDTH` 给列的
 * `width`，`JOB_TABLE_IDEAL_WIDTH` 由它求和得出，`scroll.x` 再交给 `fitColumns` 算。
 *
 * `ideal` 取条目 6 用户拍板的"压缩列宽、9 列全留"那一版（合计 1170），比原来的 1364
 * 少 194px：用户明确不接受"收起备注列"，所以窄宽度先压列宽，压到 `min` 再按
 * `priority` 收列。
 */
import { idealWidthOf } from "../tables/columnFit";
import type { ColumnFitSpec } from "../tables/columnFit";

/** 九列的理想宽度（条目 6 的定值，合计 1170）。 */
export const JOB_COL_WIDTH = {
  // 收藏列 48px 时表头「收藏」会被挤成两行（6字题换行 = 整个表头变高）。
  favorite: 56,
  title: 330,
  // 公司名两行折成三行看着很散（"上海星律律师事务所×何者科技"这类长名），给到能放一行。
  company: 176,
  location: 96,
  jobType: 76,
  status: 90,
  note: 128,
  postedAt: 124,
  actions: 178,
} as const;

/**
 * 四档伸缩参数（顺序即列序：同优先级从后往前收）。
 *
 * - `priority 0`：岗位、公司、状态、操作。前三个是"这条是什么"的最小信息集；「操作」列在
 *   `min` 宽下正好放得下「详情 / 生成简历」两颗按钮 +「⋯」，压穿它等于让人点不到，
 *   所以它的 `min` 就是 `ideal`（不留压缩余量）。
 * - `priority 1`：城市、类型、发布时间。它们是辅助判断（在哪、什么性质、多久前），
 *   收列后仍能在详情里看到。
 * - `priority 2`：收藏、备注。收藏在行菜单里也有同一个动作；备注是最"附带"的一列，
 *   与条目 6 里"用户不接受收起备注列"的取舍一致——只有在真放不下时才收。
 */
export const JOB_COLUMN_SPECS: ColumnFitSpec[] = [
  { key: "favorite", ideal: JOB_COL_WIDTH.favorite, min: JOB_COL_WIDTH.favorite, priority: 2 },
  { key: "title", ideal: JOB_COL_WIDTH.title, min: 280, priority: 0 },
  { key: "company", ideal: JOB_COL_WIDTH.company, min: 96, priority: 0 },
  { key: "location", ideal: JOB_COL_WIDTH.location, min: 64, priority: 1 },
  { key: "job_type", ideal: JOB_COL_WIDTH.jobType, min: 60, priority: 1 },
  { key: "status", ideal: JOB_COL_WIDTH.status, min: 72, priority: 0 },
  { key: "note", ideal: JOB_COL_WIDTH.note, min: 120, priority: 2 },
  { key: "posted_at", ideal: JOB_COL_WIDTH.postedAt, min: 112, priority: 1 },
  { key: "actions", ideal: JOB_COL_WIDTH.actions, min: JOB_COL_WIDTH.actions, priority: 0 },
];

/** 理想总宽 = 九列之和；量不到容器宽度时用它兜底（宁可全显 + 横滚）。 */
export const JOB_TABLE_IDEAL_WIDTH = idealWidthOf(JOB_COLUMN_SPECS);

/**
 * 多选态 antd 插在最前面的勾选列宽（antd 的默认量级）。
 *
 * 它和九列抢同一块容器宽度，所以直接作为一个 spec 并进求解：`priority 0`——勾选列不是
 * "可选信息"，为省空间收掉它等于让人没法批量操作。并进来之后 `scroll.x` 恒等于
 * `fit.tableWidth`，调用点不必再自己加一次（加一次的写法有两份宽度口径，正是本条要消的）。
 */
export const JOB_SELECTION_COL_WIDTH = 32;

/** 多选态的列组：勾选列 + 九列（顺序即列序，勾选列排最前）。 */
export const JOB_COLUMN_SPECS_WITH_SELECTION: ColumnFitSpec[] = [
  {
    key: "selection",
    ideal: JOB_SELECTION_COL_WIDTH,
    min: JOB_SELECTION_COL_WIDTH,
    priority: 0,
  },
  ...JOB_COLUMN_SPECS,
];

/** 多选态的理想总宽（兜底值同理要跟着多出来的勾选列增长）。 */
export const JOB_TABLE_IDEAL_WIDTH_WITH_SELECTION = idealWidthOf(JOB_COLUMN_SPECS_WITH_SELECTION);

/**
 * 备注单元格里 `Typography.Text` 的 `maxWidth`：列宽减去单元格左右内边距（20px 量级）。
 * 它必须跟着列宽变，否则列压窄后 160 会把省略号顶失效（条目 6 的第 2 条）。
 */
export const JOB_NOTE_TEXT_MAX_WIDTH = JOB_COL_WIDTH.note - 20;
