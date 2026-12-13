// SPDX-License-Identifier: Apache-2.0
/** 七阶段路线图。阶段入口和阶段详情都连接产品中的真实页面与记录。 */
import {
  ApartmentOutlined,
  ArrowRightOutlined,
  AudioOutlined,
  BankOutlined,
  BarChartOutlined,
  BellOutlined,
  CalendarOutlined,
  DatabaseOutlined,
  EditOutlined,
  FileAddOutlined,
  FileTextOutlined,
  FilterOutlined,
  FolderOpenOutlined,
  GlobalOutlined,
  HistoryOutlined,
  IdcardOutlined,
  MailOutlined,
  MessageOutlined,
  ReadOutlined,
  RightOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
  SendOutlined,
  StarOutlined,
  TagsOutlined,
  UserOutlined,
} from "@ant-design/icons";
import { Button, Spin, Typography } from "antd";
import type { KeyboardEvent } from "react";
import { useRef } from "react";
import { useApi } from "../../hooks/useApi";
import { t, type MessageKey } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import "./roadmap.css";
import { ROADMAP_STAGES, type RoadmapStage } from "./roadmapStages";
import {
  fetchRoadmapData,
  FIRST_STEP_PROMPTS,
  hasAnyRecords,
  recordForStage,
  stageSummary,
} from "./roadmapData";

export type RoadmapViewMode = "steps" | "all";

interface CareerRoadmapProps {
  open: boolean;
  mode: RoadmapViewMode;
  selectedStageId: number;
  onModeChange: (mode: RoadmapViewMode) => void;
  onSelectStage: (stageId: number) => void;
  onNavigate: (path: string) => void;
  onClose: () => void;
  onOpenGuide: (sectionId: string, stageId: number) => void;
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

const STAGE_ICONS = [
  IdcardOutlined,
  SearchOutlined,
  FileTextOutlined,
  SendOutlined,
  MailOutlined,
  AudioOutlined,
  BarChartOutlined,
];

const STEP_ICONS = [
  [UserOutlined, SafetyCertificateOutlined, TagsOutlined],
  [BankOutlined, StarOutlined, GlobalOutlined],
  [EditOutlined, FileAddOutlined, FolderOpenOutlined],
  [SendOutlined, EditOutlined, CalendarOutlined],
  [MailOutlined, BellOutlined, FilterOutlined],
  [ReadOutlined, AudioOutlined, HistoryOutlined],
  [BarChartOutlined, MessageOutlined, DatabaseOutlined],
];

export default function CareerRoadmap({
  open,
  mode,
  selectedStageId,
  onModeChange,
  onSelectStage,
  onNavigate,
  onClose,
  onOpenGuide,
}: CareerRoadmapProps) {
  useLocale();
  const stageTabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const { data, loading, reload } = useApi(fetchRoadmapData, [open], { enabled: open });
  const selectedStage =
    ROADMAP_STAGES.find((stage) => stage.id === selectedStageId) ?? ROADMAP_STAGES[0];
  const selectedIndex = ROADMAP_STAGES.findIndex((stage) => stage.id === selectedStage.id);
  const prompt = FIRST_STEP_PROMPTS[selectedIndex];
  const record = recordForStage(selectedStage.id, data);
  const firstTime = Boolean(data && !data.hasError && !hasAnyRecords(data));
  const stageTitle = t(selectedStage.labelKey);

  const goTo = (path: string) => {
    onClose();
    onNavigate(path);
  };

  const openGuide = (stage: RoadmapStage) => {
    onOpenGuide(STAGE_GUIDE_SECTION[stage.id] ?? "profile", stage.id);
  };

  const handleStageKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const directions: Record<string, number> = {
      ArrowLeft: index === 0 ? ROADMAP_STAGES.length - 1 : index - 1,
      ArrowRight: index === ROADMAP_STAGES.length - 1 ? 0 : index + 1,
      Home: 0,
      End: ROADMAP_STAGES.length - 1,
    };
    const nextIndex = directions[event.key];
    if (nextIndex === undefined) return;
    event.preventDefault();
    onSelectStage(ROADMAP_STAGES[nextIndex].id);
    stageTabRefs.current[nextIndex]?.focus();
  };

  return (
    <section className="roadmap" aria-label={t("userGuideFlow.roadmap.heading")}>
      <div className="roadmap-heading-row">
        <Typography.Title level={4} className="roadmap-heading">
          {t("userGuideFlow.roadmap.heading")}
        </Typography.Title>
        <div className="roadmap-mode" role="group" aria-label={t("userGuideFlow.roadmap.modeAria")}>
          <Button
            size="small"
            type={mode === "steps" ? "primary" : "default"}
            aria-pressed={mode === "steps"}
            icon={<ApartmentOutlined aria-hidden="true" />}
            onClick={() => onModeChange("steps")}
          >
            {t("userGuideFlow.roadmap.modeSteps")}
          </Button>
          <Button
            size="small"
            type={mode === "all" ? "primary" : "default"}
            aria-pressed={mode === "all"}
            onClick={() => onModeChange("all")}
          >
            {t("userGuideFlow.roadmap.modeAll")}
          </Button>
        </div>
      </div>

      {mode === "steps" ? (
        <>
          <div
            className="roadmap-track"
            role="tablist"
            aria-label={t("userGuideFlow.roadmap.stagesAria")}
          >
            {ROADMAP_STAGES.map((stage, index) => {
              const StageIcon = STAGE_ICONS[index];
              const selected = stage.id === selectedStage.id;
              return (
                <button
                  key={stage.id}
                  aria-label={t(stage.labelKey)}
                  ref={(element) => {
                    stageTabRefs.current[index] = element;
                  }}
                  type="button"
                  id={`roadmap-stage-${stage.id}`}
                  role="tab"
                  aria-selected={selected}
                  aria-controls="roadmap-stage-panel"
                  tabIndex={selected ? 0 : -1}
                  className={`roadmap-stop${selected ? " is-active" : ""}`}
                  onClick={() => onSelectStage(stage.id)}
                  onKeyDown={(event) => handleStageKeyDown(event, index)}
                >
                  <span className="roadmap-glyph" aria-hidden="true">
                    <StageIcon />
                  </span>
                  <span className="roadmap-stop-title">{t(stage.labelKey)}</span>
                  <span className="roadmap-stop-count">
                    {stageSummary(stage.id, data, loading)}
                  </span>
                </button>
              );
            })}
          </div>

          <div
            id="roadmap-stage-panel"
            className="roadmap-content"
            role="tabpanel"
            aria-labelledby={`roadmap-stage-${selectedStage.id}`}
          >
            <section className="roadmap-spot" aria-live="polite">
              <div className="roadmap-spot-label">
                {firstTime
                  ? t("userGuideFlow.roadmap.suggestedStart")
                  : record
                    ? t("userGuideFlow.roadmap.continueWork")
                    : t("userGuideFlow.roadmap.nextStep")}
                <span aria-hidden="true"> · </span>
                {stageTitle}
              </div>
              {loading ? (
                <div className="roadmap-record-loading">
                  <Spin size="small" />
                  <Typography.Text type="secondary">
                    {t("userGuideFlow.roadmap.loading")}
                  </Typography.Text>
                </div>
              ) : record ? (
                <>
                  <Typography.Title level={4} className="roadmap-spot-title">
                    {record.title}
                  </Typography.Title>
                  <Typography.Paragraph className="roadmap-spot-detail">
                    {record.detail}
                  </Typography.Paragraph>
                </>
              ) : (
                <>
                  <Typography.Title level={4} className="roadmap-spot-title">
                    {t(prompt.titleKey)}
                  </Typography.Title>
                  <Typography.Paragraph className="roadmap-spot-detail">
                    {t(prompt.detailKey)}
                  </Typography.Paragraph>
                </>
              )}
              <div className="roadmap-spot-actions">
                <Button
                  type="primary"
                  icon={<ArrowRightOutlined aria-hidden="true" />}
                  aria-label={t(record?.actionKey ?? prompt.actionKey)}
                  onClick={() => goTo(record?.path ?? prompt.path)}
                >
                  {t(record?.actionKey ?? prompt.actionKey)}
                </Button>
                <Button
                  type="link"
                  aria-label={t("userGuideFlow.manual.openGuide")}
                  onClick={() => openGuide(selectedStage)}
                >
                  {t("userGuideFlow.manual.openGuide")}
                </Button>
              </div>
              {data?.hasError ? (
                <div className="roadmap-load-error" role="status">
                  <Typography.Text type="secondary">
                    {t("userGuideFlow.roadmap.loadError")}
                  </Typography.Text>
                  <Button
                    type="link"
                    size="small"
                    aria-label={t("common.retry")}
                    onClick={() => void reload()}
                  >
                    {t("common.retry")}
                  </Button>
                </div>
              ) : null}
            </section>

            <section
              className="roadmap-tools"
              aria-label={t("userGuideFlow.roadmap.stageTools", { name: stageTitle })}
            >
              {selectedStage.steps.map((step, stepIndex) => {
                const StepIcon = STEP_ICONS[selectedIndex][stepIndex];
                return (
                  <button
                    key={`${selectedStage.id}-${step.path}-${step.labelKey}`}
                    type="button"
                    className="roadmap-tool"
                    onClick={() => goTo(step.path)}
                  >
                    <span className="roadmap-tool-icon" aria-hidden="true">
                      <StepIcon />
                    </span>
                    <span className="roadmap-tool-copy">
                      <span className="roadmap-tool-title">{t(step.labelKey)}</span>
                      <span className="roadmap-tool-description">
                        {t(
                          `userGuideFlow.roadmap.tool${selectedStage.id}.${stepIndex + 1}` as MessageKey,
                        )}
                      </span>
                    </span>
                    <RightOutlined className="roadmap-tool-arrow" aria-hidden />
                  </button>
                );
              })}
            </section>
          </div>
          <div className="roadmap-footer">
            <div className="roadmap-footer-actions">
              <Button
                type="default"
                icon={<ArrowRightOutlined aria-hidden="true" />}
                onClick={() =>
                  onSelectStage(ROADMAP_STAGES[(selectedIndex + 1) % ROADMAP_STAGES.length].id)
                }
              >
                {t("userGuideFlow.roadmap.nextStage", {
                  name: t(ROADMAP_STAGES[(selectedIndex + 1) % ROADMAP_STAGES.length].labelKey),
                })}
              </Button>
            </div>
          </div>
        </>
      ) : (
        <div className="roadmap-all" aria-label={t("userGuideFlow.roadmap.allAria")}>
          {ROADMAP_STAGES.map((stage, index) => {
            const StageIcon = STAGE_ICONS[index];
            return (
              <div className="roadmap-all-row" key={stage.id}>
                <div className="roadmap-all-stage-cell">
                  <button
                    type="button"
                    className="roadmap-all-stage"
                    onClick={() => {
                      onSelectStage(stage.id);
                      onModeChange("steps");
                    }}
                  >
                    <span className="roadmap-all-stage-icon" aria-hidden="true">
                      <StageIcon />
                    </span>
                    <span>{t(stage.labelKey)}</span>
                  </button>
                </div>
                {stage.steps.map((step, stepIndex) => {
                  const StepIcon = STEP_ICONS[index][stepIndex];
                  return (
                    <button
                      key={`${stage.id}-${step.path}-${step.labelKey}`}
                      type="button"
                      className="roadmap-all-link"
                      onClick={() => goTo(step.path)}
                    >
                      <span className="roadmap-all-link-icon" aria-hidden="true">
                        <StepIcon />
                      </span>
                      <span>{t(step.labelKey)}</span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
