// SPDX-License-Identifier: Apache-2.0
/**
 * 投递台的共享界面文案：投递记录详情抽屉、记录批次组、记录筛选栏、「受控浏览器」字段、
 * 浏览器设置弹窗、自动采集面板、采集记录面板与当前站点提示条。
 *
 * 两处**不在本包范围**的文案（都在清单外的文件里，未改）：
 * - 记录状态标签、失败分类名、批次状态与浏览器类型的展示名仍取自 `types` 的映射表
 *   （协议值 → 展示名）；其中「Google Chrome」「Microsoft Edge」是纯 ASCII 品牌名，进语言包
 *   会被 `messageContract` 判成"源文是英文"，需要同时登记 equality 例外，属于另一批的事。
 * - 记录详情抽屉的字段名（岗位 / 简历 / 招呼语 / 结果 / 失败分类）与「（岗位已删除）」
 *   直接复用 `zh-CN.applyRecords.ts` 里同名的 key——同一面板、逐字相同，不另造一份。
 */
const applyUi = {
  "applyUi.recordDetail.title": "投递记录详情",
  "applyUi.recordDetail.time": "时间",
  // T30：「这一条用哪份简历」里外部简历的前缀（队列行 / 详情 / 记录列共用一处）。
  // 后面固定接「 · 文件名」，与提醒卡（R14）的写法一致，用户不会遇到两种说法。
  "applyUi.resume.externalTag": "外部",
  "applyUi.recordDetail.taskBatch": "任务 / 批次",
  "applyUi.recordDetail.defaultGreeting": "（默认招呼语）",
  "applyUi.recordDetail.failureDetail": "失败信息（含页面 URL / 标题）",
  "applyUi.recordDetail.batchAttempt": "批次 #{id} · 第 {attempt} 次尝试",

  // #39：失败详情抽屉的三段结构（发生了什么 / 在哪一步 / 你该怎么做）。
  "applyUi.recordDetail.section.what": "发生了什么",
  "applyUi.recordDetail.section.where": "在哪一步",
  "applyUi.recordDetail.section.advice": "你该怎么做",
  "applyUi.recordDetail.failureCode": "失败子码",
  "applyUi.recordDetail.step": "步骤",
  "applyUi.recordDetail.target": "环节",
  "applyUi.recordDetail.unidentified": "未识别",
  "applyUi.recordDetail.advice.site_changed":
    "把这条诊断反馈给维护者；急着投就先到浏览器里手动投这一家。",
  "applyUi.recordDetail.advice.render_timeout": "稍后重试；一直超时先确认网络能正常打开该站点。",
  "applyUi.recordDetail.advice.page_not_navigated":
    "确认浏览器能访问该站点后重试；仍不行就手动打开岗位页投递。",
  "applyUi.recordDetail.advice.selector_missing":
    "重试一次；还失败就反馈诊断（多半是页面结构又变了）。",
  "applyUi.recordDetail.advice.login_required": "到投递浏览器里扫码登录一次，再点「重投」。",
  "applyUi.recordDetail.advice.captcha_required":
    "到投递浏览器窗口里手动完成验证码，再点「继续」。",
  "applyUi.recordDetail.advice.greeting_missing":
    "到投递队列里给这个岗位填一句招呼语，或设置默认招呼语。",
  "applyUi.recordDetail.advice.network_timeout": "稍后重试；检查网络与代理。",
  "applyUi.recordDetail.advice.upload_failed": "检查简历文件能否打开、格式是否支持，再重投。",
  "applyUi.recordDetail.advice.site_unsupported": "这个岗位来源不支持自动投递，请到原站手动投递。",
  "applyUi.recordDetail.advice.profile_insufficient": "先在简历中心补一份可用简历，再重投。",
  "applyUi.recordDetail.advice.unconfirmed": "到投递浏览器里核对是否已经投出；确认前不要重复重投。",
  "applyUi.recordDetail.advice.unknown": "先重试一次；仍失败就把这条诊断反馈给维护者。",

  "applyUi.batch.selectMode": "批量选择",
  "applyUi.batch.deleteBatch": "删除本批（{count} 条）",
  "applyUi.batch.deleteConfirm": "删除这一批的记录？",
  "applyUi.batch.deleteConfirmBody":
    "这 {count} 条投递记录会移入回收站，之后可以在「回收站」里恢复。统计与每日上限也会一并扣减。",
  "applyUi.batch.heading": "批次 #{id}",
  "applyUi.batch.recordCount": "{count} 条记录",
  "applyUi.batch.succeeded": "成功 {count}",
  "applyUi.batch.failed": "失败 {count}",
  "applyUi.batch.skipped": "跳过 {count}",
  "applyUi.batch.retryFailed": "只重试这 {count} 条",
  "applyUi.batch.loadingItems": "正在加载明细…",
  "applyUi.batch.emptyItems": "该批次没有命中的记录",

  "applyUi.toolbar.searchPlaceholder": "搜索岗位 / 公司",
  "applyUi.toolbar.resultSuccess": "成功",
  "applyUi.toolbar.resultFailed": "失败",
  "applyUi.toolbar.resultSkipped": "已跳过",
  "applyUi.toolbar.goTracker": "去求职进度跟进",
  "applyUi.toolbar.groupHint": "按投递批次分组：一次投出的多个岗位归在一组，点击展开看明细",

  "applyUi.browserChoice.label": "受控浏览器",
  "applyUi.browserChoice.pathLabel": "自定义浏览器路径",
  "applyUi.browserChoice.pathExtra": "仅在「自定义路径」时生效；必须是真实存在的可执行文件。",
  "applyUi.browserChoice.pathPlaceholder": "例如：C:\\Program Files\\MyBrowser\\browser.exe",

  "applyUi.browserSettings.title": "浏览器设置",
  "applyUi.browserSettings.save": "保存浏览器设置",
  "applyUi.browserSettings.intro":
    "投递台和网申填表会分别打开独立浏览器窗口与登录态；这里选择的浏览器类型对两边都生效。",
  "applyUi.browserSettings.effectiveHint":
    "换过浏览器后，回页面点「关闭浏览器」再点「启动浏览器」才会生效",
  "applyUi.browserSettings.saved": "浏览器设置已保存",
  "applyUi.browserSettings.saveFailed": "保存失败",

  "applyUi.collect.saved": "采集条件已保存",
  "applyUi.collect.saveFailed": "保存采集条件失败",
  "applyUi.collect.needKeywords": "请至少填写一个关键词或城市",
  "applyUi.collect.startedWithSamples":
    "已开始采集，进度见「采集批次」；本次会保存站点原文，完成时提示位置",
  "applyUi.collect.started": "已开始采集，进度见「采集批次」",
  "applyUi.collect.startFailed": "开始采集失败",
  "applyUi.collect.flowTitle": "采集之后还有两步才轮到投递",
  "applyUi.collect.flowStepStage":
    "采集把岗位放进下面的「本次采集结果」，不会直接进岗位广场——采到的噪声由你筛掉。",
  "applyUi.collect.flowStepImport": "在结果里勾选要留下的岗位，点「导入选中的岗位」。",
  "applyUi.collect.flowStepQueue":
    "到「投递队列」把它们排进队列并显式开始投递， 结果在「投递记录」里看。",
  "applyUi.collect.historyLabel": "历史条件",
  "applyUi.collect.clearHistory": "清空历史",
  "applyUi.collect.clearHistoryConfirm":
    "清空历史条件？会删除全部已保存的采集条件快照，且不可恢复。",

  "applyUi.collectRecords.conditionKeywords": "关键词：{keywords}",
  "applyUi.collectRecords.conditionCity": "城市：{city}",
  "applyUi.collectRecords.conditionEmpty": "（未记录采集条件）",
  "applyUi.collectRecords.keywordSeparator": "、",
  "applyUi.collectRecords.conditionSeparator": "；",
  "applyUi.collectRecords.resultSaved": "已暂存 {count} 个",
  "applyUi.collectRecords.resultDuplicate": "重复 {count} 个",
  "applyUi.collectRecords.resultFiltered": "筛选掉 {count} 个",
  "applyUi.collectRecords.resultFailed": "失败 {count} 个",
  "applyUi.collectRecords.resultBackfilled": "已补齐 {count} 条",
  "applyUi.collectRecords.resultSkipped": "跳过 {count} 条",
  "applyUi.collectRecords.resultBackfillFailed": "失败 {count} 条",
  "applyUi.collectRecords.resultSeparator": "，",
  "applyUi.collectRecords.empty":
    "还没有采集记录。到「自动采集」页签设置条件并点「开始采集」，这里就会出现每一次的记录。",
  "applyUi.collectRecords.nextStep": "挑选导入之后：",
  "applyUi.collectRecords.viewJobs": "查看候选岗位",
  "applyUi.collectRecords.paginationTotal": "共 {count} 次采集",

  "applyUi.siteBar.currentLabel": "当前招聘网站：",
  "applyUi.siteBar.capabilityCollect": "采集",
  "applyUi.siteBar.capabilityApply": "投递",
  "applyUi.siteBar.onlyOne": "目前仅支持这一个招聘网站，后续会陆续增加。",
  "applyUi.siteBar.switchHint": "可在「投递设置」里切换要使用的招聘网站。",
  "applyUi.siteBar.degradedFallback":
    "最近采集异常，站点可能已改版——先重试一次；如果一直这样，请到项目仓库反馈。",
  "applyUi.siteBar.degradedTag": "站点可能已改版",
  "applyUi.siteBar.healthAria": "站点健康度告警：{reason}",

  // #14F 页头漏斗条：最近 7 天的执行量，点击下钻到投递记录 / 求职进度。
  "applyUi.funnel.applied": "已投递",
  "applyUi.funnel.succeeded": "成功",
  "applyUi.funnel.failed": "失败",
  "applyUi.funnel.interviewing": "面试中",
  "applyUi.funnel.hint": "近 {days} 天",

  // T07「我已提交」：成功记录详情抽屉里的记录动作、提醒日期与一次性引导。
  "applyUi.recordDetail.submitted.section": "记录投递结果",
  "applyUi.recordDetail.submitted.hint":
    "投递成功了就记录一下；会挂一条跟进提醒，不记录也不影响现有统计。",
  "applyUi.recordDetail.submitted.action": "把这笔记为已提交",
  "applyUi.recordDetail.submitted.done": "已记录为已提交",
  "applyUi.recordDetail.submitted.toast": "已记录这条投递为已提交",
  "applyUi.recordDetail.submitted.reminder": "跟进提醒：{date}",
  "applyUi.recordDetail.submitted.error": "这条投递没有记录上，请重试一次",
  "applyUi.recordDetail.submitted.hintTitle": "投递后可以这样跟进",
  "applyUi.recordDetail.submitted.hintBody":
    "超过 7 天没有记录到状态变化时，首页「任务」卡会提醒你跟进；可在设置 → 记忆与技能里关掉任务卡。",
  // ===== 登录状态面板（Q12）=====
  "applyUi.loginStatus.button": "登录状态",
  "applyUi.loginStatus.title": "登录状态",
  "applyUi.loginStatus.intro":
    "投递浏览器与网申浏览器是两处彼此独立的登录态，任何一处掉线都只影响它自己。",
  "applyUi.loginStatus.probeHint":
    "检测会真的拉起对应浏览器并访问一次站点，所以只在你点的时候才跑。",
  // 整改 #16：`probeHint` 与 `siteHint` 合成一句（两句都在说"检测怎么跑"）。
  // 上面两条键保留在语言包里（中英成对，删一条会与 en 侧失配），只是不再渲染。
  "applyUi.loginStatus.probeAndSiteHint":
    "检测会打开目标网页，等页面就绪后判断登录状态。网申站点逐项检测。",
  // 站点表格四列（整改 #16）。
  "applyUi.loginStatus.column.site": "站点",
  "applyUi.loginStatus.column.status": "状态",
  "applyUi.loginStatus.column.checked": "上次检测",
  "applyUi.loginStatus.column.action": "操作",
  "applyUi.loginStatus.status.ok": "正常",
  "applyUi.loginStatus.status.expired": "已失效",
  "applyUi.loginStatus.status.unknown": "无法判断",
  "applyUi.loginStatus.status.unchecked": "未检测",
  "applyUi.loginStatus.status.logged-out": "未登录",
  "applyUi.loginStatus.checkedAt": "上次检测：{time}",
  "applyUi.loginStatus.never": "还没检测过",
  "applyUi.loginStatus.action.check": "检测",
  "applyUi.loginStatus.action.relogin": "重新登录",
  "applyUi.loginStatus.action.more": "更多来源操作",
  "applyUi.loginStatus.action.checkAll": "全部检测",
  "applyUi.loginStatus.action.paste": "粘贴 Cookie",
  "applyUi.loginStatus.cookiePlaceholder": "粘贴门户 Cookie（留空并保存 = 清除）",
  "applyUi.loginStatus.cookieSave": "保存并复检",
  "applyUi.loginStatus.cookieSaved": "Cookie 已保存并复检",
  "applyUi.loginStatus.opened": "已打开登录页，登录后点检测",
  "applyUi.loginStatus.rateLimited": "刚检测过，{seconds} 秒后可以再检测",
  "applyUi.loginStatus.unknownHint":
    "「无法判断」= 页面上没有账号标记，或该站点没有「登录后才可见」的页面。想确认就点「重新登录」登一次再检测。",
  "applyUi.loginStatus.localOnlyHint": "登录状态只保存在本机；换电脑或重装后需要重新登录。",
  "applyUi.loginStatus.keepSessionNotice":
    "本机会话 Cookie 最长续期 {days} 天，实际登录时长由站点决定。换电脑或重装后需重新登录。",
  // ===== 账号备注（原条目 8 A1）=====
  "applyUi.loginStatus.accountLabel": "账号备注",
  "applyUi.loginStatus.accountLabel.empty": "未填写",
  "applyUi.loginStatus.accountLabel.edit": "编辑账号备注",
  // 紧凑外观（站点点表格里那条文字按钮）：没填就说「添加备注」，填了就显示备注本身。
  "applyUi.loginStatus.accountLabel.add": "添加备注",
  "applyUi.loginStatus.accountLabel.value": "备注：{note}",
  "applyUi.loginStatus.accountLabel.save": "保存",
  "applyUi.loginStatus.accountLabel.saved": "已保存账号备注",
  "applyUi.loginStatus.accountLabel.hint": "你自己填的备注，不会自动跟随账号变化",
  "applyUi.loginStatus.checkAllHint": "全部检测依次检查投递浏览器和列表中的网申站点。",
  "applyUi.loginStatus.progress": "正在检测 {done}/{total}",
  "applyUi.loginStatus.siteHint": "网申浏览器按站点逐项检测：一个站点掉线不影响其它站点。",
  "applyUi.loginStatus.siteTruncated": "还有 {count} 个站点未列出（按最近使用只显示前 12 个）。",
  "applyUi.loginStatus.site.check": "检测",
  "applyUi.loginStatus.site.relogin": "重新登录",
  "applyUi.loginStatus.site.more": "更多站点操作",
  "applyUi.loginStatus.noProbe.apply": "先选择一个投递站点，再回来检测。",
  "applyUi.loginStatus.noProbe.webform": "先在网申填表里打开一个网址，再回来检测。",
  "applyUi.loginStatus.noProbe.track": "先配置投递记录页，再回来检测。",
  // ===== Q10 登录保持（BOSS 保活 + 会话 Cookie 续期）=====
  "applyUi.loginStatus.keepalive.title": "登录保持",
  "applyUi.loginStatus.keepalive.cookie": "保持登录（会话 Cookie 续期）",
  "applyUi.loginStatus.keepalive.cookie.hint":
    "把本机登录里的临时 Cookie 续成长期有效；BOSS 这类服务端令牌不受此影响。",
  "applyUi.loginStatus.keepalive.daysOption": "{days} 天",
  "applyUi.loginStatus.keepalive.boss": "BOSS 保活",
  "applyUi.loginStatus.keepalive.autoLaunch": "到期自动拉起浏览器保活（后台）",
  "applyUi.loginStatus.keepalive.lastAt": "上次保活：{time}",
  "applyUi.loginStatus.keepalive.never": "还没执行过",
  "applyUi.loginStatus.keepalive.credential.live": "凭据剩余有效期：约 {days} 天（当前读取）",
  "applyUi.loginStatus.keepalive.credential.stale": "凭据剩余有效期：约 {days} 天（记录于 {time}）",
  "applyUi.loginStatus.keepalive.credential.unknown": "凭据剩余有效期：—",
  "applyUi.loginStatus.keepalive.due": "下次到期：{time}",
  "applyUi.loginStatus.keepalive.due.none": "下次到期：—",
  "applyUi.loginStatus.keepalive.browser.running": "浏览器：运行中",
  "applyUi.loginStatus.keepalive.browser.stopped": "浏览器：未运行",
  "applyUi.loginStatus.keepalive.result.none": "—",
  "applyUi.loginStatus.keepalive.result.ok": "成功",
  "applyUi.loginStatus.keepalive.result.login_required": "需要重新登录",
  "applyUi.loginStatus.keepalive.result.captcha": "遇到验证码（已退避 3 天）",
  "applyUi.loginStatus.keepalive.result.error": "失败",
  "applyUi.loginStatus.keepalive.result.unknown": "无法判断",
  "applyUi.loginStatus.keepalive.trigger.auto": "自动",
  "applyUi.loginStatus.keepalive.trigger.manual": "手动",
  "applyUi.loginStatus.keepalive.history": "保活记录",
  "applyUi.loginStatus.keepalive.history.empty": "还没有保活记录",
  "applyUi.loginStatus.keepalive.history.days": "剩 {days} 天",
  "applyUi.loginStatus.keepalive.history.daysUnknown": "剩余天数未知",
  "applyUi.loginStatus.keepalive.action.save": "立即保存登录",
  "applyUi.loginStatus.keepalive.action.run": "立即保活",
  "applyUi.loginStatus.keepalive.action.open": "打开 BOSS 登录",
  "applyUi.loginStatus.keepalive.action.refresh": "刷新状态",
  "applyUi.loginStatus.keepalive.saved": "已续期 {promoted} 条登录 Cookie",
  "applyUi.loginStatus.keepalive.savedNone": "没有需要续期的登录 Cookie",
  "applyUi.loginStatus.keepalive.runOk": "保活完成",
  "applyUi.loginStatus.keepalive.runOkDays": "保活完成，凭据约剩 {days} 天",
  "applyUi.loginStatus.keepalive.runLoginRequired": "登录已失效，请重新登录",
  "applyUi.loginStatus.keepalive.runCaptcha": "遇到验证码，已退避 3 天",
  "applyUi.loginStatus.keepalive.runError": "保活失败，请稍后重试",
  "applyUi.loginStatus.keepalive.runUnknown": "无法判断登录状态，可手动重试",
  "applyUi.loginStatus.keepalive.opened": "已打开浏览器，请登录 BOSS",
  "applyUi.loginStatus.keepalive.note":
    "保活只在应用运行时生效：到点后台拉起浏览器加载 BOSS 首页，不点任何东西、完成即关；不破解验证码。Cookie 只留在本机专用浏览器里，这里只读过期时间。",
} as const;

export default applyUi;
