// SPDX-License-Identifier: Apache-2.0
export default {
  "browserCommon.namespace": "通用",
  "browserCommon.nav.home": "首页",
  "browserCommon.nav.profile": "我的资料",
  "browserCommon.nav.jobs": "岗位广场",
  "browserCommon.nav.resumes": "简历中心",
  "browserCommon.nav.tracker": "求职进度",
  "browserCommon.nav.interview": "模拟面试",
  "browserCommon.nav.ai": "AI 协作",
  "browserCommon.nav.materials": "资料箱",
  "browserCommon.nav.search": "搜索",
  "browserCommon.nav.settings": "设置",
  "browserCommon.previewBadge": "浏览器预览版",
  "browserCommon.previewTitle": "ResumeForge 浏览器预览版",
  "browserCommon.shell.navigation": "主导航",
  "browserCommon.shell.openMenu": "打开导航",
  "browserCommon.shell.closeMenu": "关闭导航",
  "browserCommon.shell.mobileTitle": "导航",
  "browserCommon.shell.skipToContent": "跳到主要内容",
  "browserCommon.shell.backToTop": "回到顶部",
  "browserCommon.shell.language": "界面语言",
  "browserCommon.shell.version": "版本与更新",
  "browserCommon.shell.offline": "离线",
  "browserCommon.shell.online": "在线",
  "browserCommon.shell.offlineHint":
    "当前处于离线状态，AI 直连与在线服务不可用；本地数据仍可编辑。",
  "browserCommon.save.idle": "尚无更改",
  "browserCommon.save.saving": "正在保存…",
  "browserCommon.save.saved": "已保存到本浏览器",
  "browserCommon.save.error": "保存失败",
  "browserCommon.save.errorHelp":
    "本次修改未保存，已恢复到上一次保存的状态。请检查存储空间后重试，必要时先导出备份。",
  "browserCommon.save.retry": "重试保存",
  "browserCommon.error.generic": "操作未完成，请重试；若问题持续，请先导出备份并查看浏览器控制台。",
  "browserCommon.error.storageUnsupported":
    "当前浏览器不支持本地存储（IndexedDB），无法保存数据。请改用最新版 Chrome、Edge、Firefox 或 Safari。",
  "browserCommon.error.storageOpenFailed":
    "无法打开浏览器本地数据库。请关闭其他标签页后重试；若仍失败，请检查浏览器是否禁用了站点存储。",
  "browserCommon.error.storageReadFailed":
    "读取本地数据失败。请刷新页面重试；若问题持续，请检查浏览器存储权限。",
  "browserCommon.error.storageWriteFailed":
    "写入浏览器存储失败，本次修改未生效。请检查存储权限与剩余空间后重试。",

  "browserCommon.error.storageConcurrentWrite":
    "数据已在其他标签页或窗口更新。请重新加载后再保存，本次修改尚未写入。",
  "browserCommon.error.storageQuotaExceeded":
    "浏览器存储空间不足，本次保存未完成。请先导出备份，再清理不需要的附件或数据集后重试。",
  "browserCommon.error.storageMigrationFailed":
    "本地数据升级失败，原数据未改动。请刷新重试，或从恢复点恢复；恢复点仍保留在“数据与设置”。",
  "browserCommon.error.storageFutureVersion":
    "本地数据由更新版本的浏览器版创建，当前版本无法安全打开。请刷新更新应用后再试。",
  "browserCommon.error.datasetNotFound": "找不到该数据集，可能已被删除或切换。请刷新页面后重试。",
  "browserCommon.error.datasetLastOne": "至少需要保留一个数据集，最后一个数据集不能删除。",
  "browserCommon.error.datasetInvalidName": "数据集名称不能为空，且不能超过 64 个字符。",
  "browserCommon.error.fileTooLarge": "文件过大，浏览器无法处理。请压缩或拆分后重试。",
  "browserCommon.error.fileInvalid": "文件类型或内容不受支持。请选择有效的文件。",
  "browserCommon.error.backupInvalidArchive":
    "备份文件不是有效的 ResumeForge ZIP，或已损坏。当前工作区未改动。",
  "browserCommon.error.backupUnsafePath":
    "备份包包含不安全的路径、重复成员或非法文件名，已拒绝导入。当前工作区未改动。",
  "browserCommon.error.backupLimitExceeded":
    "备份包超过浏览器版的安全限制，已拒绝导入。当前工作区未改动。",
  "browserCommon.error.backupInvalidManifest":
    "备份包的清单字段不合法或缺失，已拒绝导入。当前工作区未改动。",
  "browserCommon.error.backupUnsupportedVersion":
    "备份包来自更新版本的 ResumeForge，当前版本无法导入。请升级到支持该格式的版本后重试。",
  "browserCommon.error.backupUnsupportedSchema":
    "备份包的数据库结构版本不受支持。请使用 ResumeForge 桌面版 2.6.6 打开后重新导出，或升级浏览器版后再试。",
  "browserCommon.error.backupMissingDatabase":
    "备份包缺少必要的数据集数据库，已拒绝导入。当前工作区未改动。",
  "browserCommon.error.backupIntegrity":
    "备份包中的数据库损坏或未通过完整性校验，已拒绝导入。当前工作区未改动。",
  "browserCommon.error.backupRowMismatch":
    "备份包的数据库行数与清单不一致，可能被修改或损坏，已拒绝导入。当前工作区未改动。",
  "browserCommon.error.backupAssetMismatch":
    "备份包的附件缺失或 SHA-256 校验不符，已拒绝导入。当前工作区未改动。",
  "browserCommon.error.backupSecretResidual":
    "导出前检测到凭据残留，已中止导出以保护数据。请移除相关凭据后重试。",
  "browserCommon.error.backupUnsupportedCollection":
    "该备份包嵌套结构暂不受支持或子包不合法，已拒绝导入。请用桌面版 2.6.6 重新导出后再试。",
  "browserCommon.error.backupImportFailed": "导入未完成，当前工作区未改动。请检查备份包后重试。",
  "browserCommon.error.aiOffline":
    "当前处于离线状态，无法连接模型服务。请恢复网络后重试，或改用离线可用的手动协作模式。",
  "browserCommon.error.aiConfigMissing":
    "还没有配置 AI 服务。请先填写服务地址、模型和协议，再运行或测试连接。",
  "browserCommon.error.aiConsentRequired":
    "发送资料前需要取得你的授权。请先查看本次将发送的资料范围并同意。",
  "browserCommon.error.aiCors":
    "无法连接模型服务：可能是 CORS 跨域限制或网络不可达。请确认该服务允许浏览器直接访问，或改用支持 CORS 的服务地址/本机代理；也可使用手动协作模式。",
  "browserCommon.error.aiNetwork": "无法连接模型服务，请检查网络、服务地址和代理设置后重试。",
  "browserCommon.error.aiHttp":
    "模型服务返回错误，请检查服务地址、模型名称与协议是否正确，稍后重试。",
  "browserCommon.error.aiAuth": "模型服务拒绝认证，请检查 API Key 是否有效、是否与当前服务商匹配。",
  "browserCommon.error.aiRateLimit": "模型服务请求过于频繁或额度不足，请稍后重试或检查服务商配额。",
  "browserCommon.error.aiTimeout":
    "模型服务响应超时。请稍后重试，或减少输入内容并使用手动协作模式。",
  "browserCommon.error.aiCancelled": "请求已取消。",
  "browserCommon.error.aiInvalidResponse":
    "模型返回的内容无法解析为预期 JSON 结构。原文已保留，可切换到手动模式编辑后重新解析。",
  "browserCommon.error.aiParseError":
    "解析结果失败，请检查字段结构；原文已保留，可直接编辑后重新解析。",
  "browserCommon.error.updateFailed": "检查更新失败，请确认网络可用后重试。",
  "browserCommon.unavailable.title": "这个桌面页面在浏览器版暂未提供",
  "browserCommon.unavailable.body":
    "浏览器预览版优先提供本地求职核心流程与 AI 双模式。此页依赖桌面端专属能力（如本机文件、浏览器自动化、邮件同步或助手编排），首发不提供。",
  "browserCommon.unavailable.alternatives": "可以使用浏览器版替代入口",
  "browserCommon.unavailable.openAi": "打开 AI 协作",
  "browserCommon.unavailable.backHome": "回到工作台",
  "browserCommon.unavailable.desktopNote":
    "需要完整功能时，可回到桌面版继续使用同一份数据（通过全量备份导入导出）。",
  "browserCommon.common.cancel": "取消",
  "browserCommon.common.close": "关闭",
  "browserCommon.common.retry": "重试",
  "browserCommon.common.refresh": "刷新",
  "browserCommon.common.loading": "正在加载…",
  "browserCommon.common.confirm": "确认",
  "browserCommon.common.delete": "删除",
  "browserCommon.common.edit": "编辑",
  "browserCommon.common.save": "保存",
  "browserCommon.common.back": "返回",
  "browserCommon.version.title": "版本与更新",
  "browserCommon.version.browserVersion": "浏览器构建版本",
  "browserCommon.version.commit": "main 提交",
  "browserCommon.version.builtAt": "构建时间",
  "browserCommon.version.desktopRelease": "最新桌面正式发行版",
  "browserCommon.version.noRelease": "未获取到发行版信息",
  "browserCommon.version.differences": "相对桌面版的主要改动",
  "browserCommon.version.noDifferences": "暂无已整理差异",
  "browserCommon.version.minFormat": "最低兼容数据格式",
  "browserCommon.version.minDesktop": "最低兼容桌面版",
  "browserCommon.version.desktopLink": "打开发布页",
  "browserCommon.version.desktopLinkLabel": "桌面版下载与 Release",
  "browserCommon.version.checkUpdate": "检查更新",
  "browserCommon.version.checking": "正在检查…",
  "browserCommon.version.updateReady": "发现新版本",
  "browserCommon.version.updateNow": "立即更新",
  "browserCommon.version.later": "稍后",
  "browserCommon.version.upToDate": "已是最新构建",
  "browserCommon.version.offline": "离线状态下无法检查更新或 AI 直连",
  "browserCommon.version.updateWarn":
    "更新会刷新页面并切换到新构建。请先保存正在编辑的内容；如有未保存修改，页面会阻止更新。",
  "browserCommon.version.unsavedBlocked": "检测到尚未保存的编辑或正在保存，请先保存后再更新。",
  "browserCommon.version.install": "安装应用",
  "browserCommon.version.previewNotice":
    "这是浏览器预览版，代码来自 main 最新构建；完整功能请使用桌面正式发行版。",
  "browserCommon.version.releaseLinkUnavailable":
    "版本信息尚未包含桌面发行版，请在联网后检查更新。",
  "browserCommon.unavailable.page.apply": "投递台",
  "browserCommon.unavailable.page.webform": "网申填表",
  "browserCommon.unavailable.page.mail": "求职邮件",
  "browserCommon.unavailable.page.analytics": "求职统计",
  "browserCommon.unavailable.page.research": "公司与岗位调研",
  "browserCommon.unavailable.page.assistant": "求职助手",
  "browserCommon.unavailable.page.knowledge": "知识库",
  "browserCommon.unavailable.page.skills": "技能库",
  "browserCommon.unavailable.page.claims": "事实台账",
  "browserCommon.unavailable.page.drill": "面试演练",
  "browserCommon.unavailable.page.externalResumes": "外部简历",
  "browserCommon.unavailable.alternativeJobs": "岗位列表与回收站",
  "browserCommon.unavailable.alternativeResumes": "简历中心",
  "browserCommon.unavailable.alternativeTracker": "投递与提醒",
  "browserCommon.unavailable.alternativeInterview": "面试准备与复盘",
  "browserCommon.unavailable.alternativeMaterials": "附件与素材",
  "browserCommon.unavailable.alternativeSettings": "数据与备份",
  "browserCommon.home.quick.ai": "AI 协作",
  "browserCommon.home.quick.aiDesc":
    "岗位解读、匹配分析、简历生成/润色与面试准备；支持直连与手动两种模式。",
  "browserCommon.home.quick.jobs": "岗位",
  "browserCommon.home.quick.jobsDesc": "录入、导入与筛选岗位，收藏与回收站恢复。",
  "browserCommon.home.quick.resumes": "简历",
  "browserCommon.home.quick.resumesDesc": "从资料库生成简历，选择模板、预览与导出。",
  "browserCommon.home.quick.profile": "资料库",
  "browserCommon.home.quick.profileDesc": "维护 13 个资料分区，供简历与 AI 使用。",
  "browserCommon.shell.searchPlaceholder": "搜索岗位、简历、资料…",
  "browserCommon.shell.searchAria": "全站搜索",
  "browserCommon.shell.localFoot": "数据仅保存在当前浏览器",
  "browserCommon.shell.datasetLabel": "当前数据集",
  "browserCommon.shell.homeLink": "ResumeForge 工作台首页",
  "browserCommon.save.reload": "重新加载已保存数据",
  "browserCommon.save.dismiss": "知道了",
  "browserCommon.shell.desktopOnly": "仅桌面版",
  "browserCommon.shell.downloadDesktop": "下载桌面版",
  "browserCommon.guide.title": "浏览器版使用说明",
  "browserCommon.guide.desktopHint":
    "桌面版保留完整投递台、网申填表、邮件、求职助手、知识库、事实台账与研究能力；可用本页下载入口或页头下载按钮获取。",
  "browserCommon.guide.close": "关闭",
  "browserCommon.unavailable.onlyDesktop": "仅桌面版",
  "browserCommon.unavailable.section.purpose": "桌面版中的用途",
  "browserCommon.unavailable.section.limitation": "浏览器版不支持的具体依赖",
  "browserCommon.unavailable.section.alternative": "浏览器中可用的替代路径",
  "browserCommon.unavailable.dataPreserved":
    "导入备份中与这些功能相关的数据会原样保留在本地数据库中；浏览器版不会删除或改写它们，导出备份或切回桌面版后仍可继续使用。",
  "browserCommon.unavailable.downloadTitle": "需要完整功能？",
  "browserCommon.unavailable.downloadBody":
    "下载桌面正式版继续使用投递台、网申填表、邮件、求职助手等全部功能；也可以先在浏览器版导出全量备份，再在桌面版中导入。",
  "browserCommon.unavailable.downloadNow": "下载桌面版",
  "browserCommon.unavailable.returnHome": "返回首页",
  "browserCommon.unavailable.purpose.apply":
    "在桌面版中排队投递岗位、自动填写并提交申请、保存投递记录与结果，是“岗位 → 简历 → 投递”的交付出口。",
  "browserCommon.unavailable.limitation.apply":
    "投递台依赖本机 FastAPI 后端、投递队列与浏览器自动化进程来打开招聘网站并提交表单；浏览器预览版不运行后端，也不能驱动本机浏览器。",
  "browserCommon.unavailable.alternative.apply":
    "在“求职进度”手动记录投递、阶段和提醒，在“岗位广场”管理岗位并运行 AI 解读/匹配；桌面版投递历史会随备份保留。",
  "browserCommon.unavailable.purpose.webform":
    "在桌面版中打开网申页面，用本地浏览器自动填充资料、预览字段并保存填写结果。",
  "browserCommon.unavailable.limitation.webform":
    "网申填表依赖桌面端的本地浏览器自动化、后端表单服务与页面脚本；浏览器预览版无法控制本机浏览器或访问本地服务。",
  "browserCommon.unavailable.alternative.webform":
    "在“我的资料”维护字段并复制到外部网申页面，在“简历中心”导出简历；投递结果可在“求职进度”手动记录。",
  "browserCommon.unavailable.purpose.mail":
    "在桌面版中同步邮箱、阅读求职邮件、发送简历附件，并把邮件与岗位、进度关联。",
  "browserCommon.unavailable.limitation.mail":
    "邮件中心依赖后端邮件同步、OAuth/授权码凭据与本地附件缓存；浏览器预览版没有后端和凭据存储，不会连接邮箱。",
  "browserCommon.unavailable.alternative.mail":
    "使用外部邮箱客户端收发求职邮件；在“简历中心”和“资料箱”下载所需材料，在“求职进度”记录邮件进展与提醒。",
  "browserCommon.unavailable.purpose.analytics":
    "在桌面版中汇总岗位、投递、面试与渠道数据，查看转化漏斗和趋势。",
  "browserCommon.unavailable.limitation.analytics":
    "求职统计依赖后端聚合接口与投递台/邮件等完整数据源；浏览器预览版没有对应后端，无法生成同样的统计口径。",
  "browserCommon.unavailable.alternative.analytics":
    "在“求职进度”查看本地投递数量、阶段分布与提醒，在首页查看岗位、简历和工作区概览。",
  "browserCommon.unavailable.purpose.research":
    "在桌面版中围绕公司和岗位生成带来源的调研简报，辅助投递决策与面试准备。",
  "browserCommon.unavailable.limitation.research":
    "公司调研依赖后端抓取/检索、模型调用与联网搜索服务；浏览器预览版不提供该研究管线，也不保存服务端缓存。",
  "browserCommon.unavailable.alternative.research":
    "在“AI 协作”用岗位分析/匹配工作流做本地分析，在“岗位广场”记录调研笔记，在“模拟面试”中准备公司相关问题。",
  "browserCommon.unavailable.purpose.assistant":
    "在桌面版中使用多步求职助手：编排任务、调用工具、记住上下文并在后台执行。",
  "browserCommon.unavailable.limitation.assistant":
    "求职助手依赖桌面端后台任务运行器、工具编排、记忆存储与模型上下文；浏览器预览版不运行这些后台编排能力。",
  "browserCommon.unavailable.alternative.assistant":
    "在“AI 协作”使用岗位分析、匹配、简历润色和面试准备等单步工作流；用“全局搜索”查找本地记录。",
  "browserCommon.unavailable.purpose.knowledge":
    "在桌面版中维护知识库条目，用于助手检索、语义召回与面试准备。",
  "browserCommon.unavailable.limitation.knowledge":
    "知识库依赖后端存储、全文/语义检索索引与本地向量模型；浏览器预览版没有对应存储与检索服务。",
  "browserCommon.unavailable.alternative.knowledge":
    "用“资料箱”保存附件，用“全局搜索”检索岗位、简历、资料与附件；知识库数据会随备份保留。",
  "browserCommon.unavailable.purpose.skills":
    "在桌面版工作台中管理可复用的技能/模板与执行配置，供求职助手调用。",
  "browserCommon.unavailable.limitation.skills":
    "工作台依赖桌面端技能执行器、文件系统访问与助手编排；浏览器预览版无法运行这些本地能力。",
  "browserCommon.unavailable.alternative.skills":
    "在“AI 协作”中使用内置工作流和手动提示词模板，在“资料箱”管理中可复用的附件材料。",
  "browserCommon.unavailable.purpose.claims":
    "在桌面版事实台账中逐条核对简历主张、保留证据并跟踪待确认项。",
  "browserCommon.unavailable.limitation.claims":
    "事实台账依赖后端核对与简历文档联动；浏览器预览版没有台账编辑与核对流程，只保留备份中的原数据。",
  "browserCommon.unavailable.alternative.claims":
    "在“我的资料”直接核对和修改事实字段，在“简历中心”生成、编辑与校对简历；台账数据会原样保留。",
  "browserCommon.unavailable.purpose.drill":
    "在桌面版中围绕事实台账与目标岗位进行面试演练、计时作答并查看复盘。",
  "browserCommon.unavailable.limitation.drill":
    "面试演练依赖桌面端演练引擎、台账数据和后端会话记录；浏览器预览版不提供该演练流程。",
  "browserCommon.unavailable.alternative.drill":
    "在“模拟面试”记录准备、面试与复盘，在“AI 协作”生成面试准备提纲；演练数据会随备份保留。",
  "browserCommon.unavailable.purpose.externalResumes":
    "在桌面版中上传外部简历文件、解析并集中管理，用于投递与版本对比。",
  "browserCommon.unavailable.limitation.externalResumes":
    "外部简历依赖桌面端解析服务、文件存储与后端索引；浏览器预览版不解析外部简历文件。",
  "browserCommon.unavailable.alternative.externalResumes":
    "在“资料箱”保存简历附件，在“简历中心”创建和编辑本地简历，或通过全量备份在桌面版继续处理。",
  "browserCommon.unavailable.pageDescription":
    "此页面依赖桌面端能力；下面说明它的用途、浏览器限制、可用的替代路径与桌面版下载。",
} as const;
