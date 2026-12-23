// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历列表行的动作项构造（#23 / T28）。
 *
 * 从 `ExternalResumeFileTable.tsx` 抽出：表格主文件只保留 `<Table>` 装配与列定义，
 * 单条动作全集（行尾「⋯」与整行右键共用一份）在这里按记录 + 回调拼出来。
 */
import { Tooltip } from "antd";
import type { ExternalResumeItem } from "../../api/externalResumes";
import type { RowActionItem, RowMenuItem } from "../../components/common/RowActions";
import { CtrlClickJobLink } from "../../components/common/CtrlClickJobLink";
import { t } from "../../i18n";
import { batchSelectAction } from "./resumeTableActions";

/** 动作回调集合：表格把面板传下来的处理函数打包成一份依赖，传给构造器。 */
export interface ExternalRowActionDeps {
  onOpenText: (item: ExternalResumeItem) => void;
  onOpenOriginal: (item: ExternalResumeItem) => void;
  onOpenCheck: (item: ExternalResumeItem) => void;
  onUseForInterview: (item: ExternalResumeItem) => void;
  onDelete: (item: ExternalResumeItem) => void;
  onToggleFavorite: (item: ExternalResumeItem) => void;
  onRename: (item: ExternalResumeItem) => void;
  /** #21：行菜单「设置目标岗位」→ 开详情并自动展开岗位弹层。 */
  onOpenJobLink: (item: ExternalResumeItem) => void;
  /** Q9：行菜单「修改备注」→ 开详情并自动弹出备注编辑。 */
  onEditNote: (item: ExternalResumeItem) => void;
  enterSelecting: () => void;
}

/** 主操作（Q4-A）：恒落「原件」页，文案「查看」；「查看文本」留在行菜单里。 */
export function buildMainAction(
  item: ExternalResumeItem,
  deps: ExternalRowActionDeps,
): RowActionItem {
  return {
    key: "preview",
    label: t("resumesPage.external.open"),
    onClick: () => deps.onOpenOriginal(item),
  };
}

/** 单条动作全集：行尾「⋯」与整行右键共用这一份，两处不会漂。 */
export function buildRowMenu(item: ExternalResumeItem, deps: ExternalRowActionDeps): RowMenuItem[] {
  return [
    buildMainAction(item, deps),
    // 「打开原件」只有上面那一条：第二项若仍是"原件"，菜单里就有两个点下去完全一样的入口。
    // 「查看文本」是**另一条路径**（提取文本），所以只在真有文字时给；没文字时整项不出现
    // ——菜单项不支持"置灰 + 说明"（`tooltip` 只对平铺的 primary 生效），灰着只会更困惑。
    ...(item.has_text
      ? [
          {
            key: "text",
            label: t("resumesPage.external.viewText"),
            onClick: () => deps.onOpenText(item),
          },
        ]
      : []),
    { key: "check", label: t("resumesPage.external.check"), onClick: () => deps.onOpenCheck(item) },
    // 收藏（T28）：与文件名旁的星标同一个动作。菜单文字能说清这一次点下去会发生什么。
    {
      key: "favorite",
      label: item.favorite
        ? t("resumesPage.external.unfavorite")
        : t("resumesPage.external.favorite"),
      onClick: () => deps.onToggleFavorite(item),
    },
    // 重命名 / 关联岗位（#23）：入口进详情抽屉，动作条上的改名弹窗与岗位选择器在页签上方常驻。
    {
      key: "rename",
      label: t("resumesPage.external.rename.action"),
      onClick: () => deps.onRename(item),
    },
    // 备注（Q9）：放重命名之后——两者都是"改这一行的标记"，但备注不改变文件名。
    {
      key: "note",
      label: t("resumesPage.external.note.edit"),
      onClick: () => deps.onEditNote(item),
    },
    {
      key: "job",
      label: t("resumesPage.external.associateJob"),
      onClick: () => deps.onOpenJobLink(item),
    },
    // 多选入口：默认观感不变，点过之后才出现勾选列与批量条。
    batchSelectAction(deps.enterSelecting),
    { key: "divider-actions", type: "divider" },
    {
      key: "delete",
      label: t("resumesPage.external.delete"),
      danger: true,
      // 软删、不弹确认：撤销入口在 Toast 上（见面板的 handleDelete）。
      undo: true,
      onClick: () => deps.onDelete(item),
    },
  ];
}

/** 平铺在行上的主操作：「查看/预览」+「用于面试」（没有文字时置灰并说明原因）。 */
export function buildPrimaryActions(
  item: ExternalResumeItem,
  deps: ExternalRowActionDeps,
): RowActionItem[] {
  return [
    buildMainAction(item, deps),
    {
      key: "interview",
      label: t("resumesPage.external.useForInterview"),
      disabled: !item.has_text,
      // 置灰必须带说明：否则用户只看到一颗点不动的按钮，不知道要先有文字层。
      tooltip: item.has_text ? undefined : t("resumesPage.external.noTextForInterview"),
      onClick: () => deps.onUseForInterview(item),
    },
  ];
}

/**
 * 岗位列渲染（#39b / #4 / #5；2026-12-04 006 改版）——**组头与文件行共用这一个入口**。
 *
 * - 没有岗位 id：低调的「—」；
 * - 有 id 但标题为空（岗位被删）：纯文本 `#id` + 说明，不给死链；
 * - 正常：Ctrl＋单击进入岗位详情。**没有蓝色 Tag**（006）：岗位名是深色纯文本、可换行，
 *   组头 600、数据行 400，样式在 `externalResumeFiles.css` 的
 *   `.external-resume-group-title` / `.external-resume-job-name` 上，不在这里写死。
 *   蓝色只留给文件名——两者一眼可分，且一列里挤两个蓝色元素会互相稀释"哪个能点"。
 *
 * 入参从 `ExternalResumeItem` 放宽成 `{job_id, job_title}`：组头拿的是
 * `ExternalResumeUnit`（没有单份文件的字段），共用同一入口才不会出现"组头一套、行里另一套"。
 */
export interface JobCellSource {
  job_id: number | null;
  job_title: string;
  /** 关联岗位公司名；缺省 / 空串时不显示分隔符。 */
  job_company?: string;
}

export function jobCell(item: JobCellSource, onOpenJob: (jobId: number) => void, isGroup = false) {
  if (!item.job_id) return <span className="external-resume-empty">—</span>;
  if (!item.job_title) {
    return (
      <Tooltip title={t("resumesPage.external.jobMissing")}>
        <span className="external-resume-job-missing">#{item.job_id}</span>
      </Tooltip>
    );
  }
  const company = (item.job_company ?? "").trim();
  return (
    <CtrlClickJobLink
      jobId={item.job_id}
      onOpen={onOpenJob}
      className={isGroup ? "external-resume-group-title" : "external-resume-job-name"}
    >
      {item.job_title}
      {company ? (
        <span className="external-resume-job-company"> · {company}</span>
      ) : null}
    </CtrlClickJobLink>
  );
}
