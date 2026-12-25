// SPDX-License-Identifier: Apache-2.0
/**
 * 阶段转化四卡 + 圆环（V5）。
 *
 * 四张卡原地展开说明：点击切换选中，再点收起；悬停/聚焦不产生位移（几何回归）。
 * 转化率 = 同时到过 from 与 to 的记录 / 到过 from 的记录；分母为 0 时不画假精度。
 */
import { useState } from "react";
import { Button } from "antd";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import type { TrackCohort } from "../../../types";
import { ringProgress, STAGE_ICON_PATHS, TONE_VARS } from "./format";
import { v5StageLabel } from "./labels";

interface ConversionRingsProps {
  cohort: TrackCohort;
}

export default function ConversionRings({ cohort }: ConversionRingsProps) {
  useLocale();
  const [selected, setSelected] = useState(-1);
  const conversions = cohort.conversions;
  const durations = cohort.durations;

  const active = selected >= 0 ? conversions[selected] : undefined;
  const activeDuration = selected >= 0 ? durations[selected] : undefined;

  // 说明整段先在 JS 里拼成单个字符串：与原型一致只渲染 1 个文本节点（多段插值会拆成多个相邻文本节点，造成字形 AA 相位差）。
  const explainText =
    active && activeDuration
      ? `${t("analyticsPage.v5.ring.explain", {
          from: v5StageLabel(active.from_status),
          denominator: active.denominator,
          numerator: active.numerator,
          to: v5StageLabel(active.to_status),
        })}${
          activeDuration.median_days !== null
            ? t("analyticsPage.v5.ring.explainMedian", {
                days: activeDuration.median_days,
                numerator: activeDuration.numerator,
              })
            : ""
        }${t("analyticsPage.v5.ring.explainTail")}`
      : "";

  return (
    <section className="tile band" aria-label={t("analyticsPage.v5.band.title")}>
      <div className="pair">
        <h2>{t("analyticsPage.v5.band.title")}</h2>
      </div>
      <div className="rf-rings">
        <div
          className="stats"
          onKeyDown={(event) => {
            if (event.key === "Escape") setSelected(-1);
          }}
        >
          {conversions.map((item, index) => {
            const progress = ringProgress(item.numerator, item.denominator);
            const from = v5StageLabel(item.from_status);
            const to = v5StageLabel(item.to_status);
            // 预拼成单个字符串，保证 `.rf-stage` 只含 1 个文本节点（与原型一致）。
            const stageText = `${from} → ${to}`;
            const tone = TONE_VARS[index % TONE_VARS.length];
            const isActive = selected === index;
            return (
              <div className="rf-cell" key={`${item.from_status}-${item.to_status}`}>
                {/* antd text Button（与原型同标记）：继承 antd 按钮字体，`.measure` 块级行盒口径才对得上。 */}
                <Button
                  type="text"
                  className={`rf-kpi${isActive ? " active" : ""}`}
                  style={{ "--tone": `var(${tone})` } as React.CSSProperties}
                  aria-expanded={isActive}
                  onClick={() => setSelected(isActive ? -1 : index)}
                >
                  <div className="measure">
                    <span className="rf-stage">{stageText}</span>
                    <div className="val">
                      {item.denominator
                        ? `${+((item.numerator / item.denominator) * 100).toFixed(1)}`
                        : "—"}
                      {item.denominator ? <span className="unit">%</span> : null}
                    </div>
                    <span className="tip">
                      {t("analyticsPage.v5.ring.tip", {
                        numerator: item.numerator,
                        denominator: item.denominator,
                      })}
                      {item.small_sample ? t("analyticsPage.v5.ring.tipSmall") : ""}
                    </span>
                  </div>
                  <div className="gauge">
                    <svg viewBox="0 0 72 72" aria-hidden="true">
                      <circle cx="36" cy="36" r="31" className="ring-track" />
                      <circle
                        cx="36"
                        cy="36"
                        r="31"
                        pathLength={100}
                        strokeDasharray="100 100"
                        strokeDashoffset={100 - progress}
                        className="ring-progress"
                        style={{ animationDelay: `${index * 70}ms` }}
                      />
                    </svg>
                    <svg
                      viewBox="0 0 24 24"
                      width="21"
                      height="21"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={1.75}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d={STAGE_ICON_PATHS[index % STAGE_ICON_PATHS.length]} />
                    </svg>
                  </div>
                </Button>
              </div>
            );
          })}
        </div>
      </div>
      {active && activeDuration ? (
        <div
          className="rf-explain"
          role="status"
          style={
            { "--tone": `var(${TONE_VARS[selected % TONE_VARS.length]})` } as React.CSSProperties
          }
        >
          <svg
            viewBox="0 0 24 24"
            width="18"
            height="18"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.75}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d={STAGE_ICON_PATHS[selected % STAGE_ICON_PATHS.length]} />
          </svg>
          <span>{explainText}</span>
          <Button
            type="text"
            size="small"
            aria-label={t("analyticsPage.v5.ring.close")}
            onClick={() => setSelected(-1)}
          >
            ×
          </Button>
        </div>
      ) : null}
    </section>
  );
}
