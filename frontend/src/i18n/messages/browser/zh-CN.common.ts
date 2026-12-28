// SPDX-License-Identifier: Apache-2.0
export default {
  "browserCommon.namespace": "通用",
  "browserCommon.nav.home": "工作台",
  "browserCommon.nav.profile": "资料库",
  "browserCommon.nav.jobs": "岗位",
  "browserCommon.nav.resumes": "简历",
  "browserCommon.nav.tracker": "投递与提醒",
  "browserCommon.nav.interview": "面试准备",
  "browserCommon.nav.ai": "AI 协作",
  "browserCommon.nav.materials": "附件与素材",
  "browserCommon.nav.search": "搜索",
  "browserCommon.nav.settings": "数据与设置",
  "browserCommon.previewBadge": "浏览器预览版",
  "browserCommon.previewTitle": "ResumeForge 浏览器预览版",
  "browserCommon.shell.navigation": "主导航",
  "browserCommon.shell.openMenu": "打开导航",
  "browserCommon.shell.closeMenu": "关闭导航",
  "browserCommon.shell.mobileTitle": "导航",
  "browserCommon.shell.skipToContent": "跳到主要内容",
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
} as const;
