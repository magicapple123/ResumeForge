// SPDX-License-Identifier: Apache-2.0
/**
 * 求职进度页：头部说明、统计读数、漏斗、筛选、空态与分页。
 *
 * 漏斗与筛选下拉里的状态名不在这里：那七个名字是**协议值 → 显示名**的映射
 * （`applied` / `screening` …，见 `types/tracker.ts`），与进度表单共用同一份词表，
 * 因此 `TrackerPage.tsx` 的 `TRACK_STATUS_LABEL_KEYS` 直接指向 `trackerForm.status.*`
 * ——同一个协议值在两处必须是同一个名字，各写一份迟早会漂。
 *
 * `types/tracker.ts` 的 `TRACK_STATUS_LABELS` 一个字都没动（`AnalyticsPage` 与列表卡片
 * 仍在用）。
 */
const trackerPage = {
  "trackerPage.title": "求职进度",
  "trackerPage.subtitle":
    "一家公司一个岗位一条记录。投递台会自动记录已投递的岗位，也可手动添加或更新进度。",
  "trackerPage.action.reminders": "提醒",
  "trackerPage.action.export": "导出",
  "trackerPage.action.create": "添加进度",
  "trackerPage.action.clearJobFilter": "清除岗位筛选",
  "trackerPage.action.viewDetail": "查看详情",
  "trackerPage.action.viewJob": "查看关联岗位",
  "trackerPage.action.quickEdit": "快速编辑",
  "trackerPage.export.csv": "导出 CSV（可直接用 Excel 打开）",
  "trackerPage.export.json": "导出 JSON",
  "trackerPage.error.deleteFailed": "删除失败",
  "trackerPage.error.exportFailed": "导出失败",
  "trackerPage.stats.error": "统计加载失败：{error}",
  "trackerPage.stat.total": "总数",
  "trackerPage.stat.active": "进行中",
  "trackerPage.stat.month": "本月投递",
  "trackerPage.stat.closed": "已结束",
  /** 12.2 构成条：一条 100% 堆叠条替代原来的 5 条相对长度条。 */
  "trackerPage.composition.headline": "流程中 {count} 条 · 已结束 {closed} 条",
  "trackerPage.composition.stepAria": "{label} {count} 条，占 {percent}%",
  "trackerPage.filter.statusAria": "求职进度状态筛选",
  "trackerPage.filter.allStatuses": "全部状态",
  "trackerPage.filter.searchPlaceholder": "搜索公司、岗位、备注或下一步",
  "trackerPage.filter.hideCollectedJobs": "隐藏投递台采集的岗位",
  /** R13 排序下拉：字段 + 方向；「阶段优先」是固定次序，没有方向可翻。 */
  "trackerPage.sort.stage": "阶段优先",
  "trackerPage.sort.fixed": "固定",
  "trackerPage.sort.updated": "最近更新",
  "trackerPage.sort.nextActionDate": "下一步时间",
  "trackerPage.sort.appliedAt": "投递时间",
  "trackerPage.sort.company": "公司名",
  "trackerPage.sort.asc": "升序",
  "trackerPage.sort.desc": "降序",
  "trackerPage.sort.earliestFirst": "最早在前",
  "trackerPage.sort.latestFirst": "最新在前",
  "trackerPage.sort.latestDueFirst": "最晚在前",
  "trackerPage.sort.aToZ": "A→Z",
  "trackerPage.sort.zToA": "Z→A",
  "trackerPage.sort.ariaField": "排序方式：{field}，{direction}",
  "trackerPage.sort.ariaFixed": "排序方式：{field}（固定次序）",
  "trackerPage.linkedJob.prefix": "只看该岗位的投递：{label}",
  "trackerPage.linkedJob.unknownName": "岗位 #{id}",
  "trackerPage.linkedJob.deleted": "该岗位可能已删除",
  /** #18 `?track=N` 深链：记录已被删（404）时**不清空视图**，只提示一句并去掉参数。 */
  "trackerPage.trackFocus.missing": "这条投递进度已经不在了（可能已被删除）",
  "trackerPage.empty.filtered": "没有符合条件的记录",
  "trackerPage.empty.initial":
    "还没有进度记录。投递台投出的岗位会自动出现在这里，也可以点「添加进度」手动补一条。",
  "trackerPage.pagination.total": "共 {count} 条",
  "trackerPage.modal.reminderTitle": "日历提醒",
  /** 深链 `?reminder=N` 指向的提醒已经不在列表里（已删 / 不在当前筛选）。 */
  "trackerPage.reminder.notFound": "这条提醒已经不在了，可能已删除",

  /** 进度详情抽屉（015-05）。 */
  "trackerPage.detail.title": "进度详情",
  "trackerPage.detail.edit": "编辑",
  "trackerPage.detail.nextAction": "下一步",
  "trackerPage.detail.datesTitle": "关键日期",
  "trackerPage.detail.dateApplied": "投递日期",
  "trackerPage.detail.dateStatus": "状态更新",
  "trackerPage.detail.dateNextAction": "下一步截止",
  "trackerPage.detail.dateAppliedShort": "投递简历",
  "trackerPage.detail.statusUpdated": "更新为{status}",
  "trackerPage.detail.nextFallback": "跟进",
  "trackerPage.detail.dateEmpty": "暂无日期",
  "trackerPage.detail.resume": "使用的简历",
  "trackerPage.detail.followup": "最近跟进",
  "trackerPage.detail.link": "关联链接",
  "trackerPage.detail.note": "备注",
  "trackerPage.detail.evidence": "依据",
  "trackerPage.detail.linkedOutside": "当前未显示在日程中",
  "trackerPage.detail.loading": "正在加载进度详情…",
  "trackerPage.detail.error": "详情加载失败，请重试",
  "trackerPage.detail.resumeExternal": "（外部）",
  "trackerPage.detail.resumeHistorical": "（历史关联）",

  /** 今日待办抽屉（015-05）。 */
  "trackerPage.today.title": "今日待办",
  "trackerPage.today.empty": "今天没有待跟进的进度",
  "trackerPage.today.count": "共 {count} 条",
  "trackerPage.today.viewAll": "查看全部",

  /** 并行日程时间轴（015-04）：标题、计数、图例、跨度与表头。 */
  "trackerPage.agenda.title": "并行日程",
  "trackerPage.agenda.totals": "{count} 个岗位",
  "trackerPage.agenda.legend.applied": "投递",
  "trackerPage.agenda.legend.status": "状态更新",
  "trackerPage.agenda.legend.next": "下一步",
  "trackerPage.agenda.span2": "2 周",
  "trackerPage.agenda.span4": "4 周",
  "trackerPage.agenda.span6": "6 周",
  "trackerPage.agenda.spanAria": "日程跨度",
  "trackerPage.agenda.moveEarlier": "查看更早的日期",
  "trackerPage.agenda.moveLater": "查看更晚的日期",
  "trackerPage.agenda.today": "今天",
  "trackerPage.agenda.head.company": "公司 / 岗位",
  "trackerPage.agenda.head.stage": "当前阶段",
  "trackerPage.agenda.head.next": "下一步",
  "trackerPage.agenda.foot": "双圈表示投递和状态更新在同一天，箭头表示还有日期在当前范围以外。",

  /** 日程行（015-04）：日期短文案、入口读屏名。 */
  "trackerPage.row.today": "今天",
  "trackerPage.row.tomorrow": "明天",
  "trackerPage.row.yesterday": "昨天",
  "trackerPage.row.addAction": "＋ 下一步",
  "trackerPage.row.detailAria": "查看 {name} 进度详情",
  "trackerPage.row.plotAria": "{company} 日程 {dates}",

  /** 求职线路图（015-03）：区域、计数、代表岗位、今日待办入口。 */
  "trackerPage.route.regionAria": "求职线路图",
  "trackerPage.route.overallLabel": "主线岗位",
  "trackerPage.route.overallLabelScoped": "匹配的主线岗位",
  "trackerPage.route.emptySample": "暂无岗位",
  "trackerPage.route.caption": "站点显示当前岗位数 · 点击筛选下方日程",
  "trackerPage.route.stationAria": "{stage} {count} 个岗位",
  "trackerPage.route.todayAria": "今日待办 {count} 条",
  "trackerPage.route.todayMore": "查看全部 {count} 条今日待办",
  "trackerPage.route.tooltipNext": "{date} {action}",
  "trackerPage.route.collapse": "折叠线路图",
  "trackerPage.route.expand": "展开线路图",
} as const;

export default trackerPage;
