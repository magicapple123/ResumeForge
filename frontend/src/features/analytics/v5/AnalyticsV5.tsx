// SPDX-License-Identifier: Apache-2.0
/**
 * 求职统计 V5 页编排：标题区 + 阶段转化 + 月度趋势 + 阶段耗时 + 投递效果对比。
 *
 * 本组件只持有展示态（月份切片 / 耗时模式 / 目标弹窗开合），数据全部来自上层
 * `useApi` 取回的 dashboard；空数据由页面外壳兜底。
 */
import { useMemo, useState } from "react";
import { Button, Segmented, Typography } from "antd";
import { DownloadOutlined, RightOutlined } from "@ant-design/icons";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import { downloadDashboardCsv } from "../exportCsv";
import type { AnalyticsDashboard } from "../../../types";
import { formatServerTime } from "../../../utils/serverTime";
import ConversionRings from "./ConversionRings";
import TrendChart from "./TrendChart";
import TimingList, { type TimingRow } from "./TimingList";
import CompareTable from "./CompareTable";
import HelpBubble from "./HelpBubble";
import GoalModal from "./GoalModal";
import { stageLabel, v5StageLabel } from "./labels";

const APPLIED_STAGES = ["screening", "assessment", "interview", "offer"] as const;

interface AnalyticsV5Props {
  data: AnalyticsDashboard;
  onGoalSaved?: (target: number) => void;
}

export default function AnalyticsV5({ data, onGoalSaved }: AnalyticsV5Props) {
  useLocale();
  const [months, setMonths] = useState(6);
  const [timingMode, setTimingMode] = useState<0 | 1>(0);
  const [goalOpen, setGoalOpen] = useState(false);
  const [target, setTarget] = useState(data.weekly_goal.target);

  const trendPoints = useMemo(() => data.trend.slice(-months), [data.trend, months]);

  const timingRows: TimingRow[] = useMemo(() => {
    if (timingMode === 0) {
      return data.cohort.durations.map((d) => ({
        text: `${v5StageLabel(d.from_status)} → ${v5StageLabel(d.to_status)}`,
        num: d.numerator,
        denominator: d.denominator,
        median_days: d.median_days,
        small_sample: d.small_sample,
      }));
    }
    return data.status_durations
      .filter((s) => APPLIED_STAGES.includes(s.status as (typeof APPLIED_STAGES)[number]))
      .map((s) => ({
        // 「从投递起」各行终点是当前状态名（原型「投递 → 筛选中」），与相邻阶段的短阶段名不同。
        text: `${v5StageLabel("applied")} → ${stageLabel(s.status)}`,
        num: s.sample_count,
        denominator: s.denominator,
        median_days: s.median_days,
        small_sample: s.small_sample,
      }));
  }, [data, timingMode]);

  const timingMaximum = Math.max(1, ...timingRows.map((row) => row.median_days ?? 0));
  const thisWeek = data.weekly_goal.this_week_count;
  const goalPercent = target > 0 ? Math.min(100, (thisWeek / target) * 100) : 0;

  const asOf = data.generated_at ? formatServerTime(data.generated_at, { dateOnly: true }) : "";
  const asOfDotted = asOf.replace(/-/g, ".");

  return (
    <div className="rv analytics-page">
      <div className="intro">
        <div className="intro-main">
          <div className="row">
            <Typography.Title level={3} style={{ margin: 0 }}>
              {t("navigation.item.analytics")}
            </Typography.Title>
            <HelpBubble data={data} />
          </div>
          <p className="sub">
            {t("analyticsPage.v5.sub.all")}
            {asOfDotted
              ? `\u3000·\u3000${t("analyticsPage.v5.sub.asOf", { date: asOfDotted })}`
              : ""}
          </p>
        </div>
        <div className="tools">
          <Button type="text" className="goal" onClick={() => setGoalOpen(true)}>
            <span>
              {target > 0
                ? t("analyticsPage.v5.goal.label", { done: thisWeek, target })
                : t("analyticsPage.v5.goal.unset")}
            </span>
            <div className="track">
              <i style={{ width: `${goalPercent}%` }} />
            </div>
            <RightOutlined style={{ fontSize: 10 }} />
          </Button>
          <Button icon={<DownloadOutlined />} onClick={() => downloadDashboardCsv(data, asOf)}>
            {t("analyticsPage.v5.export")}
          </Button>
        </div>
      </div>

      <ConversionRings cohort={data.cohort} />

      <div className="mainpair">
        <section className="tile">
          <div className="pair">
            <h2>{t("analyticsPage.v5.trend.title")}</h2>
            <Segmented
              size="small"
              options={[
                t("analyticsPage.v5.trend.month3"),
                t("analyticsPage.v5.trend.month6"),
                t("analyticsPage.v5.trend.month12"),
              ]}
              value={t(
                `analyticsPage.v5.trend.month${months === 3 ? "3" : months === 12 ? "12" : "6"}`,
              )}
              onChange={(value) => {
                const label = String(value);
                if (label === t("analyticsPage.v5.trend.month3")) setMonths(3);
                else if (label === t("analyticsPage.v5.trend.month12")) setMonths(12);
                else setMonths(6);
              }}
            />
          </div>
          <TrendChart
            key={months}
            points={trendPoints}
            allTrend={data.trend}
            undated={data.applied_date_gap.undated}
          />
        </section>

        <section className="tile">
          <div className="pair">
            <h2>{t("analyticsPage.v5.timing.title")}</h2>
            <Segmented
              size="small"
              options={[
                t("analyticsPage.v5.timing.modeAdjacent"),
                t("analyticsPage.v5.timing.modeApplied"),
              ]}
              value={
                timingMode === 0
                  ? t("analyticsPage.v5.timing.modeAdjacent")
                  : t("analyticsPage.v5.timing.modeApplied")
              }
              onChange={(value) =>
                setTimingMode(String(value) === t("analyticsPage.v5.timing.modeApplied") ? 1 : 0)
              }
            />
          </div>
          <TimingList times={timingRows} maximum={timingMaximum} modeApplied={timingMode === 1} />
          <p className="tip">
            {timingMode === 0
              ? t("analyticsPage.v5.timing.noteAdjacent")
              : t("analyticsPage.v5.timing.noteApplied")}
          </p>
        </section>
      </div>

      <CompareTable data={data} />

      <GoalModal
        open={goalOpen}
        target={target}
        thisWeekCount={thisWeek}
        onClose={() => setGoalOpen(false)}
        onSaved={(saved) => {
          setTarget(saved);
          onGoalSaved?.(saved);
        }}
      />
    </div>
  );
}
