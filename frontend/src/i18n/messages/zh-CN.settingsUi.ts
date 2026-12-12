// SPDX-License-Identifier: Apache-2.0
/**
 * 设置页另外八张卡片的界面文案：投投悬浮球、求职助手放宽模式、生成内容保存位置、
 * 帮助与诊断、隐私与数据主权、提醒与提示音、助手技能与网申填表放宽模式。
 *
 * 「软件更新」卡不在这里——它已有一整套 `update.*` key，剩余文案追加在
 * `zh-CN.update.ts`（同一个命名空间不拆两处）。
 *
 * 开关上的「开 / 关」四张卡共用，放最前面，避免各写一份同义文案。
 */
const settingsUi = {
  // ── 开关上共用的两档文案 ─────────────────────────────────────
  /** Switch 的选中态；四张卡的开关共用。 */
  "settingsUi.switch.on": "开",
  /** Switch 的未选中态。 */
  "settingsUi.switch.off": "关",
  /** 即改即存开关下面那行通用说明（投投悬浮球与提醒弹窗共用）。 */
  "settingsUi.switch.defaultOnHint": "默认开启，可随时在这里关闭。",

  // ── 投投悬浮球卡 ─────────────────────────────────────────
  "settingsUi.orb.title": "投投悬浮球",
  /** 卡片说明：入口是什么、贴边收起后会不会挡内容。 */
  "settingsUi.orb.intro":
    "在应用各页面保留一个轻量的求职助手入口。点击它可以直接进入助手，静置后会自动贴边收起，不会遮挡主要内容。",
  /** 入口开关的无障碍名。 */
  "settingsUi.orb.enableAria": "开启投投悬浮球",
  "settingsUi.orb.enableToast": "已开启投投悬浮球",
  "settingsUi.orb.disableToast": "已关闭投投悬浮球",
  /** 提示标语开关的无障碍名。 */
  "settingsUi.orb.tipsAria": "开启投投提示标语",
  "settingsUi.orb.tipsOnToast": "投投会继续弹出提示标语",
  "settingsUi.orb.tipsOffToast": "投投不再弹出提示标语",
  /** 关掉标语后仍保留哪些行为：只说被影响的，不吓唬用户。 */
  "settingsUi.orb.tipsHint":
    "关闭后悬浮球不再弹出提示语，也不会在「我的资料」页提示你去改资料，其余功能不受影响。",
  /** 划词浮条开关（Q9）的无障碍名。 */
  "settingsUi.orb.selectionAria": "开启投投划词浮条",
  "settingsUi.orb.selectionOnToast": "选中文字后会浮出投投划词浮条",
  "settingsUi.orb.selectionOffToast": "选中文字后不再浮出划词浮条",
  /** 关掉划词浮条后仍保留哪些行为：入口、提示标语与动作面板的长按都不受影响。 */
  "settingsUi.orb.selectionHint":
    "关闭后选中网页文字不再浮出动作条（改写、复制、存资料等），点悬浮球打开助手与长按动作面板不受影响。",
  "settingsUi.orb.loadFailed": "加载投投悬浮球设置失败",
  "settingsUi.orb.saveFailed": "保存投投悬浮球设置失败",

  // ── 划词辅助卡（#13） ──────────────────────────────────────
  // 划词浮条开关的四条文案沿用上面 `orb.selection*`：它是同一件事，只是搬到了这张卡上。
  "settingsUi.selection.title": "划词辅助",
  "settingsUi.selection.intro":
    "选中网页文字后浮出的动作条：在这里决定显示哪些动作，以及「问助手」把内容带到哪里。",
  "settingsUi.selection.toggleLabel": "显示划词操作条",
  "settingsUi.selection.offHint": "操作条已关闭；仍可点右下角悬浮球打开助手",
  "settingsUi.selection.askTitle": "问助手",
  "settingsUi.selection.askHint":
    "把选中的文字带进完整的助手会话（有上下文、能调工具），与一次性的「解释这段」不同。",
  "settingsUi.selection.targetLabel": "打开位置",
  "settingsUi.selection.targetAria": "问助手的打开位置",
  "settingsUi.selection.targetFloating": "悬浮球",
  "settingsUi.selection.targetPage": "助手页",
  "settingsUi.selection.autoSendLabel": "打开后直接发送",
  "settingsUi.selection.autoSendHint": "默认关闭：只把内容填进输入框，发送前你还能改。",
  "settingsUi.selection.suffixLabel": "附加在后",
  "settingsUi.selection.suffixHint": "这句会拼在选中文字后面一起发给助手，可以改成你自己的说法。",
  "settingsUi.selection.actionsTitle": "显示的动作",
  "settingsUi.selection.actionsHint":
    "每个区域至少要保留一个动作；「加提醒」「翻译」默认关闭，勾上后浮条立刻多一项。",
  "settingsUi.selection.actionsEmpty": "每个区域至少要保留一个动作",
  "settingsUi.selection.savedToast": "已保存划词辅助设置",
  "settingsUi.selection.actionsSavedToast": "已保存浮条动作",
  "settingsUi.selection.loadFailed": "加载划词辅助设置失败",
  "settingsUi.selection.saveFailed": "保存划词辅助设置失败",

  // ── 求职助手「放宽模式」卡 ───────────────────────────────────
  "settingsUi.assistantRelaxed.title": "求职助手 · 放宽模式",
  /** 默认态说明：现在助手看到的是脱敏资料。 */
  "settingsUi.assistantRelaxed.intro":
    "默认关闭：助手读到的是脱敏资料（不含姓名、电话等身份字段），也没有网申填写值与历史对话工具。",
  "settingsUi.assistantRelaxed.toggleAria": "求职助手放宽模式",
  "settingsUi.assistantRelaxed.enableToast":
    "已开启放宽模式：求职助手现在可以读取完整资料（含敏感信息）",
  "settingsUi.assistantRelaxed.disableToast": "已关闭：助手回到默认的脱敏视图，敏感工具不再下发",
  "settingsUi.assistantRelaxed.saveFailed": "保存助手放宽模式设置失败",
  /** 开启态说明：解锁范围 + 数据会发给谁。 */
  "settingsUi.assistantRelaxed.stateOn":
    "已开启：助手可以读取完整资料——姓名、电话、邮箱等身份字段，网申填表的真实填写值，以及你的历史对话；这些内容会随提问发送给你配置的大模型服务商。请仅在本人设备上开启。",
  /** 关闭态说明（开启前的提前告知）。 */
  "settingsUi.assistantRelaxed.stateOff":
    "开启前请知悉：开启后助手可读取完整资料（含姓名、电话等敏感信息）、网申填表的真实填写值与历史对话，这些内容会随提问发送给你配置的大模型服务商。",
  /** 任何模式都不解锁的边界：凭据、照片二进制、删除类工具。 */
  "settingsUi.assistantRelaxed.neverSent":
    "任何模式下都不会发送：API 密钥等凭据与全局配置、简历照片的图片内容；助手也永远没有删除类工具。",

  // ── 任务卡总开关（T04；键名 agent_task_events 不变）────────────
  "settingsUi.agentTaskEvents.title": "任务卡",
  "settingsUi.agentTaskEvents.intro":
    "开启后，提醒到期会生成一张「准备：<提醒标题>」任务卡，显示在首页。关闭后不再生成、首页也不再显示；已生成的记录会保留，重新打开即可恢复。",
  "settingsUi.agentTaskEvents.toggleAria": "任务卡",
  "settingsUi.agentTaskEvents.enableToast": "已开启：首页会显示任务卡",
  "settingsUi.agentTaskEvents.disableToast": "已关闭：首页不再显示任务卡",
  "settingsUi.agentTaskEvents.saveFailed": "保存任务卡设置失败",
  /** 开启态说明：到期的提醒生成卡、显示在首页，但不执行写操作。 */
  "settingsUi.agentTaskEvents.stateOn":
    "已开启：到期的提醒会生成一张待你确认的任务卡，显示在首页；它不会自动执行任何写操作。",
  /** 关闭态说明（T04 语义变化：关闭不仅不生成，首页也不再显示）。 */
  "settingsUi.agentTaskEvents.stateOff":
    "已关闭：首页不再显示任务卡，提醒到期也不再生成新卡；已生成的记录会保留，重新打开即可恢复。",
  "settingsUi.agentTaskEvents.loadFailed": "读取任务卡设置失败，请重试。",
  /** 还有未完成任务时关闭的确认弹窗（D8）。 */
  "settingsUi.agentTaskEvents.confirmTitle": "关闭任务卡",
  "settingsUi.agentTaskEvents.confirmBody":
    "还有 {count} 个任务未完成，关闭后首页将不再显示它们。已生成的记录不会删除。",
  "settingsUi.agentTaskEvents.confirmOk": "仍要关闭",
  /** CR-20：卡片右上角的「查看历史」（提醒卡终态后首页不再展示）。 */
  "settingsUi.agentTaskEvents.history": "查看历史",
  "settingsUi.agentTaskEvents.historyTitle": "提醒历史",
  "settingsUi.agentTaskEvents.historyEmpty": "还没有提醒历史",
  "settingsUi.agentTaskEvents.historyFailed": "历史加载失败，请重试",

  // ── 生成内容保存位置卡 ───────────────────────────────────────
  "settingsUi.exportSave.title": "生成内容保存位置",
  "settingsUi.exportSave.intro":
    "默认保存到浏览器默认下载目录；从本机前端选择文件夹后，导出会同时保存一份到那里。",
  "settingsUi.exportSave.browse": "选择文件夹",
  "settingsUi.exportSave.reset": "恢复默认",
  /** 当前路径那一行；`{path}` 是已选目录或下面的默认值文案。 */
  "settingsUi.exportSave.current": "当前：{path}",
  /** 没有选过目录时的取值。 */
  "settingsUi.exportSave.defaultPath": "默认（浏览器下载目录）",
  /** 落盘冲突与失败时的保证：加后缀不覆盖、失败也不影响下载。 */
  "settingsUi.exportSave.footnote":
    "同名文件已存在时会自动加时间戳后缀，不会覆盖；落盘失败不影响正常下载。",
  "settingsUi.exportSave.loadFailed": "加载导出保存位置失败",
  "settingsUi.exportSave.resetDone": "已恢复默认：仅浏览器下载",
  "settingsUi.exportSave.saveFailed": "保存导出保存位置失败",
  "settingsUi.exportSave.cancelled": "已取消选择",
  /** 选好目录后的告知；`{path}` 是刚保存的绝对路径。 */
  "settingsUi.exportSave.picked": "已保存：从本机前端导出时会同时存到 {path}",
  "settingsUi.exportSave.pickerFailed": "无法打开文件夹选择器，请重试",

  // ── 帮助与诊断卡 ─────────────────────────────────────────
  "settingsUi.help.title": "帮助与诊断",
  /** 说明段的前半句：诊断包里有什么。 */
  "settingsUi.help.introLead":
    "遇到问题可以先导出一份诊断包：里面只有脱敏的运行事件、系统信息和近期日志，",
  /** 说明段里被加粗的那半句：包内没有什么（隐私承诺的核心）。 */
  "settingsUi.help.introNoResume": "不含简历数据与密钥",
  /** 说明段的后半句：发出来能省掉来回。 */
  "settingsUi.help.introTail": "。把它连同问题描述一起发出来，能省掉大半来回。",
  "settingsUi.help.export": "导出诊断包",
  "settingsUi.help.exported": "诊断包已导出，里面没有简历数据与密钥",
  "settingsUi.help.exportFailed": "导出诊断包失败",
  /** 次要按钮：界面卡在怪状态时的救急入口（不是全局刷新，只在设置里）。 */
  "settingsUi.help.reload": "重新加载界面",
  /** 按钮下方的说明：必须写清后果，否则用户会以为数据也会被重置。 */
  "settingsUi.help.reloadHint": "只重新加载界面，不会改动任何数据；有未保存的内容请先保存。",
  /** 有未保存草稿时按钮禁用，悬停说明原因。 */
  "settingsUi.help.reloadBlocked": "有未保存的内容，请先保存或放弃修改，再重新加载界面。",
  /** 预览摘要；`{files}` 是括号里的文件清单（没有文件时为空串）。 */
  "settingsUi.help.previewSummary": "包内约 {count} 条脱敏事件{files}，{note}",
  /** 文件清单两侧的括号（中文全角；英文用半角并补前导空格）。 */
  "settingsUi.help.previewFiles": "（{files}）",
  /** 清单里多个文件之间的分隔符。 */
  "settingsUi.help.previewSeparator": "、",
  /**
   * 预览摘要末尾那句「包里有什么、没有什么」。
   *
   * 文案与后端 `_DIAGNOSTICS_PREVIEW_NOTE` 逐字一致：接口仍附带 `note` 字段供非界面
   * 消费者使用，但界面按语言包取文——否则英文界面里这句会是中文。
   */
  "settingsUi.help.previewNote":
    "诊断包只含脱敏事件、系统信息与近期日志（桌面壳启动时含桌面壳日志；令牌已抹除）；代理只记来源与端口；不包含简历全文、表单值、Cookie 与提示词。",
  /** 反馈渠道那一行的三段：链接前、群号前、群号后。 */
  "settingsUi.help.feedbackLead": "反馈渠道：",
  "settingsUi.help.feedbackJoin": "，或加用户群",
  "settingsUi.help.feedbackTail": "（进群后可直接反馈）。",

  // ── 隐私与数据主权卡 ─────────────────────────────────────────
  "settingsUi.privacy.title": "隐私与数据主权",
  /** 第一条承诺的前半句（加粗的「本机」在下一步）。 */
  "settingsUi.privacy.localLead": "你的简历、岗位、资料与提醒都保存在",
  /** 第一条承诺里被加粗的两个字：数据在本机。 */
  "settingsUi.privacy.localStrong": "本机",
  "settingsUi.privacy.localTail":
    "的数据目录里（SQLite 数据库），应用没有账号体系、没有埋点上报，也不会把简历数据上传到任何服务器。",
  /** AI 边界：只在主动调用时外包，密钥留在本机。 */
  "settingsUi.privacy.ai":
    "AI 功能只在你主动调用时，把完成任务所需的内容发送给你自己配置的模型服务商；服务商密钥保存在本机（Windows 上经系统级 DPAPI 加密）。诊断包（见 更新与帮助 → 帮助与诊断）只含脱敏运行事件与日志尾部，不含简历数据与密钥。",
  /** 第三条承诺的两个小标题（各自后面紧跟一段正文）。 */
  "settingsUi.privacy.exportStrong": "带走数据：",
  "settingsUi.privacy.exportBody":
    "「数据集」卡片「导出」下拉里的「导出全部数据集」可整份导出为 .zip ——数据库、被引用的附件、自定义字体与全局模型配置都在包内；数据目录里若有既没进包、也不属于可重建产物的顶层项，导出后会明确提示「另有 N 项未纳入备份」。",
  "settingsUi.privacy.deleteStrong": "彻底删除：",
  "settingsUi.privacy.deleteBody":
    "删除对应数据集即可；想删得干干净净，退出应用后直接删除数据目录（backend/data）即可，卸载不留残余。",

  // ── 提醒与提示音卡 ─────────────────────────────────────────
  "settingsUi.reminderPopup.title": "提醒与提示音",
  "settingsUi.reminderPopup.intro":
    "打开应用时，若还有未完成的日历提醒，是否弹出「近期提醒」列表。",
  "settingsUi.reminderPopup.toggleAria": "打开应用时弹出提醒",
  "settingsUi.reminderPopup.enableToast": "已开启：打开应用时弹出近期提醒",
  "settingsUi.reminderPopup.disableToast": "已关闭：打开应用时不再弹出提醒",
  "settingsUi.reminderPopup.loadFailed": "加载提醒弹窗设置失败",
  "settingsUi.reminderPopup.saveFailed": "保存提醒弹窗设置失败",
  /** 提示音开关的说明：哪些任务会响、弹窗不受影响。 */
  "settingsUi.reminderPopup.soundIntro":
    "生成类任务（简历生成、岗位解读、匹配度分析等）与投递 / 采集批次**完成时**，是否播放一声提示音。 弹窗提醒不受这个开关影响。",
  "settingsUi.reminderPopup.soundAria": "任务完成时播放提示音",
  "settingsUi.reminderPopup.soundHint": "默认开启。浏览器若拦截自动播放，会静默跳过。",

  // ── 桌面版托盘图标（WF-20，仅桌面壳显示） ──────────────────────
  "settingsUi.desktopTray.title": "桌面托盘图标",
  "settingsUi.desktopTray.intro":
    "托盘图标默认跟随应用内主题。如果任务栏是浅色、应用内又是暗色，图标会不够清楚——打开这个开关让它只跟系统深浅色。",
  "settingsUi.desktopTray.toggleAria": "托盘图标跟随系统主题",
  "settingsUi.desktopTray.enableToast": "已开启：托盘图标跟随系统主题",
  "settingsUi.desktopTray.disableToast": "已关闭：托盘图标跟随应用内主题",
  "settingsUi.desktopTray.loadFailed": "加载托盘图标设置失败",
  "settingsUi.desktopTray.saveFailed": "保存托盘图标设置失败",
  "settingsUi.desktopTray.defaultHint": "默认关闭（跟随应用内主题）。仅桌面版可见。",

  // ── 开机自启（WF-08，仅桌面壳显示） ──────────────────────────
  "settingsUi.launchAtLogin.title": "开机时自动启动",
  "settingsUi.launchAtLogin.intro":
    "登录 Windows 后自动启动 ResumeForge。这里读的就是安装器写的那条启动项，两边不会各存一份。",
  "settingsUi.launchAtLogin.toggleAria": "登录 Windows 时自动启动 ResumeForge",
  "settingsUi.launchAtLogin.enableToast": "已开启：登录 Windows 后会自动启动",
  "settingsUi.launchAtLogin.disableToast": "已关闭：登录 Windows 后不再自动启动",
  "settingsUi.launchAtLogin.loadFailed": "读取开机自启状态失败",
  "settingsUi.launchAtLogin.saveFailed": "修改开机自启失败",
  "settingsUi.launchAtLogin.unsupported":
    "当前安装包无法代为管理开机自启，请到「任务管理器 → 启动」里调整。",
  "settingsUi.launchAtLogin.hint": "值取自 Windows 本身，与安装器写入的是同一条。",

  // ── 浏览器窗口贴靠（#22） ────────────────────────────────────
  "settingsUi.browserDock.title": "浏览器窗口贴靠",
  "settingsUi.browserDock.intro":
    "打开投递台 / 网申填表用的专用浏览器时，把它贴在简历通窗口右侧，两边并排使用。",
  /** 开关的文案也就是无障碍名：两者说的是同一件事。 */
  "settingsUi.browserDock.enableAria": "打开的浏览器贴靠简历通窗口",
  "settingsUi.browserDock.widthLabel": "贴靠宽度（480–1600 px）",
  /** 越界时不夹取、不保存，退回原值并说明范围。 */
  "settingsUi.browserDock.widthRange": "宽度需在 {min}–{max} px 之间，已保留原来的值。",
  "settingsUi.browserDock.align": "立即对齐",
  /** 顶掉"贴靠会自己跟着主窗口走"的误解：后端不做自动跟随。 */
  "settingsUi.browserDock.hint": "移动主窗口后点「立即对齐」；贴靠不会自动跟随主窗口。",
  "settingsUi.browserDock.aligned": "已对齐浏览器窗口",
  /** 后端 409 的 detail 原样接在这句后面（关闭贴靠 / 浏览器未运行 / 系统不允许移动窗口）。 */
  "settingsUi.browserDock.alignFailed": "对齐失败：{reason}",
  "settingsUi.browserDock.saved": "已保存贴靠设置",
  "settingsUi.browserDock.saveFailed": "保存贴靠设置失败",
  "settingsUi.browserDock.loadFailed": "加载贴靠设置失败",

  // ── 助手技能卡（只读摘要） ────────────────────────────────────
  "settingsUi.skills.title": "助手技能",
  /** 说明段的第一段：技能 = 提示词；第二段在 introPrompt 与 introMiddle 之间。 */
  "settingsUi.skills.introLead": "技能是一份",
  "settingsUi.skills.introPrompt": "提示词",
  "settingsUi.skills.introMiddle": "，也可以再带上一包",
  "settingsUi.skills.introKnowledge": "知识文件",
  /** 说明段的收尾：知识文件按需读取，最后引到工作台。 */
  "settingsUi.skills.introTail":
    "（.md / .txt）。**技能在对话里启用、不在技能库里全局开启**：在求职助手输入区的技能菜单勾选，只对当前对话生效；知识文件由助手在需要时自己去读，不会一次性塞进对话。想新建或改得更细，请",
  "settingsUi.skills.manageLink": "去工作台管理",
  /** 链接后面的句号（单独一条，免得把标点画进链接下划线）。 */
  "settingsUi.skills.manageTail": "。",
  "settingsUi.skills.empty": "还没有技能",
  /** 技能行摘要的片段：知识文件份数 / 只有提示词 / 没写适用场景 / 字数 / 更新时间。 */
  "settingsUi.skills.files": "{count} 份知识文件",
  "settingsUi.skills.promptOnly": "仅提示词",
  "settingsUi.skills.noDescription": "未填写适用场景",
  "settingsUi.skills.promptChars": "提示词 {count} 字",
  "settingsUi.skills.updatedAt": "更新于 {date}",

  // ── 网申填表「放宽模式」卡 ────────────────────────────────────
  "settingsUi.webFormRelaxed.title": "网申填表 · 放宽模式",
  /** 默认态：「只填不点」的边界。 */
  "settingsUi.webFormRelaxed.intro":
    "默认关闭：网申填表「只填不点」，下拉、勾选、日期都需要你在页面上自己点。",
  "settingsUi.webFormRelaxed.toggleAria": "网申填表放宽模式",
  "settingsUi.webFormRelaxed.enableToast": "已开启放宽模式",
  "settingsUi.webFormRelaxed.disableToast": "已关闭：回到「只填不点」的默认边界",
  "settingsUi.webFormRelaxed.saveFailed": "保存放宽模式设置失败",
  /** 开启后程序会代做什么、仍然不做什么、风险在哪。 */
  "settingsUi.webFormRelaxed.warning":
    "开启后程序会尝试代点下拉/弹层选项并代勾你逐条确认过的声明项，存在选错可能，填完请核对；" +
    "四类始终不代填：日期选择器、文件上传、密码/验证码/银行卡、无弹层的只读点选框——这些都需要你自己操作。",
  // ── 出网与代理（T02 / T05）──────────────────────────────────
  "settingsUi.network.title": "出网与代理",
  "settingsUi.network.intro": "模型、搜索与更新检查共用这条出网路径。",
  "settingsUi.network.instantHint": "改动保存后即时生效",
  "settingsUi.network.modeLabel": "出网方式",
  "settingsUi.network.mode.system": "跟随系统",
  "settingsUi.network.mode.systemHint": "用系统代理与证书",
  "settingsUi.network.mode.direct": "直连",
  "settingsUi.network.mode.directHint": "绕过任何代理",
  "settingsUi.network.mode.custom": "自定义代理",
  "settingsUi.network.mode.customHint": "手动填地址",
  "settingsUi.network.clean": "没有改动",
  "settingsUi.network.dirty": "有未保存的更改",
  "settingsUi.network.probeBlocked": "先保存再测试",
  "settingsUi.network.directWarning":
    "直连会绕过系统代理：需要代理才能上网的环境（公司网络、只能走代理的宽带）会因此全部连不上，包括模型、搜索与更新检查。",
  "settingsUi.network.urlPlaceholder": "例如 http://127.0.0.1:7890",
  "settingsUi.network.url": "代理地址",
  "settingsUi.network.username": "代理用户名",
  "settingsUi.network.usernamePlaceholder": "用户名（可选）",
  "settingsUi.network.password": "代理口令",
  "settingsUi.network.passwordPlaceholder": "口令（可选）",
  "settingsUi.network.passwordKeep": "留空表示不改",
  /** CR-12：口令留空的语义与三把搜索 Key 相反（这里=保留），必须就地写明。 */
  "settingsUi.network.passwordRule": "留空表示保留已保存的口令；要移除口令请点「清除口令」。",
  "settingsUi.network.socksHint":
    "只支持 http:// 或 https:// 代理。代理软件通常同时提供一个 http 端口，用它即可。",
  "settingsUi.network.trust": "信任系统证书库",
  "settingsUi.network.trustHint":
    "默认关闭。杀毒软件或公司网关对 HTTPS 做扫描时，会用它们自己的证书替换，这时才需要打开；打开后本机信任的证书都会被接受。",
  "settingsUi.network.probe": "测试连接",
  "settingsUi.network.probeCurrent": "按当前设置",
  "settingsUi.network.probeDirect": "直连",
  "settingsUi.network.probeOk": "连接成功",
  "settingsUi.network.detected": "检测到系统代理 {proxy}（来源：{source}）",
  "settingsUi.network.useDirect": "改为直连",
  "settingsUi.network.saved": "已保存，下一次请求即生效",
  "settingsUi.network.save": "保存",
  "settingsUi.network.checklist.title": "连不上时按这四类排查（每类一句话）：",
  "settingsUi.network.checklist.proxy":
    "代理：确认代理软件在运行、端口没写错；不确定就先改成「直连」再测一次。",
  "settingsUi.network.checklist.tls":
    "证书：浏览器能打开但这里打不开，多半是杀毒软件或公司网关在扫描 HTTPS——加白名单，或打开「信任系统证书库」。",
  "settingsUi.network.checklist.refused":
    "连接被拒：Base URL 少了或多了 /v1，或端口不对；照服务商文档改到以 /v1 结尾。",
  "settingsUi.network.checklist.timeout":
    "超时：先测一次直连；直连也超时就是线路或服务端问题，换网络或稍后重试。",

  // ── 外部连接：凭据行“卡片行”（#8）────────────────────────────
  /** 「用于」这一行的标签：谁在用这把 Key（数据来自 key_map 的 used_by）。 */
  "settingsUi.connections.usedBy": "用于",
  /** 已配置的行在组标题右侧显示「N / M 已配」，M 是组内条数。 */
  "settingsUi.connections.groupCount": "{configured} / {total} 已配",
  /** 未配置行的值位：给下一步动作，不再写「未填写」（那是同一件事说两遍）。 */
  "settingsUi.connections.value.emptyHint": "点「设置」填入后立即生效",
  /** 会话 Key 的写语义与其它来源相反（留空=沿用），值位单独一句。 */
  "settingsUi.connections.value.sessionHint": "留空即沿用已保存的那把",

  // ── 外部连接：密钥依赖矩阵（#9）──────────────────────────────
  "settingsUi.connections.matrix.title": "密钥依赖矩阵",
  /** 矩阵说明：先立"实心=真的依赖"这条读法，再说清聚焦只压暗、不点亮空位。 */
  "settingsUi.connections.matrix.hint":
    "行是功能，列是密钥。实心＝这个功能真的用这把 Key，空心环＝覆盖（仅本次会话的 Key 优先）。点一行或一列只会压暗无关的格子，不会点亮空位。",
  /** 左上角表头：说明行与列各是什么。 */
  "settingsUi.connections.matrix.corner": "功能 ＼ 密钥",
  /** 功能域分组标题（后端给的是 group id，这里给中文；认不出时回落到 id）。 */
  "settingsUi.connections.matrix.group.content": "内容生成",
  "settingsUi.connections.matrix.group.web": "联网与抓取",
  "settingsUi.connections.matrix.group.input": "输入与检索",
  "settingsUi.connections.matrix.group.system": "系统",
  /** 汇总行每一档：`已保存 5`；数字由 payload 数出来，不手写。 */
  "settingsUi.connections.matrix.count": "{label} {count}",
  /** 汇总档位按钮的无障碍名（同一个按钮点第二次会取消筛选）。 */
  "settingsUi.connections.matrix.filterAria": "只看{label}的密钥，共 {count} 把",
  "settingsUi.connections.matrix.clearFilter": "取消筛选",
  /** R18：两条操作说明（用户原来把"计数"当图例、"变淡"当未配置）。 */
  "settingsUi.connections.matrix.hintFilter":
    "点上方任一个计数，只看该状态的列；再点一次（或按 Esc）取消筛选。",
  "settingsUi.connections.matrix.hintFocus":
    "点列头的密钥名只是聚焦：其余列变淡表示「与你无关」，不是「没配置」——状态看列头的小标签。",
  /** 格子的读屏文本：实心。 */
  "settingsUi.connections.matrix.cell.direct": "{feature} 依赖 {key}",
  /** 格子的读屏文本：空心环（覆盖式）。 */
  "settingsUi.connections.matrix.cell.override": "{feature} 用 {key} 覆盖已保存的那把",
  "settingsUi.connections.matrix.legend.direct": "实心＝直接依赖",
  "settingsUi.connections.matrix.legend.override": "空心环＝覆盖",
  "settingsUi.connections.matrix.legend.focus": "聚焦只压暗无关格子，不会点亮空位",
  /** 闸门带：代理口令不属于某个功能，所以不占列。 */
  "settingsUi.connections.matrix.gate.title": "代理认证口令（闸门）",
  "settingsUi.connections.matrix.gate.hint": "所有出网请求都要过它，所以它不是某一列。",
  /** 闸门带上的「去配置」：可见文案与详情卡相同，无障碍名带上对象以示区分。 */
  "settingsUi.connections.matrix.gate.actionAria": "去配置：{name}",
  /** 只经过闸门、不依赖任何密钥的功能：合成一句，不画一排空格子。 */
  "settingsUi.connections.matrix.gate.only": "只经过代理、不依赖任何密钥的功能：{list}",
  "settingsUi.connections.matrix.detail.title": "详情",
  "settingsUi.connections.matrix.detail.placeholder": "点一列（一把密钥）或一行（一个功能）看详情",
  "settingsUi.connections.matrix.detail.feature": "「{name}」依赖 {count} 把密钥：{list}",
  "settingsUi.connections.matrix.detail.featureNone": "「{name}」不依赖任何密钥，只经过代理",
  "settingsUi.connections.matrix.detail.configureAt": "在哪配",
  "settingsUi.connections.matrix.detail.usedBy": "谁在用",
  "settingsUi.connections.matrix.detail.emptyMeaning": "留空会怎样",
  "settingsUi.connections.matrix.detail.anchor": "落点",
  "settingsUi.connections.matrix.detail.goConfigure": "去配置",
  "settingsUi.connections.matrix.detail.copyAnchor": "复制落点",
  "settingsUi.connections.matrix.detail.copied": "落点已复制",
  "settingsUi.connections.matrix.detail.copyFailed": "复制失败，请手动选中落点",
  /** 锚点不存在时的兜底提示（滚到分组顶部，不静默停在不相干位置）。 */
  "settingsUi.connections.anchor.missing":
    "没找到「{name}」的配置位置（可能被条件隐藏），已定位到所属分组顶部",

  /**
   * T23：保存 / 测试失败时点名「哪一把 Key、哪个字段」。
   * `namedFailure` 用在拿不到结构化字段的失败；`fieldFailure` 用在 422 的 `loc` 能解析时。
   */
  "settingsErrors.namedFailure": "「{name}」操作失败：{reason}",
  "settingsErrors.fieldFailure": "「{name}」操作失败 · 字段：{fields} · 原因：{reason}",
  "settingsErrors.fieldSeparator": "、",
  "settingsErrors.field.apiKey": "API 密钥",
  "settingsErrors.field.deepseekApiKey": "DeepSeek API 密钥",
  "settingsErrors.field.tavilyApiKey": "Tavily API 密钥",
  "settingsErrors.field.jinaApiKey": "Jina API 密钥",
  "settingsErrors.field.customApiKey": "自定义搜索 API 密钥",
  "settingsErrors.field.baseUrl": "接口地址（Base URL）",
  "settingsErrors.field.model": "模型",
  "settingsErrors.field.apiStyle": "接口协议",
  "settingsErrors.field.protocol": "接口协议",
  "settingsErrors.field.name": "名称",
  "settingsErrors.field.sources": "搜索来源",
  "settingsErrors.field.depth": "抓取深度",
  "settingsErrors.field.maxResults": "返回条数上限",
  "settingsErrors.field.searxngUrl": "SearXNG 实例地址",
  "settingsErrors.field.customTemplate": "协议模板",
  "settingsErrors.field.customName": "自定义来源名称",
  "settingsErrors.field.customBaseUrl": "自定义接口地址",
  "settingsErrors.field.customSearchPath": "自定义搜索端点",
  "settingsErrors.field.customFetchPath": "自定义抓取端点",
  "settingsErrors.field.customResultsField": "结果字段路径",
  "settingsErrors.field.proxyUrl": "代理地址",
  "settingsErrors.field.proxyPassword": "代理口令",
  "settingsErrors.field.proxyUsername": "代理用户名",
} as const;

export default settingsUi;
