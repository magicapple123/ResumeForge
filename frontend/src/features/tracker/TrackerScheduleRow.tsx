// SPDX-License-Identifier: Apache-2.0
/**
 * 并行日程时间轴的一行（ISSUE-015 · 015-04）。
 *
 * 数据与全部动作回调都由父级（TrackerAgenda → TrackerPage）经 props 传入，本组件不取数、
 * 不自己发请求。时间窗边界（leftDiff / rightDiff）与今天也由父级算好下发，保证整表行与
 * 表头共用同一套 pct 坐标系。
 *
 * 复用既有进度行的状态下拉、右键菜单、快速编辑触发与岗位深链入口；展示形态换成 5 列网格
 * （公司/岗位 · 时间轴 · 当前阶段 · 下一步 · ⋯），时间轴上画投递空心圆、状态更新实心圆、
 * 下一步菱形，以及已落地实线 / 计划中虚线。
 */
import { CheckOutlined, DownOutlined, LinkOutlined, MoreOutlined } from "@ant-design/icons";
import { Button, Dropdown, Tooltip, Typography } from "antd";
import type { MenuProps } from "antd";
import { memo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CtrlClickJobLink } from "../../components/common/CtrlClickJobLink";
import { useRowActionMenu } from "../../components/common/rowActionMenu";
import {
  RowContextMenu,
  type RowActionItem,
  type RowMenuItem,
} from "../../components/common/RowActions";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { TRACK_STATUS_LABEL_KEYS } from "../../i18n/enum/tracker";
import type { Track, TrackStatus } from "../../types";
import { FUNNEL_STATUSES } from "../../types";
import { safeExternalUrl } from "../../utils/externalUrl";
import { useNativeContextMenuGuard } from "./contextMenuGuard";
import { daysOverdue } from "./trackDates";
import {
  diffDays,
  formatShort,
  outsideEdges,
  pointInWindow,
  sameDay,
  segmentInWindow,
  tickPercentText,
} from "./trackTimeline";
import type { QuickEditBinding, QuickFocusField } from "./TrackQuickEditCard";
import { TrackQuickEditTrigger } from "./TrackQuickEditCard";
import type { QuickSaveResult, TrackQuickFields } from "./useTrackQuickEdit";

/** 行上的全部动作回调；TrackerAgenda 把它透传给每一行。 */
export interface ScheduleRowActions {
  onOpenDetail: (track: Track) => void;
  onEdit: (track: Track) => void;
  onDelete: (track: Track) => void;
  onOpenJob: (jobId: number) => void;
  /** 就地改状态；不传则状态入口只读。 */
  onStatusChange?: (track: Track, next: TrackStatus) => void;
  /** 快速编辑保存；不传则阶段说明 / 下一步 / 日期 chip 都只读。 */
  onQuickEditSave?: (track: Track, fields: TrackQuickFields) => Promise<QuickSaveResult>;
  /** 状态提交中的行 id（防连点）。 */
  statusPendingId?: number | null;
  /** 快速编辑保存中的行 id。 */
  quickSavingId?: number | null;
  /** 深链定位到的行 id：临时高亮。 */
  highlightedId?: number | null;
  /** 长列表每 10 行的分组起点（由父级按序号判定后传入）。 */
  groupStart?: boolean;
}

interface ScheduleRowProps extends ScheduleRowActions {
  track: Track;
  /** 本地今天 `YYYY-MM-DD`。 */
  today: string;
  /** 时间窗左边界（相对今天的天数差）。 */
  leftDiff: number;
  /** 时间窗右边界（相对今天的天数差）。 */
  rightDiff: number;
  /** 行序号（`data-row`）。 */
  rowIndex: number;
  /** 表头刻度对应的百分比位置（保留入参兼容；网格线由 TrackerAgenda 统一绘制）。 */
  guides?: number[];
}

/** 逾期短标记：今天 / 明天 / 昨天 / MM/DD；只有过去的日期才带逾期天数。 */
function dueLabel(diff: number | null, stamp: string): string {
  if (diff === null) return "";
  if (diff === 0) return t("trackerPage.row.today");
  if (diff === 1) return t("trackerPage.row.tomorrow");
  if (diff === -1) return t("trackerPage.row.yesterday");
  return formatShort(stamp);
}

function TrackerScheduleRow({
  track,
  today,
  leftDiff,
  rightDiff,
  rowIndex,
  onOpenDetail,
  onEdit,
  onDelete,
  onOpenJob,
  onStatusChange,
  onQuickEditSave,
  statusPendingId,
  quickSavingId,
  highlightedId,
  groupStart,
}: ScheduleRowProps) {
  useLocale();
  const navigate = useNavigate();
  const buildMenu = useRowActionMenu();
  const rootRef = useRef<HTMLElement | null>(null);
  useNativeContextMenuGuard(rootRef);

  const statusPending = statusPendingId === track.id;
  const quickSaving = quickSavingId === track.id;
  const highlighted = highlightedId === track.id;
  const displayName = track.company || track.title || t("trackerUi.card.fallbackName");
  const link = track.link ? safeExternalUrl(track.link) : null;
  const jobIdValue = track.job_link_id ?? null;
  const jobTitle = track.title || t("trackerUi.card.emptyTitle");

  // ===== 时间轴日期（全部按本地日期解析，缺失留 null，不补造节点）=====
  const appliedDiff = diffDays(track.applied_at, today);
  const statusDiff = diffDays(track.status_date, today);
  const nextDiff = diffDays(track.next_action_date, today);
  const edges = outsideEdges([appliedDiff, statusDiff, nextDiff], leftDiff, rightDiff);
  const allMissing = appliedDiff === null && statusDiff === null && nextDiff === null;

  // 投递与状态更新同一天 → 投递空心圆套双圈；下一步与任一节点同一天 → 菱形微偏移。
  const doubleRing =
    appliedDiff !== null && statusDiff !== null && sameDay(track.applied_at, track.status_date);
  const nextMulti =
    nextDiff !== null &&
    ((statusDiff !== null && sameDay(track.next_action_date, track.status_date)) ||
      (appliedDiff !== null && sameDay(track.next_action_date, track.applied_at)));

  // 已落地段：投递 → 状态更新；计划中段：状态更新（缺省投递）→ 下一步。
  // 线段由纯函数按窗口裁剪（left/right 双锚点），窗口外端点不会把线推出时间轴列。
  const elapsed = segmentInWindow(appliedDiff, statusDiff, leftDiff, rightDiff);
  const plannedBegin = statusDiff !== null ? statusDiff : appliedDiff;
  const planned = segmentInWindow(plannedBegin, nextDiff, leftDiff, rightDiff);

  // 窗口外的节点不绘制；只有落在窗口内才出点 / 菱形。
  const showApplied = pointInWindow(appliedDiff, leftDiff, rightDiff);
  const showStatus = pointInWindow(statusDiff, leftDiff, rightDiff);
  const showNext = pointInWindow(nextDiff, leftDiff, rightDiff);

  const plotAriaDates = [track.applied_at, track.status_date, track.next_action_date]
    .filter((stamp) => Boolean(stamp))
    .map((stamp) => formatShort(stamp))
    .join(" · ");

  // ===== 状态下拉（与 TrackCard 同一套顺序：推进项 → 主线 5 格 → 分隔 → 已结束/待确认）=====
  const currentIndex = FUNNEL_STATUSES.indexOf(track.status);
  const nextStatus: TrackStatus | null =
    currentIndex >= 0 ? (FUNNEL_STATUSES[currentIndex + 1] ?? null) : null;
  const statusOption = (value: TrackStatus): NonNullable<MenuProps["items"]>[number] => ({
    key: value,
    disabled: value === track.status,
    label: (
      <span className="track-status-option">
        <span className="track-status-option-label" data-hi-stage={value}>
          <span className="track-status-option-dot" aria-hidden="true" />
          {t(TRACK_STATUS_LABEL_KEYS[value])}
        </span>
        {value === track.status && (
          <CheckOutlined className="track-status-option-check" aria-hidden="true" />
        )}
      </span>
    ),
    onClick: () => onStatusChange?.(track, value),
  });
  const statusMenu: MenuProps["items"] = [
    ...(nextStatus
      ? [
          {
            key: "advance",
            label: t("trackerUi.card.advanceTo", {
              stage: t(TRACK_STATUS_LABEL_KEYS[nextStatus]),
            }),
            onClick: () => onStatusChange?.(track, nextStatus),
          },
          { key: "advance-divider", type: "divider" as const },
        ]
      : []),
    ...FUNNEL_STATUSES.map(statusOption),
    { key: "terminal-divider", type: "divider" as const },
    statusOption("rejected"),
    statusOption("unknown"),
  ];
  const [statusOpen, setStatusOpen] = useState(false);
  const statusInteractive = Boolean(onStatusChange) && !statusPending;

  // 快速编辑：焦点状态本行自持，三处入口共用一张卡。
  const [quickFocus, setQuickFocus] = useState<QuickFocusField | null>(null);
  const quick: QuickEditBinding = {
    enabled: Boolean(onQuickEditSave),
    focus: quickFocus,
    setFocus: setQuickFocus,
    saving: quickSaving,
    save: onQuickEditSave,
  };

  // ===== 右键 / ⋯ 菜单 =====
  const quickItem: RowActionItem | null = onQuickEditSave
    ? { key: "quick", label: t("trackerUi.quick.action"), onClick: () => setQuickFocus("stage") }
    : null;
  const sharedItems: RowMenuItem[] = [
    {
      key: "detail",
      label: t("trackerPage.action.viewDetail"),
      onClick: () => onOpenDetail(track),
    },
    ...(quickItem ? [quickItem] : []),
    { key: "edit", label: t("trackerUi.card.action.edit"), onClick: () => onEdit(track) },
  ];
  const deleteItem: RowActionItem = {
    key: "delete",
    label: t("trackerUi.card.action.delete"),
    danger: true,
    undo: true,
    onClick: () => onDelete(track),
  };
  const statusTargets: TrackStatus[] = [...FUNNEL_STATUSES, "rejected", "unknown"];
  const advanceItem: RowActionItem | null = nextStatus
    ? {
        key: "advance",
        label: t("trackerUi.card.advanceTo", { stage: t(TRACK_STATUS_LABEL_KEYS[nextStatus]) }),
        disabled: statusPending,
        onClick: () => onStatusChange?.(track, nextStatus),
      }
    : null;
  const statusSubmenu: RowActionItem = {
    key: "status",
    label: t("trackerUi.card.action.status"),
    disabled: statusPending,
    children: [
      ...(advanceItem ? [advanceItem] : []),
      ...statusTargets.map((value): RowActionItem => ({
        key: `status:${value}`,
        label: t(TRACK_STATUS_LABEL_KEYS[value]),
        disabled: value === track.status || statusPending,
        icon: value === track.status ? <CheckOutlined aria-hidden="true" /> : undefined,
        onClick: () => onStatusChange?.(track, value),
      })),
    ],
  };
  const moreMenuItems: RowMenuItem[] = [...sharedItems, deleteItem];
  const contextMenuItems: RowMenuItem[] = [
    ...sharedItems,
    ...(jobIdValue !== null
      ? [
          {
            key: "openJob",
            label: t("trackerPage.action.viewJob"),
            onClick: () => onOpenJob(jobIdValue),
          } as RowActionItem,
        ]
      : []),
    ...(onStatusChange ? [statusSubmenu] : []),
    deleteItem,
  ];

  const overdueDays = daysOverdue(track.next_action_date);

  const rowClass = [
    "agenda-row",
    highlighted ? "is-highlighted" : "",
    groupStart ? "is-group-start" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const card = (
    <article
      ref={rootRef}
      className={rowClass}
      data-track-id={track.id}
      data-row={rowIndex}
      data-hi-stage={track.status}
    >
      <div className="agenda-row-ident">
        <div className="agenda-idline">
          <button
            type="button"
            className="agenda-company"
            aria-label={t("trackerPage.row.detailAria", { name: displayName })}
            onClick={() => onOpenDetail(track)}
          >
            <strong title={track.company || undefined}>
              {track.company || t("trackerUi.card.emptyCompany")}
            </strong>
          </button>
          {link && (
            <a
              className="agenda-external-link"
              href={link}
              target="_blank"
              rel="noopener noreferrer"
              title={link}
              aria-label={t("trackerUi.card.aria.link", { name: displayName })}
            >
              <LinkOutlined aria-hidden="true" />
            </a>
          )}
        </div>
        {jobIdValue !== null ? (
          <CtrlClickJobLink
            jobId={jobIdValue}
            className="agenda-job-link"
            onOpen={(id) => navigate(`/jobs?job_id=${id}`)}
          >
            {jobTitle}
          </CtrlClickJobLink>
        ) : (
          <Typography.Text type="secondary" className="agenda-role-plain">
            {jobTitle}
          </Typography.Text>
        )}
      </div>

      <Tooltip
        title={
          allMissing ? undefined : (
            <div>
              <strong>
                {track.company || t("trackerUi.card.emptyCompany")} · {jobTitle}
              </strong>
              {track.applied_at && (
                <div>
                  {formatShort(track.applied_at)} · {t("trackerPage.detail.dateApplied")}
                </div>
              )}
              {track.status_date && (
                <div>
                  {formatShort(track.status_date)} · {t(TRACK_STATUS_LABEL_KEYS[track.status])}
                  {track.stage_note ? ` · ${track.stage_note}` : ""}
                </div>
              )}
              {track.next_action_date && (
                <div>
                  {formatShort(track.next_action_date)} ·{" "}
                  {track.next_action || t("trackerPage.detail.nextAction")}
                </div>
              )}
            </div>
          )
        }
        mouseEnterDelay={0.22}
        placement="top"
      >
        <button
          type="button"
          className="agenda-plot"
          onClick={() => onOpenDetail(track)}
          aria-label={t("trackerPage.row.plotAria", {
            company: track.company || jobTitle,
            dates: plotAriaDates,
          })}
        >
          <span className="agenda-markers">
            {edges.before && (
              <span className="agenda-edge agenda-edge--before" aria-hidden="true" />
            )}
            {edges.after && <span className="agenda-edge agenda-edge--after" aria-hidden="true" />}
            {elapsed && (
              <span
                className="agenda-line agenda-line--elapsed"
                style={{ left: elapsed.left, right: elapsed.right }}
                aria-hidden="true"
              />
            )}
            {planned && (
              <span
                className="agenda-line agenda-line--planned"
                style={{ left: planned.left, right: planned.right }}
                aria-hidden="true"
              />
            )}
            {showApplied && appliedDiff !== null && (
              <span
                className={`agenda-dot agenda-dot--applied${doubleRing ? " agenda-dot--double" : ""}`}
                style={{ left: tickPercentText(appliedDiff, leftDiff, rightDiff) }}
                aria-hidden="true"
              />
            )}
            {showStatus && statusDiff !== null && (
              <span
                className="agenda-dot agenda-dot--status"
                style={{ left: tickPercentText(statusDiff, leftDiff, rightDiff) }}
                aria-hidden="true"
              />
            )}
            {showNext && nextDiff !== null && (
              <span
                className={`agenda-diamond${nextMulti ? " agenda-diamond--multi" : ""}`}
                style={{ left: tickPercentText(nextDiff, leftDiff, rightDiff) }}
                aria-hidden="true"
              />
            )}
            {allMissing && (
              <small className="agenda-plot-empty">{t("trackerPage.detail.dateEmpty")}</small>
            )}
          </span>
        </button>
      </Tooltip>

      <div className="agenda-row-stage">
        <Dropdown
          trigger={["click"]}
          disabled={!statusInteractive}
          open={statusOpen}
          onOpenChange={setStatusOpen}
          menu={{ items: statusMenu }}
        >
          <button
            type="button"
            className={`agenda-status-button${statusPending ? " is-pending" : ""}`}
            aria-haspopup="menu"
            aria-expanded={statusOpen}
            aria-label={t("trackerUi.card.aria.statusMenu", {
              name: displayName,
              status: t(TRACK_STATUS_LABEL_KEYS[track.status]),
            })}
            data-hi-stage={track.status}
            disabled={!statusInteractive}
          >
            <span className="agenda-status">
              <span className="agenda-status-dot" aria-hidden="true" />
              {t(TRACK_STATUS_LABEL_KEYS[track.status])}
              <DownOutlined className="agenda-status-caret" aria-hidden="true" />
            </span>
          </button>
        </Dropdown>
        <div className="agenda-stage-note">
          {track.stage_note ? (
            <TrackQuickEditTrigger quick={quick} track={track} variant="stage" name={displayName}>
              {track.stage_note}
            </TrackQuickEditTrigger>
          ) : (
            <TrackQuickEditTrigger
              quick={quick}
              track={track}
              variant="stageEmpty"
              name={displayName}
            >
              {t("trackerUi.quick.addStageNote")}
            </TrackQuickEditTrigger>
          )}
        </div>
      </div>

      <div className="agenda-row-next">
        <TrackQuickEditTrigger
          quick={quick}
          track={track}
          variant={track.next_action ? "next" : "nextEmpty"}
          name={displayName}
        >
          {track.next_action ||
            (track.next_action_date
              ? t("trackerUi.card.emptyNextAction")
              : t("trackerPage.row.addAction"))}
        </TrackQuickEditTrigger>
        {track.next_action_date && (
          <span
            className={`agenda-date${overdueDays === 0 ? " is-due" : overdueDays > 0 ? " is-overdue" : ""}`}
          >
            <TrackQuickEditTrigger quick={quick} track={track} variant="chip" name={displayName}>
              {dueLabel(nextDiff, track.next_action_date)}
            </TrackQuickEditTrigger>
            {overdueDays > 0 && (
              <small className="agenda-next-overdue">
                {t("trackerUi.card.overdueDays", { days: overdueDays })}
              </small>
            )}
          </span>
        )}
      </div>

      <div className="agenda-row-actions">
        <Dropdown trigger={["click"]} menu={{ items: buildMenu(moreMenuItems) }}>
          <Button
            size="small"
            type="text"
            className="agenda-more"
            icon={<MoreOutlined />}
            aria-label={t("trackerUi.card.aria.more", { name: displayName })}
          />
        </Dropdown>
      </div>
    </article>
  );

  return (
    <RowContextMenu items={contextMenuItems} adaptive>
      {card}
    </RowContextMenu>
  );
}

export default memo(TrackerScheduleRow);
