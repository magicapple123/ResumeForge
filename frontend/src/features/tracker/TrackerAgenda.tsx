// SPDX-License-Identifier: Apache-2.0
/**
 * 并行日程视图（ISSUE-015 · 015-04 + 015-08）。
 *
 * 标题栏（标题 / 当前筛选标签 / 岗位计数 / 图例 / 跨度切换 / 左右移轴 / 今天复位）、
 * 吸顶表头与时间轴行集合。行数据与全部动作回调由父级（TrackerPage）经 props 传入；
 * 视图状态（跨度、移轴偏移）保存在本组件并写入 localStorage，下次进入页面恢复上次位置。
 *
 * 时间窗、刻度、pct 坐标全部来自 `trackTimeline.ts` 纯函数；表头刻度、竖向网格与行内节点
 * 共用同一套百分比位置，避免行与表头对不齐。
 */
import { CloseOutlined, LeftOutlined, RightOutlined } from "@ant-design/icons";
import { Button, Segmented } from "antd";
import { useEffect, useState } from "react";
import EmptyState from "../../components/common/EmptyState";
import { t, type MessageKey } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import type { Track, TrackStatus } from "../../types";
import { todayStamp } from "./trackDates";
import { loadAgendaView, saveAgendaView } from "./agendaViewState";
import TrackerScheduleRow, { type ScheduleRowActions } from "./TrackerScheduleRow";
import {
  formatShort,
  isToday,
  spanSpec,
  tickOffsets,
  tickPercent,
  ticksFor,
  type TimelineSpan,
} from "./trackTimeline";
import { useTimelineSlide } from "./useTimelineSlide";

export interface TrackerAgendaProps {
  /** 当前页的记录（服务端顺序，本地不再排序）。 */
  items: Track[];
  /** 页面总条数（跨页计数，不等于 items.length）。 */
  totalCount: number;
  /** 当前状态筛选值；空串 / 不传表示全部。 */
  statusFilter?: TrackStatus | "";
  /** 当前状态筛选标签的展示名（协议值 → 显示名由父级映射）。 */
  statusFilterLabel?: string;
  /** 清除当前状态筛选；不传则不渲染清除标签。 */
  onClearStatus?: () => void;
  /** 透传给每一行的动作回调。 */
  actions: ScheduleRowActions;
}

const SPAN_OPTIONS: { value: TimelineSpan; labelKey: MessageKey }[] = [
  { value: 14, labelKey: "trackerPage.agenda.span2" },
  { value: 28, labelKey: "trackerPage.agenda.span4" },
  { value: 42, labelKey: "trackerPage.agenda.span6" },
];

function TrackerAgenda({
  items,
  totalCount,
  statusFilter = "",
  statusFilterLabel,
  onClearStatus,
  actions,
}: TrackerAgendaProps) {
  useLocale();
  const [initialView] = useState(loadAgendaView);
  const [span, setSpan] = useState<TimelineSpan>(initialView.span);
  const [offset, setOffset] = useState(initialView.offset);
  const today = todayStamp();

  useEffect(() => {
    saveAgendaView({ span, offset });
  }, [span, offset]);

  // 表头刻度、竖向网格与每一行共用同一组当前帧边界（ISSUE-019 单源插值）。
  const bounds = useTimelineSlide(span, offset);
  const tickStampList = ticksFor(span, offset, today);
  const tickOffsetList = tickOffsets(span, offset);
  const guides = tickOffsetList.map((tick) => tickPercent(tick, bounds.leftDiff, bounds.rightDiff));

  const handleSpanChange = (next: TimelineSpan) => {
    setSpan(next);
    // 切跨度后偏移归 0：新窗口重新以今天为中心。
    setOffset(0);
  };

  const move = (direction: -1 | 1) => {
    setOffset((current) => current + direction * spanSpec(span).step);
  };

  if (items.length === 0) {
    return <EmptyState description={t("trackerPage.empty.filtered")} />;
  }

  return (
    <section className="agenda" aria-label={t("trackerPage.agenda.title")}>
      <div className="agenda-toolbar">
        <h2 className="agenda-title">{t("trackerPage.agenda.title")}</h2>
        {statusFilter && onClearStatus && (
          <span className="agenda-filter-tag">
            <button
              type="button"
              className="agenda-filter-tag-close"
              aria-label={t("trackerPage.action.clearJobFilter")}
              onClick={onClearStatus}
            >
              <CloseOutlined aria-hidden="true" />
            </button>
            {statusFilterLabel ?? statusFilter}
          </span>
        )}
        <span className="agenda-totals">
          {t("trackerPage.agenda.totals", { count: totalCount })}
        </span>

        <ul className="agenda-legend" aria-hidden="true">
          <li>
            <span className="agenda-legend-dot agenda-dot--applied" />
            {t("trackerPage.agenda.legend.applied")}
          </li>
          <li>
            <span className="agenda-legend-dot agenda-dot--status" />
            {t("trackerPage.agenda.legend.status")}
          </li>
          <li>
            <span className="agenda-legend-diamond" />
            {t("trackerPage.agenda.legend.next")}
          </li>
        </ul>

        <div className="agenda-zoom">
          <Segmented<TimelineSpan>
            size="small"
            value={span}
            aria-label={t("trackerPage.agenda.spanAria")}
            onChange={handleSpanChange}
            options={SPAN_OPTIONS.map((option) => ({
              value: option.value,
              label: t(option.labelKey),
            }))}
          />
          <div className="agenda-move">
            <Button
              type="text"
              size="small"
              className="agenda-nav"
              aria-label={t("trackerPage.agenda.moveEarlier")}
              onClick={() => move(-1)}
            >
              <LeftOutlined aria-hidden="true" />
            </Button>
            <Button type="text" size="small" className="agenda-today" onClick={() => setOffset(0)}>
              {t("trackerPage.agenda.today")}
            </Button>
            <Button
              type="text"
              size="small"
              className="agenda-nav"
              aria-label={t("trackerPage.agenda.moveLater")}
              onClick={() => move(1)}
            >
              <RightOutlined aria-hidden="true" />
            </Button>
          </div>
        </div>
      </div>

      {items.length > 0 && (
        <>
          <div className="agenda-head">
            <span className="agenda-head-cell">{t("trackerPage.agenda.head.company")}</span>
            <div className="agenda-head-plot">
              {tickStampList.map((stamp, index) => (
                <span
                  className={`agenda-head-tick${isToday(stamp, today) ? " is-today" : ""}`}
                  key={stamp}
                  style={{ left: `${guides[index]}%` }}
                >
                  {isToday(stamp, today) ? t("trackerPage.agenda.today") : formatShort(stamp)}
                </span>
              ))}
            </div>
            <span className="agenda-head-cell agenda-head-stage">
              {t("trackerPage.agenda.head.stage")}
            </span>
            <span className="agenda-head-cell agenda-head-next">
              {t("trackerPage.agenda.head.next")}
            </span>
            <span className="agenda-head-cell agenda-head-actions" />
          </div>

          <div className="agenda-body">
            <div className="agenda-guides" aria-hidden="true">
              <span />
              <div className="agenda-guides-plot">
                {guides.map((guidePct, index) => (
                  <span
                    className={`agenda-guide${isToday(tickStampList[index], today) ? " is-today" : ""}`}
                    key={tickOffsetList[index]}
                    style={{ left: `${guidePct}%` }}
                  />
                ))}
              </div>
            </div>
            {items.map((track, index) => (
              <TrackerScheduleRow
                key={track.id}
                track={track}
                today={today}
                leftDiff={bounds.leftDiff}
                rightDiff={bounds.rightDiff}
                rowIndex={index}
                guides={guides}
                highlightedId={actions.highlightedId}
                groupStart={index > 0 && index % 10 === 0}
                onOpenDetail={actions.onOpenDetail}
                onEdit={actions.onEdit}
                onDelete={actions.onDelete}
                onOpenJob={actions.onOpenJob}
                onStatusChange={actions.onStatusChange}
                onQuickEditSave={actions.onQuickEditSave}
                statusPendingId={actions.statusPendingId}
                quickSavingId={actions.quickSavingId}
              />
            ))}
          </div>

          <p className="agenda-foot">{t("trackerPage.agenda.foot")}</p>
        </>
      )}
    </section>
  );
}

export default TrackerAgenda;
