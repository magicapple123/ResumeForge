// SPDX-License-Identifier: Apache-2.0
/** 求职统计（V5，ISSUE-022）：概览口径 + 阶段转化 + 月度趋势 + 阶段耗时 + 投递效果对比。
 *
 * 数据全部来自后端 `/api/analytics/dashboard`，前端只做展示。本文件只保留加载 / 错误 /
 * 空态与编排，展示逻辑在 `features/analytics/v5/`。
 */
import { useLocale } from "../i18n/i18nContext";
import { useApi } from "../hooks/useApi";
import { getAnalyticsDashboard } from "../api/analytics";
import { t } from "../i18n";
import PageSkeleton from "../components/common/PageSkeleton";
import ErrorState from "../components/common/ErrorState";
import EmptyState from "../components/common/EmptyState";
import AnalyticsV5 from "../features/analytics/v5/AnalyticsV5";

/** 趋势一次取满 12 个月，前端按档位切片。 */
const MAX_TREND_MONTHS = 12;

export default function AnalyticsPage() {
  useLocale();
  const { data, loading, error, reload, setData } = useApi(
    () => getAnalyticsDashboard(MAX_TREND_MONTHS),
    [],
  );

  const handleGoalSaved = (target: number) => {
    setData((prev) => (prev ? { ...prev, weekly_goal: { ...prev.weekly_goal, target } } : prev));
  };

  return (
    <div className="analytics-page">
      {!data ? (
        loading ? (
          <PageSkeleton rows={8} />
        ) : error ? (
          <ErrorState
            description={t("analyticsPage.loadError", { error })}
            onRetry={() => void reload()}
          />
        ) : (
          <EmptyState description={t("analyticsPage.empty.noData")} />
        )
      ) : (
        <AnalyticsV5 data={data} onGoalSaved={handleGoalSaved} />
      )}
    </div>
  );
}
