// SPDX-License-Identifier: Apache-2.0
/**
 * 助手「输入区与长回答」设置卡（清单 #17 + #18）。
 *
 * 文案要讲清两件事：①「生成中再发一条」默认是**排队**，打断是可选项（会停掉当前回答）；
 * ②「长回答默认展开」只对**之后**的新回答生效，并如实写出代价（列表变长、滚动更久）——
 * 那正是当初默认收起的原因，不能只藏在代码注释里。
 */
const assistantTurn = {
  "assistantTurn.settings.title": "求职助手 · 输入区与长回答",
  "assistantTurn.settings.intro":
    "这两项只管「这一轮怎么发、这条回答怎么显示」，不改模型配置，也不改运行上限。改完立即生效。",
  "assistantTurn.settings.midTurn.label": "生成中再发一条",
  "assistantTurn.settings.midTurn.hint":
    "回复还没结束时按回车或点发送键，默认排到队尾，等这一轮说完再发（最多 3 条）。",
  "assistantTurn.settings.midTurn.queue": "排队等待（默认）",
  "assistantTurn.settings.midTurn.interrupt": "打断并发送（插到队首，立刻停掉当前回答再发这一句）",
  "assistantTurn.settings.expand.label": "长回答默认展开",
  "assistantTurn.settings.expand.hint":
    "只对之后的新回答生效：已经显示出来的长回答保持当前状态，不会突然铺开或折起。",
  "assistantTurn.settings.expand.cost":
    "打开后长回答会整段铺开，消息列表会明显变长、滚动到底要更久——这正是默认收起的原因。",
  "assistantTurn.settings.saved": "已保存",
  "assistantTurn.settings.saveFailed": "保存失败，请稍后重试",
} as const;

export default assistantTurn;
