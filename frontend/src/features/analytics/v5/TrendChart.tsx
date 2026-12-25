// SPDX-License-Identifier: Apache-2.0
/**
 * 月度投递趋势（V5）：平滑三次贝塞尔折线 + 渐变面积 + 虚线网格 + 可聚焦节点。
 *
 * 月份切换只影响本图切片；缺口说明只统计填了投递日期的记录。节点支持键盘
 * 左右移动、Esc 收起提示；悬停/聚焦不位移。
 */
import { useState } from "react";
import { Tooltip, Grid } from "antd";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import type { TrendPoint } from "../../../types";
import { trendDiff } from "./format";
import { monthLabel } from "./labels";

interface TrendChartProps {
  points: TrendPoint[];
  /** 完整 12 个月序列，用于计算相对上一条的环比。 */
  allTrend: TrendPoint[];
  undated: number;
}

interface Pt {
  x: number;
  y: number;
}

export default function TrendChart({ points, allTrend, undated }: TrendChartProps) {
  useLocale();
  const [focus, setFocus] = useState(-1);
  const screens = Grid.useBreakpoint();
  const wide = Boolean(screens.sm);

  const n = points.length;
  const max = Math.max(5, Math.ceil(Math.max(...points.map((p) => p.count), 0) / 5) * 5);
  const pts: Pt[] = points.map((d, i) => ({
    x: (100 * (i + 0.5)) / n,
    y: 100 - (88 * d.count) / max,
  }));

  // 命令字母后不留空格（`M8.33` 而非 `M 8.33`），与原型 path `d` 字符串逐字一致；数值与精度不变。
  let line = n ? `M${pts[0].x} ${pts[0].y}` : "";
  for (let i = 1; i < n; i += 1) {
    const [prev, cur] = [pts[i - 1], pts[i]];
    const dx = (cur.x - prev.x) * 0.39;
    line += ` C${prev.x + dx} ${prev.y} ${cur.x - dx} ${cur.y} ${cur.x} ${cur.y}`;
  }
  const area = n ? `${line} L${pts[n - 1].x} 100 L${pts[0].x} 100 Z` : "";
  const total = points.reduce((sum, p) => sum + p.count, 0);

  const tipFor = (point: TrendPoint, index: number): string => {
    const prev = allTrend[allTrend.length - n + index - 1];
    const diff = trendDiff(point.count, prev ? prev.count : null);
    let diffText = "";
    if (diff) {
      if (diff.kind === "flat") diffText = t("analyticsPage.v5.trend.tipFlat");
      else if (diff.kind === "up")
        diffText = t("analyticsPage.v5.trend.tipUp", { delta: diff.delta });
      else diffText = t("analyticsPage.v5.trend.tipDown", { delta: diff.delta });
    }
    return `${t("analyticsPage.v5.trend.tipCount", { month: point.month, count: point.count })}${diffText}`;
  };

  return (
    <>
      <div className="rf-chart">
        <div className="rf-series">
          <span className="series-key">{t("analyticsPage.v5.trend.series")}</span>
          <span className="tip">{t("analyticsPage.v5.trend.seriesTotal", { n, total })}</span>
        </div>
        <div className="graph">
          {[0, 1, 2, 3, 4, 5].map((v) => (
            <div className="axis" key={v} style={{ bottom: `${17.6 * v}%` }}>
              <em>{(v * max) / 5}</em>
            </div>
          ))}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <linearGradient id="rfShade" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="currentColor" stopOpacity={0.26} />
                <stop offset="100%" stopColor="currentColor" stopOpacity={0.012} />
              </linearGradient>
            </defs>
            {area ? <path d={area} fill="url(#rfShade)" className="shade" /> : null}
            {line ? (
              <path
                d={line}
                stroke="currentColor"
                strokeWidth={2.8}
                fill="none"
                vectorEffect="non-scaling-stroke"
                className="stroke"
              />
            ) : null}
          </svg>
          {points.map((point, i) => {
            const hiddenLabel = !wide && n === 12 && i % 2 === 0;
            return (
              <Tooltip
                key={point.month}
                title={tipFor(point, i)}
                open={focus === i}
                placement="top"
              >
                <div
                  className={`point${focus === i ? " hot" : ""}`}
                  tabIndex={0}
                  role="img"
                  aria-label={tipFor(point, i)}
                  onFocus={() => setFocus(i)}
                  onBlur={() => setFocus(-1)}
                  onPointerEnter={() => setFocus(i)}
                  onPointerDown={(event) => event.currentTarget.focus()}
                  onPointerLeave={(event) => {
                    if (event.pointerType !== "touch") setFocus(-1);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") {
                      setFocus(-1);
                      return;
                    }
                    if (event.key === "ArrowRight") {
                      const next = event.currentTarget.nextElementSibling;
                      if (next instanceof HTMLElement) next.focus();
                    }
                    if (event.key === "ArrowLeft") {
                      const prev = event.currentTarget.previousElementSibling;
                      if (prev instanceof HTMLElement) prev.focus();
                    }
                  }}
                >
                  <span
                    className="pin"
                    style={{ bottom: `${100 - pts[i].y}%`, animationDelay: `${100 + i * 28}ms` }}
                  >
                    <b>{point.count}</b>
                  </span>
                  {hiddenLabel ? null : <time>{monthLabel(point.month, point.label)}</time>}
                </div>
              </Tooltip>
            );
          })}
        </div>
      </div>
      {undated > 0 ? <p className="tip">{t("analyticsPage.v5.trend.gap", { undated })}</p> : null}
    </>
  );
}
