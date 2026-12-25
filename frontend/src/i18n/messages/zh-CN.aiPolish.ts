// SPDX-License-Identifier: Apache-2.0
/**
 * AI 润色浮层卡片：选中的文字、要求输入框、改写结果、继续在当前结果上改、超长与未配置模型的提示。
 *
 * ## 「还没有配置大模型」那段为什么是两条 key
 *
 * 原文是「润色需要调用大模型，<Link>去设置配置模型</Link>后再回来试。」——中间那个标签是
 * **导航链接**（不是 `<b>` 这类纯修饰），不能像普通内嵌标签那样整段去标签；而 i18n 没有
 * 富文本插值，拼「前半句 + 链接 + 后半句」在英文里语序必然错位。所以拆成
 * 「一句完整的结论」+「一个完整的动作名」，两条各自成句，任何语序都读得通：
 * 「润色需要调用大模型才能工作。去设置里配置模型」。
 *
 * ## 数字都走参数
 *
 * 字数上限来自 `MAX_SELECTION_CHARS`，不要写死在文案里。
 */
const aiPolish = {
  /** 卡片标题，同时是 `role="dialog"` 的无障碍名。 */
  "aiPolish.title": "AI 润色",
  "aiPolish.privacy": "只发送选中的这段文字，不发送整份简历",
  "aiPolish.dragHint": "按住标题可以拖动卡片",

  "aiPolish.label.source": "原文",
  "aiPolish.label.selection": "选中的文字",

  "aiPolish.label.result": "改写结果（可以直接改）",
  "aiPolish.aria.result": "改写结果",

  "aiPolish.label.requirement": "改写要求",
  "aiPolish.label.requirementOptional": "改写要求（可选）",
  "aiPolish.aria.requirement": "改写要求",
  "aiPolish.placeholder.requirement": "例如：再精简一点 / 突出量化结果",
  "aiPolish.requirement.help":
    "「在当前结果上改」= 当前结果框内容（含手改）+ 此要求（须填）；「从原文重新生成」= 上方原文 + 此要求（可留空按通用润色，可在版本记录找回）",

  "aiPolish.action.start": "开始改写",
  "aiPolish.action.continue": "在当前结果上改",
  "aiPolish.action.restart": "从原文重新生成",
  "aiPolish.action.replace": "替换选中",
  "aiPolish.tooltip.continue":
    "以当前结果框里的内容（含手动修改）为底稿，按上方要求再改一轮；要求必填",
  "aiPolish.tooltip.restart": "以最初选中的原文为底稿，按上方要求重新生成；要求可留空按通用润色",
  "aiPolish.restartConfirm.title":
    "当前结果有手动修改，重新生成后可切换版本找回。确定从原文重新生成？",
  "aiPolish.version.group": "改写结果版本",
  "aiPolish.version.edited": "第 {n} 版（已手改）",
  "aiPolish.version.generated": "第 {n} 版（AI 生成）",
  /** 页头任务条上的说明：这条任务在服务端跑，切页也不中断。 */
  "aiPolish.task.label": "润色选中的文字",

  "aiPolish.followUp.tooLong": "待改写内容超过 {limit} 字，请先手动精简",
  "aiPolish.tooLong.title": "选中的文字超过 {limit} 字",
  "aiPolish.tooLong.body": "一次只润色一段：请缩小选中范围后再试。",

  "aiPolish.modelMissing.title": "还没有配置大模型",
  "aiPolish.modelMissing.body": "润色需要调用大模型才能工作。",
  "aiPolish.modelMissing.action": "去设置里配置模型",

  "aiPolish.error.title": "润色没有完成",
  "aiPolish.error.failed": "润色失败，请稍后重试",
  "aiPolish.error.maxLength": "这个字段有字数上限，放不下这段改写。请缩短结果后再替换。",
  "aiPolish.error.targetGone": "原来的输入框已经不在了（页面可能已切换），请重新选中文字。",
  /** 停止请求本身失败（后端 404 / 网络）：如实说，别让按钮悄无声息。 */
  "aiPolish.error.cancelFailed": "停止失败，请稍后再试",
} as const;

export default aiPolish;
