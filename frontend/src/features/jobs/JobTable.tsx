// SPDX-License-Identifier: Apache-2.0
/** 岗位列表表格、列渲染和分页。 */

import {
  ApartmentOutlined,
  CheckSquareOutlined,
  PlusOutlined,
  StarFilled,
  StarOutlined,
} from "@ant-design/icons";
import { Button, Table, Tag, Tooltip, Typography } from "antd";
import type { TableColumnsType } from "antd";
import type { SortOrder, TableRowSelection } from "antd/es/table/interface";
import type { HTMLAttributes } from "react";
import { useMemo, useRef, useState } from "react";
import JobResumeGraphModal from "./graph/JobResumeGraphModal";
import { JOB_STATUS_META, type JobList, type Page } from "../../types";
import { formatDateTime } from "../../utils/format";
import { RowActions, RowContextMenu, type RowActionItem } from "../../components/common/RowActions";
import { jobRowMenuGroups } from "../context-menu/rowMenuGroups";
import { useToast } from "../../hooks/useToast";
import SkillTags from "./SkillTags";
import { JOB_SOURCE_LABEL_KEYS, jobSourceKind } from "../../utils/jobSource";
import { nextSortState, sortOrderFor, type JobSortState } from "../../utils/jobSort";
import { t } from "../../i18n";
import { jobTypeLabelKey } from "../../i18n/enum/jobs";
import { useLocale } from "../../i18n/i18nContext";
import { fitColumns } from "../tables/columnFit";
import { stretchWidths } from "../tables/stretchColumns";
import { useElementWidth } from "../../hooks/useElementWidth";
import {
  JOB_COL_WIDTH,
  JOB_COLUMN_SPECS,
  JOB_COLUMN_SPECS_WITH_SELECTION,
  JOB_NOTE_TEXT_MAX_WIDTH,
  JOB_TABLE_IDEAL_WIDTH,
  JOB_TABLE_IDEAL_WIDTH_WITH_SELECTION,
} from "./jobColumnLayout";
import { jobCopyMenu } from "./jobRowCopyActions";
import { jobStatusText, normalizeJobStatus } from "./jobStatusText";
import { useJobExternalResumeUpload } from "./useJobExternalResumeUpload";

// 值域与 pages/jobs/jobFilterOptions.ts 的 BatchAction 保持一致（新增动作两处同步改）；
// 此处只判「有无批量操作进行中」，不区分具体动作。类型本地持有是因为 components
// 不反向依赖 pages。
type BatchAction = "status" | "delete" | "enqueue" | null;

interface Props {
  jobs: Page<JobList> | undefined;
  loading: boolean;
  selectionMode: boolean;
  rowSelection: TableRowSelection<JobList>;
  batchAction: BatchAction;
  favoriteJobId: number | null;
  /** 深链定位到的行（#38）：临时底色，2 秒后由 hook 清空。 */
  highlightedJobId?: number | null;
  page: number;
  pageSize: number;
  onToggleFavorite: (job: JobList) => void;
  onOpenDetail: (job: JobList) => void;
  onGenerate: (job: JobList) => void;
  onWrite: (job: JobList) => void;
  /**
   * 右键「添加到求职进度」（PR-16）：由页面注入「打开进度表单」的入口。
   * 不传就不渲染这一项——测试与嵌入场景不该凭空多出一个点了没反应的菜单项。
   */
  onAddToTrack?: (job: JobList) => void;
  onViewResumes: (job: JobList) => void;
  onEdit: (job: JobList) => void;
  /** Q9：行菜单「修改备注」。不传就不渲染这一项（嵌入/测试场景不凭空多动作）。 */
  onEditNote?: (job: JobList) => void;
  onDelete: (job: JobList) => void;
  /** 右键菜单「批量选择」的动作：进入选择模式（工具栏按钮已收进这里，R8）。 */
  onEnterSelecting: () => void;
  /** 多选态的整行右键菜单：只给批量动作（逐个执行，不是合成一份结果）。 */
  bulkActions: RowActionItem[];
  onPageChange: (page: number, pageSize: number) => void;
  /** 每页条数选项：传模块级常量，保证存储偏好一定落在选项内（Q1）。 */
  pageSizeOptions?: readonly number[];
  /** 当前排序（受控）：列头箭头由它决定，点击列头经 onSortChange 回到 URL 状态里。 */
  sortState: JobSortState;
  onSortChange: (state: JobSortState) => void;
}

/**
 * `active` / `open` 是历史落库值：显示前先归一到「开放中」再查颜色与展示名。
 * 归一逻辑在 `jobStatusText.ts`，列表 Tag 与「复制整行」共用同一份。
 */
export default function JobTable({
  jobs,
  loading,
  selectionMode,
  rowSelection,
  batchAction,
  favoriteJobId,
  highlightedJobId = null,
  page,
  pageSize,
  onToggleFavorite,
  onOpenDetail,
  onGenerate,
  onWrite,
  onAddToTrack,
  onViewResumes,
  onEdit,
  onEditNote,
  onDelete,
  onEnterSelecting,
  bulkActions,
  onPageChange,
  pageSizeOptions,
  sortState,
  onSortChange,
}: Props) {
  // 本组件用模块级 t()：必须订阅语言变化，否则切语言后列头与菜单不重渲染。
  useLocale();
  // 「复制」的 Toast：工厂用同一个 message key 覆盖，连点不会堆成一列。
  const toast = useToast();
  const [graphJob, setGraphJob] = useState<JobList | null>(null);
  /**
   * 窄宽度策略（条目 6 + 条目 7）：判据是这块表格**自己**能拿到的宽度，不是视口。
   * `scroll.x` 也不再写死——列宽与表宽都由 `JOB_COLUMN_SPECS` 算出来，改列宽不会再
   * 出现"改了列没改 scroll.x"的漂移（1928×1308 下操作列被切正是那次漂移）。
   */
  const hostRef = useRef<HTMLDivElement>(null);
  /**
   * 多选态的勾选列并进 specs（`priority 0`，见 `jobColumnLayout.ts`）：这样
   * `scroll.x` 恒为 `fit.tableWidth`，不必在调用点再加一次 32。
   */
  const specs = selectionMode ? JOB_COLUMN_SPECS_WITH_SELECTION : JOB_COLUMN_SPECS;
  const containerWidth = useElementWidth(
    hostRef,
    selectionMode ? JOB_TABLE_IDEAL_WIDTH_WITH_SELECTION : JOB_TABLE_IDEAL_WIDTH,
  );
  const fit = useMemo(() => fitColumns(specs, containerWidth), [specs, containerWidth]);
  // 「添加外部简历」的弹窗与上传流程（岗位由入口那一行预设，见 hook 文件头）。
  const externalResumeUpload = useJobExternalResumeUpload();
  const allColumns: TableColumnsType<JobList> = [
    {
      // 表头不折行：48px 时「收藏」会被挤成两行，整个表头跟着变高（standalone 单字换行看着像竖排）。
      title: <span style={{ whiteSpace: "nowrap" }}>{t("jobTable.column.favorite")}</span>,
      key: "favorite",
      width: JOB_COL_WIDTH.favorite,
      align: "center",
      render: (_, job) => (
        <Tooltip
          title={job.favorite ? t("jobTable.action.unfavorite") : t("jobTable.action.favorite")}
        >
          <Button
            type="text"
            size="small"
            aria-label={
              job.favorite ? t("jobTable.action.unfavorite") : t("jobTable.action.favorite")
            }
            className={`job-favorite-button${job.favorite ? " is-favorite" : ""}`}
            icon={job.favorite ? <StarFilled /> : <StarOutlined />}
            // 收藏改为乐观更新（#41）：不再转圈，只禁用**这一行**防连点；
            // 其它行的星标保持可点（原来的全表禁用会让翻页外的操作一起卡住）。
            disabled={batchAction !== null || favoriteJobId === job.id}
            onClick={() => onToggleFavorite(job)}
          />
        </Tooltip>
      ),
    },
    {
      title: t("jobTable.column.title"),
      dataIndex: "title",
      key: "title",
      // 宽度见 `features/jobs/jobColumnLayout.ts`：9 列 `ideal` 之和 1170，`scroll.x` 由它
      // 求和 / 四档伸缩算出，不再手写（条目 6 的 1350 vs 1364 漂移就是手写造成的）。
      width: JOB_COL_WIDTH.title,
      // 排序走服务端（R14）：本页数据本地排序在分页下必错。
      sorter: true,
      sortOrder: sortOrderFor("title", sortState),
      showSorterTooltip: { title: t("jobTable.sort.title") },
      // 悬停整格都能看到导入时间：之前 Tooltip 只挂在岗位名那颗链接上，
      // 鼠标停在关键字标签或旁边空白处就没有提示，等于只有一半时候管用。
      // 岗位名**单行 + 省略号**（2026-12-11）：名字长到折行时整行会被撑成两三行、
      // 来源标签也被挤到下一行，行高就不固定了。这里改成 nowrap 由链接自己截断，
      // 来源标签 `flex: 0 0 auto` 始终停在名字右侧可见。完整名字靠 `title` 悬停。
      render: (_, job) => (
        <Tooltip title={t("jobTable.tooltip.importedAt", { time: formatDateTime(job.created_at) })}>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
              <Button
                type="link"
                className="table-text-link job-title-link"
                title={job.title}
                disabled={batchAction !== null}
                onClick={batchAction === null ? () => onOpenDetail(job) : undefined}
              >
                {job.title}
              </Button>
              {jobSourceKind(job) === "collected" ? (
                <Tag color="purple" style={{ marginInlineEnd: 0, flex: "0 0 auto" }}>
                  {t(JOB_SOURCE_LABEL_KEYS.collected)}
                </Tag>
              ) : (
                <Tag style={{ marginInlineEnd: 0, flex: "0 0 auto" }}>
                  {t(JOB_SOURCE_LABEL_KEYS.manual)}
                </Tag>
              )}
            </div>
            <div style={{ marginTop: 4, minWidth: 0 }}>
              {/* nowrap：标签换行会把行高顶起来，10 条/页就撑出页面竖滚条。 */}
              <SkillTags tags={job.keywords} max={4} nowrap />
            </div>
          </div>
        </Tooltip>
      ),
    },
    {
      title: t("jobTable.column.company"),
      dataIndex: "company",
      key: "company",
      width: JOB_COL_WIDTH.company,
      sorter: true,
      sortOrder: sortOrderFor("company", sortState),
      showSorterTooltip: { title: t("jobTable.sort.company") },
      // 折行会让行高在 44~76px 之间跳（相邻行看着不齐），统一单行 + 省略号。
      ellipsis: { showTitle: true },
      render: (value) => value || "-",
    },
    {
      title: t("jobTable.column.location"),
      dataIndex: "location",
      key: "location",
      width: JOB_COL_WIDTH.location,
      ellipsis: { showTitle: true },
      render: (value) => value || "-",
    },
    {
      title: t("jobTable.column.jobType"),
      dataIndex: "job_type",
      key: "job_type",
      width: JOB_COL_WIDTH.jobType,
      // 展示名走语言包，落库的 job_type 一个字符不动；表里没有的取值原样显示。
      render: (value: string) => {
        const labelKey = jobTypeLabelKey(value);
        return value && labelKey ? t(labelKey) : value;
      },
    },
    {
      title: t("jobTable.column.status"),
      dataIndex: "status",
      key: "status",
      width: JOB_COL_WIDTH.status,
      render: (value: string) => {
        // 先归一再查表：`active` / `open` 是历史落库值（见 jobStatusText.ts）。
        // 颜色仍来自 `types/job.ts` 的 JOB_STATUS_META（唯一来源），展示名来自语言包；
        // 两张表都没登记的取值按原逻辑回退，不丢信息。
        const normalized = normalizeJobStatus(value);
        return (
          <Tag color={JOB_STATUS_META[normalized]?.color ?? "default"}>
            {jobStatusText(value) || "-"}
          </Tag>
        );
      },
    },
    {
      title: t("jobTable.column.note"),
      dataIndex: "note",
      key: "note",
      width: JOB_COL_WIDTH.note,
      render: (_, job) => {
        const hasImages = (job.note_images?.length ?? 0) > 0;
        const text = job.note || "";
        return (
          <div className="job-note-cell">
            <Typography.Text
              type={text ? undefined : "secondary"}
              ellipsis={text ? { tooltip: text } : undefined}
              style={{ display: "block", maxWidth: JOB_NOTE_TEXT_MAX_WIDTH }}
            >
              {text || "-"}
            </Typography.Text>
            {hasImages && (
              <Tooltip title={t("jobTable.note.imageHint", { count: job.note_images.length })}>
                <Tag color="blue" className="job-note-image-tag">
                  {t("jobTable.note.imageCount", { count: job.note_images.length })}
                </Tag>
              </Tooltip>
            )}
          </div>
        );
      },
    },
    {
      title: t("jobTable.column.postedAt"),
      dataIndex: "posted_at",
      // 列里展示招聘信息自己写的 posted_at；排序键 `posted_desc` 也按它排——
      // 解析不出日期（空串 / "3 天前"）时后端回落到导入日期，不会把这类岗位甩到两端。
      key: "posted_at",
      width: JOB_COL_WIDTH.postedAt,
      sorter: true,
      sortOrder: sortOrderFor("posted_at", sortState),
      // 默认就是倒序：把方向序列反过来，第一下点击才会真的变成升序。
      // 用默认的 ["ascend","descend"] 时，第一次点击是"取消排序"，而取消后又回到默认
      // 倒序——用户看到的是"点了没反应"。
      sortDirections: ["descend", "ascend"],
      showSorterTooltip: { title: t("jobTable.sort.postedAt") },
      render: (value: string) => value || "-",
    },
    {
      title: t("jobTable.column.actions"),
      key: "actions",
      // 178 = 「详情 / 生成简历」两颗按钮 + 一个「⋯」（压缩后的定值，见 `JOB_COL_WIDTH`）。
      width: JOB_COL_WIDTH.actions,
      // 与简历中心的「操作」列一致右对齐：两页都是"这一行能做什么"，靠右才贴手。
      align: "right",
      render: (_, job) => (
        // 三点与右键菜单共用同一份次级操作（见 secondaryActions）；`disabled` 一处同时
        // 作用于主按钮和三点——批量任务运行中、以及勾选（选择模式）下都不该对单行动手，
        // 否则「详情 / 生成简历」会在选择模式下被误点（条目 01）。
        <RowActions
          primary={primaryActions(job)}
          more={secondaryActions(job)}
          disabled={batchAction !== null || selectionMode}
        />
      ),
    },
  ];

  /**
   * 只下发这一宽度下可见的列，并**按求解结果改列宽**：第 2 档的"按比例压"就靠这一步。
   * 只改 `scroll.x` 不改 `width` 的话，`table-layout: fixed` 会把表撑回九列 ideal 之和
   * （1170），容器照样横滚——压宽等于没做。
   */
  const visibleColumns = allColumns.filter((column) => fit.visible.has(String(column.key)));
  // 多出来的宽度交给公式处理：岗位先吃（封顶 40%）、其余按比例摊、
  // 「操作」列宽度锁死。规则与理由见 `features/tables/stretchColumns.ts`。
  const widths = stretchWidths(
    {
      widths: fit.widths,
      // 可见列必须取自 `specs`（多选态含 32px 勾选列）：只映射业务列会让余量摊分漏掉
      // 勾选列，九列之和被摊到 `fit.tableWidth`，实际渲染却是「勾选列 + 九列」，
      // 底部恒定多一条 32px 横滚条（Q-03）。顺序即列序，勾选列排最前。
      visible: specs.filter((spec) => fit.visible.has(spec.key)),
      tableWidth: fit.tableWidth,
    },
    { elasticKey: "title", pinnedKeys: ["actions", "favorite"] },
  );
  const columns = visibleColumns.map((column) => {
    const width = widths[String(column.key)];
    return width === undefined ? column : { ...column, width };
  });

  /** 主操作直接平铺在行上；其余操作（含删除）进行内「更多」下拉与整行右键菜单。 */
  const primaryActions = (job: JobList): RowActionItem[] => [
    { key: "detail", label: t("jobTable.action.detail"), onClick: () => onOpenDetail(job) },
    { key: "generate", label: t("jobTable.action.generate"), onClick: () => onGenerate(job) },
  ];

  /**
   * 次级操作：行内「更多」下拉与整行右键菜单共用这一份（两处保证完全一致）。
   *
   * 「复制」子菜单放在「编辑」之前、删除之前：它是一次性取数动作（拿出去贴表单 /
   * 发内推 / 粘进表格），既不是主操作也不该压住删除；两处入口都是这一份清单。
   */
  const secondaryActions = (job: JobList): RowActionItem[] => [
    { key: "write", label: t("jobTable.action.write"), onClick: () => onWrite(job) },
    // 「添加到求职进度」（PR-16）紧跟「写简历」：两者都是"从岗位出发产生一份材料"，
    // 而进度是投递动作本身，比下面的查看类动作更靠前。没有回调就整项不渲染。
    ...(onAddToTrack
      ? [
          {
            key: "track",
            label: t("jobTable.action.addToTrack"),
            icon: <PlusOutlined />,
            onClick: () => onAddToTrack(job),
          } satisfies RowActionItem,
        ]
      : []),
    // 「添加外部简历」放在「写简历」之后、「查看简历」之前：三个动作是同一类
    // （给这个岗位配一份简历），而外部简历是"别处生成、只读快照"，紧挨着写简历更顺。
    {
      key: "external-resume",
      label: t("resumesPage.external.addFromJob"),
      onClick: () => externalResumeUpload.openForJob(job),
    },
    { key: "resumes", label: t("jobTable.action.resumes"), onClick: () => onViewResumes(job) },
    {
      key: "resume-graph",
      label: t("jobTable.action.resumeGraph"),
      icon: <ApartmentOutlined />,
      onClick: () => setGraphJob(job),
    },
    jobCopyMenu(job, toast),
    // Q9：备注放在「复制」之后、「编辑」之前——它改的是这条记录的标记，不是整份表单。
    ...(onEditNote
      ? [
          {
            key: "note",
            label: t("jobTable.action.note"),
            onClick: () => onEditNote(job),
          } satisfies RowActionItem,
        ]
      : []),
    { key: "edit", label: t("jobTable.action.edit"), onClick: () => onEdit(job) },
    {
      key: "delete",
      label: t("common.action.delete"),
      danger: true,
      // 软删可撤销：不弹确认，5 秒撤销在 Toast 上。
      undo: true,
      onClick: () => onDelete(job),
    },
  ];

  /** 整行右键：鼠标不在行内链接上，给完整清单更方便。
   * 选择模式下换成批量动作：勾选状态下的右键是"对所选这批做什么"，
   * 再混进单行的编辑/删除会让"删的是这一行还是所选"变成歧义。 */
  const contextActions = (job: JobList): RowActionItem[] =>
    selectionMode
      ? bulkActions
      : [
          {
            key: "batch_select",
            label: t("common.action.batchSelect"),
            icon: <CheckSquareOutlined />,
            onClick: onEnterSelecting,
          } satisfies RowActionItem,
          ...primaryActions(job),
          ...secondaryActions(job),
        ];

  return (
    <>
      <div className="job-table-host" ref={hostRef}>
        <Table
          className="jobs-table"
          rowKey="id"
          // 深链定位到的行（#38）：临时底色，2 秒后由 useJobPositionDeepLink 摘掉。
          rowClassName={(job) => (job.id === highlightedJobId ? "job-row-highlight" : "")}
          rowSelection={selectionMode ? rowSelection : undefined}
          columns={columns}
          dataSource={jobs?.items ?? []}
          loading={loading}
          // 空表（无当前页行）时不启用横向滚动：否则 `.ant-table-content` 会变成
          // "可横滚、区域内却没有任何可聚焦元素"的容器，命中 axe 的
          // `scrollable-region-focusable`（serious）。有数据时表宽由 `fit.tableWidth` 给：
          // 放得下就等于容器宽（不横滚），落到第 4 档才大于容器（允许横滚）。多选态的
          // 勾选列已经算在 specs 里，所以这里不再额外相加。
          scroll={jobs?.items?.length ? { x: fit.tableWidth } : undefined}
          components={{
            body: {
              // 整行右键即可编辑/删除；批量模式下不拦截右键，避免和选择操作打架。
              row: (props: HTMLAttributes<HTMLTableRowElement>) => {
                const rowKey = String((props as { "data-row-key"?: string })["data-row-key"] ?? "");
                const job = (jobs?.items ?? []).find((item) => String(item.id) === rowKey);
                if (batchAction !== null || !job) return <tr {...props} />;
                return (
                  <RowContextMenu
                    items={contextActions(job)}
                    adaptive
                    groups={jobRowMenuGroups()}
                    menuClassName="rf-jobs-row-menu"
                  >
                    <tr {...props} />
                  </RowContextMenu>
                );
              },
            },
          }}
          pagination={{
            current: page,
            pageSize,
            total: jobs?.total ?? 0,
            disabled: batchAction !== null,
            showSizeChanger: true,
            pageSizeOptions: [...(pageSizeOptions ?? [10, 20, 50, 100])],
            showTotal: (total) => t("jobTable.pagination.total", { total }),
            onChange: onPageChange,
          }}
          // 排序交给服务端：只把"排序动作"翻译成 API 参数，分页/筛选的动作各走各的。
          onChange={(_pagination, _filters, sorter, extra) => {
            if (extra.action !== "sort") return;
            const active = Array.isArray(sorter) ? sorter[0] : sorter;
            const columnKey = String(active?.columnKey ?? active?.field ?? "");
            onSortChange(nextSortState(columnKey, active?.order as SortOrder | null | undefined));
          }}
        />
      </div>
      {graphJob && (
        <JobResumeGraphModal
          key={graphJob.id}
          job={graphJob}
          onClose={() => setGraphJob(null)}
          onGenerate={() => {
            setGraphJob(null);
            onGenerate(graphJob);
          }}
        />
      )}
      {/* 外部简历上传弹窗：没有目标行时 `open=false`，与表格同生共死（不需要页面层知道）。 */}
      {externalResumeUpload.modal}
    </>
  );
}
