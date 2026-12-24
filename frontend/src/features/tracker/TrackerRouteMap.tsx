// SPDX-License-Identifier: Apache-2.0
/**
 * 求职线路图（015-03）：顶部概览卡里的五站线路 + 代表岗位 + 今日待办入口。
 *
 * 数据全部由父组件通过 props 传入（overview 快照与一组回调），组件内不取数：
 * 计数来自 `status_counts`，代表样本来自 `stage_samples`，今日待办来自
 * `today_count` / `today_items`。点站点 / 卡底按钮只回调 `onSelectStatus`，
 * 选中态与日程筛选共用同一份 `status`（空串 = 不筛选）。
 *
 * 视觉基准：定稿原型的线路图（五站 10/30/50/70/90%，y=96/96/70/70/44）；
 * 颜色只用 `--rf-*` 主题 token，阶段色取 `--rf-stage-bar-*`。
 */
import { CalendarOutlined, DownOutlined, UpOutlined } from "@ant-design/icons";
import { Button, Dropdown, Tooltip } from "antd";
import type { MenuItemType } from "antd/es/menu/interface";
import { useId, useState, type CSSProperties, type ReactNode } from "react";
import { t } from "../../i18n";
import { TRACK_STATUS_LABEL_KEYS } from "../../i18n/enum/tracker";
import { useLocale } from "../../i18n/i18nContext";
import type { TrackOverviewOut, TrackSampleOut } from "../../types";
import {
  overallCount,
  ROUTE_BOTTOM_STATUSES,
  ROUTE_LINE_PATH,
  ROUTE_STATIONS,
  ROUTE_TIP_PATH,
  routeDue,
  type RouteDue,
} from "./routeMap";
import { loadRouteCollapsed, saveRouteCollapsed } from "./routeCollapseState";

/** 线路图对外入参：overview 快照 + 回调，不包含取数与状态请求。 */
export interface TrackerRouteMapProps {
  overview: TrackOverviewOut | undefined;
  /** 当前日程筛选状态（`""` = 不筛选），与站点 / 卡底按钮的选中态共用。 */
  status: string;
  /** 基础范围是否带 keyword / job_id / 隐藏采集：只影响 caption 标题措辞。 */
  scoped: boolean;
  onSelectStatus: (next: string) => void;
  /** 点代表岗位 / 今日待办条目：打开该条进度详情。 */
  onOpenDetail: (sample: TrackSampleOut) => void;
  /** 点「今日待办」触发按钮：打开今日待办抽屉。 */
  onOpenToday: () => void;
  /** 今日待办超过 6 条：查看全部入口回调。 */
  onShowAllToday: () => void;
}

/** 短日期：YYYY-MM-DD → MM/DD。 */
function shortDate(dateText: string): string {
  return dateText.slice(5).replace("-", "/");
}

/** 截止日期的相对文案：今天 / 明天 / 昨天；其余给空串（短日期本身在文案里）。 */
function dueLabel(kind: RouteDue["kind"]): string {
  switch (kind) {
    case "today":
      return t("trackerPage.row.today");
    case "tomorrow":
      return t("trackerPage.row.tomorrow");
    case "yesterday":
      return t("trackerPage.row.yesterday");
    default:
      return "";
  }
}

/** 代表岗位悬停详情：投递日期 / 状态更新（+阶段说明）/ 下一步（+截止日期）。 */
function sampleTooltip(sample: TrackSampleOut): ReactNode {
  const company = sample.company || t("trackerUi.card.emptyCompany");
  const role = sample.title || t("trackerUi.card.emptyTitle");
  const lines: ReactNode[] = [`${company} · ${role}`];
  if (sample.applied_at) {
    lines.push(t("trackerUi.card.appliedAt", { date: shortDate(sample.applied_at) }));
  }
  if (sample.status_date) {
    const statusLine = t("trackerUi.card.statusDate", { date: shortDate(sample.status_date) });
    lines.push(sample.stage_note ? `${statusLine} · ${sample.stage_note}` : statusLine);
  }
  if (sample.next_action_date) {
    lines.push(
      t("trackerPage.route.tooltipNext", {
        date: shortDate(sample.next_action_date),
        action: sample.next_action || t("trackerUi.card.emptyNextAction"),
      }),
    );
  }
  return lines.map((line, index) => <div key={index}>{line}</div>);
}

/** 代表岗位下一行：相对日期 + 短日期 + 下一步/阶段说明/岗位名。 */
function sampleDueLine(sample: TrackSampleOut): { due: RouteDue; text: string } {
  const due = routeDue(sample.next_action_date);
  const action = sample.next_action || sample.stage_note || sample.title;
  const text = [dueLabel(due.kind), due.shortDate, action].filter(Boolean).join("  ");
  return { due, text };
}

export default function TrackerRouteMap({
  overview,
  status,
  scoped,
  onSelectStatus,
  onOpenDetail,
  onOpenToday,
  onShowAllToday,
}: TrackerRouteMapProps) {
  // 模块级 t()：订阅语言变化，否则切语言后线路图文案停在旧语言。
  useLocale();

  // 折叠态：同步读本地记忆（避免刷新先展开再折起闪一下）；点击才写存储。
  const [collapsed, setCollapsed] = useState(loadRouteCollapsed);
  const collapseId = useId();

  const toggleCollapse = () => {
    const next = !collapsed;
    setCollapsed(next);
    saveRouteCollapsed(next);
  };

  const counts = overview?.status_counts;
  const mainlineTotal = overallCount(counts);
  const todayCount = overview?.today_count ?? 0;
  const todayItems = overview?.today_items ?? [];

  const todayMenuItems: MenuItemType[] = todayItems.slice(0, 6).map((item) => ({
    key: String(item.id),
    label: `${item.company || t("trackerUi.card.emptyCompany")} · ${item.next_action || item.title}`,
  }));
  // 今日待办超过预览条数（6 条）时补一条「查看全部 N 条」，回调进今日待办抽屉。
  if (todayCount > 6) {
    todayMenuItems.push({
      key: "__today-more",
      label: t("trackerPage.route.todayMore", { count: todayCount }),
    });
  }

  return (
    <div className="tracker-route">
      <div className="tracker-route-rule" aria-hidden="true" />
      <div className="tracker-route-stage">
        <div className="tracker-route-head">
          <div className="tracker-route-caption">
            <span className="tracker-route-overall">
              <span>
                {scoped
                  ? t("trackerPage.route.overallLabelScoped")
                  : t("trackerPage.route.overallLabel")}
              </span>
              <b>{mainlineTotal}</b>
            </span>
            <Dropdown
              trigger={["click"]}
              disabled={todayCount === 0}
              placement="bottomLeft"
              menu={{
                items: todayMenuItems,
                onClick: ({ key }) => {
                  if (key === "__today-more") {
                    onShowAllToday();
                    return;
                  }
                  const item = todayItems.find((x) => String(x.id) === key);
                  if (item) onOpenDetail(item);
                },
              }}
            >
              <Button
                type="text"
                size="small"
                className="tracker-route-today"
                aria-label={t("trackerPage.route.todayAria", { count: todayCount })}
                onClick={onOpenToday}
              >
                <CalendarOutlined aria-hidden="true" />
                <span>{t("trackerPage.today.title")}</span>
                <b>{todayCount}</b>
                <DownOutlined
                  className="tracker-route-today-caret"
                  style={{ fontSize: 9 }}
                  aria-hidden="true"
                />
              </Button>
            </Dropdown>
          </div>
          <button
            type="button"
            className="tracker-route-toggle"
            aria-expanded={!collapsed}
            aria-controls={collapseId}
            aria-label={collapsed ? t("trackerPage.route.expand") : t("trackerPage.route.collapse")}
            title={collapsed ? t("trackerPage.route.expand") : t("trackerPage.route.collapse")}
            onClick={toggleCollapse}
          >
            {collapsed ? <DownOutlined aria-hidden="true" /> : <UpOutlined aria-hidden="true" />}
          </button>
        </div>
        <div
          className={`tracker-route-collapse${collapsed ? " is-collapsed" : ""}`}
          id={collapseId}
          inert={collapsed || undefined}
          aria-hidden={collapsed || undefined}
        >
          <div
            className="tracker-route-map"
            role="region"
            aria-label={t("trackerPage.route.regionAria")}
          >
            <div className="tracker-route-canvas">
              <svg
                className="tracker-route-track"
                viewBox="0 0 1000 176"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <path className="tracker-route-under" d={ROUTE_LINE_PATH} />
                <defs>
                  <linearGradient
                    id="rf-route-colors"
                    gradientUnits="userSpaceOnUse"
                    x1="0"
                    y1="0"
                    x2="1000"
                    y2="0"
                  >
                    {ROUTE_STATIONS.map((def) => (
                      <stop key={def.status} offset={def.stopOffset} data-stage={def.status} />
                    ))}
                  </linearGradient>
                </defs>
                <path className="tracker-route-line" d={ROUTE_LINE_PATH} />
                <path className="tracker-route-tip" data-stage="offer" d={ROUTE_TIP_PATH} />
              </svg>

              {ROUTE_STATIONS.map((def) => {
                const count = counts?.[def.status] ?? 0;
                const sample = overview?.stage_samples?.[def.status] ?? null;
                const selected = status === def.status;
                const label = t(TRACK_STATUS_LABEL_KEYS[def.status]);
                return (
                  <div
                    key={def.status}
                    className={`tracker-route-station${selected ? " is-picked" : ""}${sample ? "" : " is-vacant"}`}
                    data-stage={def.status}
                    style={{ "--at-x": `${def.x}%`, "--at-y": `${def.y}px` } as CSSProperties}
                  >
                    <button
                      type="button"
                      className="tracker-route-stop"
                      data-stop={def.status}
                      aria-label={t("trackerPage.route.stationAria", { stage: label, count })}
                      aria-pressed={selected}
                      onClick={() => onSelectStatus(selected ? "" : def.status)}
                    >
                      <span className="tracker-route-stop-name">{label}</span>{" "}
                      <span className="tracker-route-count">{count}</span>
                    </button>
                    {sample ? (
                      <Tooltip
                        title={sampleTooltip(sample)}
                        mouseEnterDelay={0.46}
                        mouseLeaveDelay={0.04}
                      >
                        <Button
                          type="text"
                          className="tracker-route-sample"
                          data-station-job={sample.id}
                          onClick={() => onOpenDetail(sample)}
                        >
                          <span className="tracker-route-sample-company">
                            {sample.company || t("trackerUi.card.emptyCompany")}
                          </span>
                          <SampleDueLine sample={sample} />
                        </Button>
                      </Tooltip>
                    ) : (
                      <span className="tracker-route-none">
                        {t("trackerPage.route.emptySample")}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <div className="tracker-route-bottom">
        <span className="tracker-route-hint">{t("trackerPage.route.caption")}</span>
        <div className="tracker-route-filters">
          {ROUTE_BOTTOM_STATUSES.map((key) => {
            const selected = status === key;
            return (
              <Button
                key={key}
                type="text"
                size="small"
                aria-pressed={selected}
                className={`tracker-route-filter${selected ? " is-chosen" : ""}`}
                onClick={() => onSelectStatus(selected ? "" : key)}
              >
                <span>{t(TRACK_STATUS_LABEL_KEYS[key])}</span>
                <span className="tracker-route-filter-count">{counts?.[key] ?? 0}</span>
              </Button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** 代表岗位下的日期/下一步一行：今天金色、逾期红色，其余正文次要色。 */
function SampleDueLine({ sample }: { sample: TrackSampleOut }) {
  const { due, text } = sampleDueLine(sample);
  const tone =
    due.kind === "today"
      ? "is-due"
      : due.kind === "overdue"
        ? "is-overdue"
        : due.kind === "future"
          ? "is-future"
          : "";
  return <span className={`tracker-route-sample-due ${tone}`}>{text}</span>;
}
