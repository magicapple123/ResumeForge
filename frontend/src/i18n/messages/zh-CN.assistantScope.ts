// SPDX-License-Identifier: Apache-2.0
/**
 * 设置 → 助手行为 →「数据范围」卡（#4）：10 个范围 + 3 个预设。
 *
 * 文案口径（与后端 `data_scope.py` 一致）：
 * - 这是**数据出网边界**（哪些数据能进模型上下文），**不是界面过滤**——关掉不会隐藏
 *   任何页面或按钮，所以 intro 与 boundary 两行必须一起出现；
 * - 每个开关都写清"关掉后失去什么能力"，而不是只写"关闭"：用户按下之前要知道代价；
 * - 联网搜索、任务卡、总览不在范围开关里（它们不含本地数据 / 必须能回答"已关闭"），
 *   所以 loss 文案不能写成"关掉后完全不能找岗位"这类假话。
 */
const assistantScope = {
  "assistantScope.settings.title": "求职助手 · 数据范围",
  "assistantScope.settings.intro":
    "助手能读哪些数据由你定。这是数据出网边界：关掉某个范围后，它的数据不再进入模型上下文——相关工具不下发，你在界面上选中的对象也不会注入。",
  "assistantScope.settings.boundary":
    "这不是界面过滤：关闭不会隐藏任何页面、按钮或数据，你自己照旧能看能改；只是助手读不到。",
  "assistantScope.settings.presets": "预设",
  "assistantScope.settings.scopes": "逐项范围",
  "assistantScope.settings.state": "已开启 {on}/{total} 个范围",
  "assistantScope.settings.dirty": "有未保存的修改",
  "assistantScope.settings.save": "保存",
  "assistantScope.settings.revert": "撤销修改",
  "assistantScope.settings.saved": "数据范围已保存，下一轮对话生效",
  "assistantScope.settings.saveFailed": "保存失败：{message}",
  "assistantScope.settings.loadFailed":
    "读取数据范围失败，已按「全部开启」显示——保存前请核对，避免把没关的范围当成关掉了。",
  "assistantScope.settings.emptyWarn":
    "10 个范围全部关闭：助手读不到任何项目数据（仍可联网搜索公开资料、查看总览里「已关闭」的说明）。",
  "assistantScope.settings.aria": "助手可读取的数据范围",
  "assistantScope.settings.off": "已关闭",
  "assistantScope.settings.on": "已开启",
  "assistantScope.preset.all": "全部",
  "assistantScope.preset.all.hint":
    "升级前那 9 个范围全开（默认）；求职邮件需要在逐项范围里单独开启",
  "assistantScope.preset.job_loop": "求职闭环",
  "assistantScope.preset.job_loop.hint": "岗位、投递进度、内推提醒、简历、外部简历、个人资料与台账",
  "assistantScope.preset.minimal": "最小",
  "assistantScope.preset.minimal.hint": "只让助手看岗位与简历原文",
  "assistantScope.preset.custom": "自定义",
  "assistantScope.scope.jobs.label": "岗位",
  "assistantScope.scope.jobs.loss":
    "关掉后：助手不能查岗位与备选岗位、不能导入链接里的岗位、不能做岗位适配度分析（仍可联网搜索公开资料）。",
  "assistantScope.scope.applications.label": "投递与求职进度",
  "assistantScope.scope.applications.loss":
    "关掉后：助手看不到投递队列、投递记录、求职进度与统计看板，也不能开始自动投递或诊断投递失败。",
  "assistantScope.scope.outreach.label": "内推与提醒",
  "assistantScope.scope.outreach.loss":
    "关掉后：助手看不到内推记录、日历提醒与已生成的分享包，也不能新建或完成提醒。",
  "assistantScope.scope.resumes.label": "内部简历",
  "assistantScope.scope.resumes.loss":
    "关掉后：助手不能读简历正文与版本、不能改版式或字段、不能跑质检与 ATS 适配度检查。",
  "assistantScope.scope.external_resumes.label": "外部简历",
  "assistantScope.scope.external_resumes.loss":
    "关掉后：助手不能读你上传的 PDF/图片简历正文，也不能对它做质量检测。",
  "assistantScope.scope.profile_claims.label": "个人资料与事实台账",
  "assistantScope.scope.profile_claims.loss":
    "关掉后：助手读不到个人资料与事实台账，也不能读写求职偏好；对话里不再自动注入你的资料。",
  "assistantScope.scope.materials.label": "资料箱",
  "assistantScope.scope.materials.loss":
    "关掉后：助手看不到资料箱条目与文件副本库（证书、作品、面经笔记等），也不能新增资料。",
  "assistantScope.scope.knowledge.label": "知识库与技能",
  "assistantScope.scope.knowledge.loss":
    "关掉后：助手不能检索或写入知识库笔记，也读不到技能与技能知识文件（含产品文档检索）。",
  "assistantScope.scope.interview.label": "面试记录",
  "assistantScope.scope.interview.loss":
    "关掉后：助手看不到模拟面试报告、深挖记录、真实面经、题库与复盘，也不能新建面经。",
  "assistantScope.scope.mail.label": "求职邮件",
  "assistantScope.scope.mail.loss":
    "关掉后：助手不能搜索或读取已绑定邮箱里的求职邮件，也不能汇总待回复邮件或提取面试与测评时间。读取过程不会改变邮件已读状态。",
};

export default assistantScope;
