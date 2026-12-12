// SPDX-License-Identifier: Apache-2.0
/**
 * 求职链路路线图（第 1 项）：七阶段横向铺开，每阶段的三个入口都能单独点。
 *
 * 之前是两段竖轨、整站一个点击目标——用户点「技能词」也会落到「填资料」。
 * 现在 21 个入口各自是一条真实路由（含页签/筛选 query），逐个都能直达。
 * 每站还带一个「查看本节指南」，进九节手册的对应章节，关闭手册后回到原页面。
 */
import { RightOutlined } from "@ant-design/icons";
import { Button, Typography } from "antd";
import { useLocation } from "react-router-dom";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { ROADMAP_STAGES, pathnameOf, type RoadmapStage } from "./roadmapStages";
import "./roadmap.css";

interface CareerRoadmapProps {
  onNavigate: (path: string) => void;
  onClose: () => void;
  onOpenGuide: (sectionId: string) => void;
}

/** 七站 → 手册章节 id（与 GuideManual 的九节 id 对齐）。 */
const STAGE_GUIDE_SECTION: Record<number, string> = {
  1: "profile",
  2: "jobs",
  3: "resume",
  4: "apply",
  5: "progress-mail",
  6: "interview",
  7: "assistant-ai",
};

function stageMatches(stage: RoadmapStage, pathname: string): boolean {
  return stage.steps.some((step) => {
    const stepPath = pathnameOf(step.path);
    return pathname === stepPath || pathname.startsWith(`${stepPath}/`);
  });
}

export default function CareerRoadmap({ onNavigate, onClose, onOpenGuide }: CareerRoadmapProps) {
  useLocale();
  const location = useLocation();

  const goTo = (path: string) => {
    onClose();
    onNavigate(path);
  };

  return (
    <section className="roadmap" aria-label={t("userGuideFlow.roadmap.heading")}>
      <Typography.Title level={4} className="roadmap-heading">
        {t("userGuideFlow.roadmap.heading")}
      </Typography.Title>
      <div className="roadmap-track">
        {ROADMAP_STAGES.map((stage) => {
          const active = stageMatches(stage, location.pathname);
          return (
            <div
              key={stage.id}
              className={`roadmap-card${active ? " is-active" : ""}${
                stage.closing ? " roadmap-card--closing" : ""
              }`}
            >
              <div className="roadmap-card-head">
                <span className="roadmap-card-index">{stage.id}</span>
                <span className="roadmap-card-title">{t(stage.labelKey)}</span>
              </div>
              <ul className="roadmap-card-steps">
                {stage.steps.map((step) => (
                  <li key={`${stage.id}-${step.path}-${step.labelKey}`}>
                    <button type="button" className="roadmap-step" onClick={() => goTo(step.path)}>
                      <span>{t(step.labelKey)}</span>
                      <RightOutlined aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
              <Button
                type="link"
                size="small"
                className="roadmap-card-guide"
                onClick={() => onOpenGuide(STAGE_GUIDE_SECTION[stage.id] ?? "profile")}
              >
                {t("userGuideFlow.manual.openGuide")}
              </Button>
            </div>
          );
        })}
      </div>
      <p className="roadmap-throughout">{t("userGuideFlow.roadmap.throughout")}</p>
    </section>
  );
}
