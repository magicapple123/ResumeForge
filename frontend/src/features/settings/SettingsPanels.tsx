// SPDX-License-Identifier: Apache-2.0
/**
 * 设置页十组的**卡片编排**：只决定"哪张卡放在哪一组、按什么顺序、组内要不要一句说明"，
 * 不取数、不管弹窗状态。
 *
 * 为什么拆成十个小组件而不是一个巨型 `AssistantPanel`：分组从 6 页扩到 10 组后，
 * 「助手与 AI 行为」原来一页 12 张卡（现拆成助手行为 / 记忆与技能 / 语音与面试三组），要改面试音色得先翻过前面六张——所以按
 * 「模型 / 助手行为 / 记忆与技能 / 语音与面试」拆开，每组只放同一件事的卡。
 *
 * 分工约定：
 * - **props 一次算好传下来**：需要 hook 的卡片（模型配置、数据集、技能）由页面持有 hooks，
 *   这里只接已经算好的 props（`ComponentProps<typeof XxxCard>` 复用它自己的签名）。
 * - **自带取数的卡片**（语言、字体、导航、快捷键、备份、隐私、更新…）在这里直接渲染。
 * - 分组顺序与 `settingsSections.ts` 一致；组内的「子块标题」只给确实还分了两层的小组用
 *   （助手行为里的网申填表、操作习惯里的批量操作）。
 */
import type { ComponentProps } from "react";
import { Card, Typography } from "antd";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { buildInfo, buildLabel } from "../../buildInfo";
import LLMConfigCard from "./LLMConfigCard";
import ModelWindowReferenceButton from "./ModelWindowReferenceButton";
import EmbeddingProviderCard from "./EmbeddingProviderCard";
import SettingsProvenanceSection from "./SettingsProvenanceSection";
import SearchCard from "./SearchCard";
import BatchOperationCard from "./BatchOperationCard";
import AssistantRelaxedModeCard from "./AssistantRelaxedModeCard";
// #4 助手「数据范围」：10 个范围 + 3 个预设，紧跟在权限档位之后（同属"助手能读什么"）。
import AssistantDataScopeCard from "./AssistantDataScopeCard";
import AssistantLimitCard from "./AssistantLimitCard";
// #17 / #18 输入区与长回答：紧跟在运行上限之后（同属"助手这一轮怎么跑"）。
import AssistantComposerCard from "./AssistantComposerCard";
import AssistantToolsCard from "../assistant/tools/AssistantToolsCard";
import AssistantMemoryCard from "./AssistantMemoryCard";
import AgentTaskEventsCard from "./AgentTaskEventsCard";
import JobPreferenceCard from "../job-preference/JobPreferenceCard";
import AsrSettingsCard from "../interview-voice/AsrSettingsCard";
import InterviewVoiceSettingsCard from "../interview-voice/InterviewVoiceSettingsCard";
import InterviewCameraSettingsCard from "../interview-voice/InterviewCameraSettingsCard";
import SkillsCard from "./SkillsCard";
import AssistantOrbCard from "./AssistantOrbCard";
import SelectionAssistantCard from "./SelectionAssistantCard";
import WebFormRelaxedModeCard from "./WebFormRelaxedModeCard";
import LocaleSettingsCard from "./LocaleSettingsCard";
import ResumeFontCard from "./ResumeFontCard";
import NavigationSettingsCard from "./NavigationSettingsCard";
import ResumeCenterDefaultViewCard from "./ResumeCenterDefaultViewCard";
import ShortcutSettingsCard from "./ShortcutSettingsCard";
import DatasetsCard from "./DatasetsCard";
import ArchivedConversationsCard from "./ArchivedConversationsCard";
import ExportSaveCard from "./ExportSaveCard";
import StorageStatsCard from "./StorageStatsCard";
import BackupStatusCard from "./BackupStatusCard";
import ManualBackupsCard from "./ManualBackupsCard";
import BackupUsageGuide from "./BackupUsageGuide";
import PrivacyCard from "./PrivacyCard";
import UpdateCard from "./UpdateCard";
import HelpDiagnosticsCard from "./HelpDiagnosticsCard";
import NotificationsCard from "./NotificationsCard";
import ExperimentalFeaturesCard from "./ExperimentalFeaturesCard";
import { useExperimentalFeature } from "../experimental/experimentalFeatures";
import ReminderPopupCard from "./ReminderPopupCard";
import DesktopLaunchAtLoginCard from "./DesktopLaunchAtLoginCard";
import ConnectionsCard from "./ConnectionsCard";
import SystemSourcesCard from "./SystemSourcesCard";
import BrowserDockCard from "./BrowserDockCard";
import NetworkProxyCard from "./NetworkProxyCard";
import OcrEngineCard from "./OcrEngineCard";

/** 组内的子块标题：一组里确实还有两层时才用（不是每个分组都要）。 */
function SettingsGroupTitle({ text, hint }: { text: string; hint?: string }) {
  return (
    <div className="settings-group-title">
      <Typography.Text strong>{text}</Typography.Text>
      {hint && <Typography.Text type="secondary">{hint}</Typography.Text>}
    </div>
  );
}

/** AI 模型：模型配置（所有数据集共用）+ 窗口参考 + 语义检索 + 外发与用量。 */
export interface ModelPanelProps {
  llmCard: ComponentProps<typeof LLMConfigCard>;
  /** 当前生效配置的「方案 · 模型」摘要；未配置时 `undefined`（不造清单）。 */
  provenanceTarget: string | undefined;
}

export function ModelPanel({ llmCard, provenanceTarget }: ModelPanelProps) {
  // 模块级 t()：必须订阅语言变化，否则切到英文后这几句说明还是中文。
  useLocale();
  return (
    <>
      <LLMConfigCard {...llmCard} />
      {/* 窗口是手填的（服务商的 /models 不返回长度）：给一张可核对的参考表，
          别让用户凭记忆填；入口紧贴模型配置，不另起一块。 */}
      <ModelWindowReferenceButton />
      {/* 语义检索（RAG v3）：本地模型 / 远程服务二选一，默认关闭；失败自动回退关键词检索。 */}
      <EmbeddingProviderCard />
      {/* 外发与用量（R04）：目标服务取当前生效模型配置的摘要；外发预览正文只留在组件
          state，不落盘。 */}
      <SettingsProvenanceSection targetService={provenanceTarget} />
    </>
  );
}

/** 助手行为：联网怎么搜、规则放宽、运行上限、工具、求职偏好、网申边界。 */
export function AssistantBehaviorPanel() {
  useLocale();
  return (
    <>
      {/* 联网搜索与模型配置分家了：这里配的是"联网时怎么搜"，不涉及用哪个模型。 */}
      <SearchCard />
      {/* 助手的数据可见范围开关：放宽模式（默认关，开启前有明确告知）。 */}
      <AssistantRelaxedModeCard />
      {/* 数据范围（#4）：10 个范围 + 3 个预设——数据出网边界，不是界面过滤。 */}
      <AssistantDataScopeCard />
      {/* 运行上限（需求 #5）：轮次上限与整链时间预算，DB 优先、缺省回默认。 */}
      <AssistantLimitCard />
      {/* 输入区与长回答（#17 / #18）：生成中再发一条怎么处理、长回答默认展开。 */}
      <AssistantComposerCard />
      <AssistantToolsCard />
      {/* 求职偏好（T14）：用户亲口设的约束，助手照着做但不当事实。 */}
      <JobPreferenceCard />
      {/* 网申填表的 AI 行为边界：与网申填表页顶部的快捷入口是同一个开关。 */}
      <SettingsGroupTitle text={t("settings.webform.title")} hint={t("settings.webform.hint")} />
      <WebFormRelaxedModeCard />
    </>
  );
}

/** 记忆与技能：助手记住什么、什么时候主动建任务卡、能读哪些技能。 */
export interface MemorySkillsPanelProps {
  skillsCard: ComponentProps<typeof SkillsCard>;
}

export function MemorySkillsPanel({ skillsCard }: MemorySkillsPanelProps) {
  useLocale();
  return (
    <>
      {/* 助手记忆（#31C/#18D）：七类求职事实的可见可改列表 + 手填画像；自动抽取默认关。 */}
      <AssistantMemoryCard />
      {/* 提醒到期自动生成任务卡（T26，默认关：只建卡、不执行写操作）。 */}
      <AgentTaskEventsCard />
      <SkillsCard {...skillsCard} />
    </>
  );
}

/** 语音与面试：转写服务常驻；面试语音 / 镜头卡随实验开关显示（ISSUE-015）。 */
export function VoicePanel() {
  useLocale();
  const callEnabled = useExperimentalFeature("interviewVoiceCall");
  return (
    <>
      {/* 语音转写（T12）：独立 ASR 服务，地址与 Key 不跟大模型配置共用。 */}
      <AsrSettingsCard />
      {callEnabled && (
        <>
          {/* 面试语音（Q1-D）：实时通话的音色 / 语速 / 断句 / 自动发送等全量参数，存在本机。 */}
          <InterviewVoiceSettingsCard />
          {/* 面试镜头（F18）：默认关；录像不进备份，设置卡里写明。 */}
          <InterviewCameraSettingsCard />
        </>
      )}
    </>
  );
}

/**
 * 外部连接（T11/T12 + T01 的识别引擎）：一屏看全所有对外依赖。
 *
 * 顺序按"被改的概率"排：识别引擎最常被调（扫描件识别效果不对时第一反应是看这里），
 * 然后是 AI 服务与搜索来源的 Key，最后是很少动的下载源与端口。
 */
export function ConnectionsPanel() {
  useLocale();
  return (
    <>
      {/* 出网与代理（T02/T05）：模型连不上时先看这里。 */}
      <NetworkProxyCard />
      {/* 识别引擎（T01）：三档说明由后端给，Key 复用联网搜索那一把。 */}
      <OcrEngineCard />
      {/* A/B 组：三态 + 存储方式 + 就地改 / 清除。 */}
      <ConnectionsCard />
      {/* C 组：更新源 / 字体源 / RAG 资产源 / 浏览器端口，可编辑、可恢复默认。 */}
      <SystemSourcesCard />
      {/* 浏览器窗口贴靠（#22）：紧跟在「系统来源」之后——同一张卡里管着的就是这只
          专用浏览器的端口，贴靠说的是它开在哪。放在外观组会变成"一个外部进程怎么摆"
          混在语言 / 字体 / 导航里，用户找它时想的也是"浏览器"。 */}
      <BrowserDockCard />
      {/* MCP 服务器（#28）已迁入工作台 `/skills?tab=mcp`（#12）：这里不再放第二份，
          否则同一批服务器会有两个管理入口；旧深链在此以替换导航跳过去。 */}
    </>
  );
}

/**
 * 外观与语言：语言 / 简历字体 / 界面与导航**三张卡必须同级连续排列**（用户明确要求
 * "语言要单独成一张卡、和它们平级"），所以它们之间不许插分组标题或其他卡片。
 * 悬浮球排在它们之后：它是"界面上多一个球"，与前三张同类。
 */
export function AppearancePanel() {
  useLocale();
  return (
    <>
      <LocaleSettingsCard />
      <ResumeFontCard />
      <NavigationSettingsCard />
      {/* 简历中心默认视图（Q2）：只改侧栏入口，其他进入方式不变。 */}
      <ResumeCenterDefaultViewCard />
      <AssistantOrbCard />
      {/* 划词辅助（#13A）：划词浮条的总开关、问助手三项与按区域的动作勾选。
          紧跟在球卡之后——两者都是"界面上多一个浮层"，同一组。 */}
      <SelectionAssistantCard />
      {/* 桌面版托盘图标（WF-20）：浏览器与旧壳里这张卡自己不渲染。 */}
      {/* 开机自启（WF-08）：值与安装器写的同一条注册表项，读不到时渲染成 disabled。 */}
      <DesktopLaunchAtLoginCard />
    </>
  );
}

/** 操作习惯：按键怎么按、批量生成与批量导出用哪套参数。 */
export function InteractionPanel() {
  useLocale();
  return (
    <>
      <ShortcutSettingsCard />
      {/* 批量操作：岗位广场的批量生成与简历中心的批量导出共用这一套参数（未配置时两处会拦截）。 */}
      <SettingsGroupTitle text={t("batchOperation.title")} hint={t("batchOperation.group.hint")} />
      <BatchOperationCard />
    </>
  );
}

/** 通知（CR-29）：六个开关，决定什么该打断用户。 */
export function NotificationsPanel() {
  useLocale();
  return (
    <>
      <NotificationsCard />
    </>
  );
}

/** 实验性功能（Q4-C）：默认关闭的测试入口开关，即时保存。 */
export function ExperimentalPanel() {
  useLocale();
  return (
    <>
      <ExperimentalFeaturesCard />
    </>
  );
}

/** 数据与存储：数据集本身 + 导出产物落盘位置 + 存储占用。 */
export interface DataPanelProps {
  datasetsCard: ComponentProps<typeof DatasetsCard>;
}

export function DataPanel({ datasetsCard }: DataPanelProps) {
  useLocale();
  return (
    <>
      <DatasetsCard {...datasetsCard} />
      {/* #5 已归档会话：恢复回列表或软删，与数据集同属"数据怎么管"一组。 */}
      <ArchivedConversationsCard />
      {/* 导出产物落盘位置：本质是"数据存哪里"的选择，与数据集同组。 */}
      <ExportSaveCard />
      {/* 存储占用（RF-25）：数据目录各分项的体积与文件数，只读展示。 */}
      <StorageStatsCard />
    </>
  );
}

/** 备份与隐私：自动备份、手动快照、隐私开关——语义都是"数据怎么保"。 */
export function BackupPanel() {
  useLocale();
  return (
    <>
      {/* 备份用途引导（#5）：先讲三种备份的分工，再进具体卡。 */}
      <BackupUsageGuide />
      {/* 自动备份保护状态（RF-05）：是否被保护、最近成功、快照清单。 */}
      <BackupStatusCard />
      {/* 手动备份（RF-25）：backups/ 目录的快照清单与逐份可恢复清理。 */}
      <ManualBackupsCard />
      <PrivacyCard />
    </>
  );
}

/** 更新与帮助：版本更新（含「更新提醒」开关）、诊断与提醒弹窗行为。 */
export function AboutPanel() {
  useLocale();
  // L-21：构建时间与短提交号，构建期注入；都缺时整行隐藏，不显示半截文案。
  const build = buildLabel(buildInfo());
  return (
    <>
      <UpdateCard />
      <HelpDiagnosticsCard />
      {/* 提醒弹窗是"应用行为"而不是"外观"：与版本、诊断同组更符合用户的找法。 */}
      <ReminderPopupCard />
      {build.mode === "none" ? null : (
        <Card size="small">
          <Typography.Text data-testid="build-info" type="secondary" style={{ fontSize: 12 }}>
            {build.mode === "both"
              ? t("settings.about.buildFull", { time: build.time, commit: build.commit })
              : build.mode === "time"
                ? t("settings.about.buildTime", { time: build.time })
                : t("settings.about.buildCommit", { commit: build.commit })}
          </Typography.Text>
        </Card>
      )}
    </>
  );
}
