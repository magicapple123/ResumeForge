// SPDX-License-Identifier: Apache-2.0
/**
 * 阶段耗时（V5）：相邻阶段 / 从投递起 两模式。
 *
 * 行内条按中位天数占最大中位的比例；缺可比日期的记录不计入中位数，样本数如实展示。
 * 行可聚焦，Tooltip 给出可计算样本数与缺日期/未到达的条数。
 */
import { Tooltip } from "antd";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import { daysText, TONE_VARS } from "./format";

export interface TimingRow {
  text: string;
  num: number;
  denominator: number;
  median_days: number | null;
  small_sample: boolean;
}

interface TimingListProps {
  times: TimingRow[];
  maximum: number;
  modeApplied: boolean;
}

export default function TimingList({ times, maximum, modeApplied }: TimingListProps) {
  useLocale();
  return (
    <div className="rf-times">
      <div className="timing-head">
        <span>
          {modeApplied
            ? t("analyticsPage.v5.timing.head.stageApplied")
            : t("analyticsPage.v5.timing.head.stageAdjacent")}
        </span>
        <span>{t("analyticsPage.v5.timing.head.median")}</span>
        <span>{t("analyticsPage.v5.timing.head.sample")}</span>
      </div>
      {times.map((row, index) => {
        const missing = Math.max(0, row.denominator - row.num);
        const tone = TONE_VARS[index % TONE_VARS.length];
        const tip =
          t("analyticsPage.v5.timing.tooltip", {
            text: row.text,
            num: row.num,
            missing,
          }) + (row.small_sample ? t("analyticsPage.v5.timing.tooltipSmall") : "");
        const width =
          row.median_days === null || maximum <= 0
            ? 0
            : `${Math.min(100, (row.median_days * 100) / maximum)}%`;
        return (
          <Tooltip key={`${modeApplied ? "app" : "adj"}-${row.text}`} title={tip} placement="top">
            <div
              className="dist"
              tabIndex={0}
              style={{ "--tone": `var(${tone})` } as React.CSSProperties}
            >
              <span>{row.text}</span>
              <div className="stick">
                <i style={{ width, animationDelay: `${index * 48}ms` }} />
              </div>
              <b>
                {row.median_days === null
                  ? "—"
                  : `${daysText(row.median_days)} ${t("analyticsPage.v5.timing.unitDays")}`}
              </b>
              <span>
                {row.num} / {row.denominator}
                {row.small_sample ? "*" : ""}
              </span>
            </div>
          </Tooltip>
        );
      })}
    </div>
  );
}
