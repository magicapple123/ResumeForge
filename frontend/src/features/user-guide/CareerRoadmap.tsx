// SPDX-License-Identifier: Apache-2.0
/** 七阶段路线图。阶段入口和阶段详情都连接产品中的真实页面与记录。 */
import {
  AimOutlined,
  ApartmentOutlined,
  AppstoreOutlined,
  ArrowRightOutlined,
  AudioOutlined,
  BankOutlined,
  BarChartOutlined,
  BellOutlined,
  CalendarOutlined,
  DatabaseOutlined,
  FileAddOutlined,
  FileTextOutlined,
  FilterOutlined,
  FormOutlined,
  FolderOpenOutlined,
  GlobalOutlined,
  HistoryOutlined,
  IdcardOutlined,
  MailOutlined,
  MessageOutlined,
  ProfileOutlined,
  ReadOutlined,
  RightOutlined,
  SafetyCertificateOutlined,
  ScheduleOutlined,
  SearchOutlined,
  SendOutlined,
  StarOutlined,
  TagsOutlined,
  UserOutlined,
} from "@ant-design/icons";
import { Button, Typography } from "antd";
import type { KeyboardEvent } from "react";
import { useLayoutEffect, useRef } from "react";
import LoadingBlock from "../../components/common/LoadingBlock";
import { t, type MessageKey } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { buildDeepLink } from "../../utils/deepLinks";
import "./roadmap.css";
import "./roadmap-responsive.css";
import { ROADMAP_STAGES } from "./roadmapStages";
import {
  FIRST_STEP_PROMPTS,
  hasAnyRecords,
  interviewJobId,
  recordForStage,
  type RoadmapData,
  stageSummary,
} from "./roadmapData";

export type RoadmapViewMode = "steps" | "all";

interface CareerRoadmapProps {
  data: RoadmapData | undefined;
  loading: boolean;
  onReload: () => void;
  mode: RoadmapViewMode;
  selectedStageId: number;
  onModeChange: (mode: RoadmapViewMode) => void;
  onSelectStage: (stageId: number) => void;
  onNavigate: (path: string) => void;
  onClose: () => void;
}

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
  [ProfileOutlined, SafetyCertificateOutlined, TagsOutlined],
  [BankOutlined, StarOutlined, GlobalOutlined],
  [FormOutlined, FileAddOutlined, FolderOpenOutlined],
  [SendOutlined, FormOutlined, ScheduleOutlined],
  [MailOutlined, BellOutlined, FilterOutlined],
  [ReadOutlined, AudioOutlined, HistoryOutlined],
  [BarChartOutlined, MessageOutlined, DatabaseOutlined],
];

const RECORD_ICONS = [
  ProfileOutlined,
  StarOutlined,
  HistoryOutlined,
  SendOutlined,
  BellOutlined,
  CalendarOutlined,
  BarChartOutlined,
];

export default function CareerRoadmap({
  data,
  loading,
  onReload,
  mode,
  selectedStageId,
  onModeChange,
  onSelectStage,
  onNavigate,
  onClose,
}: CareerRoadmapProps) {
  useLocale();
  const stageTabRefs = useRef<Array<HTMLElement | null>>([]);
  const stagedFocus = useRef(false);
  const selectedStage =
    ROADMAP_STAGES.find((stage) => stage.id === selectedStageId) ?? ROADMAP_STAGES[0];
  const selectedIndex = ROADMAP_STAGES.findIndex((stage) => stage.id === selectedStage.id);
  const prompt = FIRST_STEP_PROMPTS[selectedIndex];
  const record = recordForStage(selectedStage.id, data);
  const firstTime = Boolean(data && !data.hasError && !hasAnyRecords(data));
  const stageTitle = t(selectedStage.labelKey);
  const StageIcon = STAGE_ICONS[selectedIndex];
  const LabelIcon = record ? RECORD_ICONS[selectedIndex] : AimOutlined;
  const PaperIcon = selectedStage.id === 3 ? UserOutlined : StageIcon;
  const SealIcon = selectedStage.id === 3 ? StarOutlined : StageIcon;

  useLayoutEffect(() => {
    if (mode === "steps" && stagedFocus.current) {
      stagedFocus.current = false;
      stageTabRefs.current[selectedIndex]?.focus();
    }
  }, [mode, selectedIndex]);

  const goTo = (path: string) => {
    onClose();
    if (path === "/interview?tab=session") {
      onNavigate(buildDeepLink("/interview", { tab: "session", job_id: interviewJobId(data) }));
    } else if (path === "/assistant") {
      onNavigate(
        buildDeepLink("/assistant", { new: 1, ask: t("userGuideFlow.roadmap.analysisPrompt") }),
      );
    } else {
      onNavigate(path);
    }
  };

  const handleStageKeyDown = (event: KeyboardEvent<HTMLElement>, index: number) => {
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
                <Button
                  key={stage.id}
                  type="text"
                  aria-label={t(stage.labelKey)}
                  ref={(element) => {
                    stageTabRefs.current[index] = element;
                  }}
                  id={`roadmap-stage-${stage.id}`}
                  role="tab"
                  aria-selected={selected}
                  aria-controls="roadmap-stage-panel"
                  tabIndex={selected ? 0 : -1}
                  className={`roadmap-stop${selected ? " is-active" : ""}`}
                  data-stage={stage.id}
                  onClick={() => onSelectStage(stage.id)}
                  onKeyDown={(event) => handleStageKeyDown(event, index)}
                >
                  <span className="roadmap-glyph" aria-hidden="true">
                    <StageIcon />
                  </span>
                  <span className="roadmap-stop-title">{t(stage.labelKey)}</span>
                  <span className="roadmap-stop-count">
                    {stageSummary(stage.id, data, loading, firstTime)}
                  </span>
                </Button>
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
                <LabelIcon aria-hidden />
                {record ? t(record.labelKey) : t(prompt.labelKey ?? selectedStage.labelKey)}
              </div>
              {loading ? (
                <div className="roadmap-record-loading">
                  <LoadingBlock
                    size="small"
                    minHeight={76}
                    tip={t("userGuideFlow.roadmap.loading")}
                  />
                </div>
              ) : (
                <>
                  <h2 className="roadmap-spot-title">{record?.title ?? t(prompt.titleKey)}</h2>
                  <p className="roadmap-spot-detail">{record?.detail ?? t(prompt.detailKey)}</p>
                  <Button
                    type="primary"
                    className="roadmap-spot-button"
                    icon={<ArrowRightOutlined aria-hidden />}
                    iconPlacement="end"
                    onClick={() => goTo(record?.path ?? prompt.path)}
                  >
                    {t(record?.actionKey ?? prompt.actionKey)}
                  </Button>
                </>
              )}
              {data?.hasError ? (
                <div className="roadmap-load-error" role="status">
                  <Typography.Text type="secondary">
                    {t("userGuideFlow.roadmap.loadError")}
                  </Typography.Text>
                  <Button
                    type="link"
                    size="small"
                    aria-label={t("common.retry")}
                    onClick={onReload}
                  >
                    {t("common.retry")}
                  </Button>
                </div>
              ) : null}
              <span className="roadmap-illustration" aria-hidden="true">
                <span className="roadmap-paper">
                  <span className="roadmap-paper-head">
                    <span className="roadmap-paper-portrait">
                      <PaperIcon />
                    </span>
                    <span className="roadmap-paper-lines">
                      <i />
                      <i />
                    </span>
                  </span>
                  <i className="roadmap-paper-subhead" />
                  <i />
                  <i />
                  <i />
                  <i className="roadmap-paper-subhead" />
                  <i />
                  <i className="roadmap-paper-short" />
                  <span className="roadmap-paper-seal">
                    <SealIcon />
                  </span>
                </span>
              </span>
            </section>

            <section
              className="roadmap-tools"
              aria-label={t("userGuideFlow.roadmap.stageTools", { name: stageTitle })}
            >
              {selectedStage.steps.map((step, stepIndex) => {
                const StepIcon = STEP_ICONS[selectedIndex][stepIndex];
                return (
                  <Button
                    key={`${selectedStage.id}-${step.path}-${step.labelKey}`}
                    type="text"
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
                  </Button>
                );
              })}
            </section>
          </div>
        </>
      ) : (
        <div className="roadmap-all" aria-label={t("userGuideFlow.roadmap.allAria")}>
          {ROADMAP_STAGES.map((stage, index) => {
            const StageIcon = STAGE_ICONS[index];
            return (
              <div className="roadmap-all-row" key={stage.id} data-stage={stage.id}>
                <Button
                  type="text"
                  className="roadmap-all-stage"
                  onClick={() => {
                    stagedFocus.current = true;
                    onSelectStage(stage.id);
                    onModeChange("steps");
                  }}
                >
                  <span className="roadmap-all-stage-icon" aria-hidden="true">
                    <StageIcon />
                  </span>
                  <span>{t(stage.labelKey)}</span>
                </Button>
                {stage.steps.map((step, stepIndex) => {
                  const StepIcon = STEP_ICONS[index][stepIndex];
                  return (
                    <Button
                      key={`${stage.id}-${step.path}-${step.labelKey}`}
                      type="text"
                      className="roadmap-all-link"
                      onClick={() => goTo(step.path)}
                    >
                      <span className="roadmap-all-link-icon" aria-hidden="true">
                        <StepIcon />
                      </span>
                      <span>{t(step.labelKey)}</span>
                    </Button>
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

export function RoadmapViewSwitch({
  mode,
  onChange,
}: {
  mode: RoadmapViewMode;
  onChange: (mode: RoadmapViewMode) => void;
}) {
  return (
    <div className="roadmap-mode" role="group" aria-label={t("userGuideFlow.roadmap.modeAria")}>
      <Button
        type="text"
        size="small"
        aria-pressed={mode === "steps"}
        icon={<ApartmentOutlined aria-hidden />}
        onClick={() => onChange("steps")}
      >
        {t("userGuideFlow.roadmap.modeSteps")}
      </Button>
      <Button
        type="text"
        size="small"
        aria-pressed={mode === "all"}
        icon={<AppstoreOutlined aria-hidden />}
        onClick={() => onChange("all")}
      >
        {t("userGuideFlow.roadmap.modeAll")}
      </Button>
    </div>
  );
}
