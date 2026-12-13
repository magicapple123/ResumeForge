// SPDX-License-Identifier: Apache-2.0
import {
  ArrowLeftOutlined,
  ArrowRightOutlined,
  BookOutlined,
  CheckOutlined,
  FormOutlined,
  ReloadOutlined,
  RightOutlined,
  RobotOutlined,
} from "@ant-design/icons";
import { Button, Divider, Modal, Space, Steps, Typography } from "antd";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useLocation } from "react-router-dom";
// Import the icon so Vite applies the base path used by the online demo.
import brandIcon from "../../assets/resumeforge-icon.png";
import { useApi } from "../../hooks/useApi";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { layer } from "../../theme/tokens";
import CareerRoadmap, { RoadmapViewSwitch } from "./CareerRoadmap";
import type { RoadmapViewMode } from "./CareerRoadmap";
import GuideManual, { GuideManualSearch } from "./GuideManual";
import { QUICK_START_PATHS } from "./quickStartPaths";
import type { QuickStartPath } from "./quickStartPaths";
import { fetchRoadmapData } from "./roadmapData";
import { ROADMAP_STAGES, stageIdForPath } from "./roadmapStages";
import { useGuideManual } from "./useGuideManual";
import { GUIDE_STEPS } from "./userGuideSteps";

/** 把文案里的 `**强调**` 渲染成粗体。
 *
 * 指南正文此前是当纯文本渲染的，于是 `**事实台账**` 在界面上原样显示成带星号的
 * `**事实台账**`——既难看又让人以为写错了。这里做最小解析：只认成对出现的 `**`，
 * 别的都当普通文本。**不引入 markdown 依赖**，这条规则只服务这两种长度的一句话。
 */
function renderEmphasis(text: string): ReactNode[] {
  return text.split(/\*\*(.+?)\*\*/g).map((part, index) =>
    // split 带捕获组时，奇数下标就是被 `**` 包住的那段。
    index % 2 === 1 ? <strong key={index}>{part}</strong> : part,
  );
}

interface UserGuideModalProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (path: string) => void;
  /** 首次自动弹出时先展示两条快速开始路径。 */
  initialQuickStart?: boolean;
}

export default function UserGuideModal({
  open,
  onClose,
  onNavigate,
  initialQuickStart = false,
}: UserGuideModalProps) {
  useLocale();
  const location = useLocation();
  const [current, setCurrent] = useState(0);
  // 弹窗内容容器：打开时把初始焦点收进来（而非 antd 默认放进右上角关闭按钮），
  // 否则弹窗一出现关闭按钮就顶着全局 :focus-visible 的焦点环，看着像误触。
  // tabIndex=-1 让它可编程聚焦但不进 Tab 序；键盘 Tab 的焦点环不受影响。
  const contentRef = useRef<HTMLDivElement | null>(null);
  const roadmapScrollTop = useRef(0);
  const roadmapGuideLink = useRef<HTMLElement | null>(null);
  const [view, setView] = useState<"quick-start" | "roadmap" | "manual" | "steps">(
    initialQuickStart ? "quick-start" : "roadmap",
  );
  const [roadmapMode, setRoadmapMode] = useState<RoadmapViewMode>("steps");
  const [roadmapStageId, setRoadmapStageId] = useState(() => stageIdForPath(location.pathname));
  const manual = useGuideManual();
  const roadmap = useApi(fetchRoadmapData, [open], {
    enabled: open && (view === "roadmap" || view === "manual"),
  });
  const step = GUIDE_STEPS[current];
  const StepIcon = step.icon;
  const isLast = current === GUIDE_STEPS.length - 1;

  // 每次打开都回到第一步（快速开始与否随 initialQuickStart 决定）。
  // Compiler 规范：随 prop 变化的重置用渲染期守卫式调整。
  const [prevOpen, setPrevOpen] = useState(open);
  if (prevOpen !== open) {
    setPrevOpen(open);
    if (open) {
      setCurrent(0);
      setView(initialQuickStart ? "quick-start" : "roadmap");
      setRoadmapMode("steps");
      setRoadmapStageId(stageIdForPath(location.pathname));
    }
  }

  // 打开时把焦点落到内容容器上。autoFocus 只在挂载时生效（antd Modal 关闭后 DOM
  // 保留、重开不重挂），所以用 effect 覆盖「每次打开」；Modal 内容随 motion 在
  // 首个 commit 之后才挂上（此刻 ref 还是空），用 rAF 重试几次直到可聚焦。用户若
  // 已把焦点移进弹窗（例如 Tab 进了按钮）则不抢。
  useEffect(() => {
    if (!open) return undefined;
    let raf = 0;
    let attempts = 0;
    const tryFocus = () => {
      const container = contentRef.current;
      if (container) {
        if (!container.contains(document.activeElement)) {
          container.focus({ preventScroll: true });
        }
        return;
      }
      if (attempts < 10) {
        attempts += 1;
        raf = requestAnimationFrame(tryFocus);
      }
    };
    tryFocus();
    return () => cancelAnimationFrame(raf);
  }, [open]);

  useLayoutEffect(() => {
    if (view === "manual") {
      contentRef.current?.querySelector<HTMLElement>("article")?.focus({ preventScroll: true });
    }
    const body = contentRef.current?.parentElement;
    if (view !== "roadmap" || !body) return undefined;
    // The old footer can still occupy space while the Modal switches views.
    const savedScrollTop = roadmapScrollTop.current;
    let remainingFrames = 4;
    let frame = 0;
    const restoreScroll = () => {
      body.scrollTop = savedScrollTop;
      if (body.scrollTop < savedScrollTop && --remainingFrames > 0) {
        frame = requestAnimationFrame(restoreScroll);
      }
    };
    frame = requestAnimationFrame(restoreScroll);
    return () => cancelAnimationFrame(frame);
  }, [view]);

  const goToStepPage = () => {
    onClose();
    onNavigate(step.path);
  };

  const goToQuickStartPath = (item: QuickStartPath) => {
    onClose();
    onNavigate(item.path);
  };

  const showQuickStart = view === "quick-start";
  const showRoadmap = view === "roadmap";
  const showManual = view === "manual";
  const isPrototypeView = showRoadmap || showManual;
  const nextStage = ROADMAP_STAGES[roadmapStageId % ROADMAP_STAGES.length];
  const nextSection = manual.sections[manual.sectionIndex + 1];
  const manualReturnLabel =
    manual.view === "library"
      ? "userGuideFlow.manual.backToSection"
      : "userGuideFlow.manual.backToGuide";

  const focusManualContent = () => {
    contentRef.current?.querySelector<HTMLElement>("article")?.focus({ preventScroll: true });
  };

  const returnToRoadmap = () => {
    setView("roadmap");
    requestAnimationFrame(() => roadmapGuideLink.current?.focus({ preventScroll: true }));
  };

  const enterManual = () => {
    roadmapScrollTop.current = contentRef.current?.parentElement?.scrollTop ?? 0;
    // Both interview and review land in the interview chapter, as in the approved prototype.
    manual.selectSection(
      showRoadmap && roadmapMode === "steps" ? Math.min(roadmapStageId - 1, 5) : 0,
    );
    setView("manual");
  };

  return (
    // popup-ok: 只读引导，没有提交动作，关闭无损失
    <Modal
      className={`user-guide-modal${isPrototypeView ? ` user-guide-prototype is-${view}` : ""}`}
      open={open}
      title={
        isPrototypeView ? (
          <div className="guide-window-heading-row">
            <h1 className="guide-window-heading">
              <img src={brandIcon} alt="" />
              {t(showRoadmap ? "userGuideFlow.roadmap.heading" : "userGuideFlow.manual.title")}
            </h1>
            {showRoadmap ? (
              <RoadmapViewSwitch mode={roadmapMode} onChange={setRoadmapMode} />
            ) : (
              <GuideManualSearch
                manual={manual}
                onShowResult={() => contentRef.current?.querySelector("summary")?.focus()}
              />
            )}
          </div>
        ) : (
          <Space size={10}>
            <img className="user-guide-brand-image" src={brandIcon} alt="" />
            <span>{t("userGuideFlow.modal.title")}</span>
          </Space>
        )
      }
      centered={isPrototypeView || undefined}
      zIndex={isPrototypeView ? layer.orbTooltip + 1 : undefined}
      width={880}
      style={isPrototypeView ? undefined : { maxWidth: "calc(100vw - 32px)" }}
      classNames={{
        container: "guide-window",
        header: "guide-window-header",
        body: "guide-window-body",
        footer: "guide-window-footer",
        close: "guide-window-close",
      }}
      styles={
        isPrototypeView
          ? undefined
          : {
              body: {
                maxHeight: "var(--rf-modal-body-max-h)",
                overflowY: "auto",
                overflowX: "hidden",
              },
            }
      }
      onCancel={onClose}
      footer={
        showRoadmap ? (
          <div className="guide-footer-actions roadmap-footer">
            <div className="roadmap-footer-start">
              <Button size="small" className="roadmap-later" onClick={onClose}>
                {t("userGuideFlow.modal.action.later")}
              </Button>
              <Button
                type="text"
                size="small"
                className="roadmap-footer-link"
                ref={(element) => {
                  roadmapGuideLink.current = element;
                }}
                icon={<BookOutlined aria-hidden />}
                onClick={enterManual}
              >
                {t("userGuideFlow.modal.action.viewFullGuide")}
              </Button>
            </div>
            <div className="roadmap-footer-end">
              <Button
                type="text"
                size="small"
                className="roadmap-footer-link"
                icon={<RobotOutlined aria-hidden />}
                onClick={() => {
                  onClose();
                  onNavigate("/assistant");
                }}
              >
                {t("userGuideFlow.roadmap.askAssistant")}
              </Button>
              {roadmapMode === "steps" && (
                <Button
                  size="small"
                  className="roadmap-next"
                  icon={
                    nextStage.id === 1 ? (
                      <ReloadOutlined aria-hidden />
                    ) : (
                      <ArrowRightOutlined aria-hidden />
                    )
                  }
                  iconPlacement={nextStage.id === 1 ? "start" : "end"}
                  onClick={() => setRoadmapStageId(nextStage.id)}
                >
                  {nextStage.id === 1
                    ? t("userGuideFlow.roadmap.firstStage")
                    : t("userGuideFlow.roadmap.nextStage", { name: t(nextStage.labelKey) })}
                </Button>
              )}
            </div>
          </div>
        ) : showManual ? (
          <div className="guide-footer-actions manual-footer">
            <Button
              type="link"
              size="small"
              icon={<ArrowLeftOutlined aria-hidden />}
              onClick={returnToRoadmap}
            >
              {t("userGuideFlow.manual.backToRoadmap")}
            </Button>
            {manual.view === "section" ? (
              <div className="guide-manual-footer-actions">
                {manual.sectionIndex > 0 && (
                  <Button
                    size="small"
                    icon={<ArrowLeftOutlined aria-hidden />}
                    onClick={() => {
                      manual.selectSection(manual.sectionIndex - 1);
                      focusManualContent();
                    }}
                  >
                    {t("userGuideFlow.manual.prevSection")}
                  </Button>
                )}
                {nextSection ? (
                  <Button
                    type="primary"
                    size="small"
                    className="guide-manual-primary"
                    icon={<ArrowRightOutlined aria-hidden />}
                    iconPlacement="end"
                    onClick={() => {
                      manual.selectSection(manual.sectionIndex + 1);
                      focusManualContent();
                    }}
                  >
                    <span>
                      {t("userGuideFlow.manual.nextSection")}
                      <span className="guide-manual-next-name"> · {nextSection.label}</span>
                    </span>
                  </Button>
                ) : (
                  <Button
                    type="primary"
                    size="small"
                    className="guide-manual-primary"
                    icon={<CheckOutlined aria-hidden />}
                    onClick={onClose}
                  >
                    {t("userGuideFlow.modal.action.start")}
                  </Button>
                )}
              </div>
            ) : (
              <Button
                size="small"
                onClick={() => {
                  manual.showSection();
                  focusManualContent();
                }}
              >
                {t(manualReturnLabel)}
              </Button>
            )}
          </div>
        ) : showQuickStart ? (
          <div className="user-guide-footer">
            <Button onClick={onClose}>{t("userGuideFlow.modal.action.later")}</Button>
            <Space wrap>
              <Button type="link" onClick={() => setView("steps")}>
                {t("userGuideFlow.manual.quickSteps")}
              </Button>
              <Button type="link" icon={<BookOutlined aria-hidden />} onClick={enterManual}>
                {t("userGuideFlow.modal.action.viewFullGuide")}
              </Button>
            </Space>
          </div>
        ) : (
          <div className="user-guide-footer">
            <Button onClick={onClose}>{t("userGuideFlow.modal.action.later")}</Button>
            <Space wrap>
              <Button
                disabled={current === 0}
                icon={<ArrowLeftOutlined />}
                onClick={() => setCurrent(current - 1)}
              >
                {t("userGuideFlow.modal.action.prev")}
              </Button>
              <Button type="link" icon={<FormOutlined />} onClick={goToStepPage}>
                {t(step.actionLabelKey)}
              </Button>
              {isLast ? (
                <Button type="primary" icon={<CheckOutlined />} onClick={onClose}>
                  {t("userGuideFlow.modal.action.start")}
                </Button>
              ) : (
                <Button
                  type="primary"
                  icon={<ArrowRightOutlined />}
                  onClick={() => setCurrent(current + 1)}
                >
                  {t("userGuideFlow.modal.action.next")}
                </Button>
              )}
            </Space>
          </div>
        )
      }
    >
      {/* 内容容器接收初始焦点（见 contentRef 说明），两种视图都包在同一容器里。 */}
      <div ref={contentRef} className="user-guide-modal-content" tabIndex={-1}>
        {showQuickStart ? (
          /* 首启动首屏：两条都通向"第一份可交付简历"，选一条顺的走；
           完整 8 步保留在「查看完整指南」后面，一步不少。 */
          <section className="user-guide-quickstart" aria-live="polite">
            <Typography.Title level={4}>
              {t("userGuideFlow.modal.quickStart.heading")}
            </Typography.Title>
            <Typography.Paragraph className="user-guide-description">
              {t("userGuideFlow.modal.quickStart.description")}
            </Typography.Paragraph>
            <div className="user-guide-quickstart-paths">
              {QUICK_START_PATHS.map((item) => {
                const PathIcon = item.icon;
                return (
                  <button
                    key={item.key}
                    type="button"
                    className="user-guide-quickstart-path"
                    onClick={() => goToQuickStartPath(item)}
                  >
                    <span className="user-guide-quickstart-icon" aria-hidden="true">
                      <PathIcon />
                    </span>
                    <span className="user-guide-quickstart-copy">
                      <span className="user-guide-quickstart-lead">{t(item.leadKey)}</span>
                      <span className="user-guide-quickstart-text">{t(item.textKey)}</span>
                    </span>
                    <RightOutlined className="user-guide-quickstart-arrow" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          </section>
        ) : view === "roadmap" ? (
          /* 求职链路路线图：七阶段横向，每站 3 个入口各自直达。 */
          <CareerRoadmap
            data={roadmap.data}
            loading={roadmap.loading}
            onReload={() => void roadmap.reload()}
            mode={roadmapMode}
            selectedStageId={roadmapStageId}
            onModeChange={setRoadmapMode}
            onSelectStage={setRoadmapStageId}
            onNavigate={onNavigate}
            onClose={onClose}
          />
        ) : showManual ? (
          <GuideManual
            manual={manual}
            onNavigate={(path) => {
              onClose();
              onNavigate(path);
            }}
          />
        ) : (
          /* 步骤竖排在左侧当导航，内容在右侧。
          横排一行的做法在模块变多之后标题会互相挤压（截图反馈"小标题有点拥挤"）：
          9 个步骤平分 720px，每个标题只剩 70 多像素，中文标题被迫折成两三行。
          竖排后每个标题独占一行，再加模块也不用重新排版。 */
          <div className="user-guide-body">
            <Steps
              className="user-guide-steps"
              orientation="vertical"
              size="small"
              current={current}
              items={GUIDE_STEPS.map((item) => ({ title: t(item.titleKey) }))}
              onChange={setCurrent}
            />
            <Divider orientation="vertical" className="user-guide-divider" />
            <section className="user-guide-step-content" aria-live="polite">
              <div className="user-guide-step-icon" aria-hidden="true">
                <StepIcon />
              </div>
              <div className="user-guide-step-copy">
                <Typography.Title level={4}>{t(step.headingKey)}</Typography.Title>
                <Typography.Paragraph className="user-guide-description">
                  {renderEmphasis(t(step.descriptionKey))}
                </Typography.Paragraph>
                <ul className="user-guide-points">
                  {step.points.map((point) => (
                    <li key={point.leadKey}>
                      <span className="user-guide-point-lead">{t(point.leadKey)}</span>
                      <span className="user-guide-point-text">
                        {renderEmphasis(t(point.textKey))}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          </div>
        )}
      </div>
    </Modal>
  );
}
