// SPDX-License-Identifier: Apache-2.0
/** 求职链路路线图（Q-35）：两段式竖轨，七站可键盘跳转；当前页按路由前缀高亮。 */
import { useLocation } from "react-router-dom";
import { Typography } from "antd";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { ROADMAP_STAGES, pathnameOf, type RoadmapStage } from "./roadmapStages";
import "./roadmap.css";

interface CareerRoadmapProps {
  onNavigate: (path: string) => void;
  onClose: () => void;
}

const ROW_HEIGHT = 64;
const CIRCLE_X = 28;
const TEXT_X = 56;
const SVG_WIDTH = 560;

/** 页面路径是否命中某站的任一小步骤路由（前缀比对；`/resumes/external` 归入做简历）。 */
function stageMatches(stage: RoadmapStage, pathname: string): boolean {
  return stage.steps.some((step) => {
    const stepPath = pathnameOf(step.path);
    return pathname === stepPath || pathname.startsWith(`${stepPath}/`);
  });
}

export default function CareerRoadmap({ onNavigate, onClose }: CareerRoadmapProps) {
  useLocale();
  const location = useLocation();

  const goTo = (path: string) => {
    onClose();
    onNavigate(path);
  };

  const renderStage = (stage: RoadmapStage, index: number, segmentLength: number) => {
    const active = stageMatches(stage, location.pathname);
    const label = t(stage.labelKey);
    const steps = stage.steps.map((step) => t(step.labelKey)).join(" · ");
    const cy = index * ROW_HEIGHT + ROW_HEIGHT / 2;
    const isLast = index === segmentLength - 1;
    const circleR = stage.closing ? 18 : 14;

    return (
      <g
        key={stage.id}
        role="link"
        tabIndex={0}
        className={[
          "roadmap-stage",
          stage.closing ? "roadmap-stage--closing c-amber" : "",
          active ? "is-active" : "",
        ]
          .filter(Boolean)
          .join(" ")}
        aria-label={t("userGuideFlow.roadmap.ariaGoTo", { name: label })}
        onClick={() => goTo(stage.steps[0].path)}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            goTo(stage.steps[0].path);
          }
        }}
      >
        {!isLast && (
          <line
            className="roadmap-link"
            x1={CIRCLE_X}
            y1={cy + circleR}
            x2={CIRCLE_X}
            y2={(index + 1) * ROW_HEIGHT + ROW_HEIGHT / 2 - circleR}
          />
        )}
        <circle className="roadmap-circle" cx={CIRCLE_X} cy={cy} r={circleR} />
        <text className="roadmap-stage-index" x={CIRCLE_X} y={cy + 4} textAnchor="middle">
          {stage.id}
        </text>
        <text className="roadmap-title" x={TEXT_X} y={cy - 2}>
          {label}
        </text>
        <text className="roadmap-steps" x={TEXT_X} y={cy + 18}>
          {steps}
        </text>
      </g>
    );
  };

  const firstSegment = ROADMAP_STAGES.slice(0, 4);
  const secondSegment = ROADMAP_STAGES.slice(4);
  const loopbackOffset = 36;
  const secondHeight = secondSegment.length * ROW_HEIGHT + loopbackOffset;

  return (
    <section className="roadmap" aria-label={t("userGuideFlow.roadmap.heading")}>
      <Typography.Title level={4} className="roadmap-heading">
        {t("userGuideFlow.roadmap.heading")}
      </Typography.Title>
      <svg
        className="roadmap-segment"
        viewBox={`0 0 ${SVG_WIDTH} ${firstSegment.length * ROW_HEIGHT}`}
        role="presentation"
      >
        {firstSegment.map((stage, index) => renderStage(stage, index, firstSegment.length))}
      </svg>
      <svg
        className="roadmap-segment"
        viewBox={`0 0 ${SVG_WIDTH} ${secondHeight}`}
        role="presentation"
      >
        {secondSegment.map((stage, index) => renderStage(stage, index, secondSegment.length))}
        <g className="roadmap-loopback">
          <line
            className="roadmap-loopback-line"
            x1={CIRCLE_X}
            y1={secondSegment.length * ROW_HEIGHT}
            x2={CIRCLE_X}
            y2={secondSegment.length * ROW_HEIGHT + 18}
          />
          <text
            className="roadmap-loopback-text"
            x={TEXT_X}
            y={secondSegment.length * ROW_HEIGHT + 22}
          >
            {t("userGuideFlow.roadmap.closing")}
          </text>
        </g>
      </svg>
      <p className="roadmap-throughout">{t("userGuideFlow.roadmap.throughout")}</p>
    </section>
  );
}
