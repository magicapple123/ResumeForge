// SPDX-License-Identifier: Apache-2.0
/**
 * 月历（CalendarView）与进度卡（TrackCard）：月份导航、日期格的读屏标签、当天明细，
 * 以及进度记录的状态、来源与各字段的展示名。
 *
 * 提醒类型 / 状态与记录来源的取值是**协议值**（英文 code，见 `types/reminder.ts` /
 * `types/tracker.ts`，与后端逐字对应）；本包只提供它们的显示名，组件里用
 * `Record<…, MessageKey>` 表按协议值取 key。进度状态名另复用 `trackerForm.status.*`
 * ——同一个协议值在两处必须是同一个名字，各写一份迟早会漂。`types/*.ts` 的中文表
 * 一个字都没动（提醒面板与提醒行仍在用提醒类型/状态表）。
 */
const trackerUi = {
  "trackerUi.calendar.prevMonth": "上个月",
  "trackerUi.calendar.nextMonth": "下个月",
  "trackerUi.calendar.thisMonth": "回到本月",
  "trackerUi.calendar.monthTitle": "YYYY 年 M 月",
  "trackerUi.calendar.dayTitle": "YYYY 年 M 月 D 日",
  "trackerUi.calendar.hint": "点日期格看当天的安排",
  "trackerUi.calendar.weekday.mon": "一",
  "trackerUi.calendar.weekday.tue": "二",
  "trackerUi.calendar.weekday.wed": "三",
  "trackerUi.calendar.weekday.thu": "四",
  "trackerUi.calendar.weekday.fri": "五",
  "trackerUi.calendar.weekday.sat": "六",
  "trackerUi.calendar.weekday.sun": "日",
  "trackerUi.calendar.dayAria": "{date}，{count} 条提醒，查看当天安排",
  "trackerUi.calendar.dayAriaEmpty": "{date}，查看当天安排",
  "trackerUi.calendar.monthEmpty": "本月暂无提醒",
  "trackerUi.calendar.detailTitle": "{date} · {count} 条提醒",
  "trackerUi.calendar.dayEmpty": "这一天没有安排",

  "trackerUi.reminderKind.interview": "面试",
  "trackerUi.reminderKind.assessmentDeadline": "测评/笔试截止",
  "trackerUi.reminderKind.hrReply": "催 HR 回复",
  "trackerUi.reminderKind.other": "其他",
  "trackerUi.reminderStatus.pending": "待办",
  "trackerUi.reminderStatus.done": "已完成",
  "trackerUi.reminderStatus.dismissed": "已忽略",

  "trackerUi.card.emptyCompany": "（未填公司）",
  "trackerUi.card.emptyTitle": "（未填岗位）",
  "trackerUi.card.openJob": "查看岗位详情",
  /** 状态胶囊下拉（整改 #15）：顶部那行「推进到下一格」，`{stage}` 是下一阶段显示名。 */
  "trackerUi.card.advanceTo": "推进到「{stage}」",
  "trackerUi.card.statusChanged": "已改为「{status}」",
  "trackerUi.card.statusChangeFailed": "状态没改成，请重试",
  "trackerUi.card.aria.statusMenu": "更改 {name} 的进度状态：{status}",
  "trackerUi.card.action.edit": "编辑",
  "trackerUi.card.action.delete": "删除",
  /** 右键菜单里的状态子菜单标题（#08）：与状态胶囊是同一组动作，只是换了个入口。 */
  "trackerUi.card.action.status": "更改状态",
  "trackerUi.card.aria.more": "更多操作 {name}",
  "trackerUi.card.aria.link": "打开 {name} 的关联链接（新窗口）",
  "trackerUi.card.fallbackName": "进度",
  "trackerUi.card.appliedAt": "{date} 投递",
  "trackerUi.card.statusDate": "{date} 更新",
  "trackerUi.card.resume": "简历：{title}",
  "trackerUi.card.resumeHistorical": "（历史关联）",
  /** 外部简历标记（T6）：与内部简历同一下拉，行上要说清这一版是在别处做的原件。 */
  "trackerUi.card.resumeExternal": "（外部）",
  "trackerUi.card.nextStep": "下一步",
  "trackerUi.card.emptyNextAction": "（未填写内容）",
  "trackerUi.card.overdue": "已过期",
  /** 逾期短标记（第 4 条）：`{days}` 是距截止日期过去的天数，当天不显示。 */
  "trackerUi.card.overdueDays": "逾期 {days} 天",
  "trackerUi.card.evidence": "依据：{evidence}",
  /** CR-19：最近一次「已联系」跟进（`{date}` 是月-日）。 */
  "trackerUi.card.followup": "已联系 · {date}",

  /** 快速编辑卡（#13）：行内改「阶段说明 / 下一步 / 截止日期」。 */
  "trackerUi.quick.action": "快速编辑",
  "trackerUi.quick.addStageNote": "+ 阶段说明",
  "trackerUi.quick.addNextAction": "+ 添加下一步（可带截止日期）",
  "trackerUi.quick.field.stageNote": "阶段说明",
  "trackerUi.quick.field.nextAction": "下一步",
  "trackerUi.quick.field.date": "截止日期",
  "trackerUi.quick.placeholder.stageNote": "一句话说明现在到哪一步",
  "trackerUi.quick.placeholder.nextAction": "例如：确认二面时间",
  "trackerUi.quick.placeholder.date": "选择日期",
  "trackerUi.quick.dialogLabel": "快速编辑 {name} 的阶段说明与下一步",
  /** 入口的读屏名：必须**含可见文字**（`{text}` 就是行上展示的那一句），否则 axe 判名不一致。 */
  "trackerUi.quick.aria.editStage": "编辑阶段说明：{text}",
  "trackerUi.quick.aria.addStage": "添加阶段说明：{name}",
  "trackerUi.quick.aria.editNext": "编辑下一步：{text}",
  "trackerUi.quick.aria.addNext": "添加下一步：{name}",
  "trackerUi.quick.aria.editDate": "编辑截止日期：{text}",
  "trackerUi.quick.save": "保存",
  "trackerUi.quick.cancel": "取消",
  "trackerUi.quick.saved": "待办信息已更新",
  "trackerUi.quick.undone": "已撤销这次快速编辑",
  "trackerUi.quick.saveFailed": "没保存上，请重试",
  "trackerUi.quick.undoFailed": "撤销没成功，记录仍是修改后的内容",

  "trackerUi.source.apply": "投递台自动记录",
  "trackerUi.source.manual": "手动添加",
  "trackerUi.source.recognized": "识别导入",
} as const;

export default trackerUi;
