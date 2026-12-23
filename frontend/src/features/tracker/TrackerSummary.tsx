// SPDX-License-Identifier: Apache-2.0
/**
 * 求职进度顶部概览卡（015-03）：5 项指标带 + 线路图槽位。
 *
 * 指标读数改读 overview 快照（基础范围：keyword + job_id + 隐藏采集，不带 status）：
 * 总数 / 进行中 / 本月投递 / Offer / 已结束。旧版的阶段构成条与图例已下线，
 * 五站筛选由线路图组件（TrackerRouteMap）承担；本组件只保留指标带与线路图槽位。
 *
 * 加载骨架 / 错误态不渲染假 0：请求进行中给骨架，失败给错误文案，只有 overview
 * 到手后才印指标数字。
 */
import { Skeleton, Typography } from "antd";
import type { ReactNode } from "react";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import type { TrackOverviewOut } from "../../types";

export interface TrackerSummaryProps {
  /** 概览快照（基础范围）；未到手为 undefined。 */
  overview: TrackOverviewOut | undefined;
  /** 概览请求进行中。 */
  loading: boolean;
  /** 概览请求失败文案；空串表示无错误。 */
  error: string;
  /** 线路图槽位：页面把 TrackerRouteMap 作为子节点传入，本组件不取线路图数据。 */
  route?: ReactNode;
}

/** 指标带的五项：总数 / 进行中 / 本月投递 / Offer / 已结束。 */
const METRIC_CLASSES = ["total", "active", "month", "offer", "closed"] as const;

export default function TrackerSummary({ overview, loading, error, route }: TrackerSummaryProps) {
  useLocale();
  const metricValues = [
    overview?.total,
    overview?.active_count,
    overview?.month_count,
    overview?.offer_count,
    overview?.rejected_count,
  ];
  const metricLabels = [
    t("trackerPage.stat.total"),
    t("trackerPage.stat.active"),
    t("trackerPage.stat.month"),
    t("trackerForm.status.offer"),
    t("trackerPage.stat.closed"),
  ];

  return (
    <div className="tracker-summary" aria-busy={loading || undefined}>
      <div className="tracker-summary-card">
        {loading ? (
          <>
            <div className="tracker-summary-skeleton-row">
              {METRIC_CLASSES.map((key) => (
                <div key={key} className="tracker-summary-skeleton">
                  <Skeleton active title={false} paragraph={{ rows: 1 }} />
                </div>
              ))}
            </div>
            <Skeleton active title={false} paragraph={{ rows: 2 }} />
          </>
        ) : (
          <>
            {error && (
              <Typography.Text type="danger">
                {t("trackerPage.stats.error", { error })}
              </Typography.Text>
            )}
            {overview && !error && (
              <div className="tracker-metric-band">
                {METRIC_CLASSES.map((key, index) => (
                  <span key={key} className={`tracker-metric tracker-metric--${key}`}>
                    <span className="tracker-metric-value">{metricValues[index] ?? 0}</span>
                    <span className="tracker-metric-label">{metricLabels[index]}</span>
                  </span>
                ))}
              </div>
            )}
            {route}
          </>
        )}
      </div>
    </div>
  );
}
