// SPDX-License-Identifier: Apache-2.0
/**
 * 设置项的**搜索索引**：卡片标题 + 分组名 + 少量口头词别名。
 *
 * 为什么单独一张表：卡片分布在十二组里，用户找"音色"时不会先记住它在「语音与面试」；
 * 索引是唯一能搜到它的地方。表是纯数据，匹配逻辑是纯函数，两者都不碰 DOM。
 *
 * 别名的口径：**只给标题里没有用户口头词的卡**（目前 10 张）。标题已经含"搜索""记忆"
 * 这类词的卡不再登记同义词——同义词一多，短查询会命中半个页面，搜索反而更难用。
 * 别名文字放在语言包 `settings.search.alias.<id>`，中英各一份（不在本文件写中文）。
 */
import { t } from "../../i18n";
import type { MessageKey } from "../../i18n";
import { isExperimentalEnabled } from "../experimental/experimentalFeatures";
import { SETTINGS_SECTIONS, type SettingsSectionKey } from "./settingsSections";

export interface SettingsIndexEntry {
  /** 稳定 id：下拉项的 value，也是测试里的定位锚点。 */
  id: string;
  section: SettingsSectionKey;
  /** 卡片标题键；选中后按它的译文定位并高亮那一张卡。 */
  titleKey: MessageKey;
  /** 口头词别名（可选，见文件头的口径）。 */
  aliasKey?: MessageKey;
}

/** 顺序与 SettingsPanels 的渲染顺序一致：下拉里的同组条目和页面上的顺序相同。 */
export const SETTINGS_INDEX: readonly SettingsIndexEntry[] = [
  // AI 模型
  {
    id: "model-config",
    section: "model",
    titleKey: "llmConfigCard.card.title",
    aliasKey: "settings.search.alias.model-config",
  },
  {
    id: "model-window",
    section: "model",
    titleKey: "contextUsage.window.reference.trigger",
    aliasKey: "settings.search.alias.model-window",
  },
  {
    id: "embedding",
    section: "model",
    titleKey: "embeddingSearch.title",
    aliasKey: "settings.search.alias.embedding",
  },
  { id: "provenance", section: "model", titleKey: "settings.provenance.title" },
  // 助手行为
  { id: "search", section: "assistant-behavior", titleKey: "searchCard.title" },
  { id: "relaxed", section: "assistant-behavior", titleKey: "assistantPermission.settings.title" },
  // #4 数据范围：10 个范围 + 3 个预设（数据出网边界）。
  { id: "data-scope", section: "assistant-behavior", titleKey: "assistantScope.settings.title" },
  { id: "limits", section: "assistant-behavior", titleKey: "assistantLimits.settings.title" },
  // #17 / #18 输入区与长回答：生成中再发一条怎么处理、长回答默认展开。
  { id: "assistant-turn", section: "assistant-behavior", titleKey: "assistantTurn.settings.title" },
  { id: "tools", section: "assistant-behavior", titleKey: "assistantTools.title" },
  { id: "job-preference", section: "assistant-behavior", titleKey: "jobPreference.title" },
  { id: "webform", section: "assistant-behavior", titleKey: "settingsUi.webFormRelaxed.title" },
  // 记忆与技能
  { id: "memory", section: "memory-skills", titleKey: "assistantMemory.title" },
  { id: "task-events", section: "memory-skills", titleKey: "settingsUi.agentTaskEvents.title" },
  { id: "skills", section: "memory-skills", titleKey: "settingsUi.skills.title" },
  // 语音与面试
  {
    id: "asr",
    section: "voice",
    titleKey: "voiceInput.settings.title",
    aliasKey: "settings.search.alias.asr",
  },
  {
    id: "interview-voice",
    section: "voice",
    titleKey: "interviewVoice.settings.cardTitle",
    aliasKey: "settings.search.alias.interview-voice",
  },
  {
    id: "interview-camera",
    section: "voice",
    titleKey: "interviewCamera.settings.title",
    aliasKey: "settings.search.alias.interview-camera",
  },
  // 外部连接（T11/T12 + 识别引擎）
  // 别名额度只有 8–10 条且已被占满（守卫 `settingsIndex.test.ts`）：这两张卡的标题
  // 本身就有"识别""端口"这类口头词，不再登记同义词。
  { id: "ocr-engine", section: "connections", titleKey: "ocrEngine.title" },
  { id: "connections", section: "connections", titleKey: "connections.tab" },
  { id: "system-sources", section: "connections", titleKey: "connections.group.system" },
  // #22 浏览器窗口贴靠：与上面的「系统来源」同组（那张卡里的就是同一只浏览器的端口）。
  { id: "browser-dock", section: "connections", titleKey: "settingsUi.browserDock.title" },
  // 外观与语言
  { id: "locale", section: "appearance", titleKey: "settings.locale.title" },
  { id: "font", section: "appearance", titleKey: "fonts.card.title" },
  { id: "navigation", section: "appearance", titleKey: "navigation.settings.title" },
  {
    id: "resume-center-default-view",
    section: "appearance",
    titleKey: "resumeCenterDefaultView.title",
  },
  { id: "orb", section: "appearance", titleKey: "settingsUi.orb.title" },
  // 操作习惯
  {
    id: "shortcuts",
    section: "interaction",
    titleKey: "shortcutSettings.card.title",
    aliasKey: "settings.search.alias.shortcuts",
  },
  { id: "batch", section: "interaction", titleKey: "batchOperation.title" },
  // 数据与存储
  {
    id: "datasets",
    section: "data",
    titleKey: "datasets.card.title",
    aliasKey: "settings.search.alias.datasets",
  },
  { id: "export-save", section: "data", titleKey: "settingsUi.exportSave.title" },
  {
    id: "storage",
    section: "data",
    titleKey: "storageStats.title",
    aliasKey: "settings.search.alias.storage",
  },
  // 备份与隐私
  { id: "backup-status", section: "backup", titleKey: "backupStatus.title" },
  {
    id: "manual-backup",
    section: "backup",
    titleKey: "manualBackups.title",
    aliasKey: "settings.search.alias.manual-backup",
  },
  { id: "privacy", section: "backup", titleKey: "settingsUi.privacy.title" },
  // 更新与帮助
  { id: "update", section: "about", titleKey: "update.card.title" },
  // R20：原有一条 `{ id: "announcement" }`（独立的「公告提醒」卡）。那个开关已并进
  // 「软件更新」卡，页面上不再有独立的一张卡，索引项留着就会"选中后跳到空白"。
  // 搜「更新」仍能命中上面这一条，开关就在那张卡里。
  { id: "diagnostics", section: "about", titleKey: "settingsUi.help.title" },
  { id: "reminders", section: "about", titleKey: "settingsUi.reminderPopup.title" },
  // 通知（CR-29）
  { id: "notifications", section: "notifications", titleKey: "notificationsSettings.nav" },
  // 实验性功能（Q4-C）：默认关闭的测试入口开关。
  { id: "experimental", section: "experimental", titleKey: "settings.experimental.title" },
];

/** 一条索引项在一门语言下的全部可搜文字（卡片标题 + 分组名 + 别名）。 */
export function indexEntryHaystack(entry: SettingsIndexEntry): string {
  const section = SETTINGS_SECTIONS.find((item) => item.key === entry.section);
  const parts = [
    t(entry.titleKey),
    entry.aliasKey ? t(entry.aliasKey) : "",
    section?.titleKey ? t(section.titleKey) : "",
  ];
  return parts.filter(Boolean).join(" ").toLowerCase();
}

/** 随「模拟面试语音通话」实验开关隐藏的两张卡索引（ISSUE-015）。条目保留在 SETTINGS_INDEX，只在运行时过滤。 */
const VOICE_CALL_INDEX_IDS = ["interview-voice", "interview-camera"];

/**
 * 按关键词过滤索引。空格分词、全部词都命中才算（"语音 音色" 收窄到一张卡），
 * 空串返回空数组——空输入不该把十组全部摊开。
 */
export function searchSettingsEntries(query: string): SettingsIndexEntry[] {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [];
  const callEnabled = isExperimentalEnabled("interviewVoiceCall");
  return SETTINGS_INDEX.filter((entry) => {
    if (!callEnabled && VOICE_CALL_INDEX_IDS.includes(entry.id)) return false;
    const haystack = indexEntryHaystack(entry);
    return terms.every((term) => haystack.includes(term));
  });
}
