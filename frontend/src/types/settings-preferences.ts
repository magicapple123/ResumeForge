// SPDX-License-Identifier: Apache-2.0

/** 应用打开时是否弹出近期提醒（默认开）。 */
export interface ReminderPopupSetting {
  enabled: boolean;
}

/** 制作台：未编辑时按真实行内样式预览（含字号）。默认关。 */
export interface InlineFormatPreviewSetting {
  enabled: boolean;
}

/**
 * 桌面版：托盘图标是否跟随系统主题（WF-20 兜底开关）。默认关。
 *
 * 关着的时候托盘跟**应用内主题**；打开后忽略应用内主题、只跟系统深浅色。
 * 为「浅色任务栏 + 应用内暗色」这种对比度组合准备。
 */
export interface TrayIconFollowSystemSetting {
  enabled: boolean;
}

/**
 * 网申填表「放宽模式」（默认关）。
 *
 * 开启后程序会尝试代点下拉/弹层选项并代勾你逐条确认过的声明项，存在选错可能，
 * 填完请核对；日期选择器与文件上传仍不代做。
 */
export interface WebFormRelaxedModeSetting {
  enabled: boolean;
}

/**
 * 划词「问助手」三项（与后端 `AskAssistantSetting` 逐字一致）。
 *
 * `suffix` 是拼在选中文本之后的 **prompt 片段**（不是界面文案）：默认「请帮我分析这段内容：」，
 * 用户可在设置里改成任意语言，所以它**不进语言包**。
 */
export interface AskAssistantSetting {
  /** 点完之后落在哪儿：悬浮球助手（默认）或助手页。 */
  target: "floating" | "page";
  /** 落地后是否直接发送这一问；默认 false（只预填）。 */
  auto_send: boolean;
  /** 后缀文字（最长 500，前端按 4000 字规则截断正文、保后缀完整）。 */
  suffix: string;
}

/**
 * 「投投」悬浮球的设置（入口与提示标语，默认均开）。
 *
 * **每个后端字段都必须在这里出现**：这个接口是整份替换语义，少声明一个字段就会在
 * 保存时被默认值填回去（与 `LLMConfig` 同一类坑）。
 */
export interface AssistantOrbSetting {
  enabled: boolean;
  /** 悬浮球是否弹出轮换提示标语；默认开，兼容老数据。 */
  tips_enabled: boolean;
  /**
   * 选中文字后是否浮出动作条（Q9）；默认开，兼容老数据。
   *
   * 可选：更早的后端响应里没有这个字段，此时界面按「开」处理（`!== false`），
   * 且保存时不凭空补一个值——缺字段的那一侧本来就存不下它。
   */
  selection_enabled?: boolean;
  /**
   * 划词「问助手」三项（清单 #12）。可选：缺省时前端回落到
   * `ASK_ASSISTANT_DEFAULT`（悬浮球 / 不自动发送 / 默认后缀），因此老数据无需迁移。
   */
  ask_assistant?: AskAssistantSetting;
  /**
   * 按区域覆盖浮条动作（清单 #13B）。可选：缺省（或某区域缺键）时回落到
   * `touTouSelection.ts` 里的 `REGION_ACTIONS`。
   *
   * 形状是 `区域 → 动作 id 数组`；值用 `string[]` 而不是联合类型，是为了让"不认识 / 已下线
   * 的动作 id"能被 `resolveSelectionActions` 在运行时过滤掉，而不是靠类型断言骗过去。
   */
  selection_actions?: Partial<Record<string, string[]>>;
}

/** 求职助手「放宽模式」：开启后助手可读取完整资料（含敏感信息），默认关。 */
export interface AssistantRelaxedModeSetting {
  enabled: boolean;
}

/**
 * 助手「可读取的数据范围」的 10 个稳定键（与后端 `data_scope.SCOPE_KEYS` 逐字一致）。
 *
 * 这是**数据出网边界**：关掉某个范围后界面照旧能看能改，只是助手读不到它。
 */
export type AssistantDataScopeKey =
  | "jobs"
  | "applications"
  | "outreach"
  | "resumes"
  | "external_resumes"
  | "profile_claims"
  | "materials"
  | "knowledge"
  | "interview"
  | "mail";

/** 一个预设（键名 + 成员）。集合由后端给，前端不复制一份以免两边漂移。 */
export interface AssistantDataScopePreset {
  key: string;
  scopes: AssistantDataScopeKey[];
}

/** `GET/PUT /settings/assistant-data-scope` 的整份响应（`preset` 是匹配到的预设）。 */
export interface AssistantDataScopeSetting {
  scopes: AssistantDataScopeKey[];
  preset: string;
  scope_keys: AssistantDataScopeKey[];
  presets: AssistantDataScopePreset[];
}

/**
 * 求职助手的两条运行上限：一次回复的工具轮次上限与整链时间预算（秒）。
 *
 * 默认 30 轮 / 1800 秒，与后端 `services/assistant_limits` 的常量一致。两项**一起 PUT**：
 * 只提交一项的话，另一项会被默认值填回（整对象落库语义）。
 */
export interface AssistantLimitSetting {
  max_tool_rounds: number;
  stream_budget_seconds: number;
}

/**
 * 上下文自动压缩的三个设置项（需求 #10）。
 *
 * `model` 是**摘要专用**的模型名，空串 = 跟随当前对话所用的模型（默认）；两个阈值都是
 * 「窗口占用百分比」，1–99，默认 60 / 75，语义是：
 * - 占用 ≥ `mask_percent` → 先遮蔽最早的几组工具结果原文（消息结构不变）；
 * - 占用 ≥ `summary_percent` → 再把更早的历史压成一段摘要。
 *
 * 因此 `summary_percent` **必须大于** `mask_percent`（否则达到摘要线时遮蔽还没做，两档
 * 互相覆盖）。后端对越界与"遮蔽 ≥ 摘要"直接 422；三项**一起 PUT**（整对象落库语义），
 * 只提交一项会把另两项打回默认。
 */
export interface AssistantCompactionSetting {
  model: string;
  mask_percent: number;
  summary_percent: number;
}

/**
 * 生成中再发一条时怎么处理（清单 #17，与后端 `AssistantMidTurnMode` 逐字一致）。
 *
 * - `queue`：排队等本轮结束再发（默认，Enter 一直是它）；
 * - `interrupt`：插到队首并打断本轮，立刻发这一句。
 */
export type AssistantMidTurnMode = "queue" | "interrupt";

/**
 * 助手输入区 / 长回答显示的两项设置（清单 #17 + #18，同一条记录，整对象 PUT）。
 *
 * 默认「排队」+「长回答收起」：前者与 Enter 的既有行为一致，后者是 #18 之前的现状。
 * 两项必须一起提交——只带一项会把另一项打回默认。
 */
export interface AssistantTurnSetting {
  mid_turn_mode: AssistantMidTurnMode;
  /** 长回答挂载时是否默认展开；只影响**之后**新出现的回答，不追溯已渲染的。 */
  expand_long_replies: boolean;
}

/**
 * 网申填表「历历球」（悬浮球）总开关（清单 #26，默认开）。
 *
 * 语义是**全浏览器统一记忆**：关一次，所有网站的 live 会话都不再自动出现。
 * 本次只提供设置读写；把开关接到 live 会话是 #26 的实现。
 */
export interface WebFormLiveOrbSetting {
  enabled: boolean;
}

/**
 * 投递台 / 网申填表打开的浏览器贴靠设置（清单 #22，默认开、720px）。
 *
 * `width` 480–1600：后端按此值算 Chrome 启动宽度，越界夹取由 `dock_args` 负责。
 * 本次只提供设置读写；窗口贴靠行为是 #22 的实现。
 */
export interface BrowserDockSetting {
  enabled: boolean;
  width: number;
}

export interface NavigationVisibility {
  hidden: string[];
}

/**
 * 「生成内容保存位置」设置。
 *
 * `path` 为空串 = 默认行为（仅浏览器下载）；非空时从本机前端导出会同时把产物落盘一份到该目录。
 */
export interface ExportSaveLocation {
  path: string;
}
