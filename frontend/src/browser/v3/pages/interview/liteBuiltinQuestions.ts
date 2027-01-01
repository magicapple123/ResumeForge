// SPDX-License-Identifier: Apache-2.0
/**
 * RE-03: built-in interview question banks, one dedicated list per interview type.
 * Every type carries at least 12 distinct questions so a 12-round built-in practice
 * never runs out of questions or repeats one to pad the count.
 */
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";

export const BUILTIN_QUESTION_BANKS: Record<string, string[]> = {
  comprehensive: [
    V3.lite_iv_builtin_1,
    V3.lite_iv_builtin_2,
    V3.lite_iv_builtin_3,
    V3.lite_iv_builtin_4,
    V3.lite_iv_builtin_5,
    V3.lite_iv_builtin_6,
    V3.lite_iv_builtin_7,
    V3.lite_iv_builtin_8,
    "请结合你的经历，说明你最适合这个岗位的三个理由。", // i18n-ok: built-in interview question
    "你如何看待这个行业未来三年的变化？对你意味着什么？", // i18n-ok: built-in interview question
    "如果入职后发现岗位内容与预期有偏差，你会怎么处理？", // i18n-ok: built-in interview question
    "你目前还在看哪些机会？选择工作时你最看重什么？", // i18n-ok: built-in interview question
  ],
  technical: [
    "请介绍你最熟悉的一项技术栈，并说明它在什么场景下并不适用。", // i18n-ok: built-in interview question
    "请解释一次线上故障的排查思路：你会如何定位问题、缩小范围并验证假设？", // i18n-ok: built-in interview question
    "在系统设计中，你如何权衡性能、可维护性与开发成本？请举例说明。", // i18n-ok: built-in interview question
    "请说明数据库索引的工作原理，以及哪些写法会让索引失效。", // i18n-ok: built-in interview question
    "高并发场景下如何保证接口的幂等性与数据一致性？", // i18n-ok: built-in interview question
    "你如何进行代码评审？请说出你最常指出的三类问题。", // i18n-ok: built-in interview question
    "请解释缓存穿透、缓存击穿与缓存雪崩的区别及应对方案。", // i18n-ok: built-in interview question
    "请描述一次你做的性能优化：瓶颈在哪里、如何度量、结果如何？", // i18n-ok: built-in interview question
    "单元测试、集成测试与端到端测试在你的项目里如何分工？", // i18n-ok: built-in interview question
    "请说明 Git 分支管理与发布回滚流程，你如何降低上线风险？", // i18n-ok: built-in interview question
    "前后端联调时接口契约如何管理？遇到字段不一致你会怎么处理？", // i18n-ok: built-in interview question
    "请谈谈你对安全编码的理解，例如鉴权、输入校验与敏感信息保护。", // i18n-ok: built-in interview question
  ],
  project: [
    "请挑选一个你主导的项目，说明项目背景、目标和你的核心职责。", // i18n-ok: built-in interview question
    "这个项目最大的难点是什么？你当时有哪些备选方案，为什么选了这个？", // i18n-ok: built-in interview question
    "项目上线后如何衡量效果？请给出具体指标和实际数据。", // i18n-ok: built-in interview question
    "如果让你重做这个项目，你会在哪些地方做出不同选择？", // i18n-ok: built-in interview question
    "项目中有哪些关键取舍？你如何说服团队接受你的方案？", // i18n-ok: built-in interview question
    "项目的里程碑是如何拆分的？延期风险出现时你如何应对？", // i18n-ok: built-in interview question
    "在这个项目中，你与产品、设计或研发伙伴如何协作？出现过哪些分歧？", // i18n-ok: built-in interview question
    "你在这个项目里写过最有价值的一段代码或文档是什么？为什么？", // i18n-ok: built-in interview question
    "项目中遇到过哪些线上问题？你是如何复盘并防止再次发生的？", // i18n-ok: built-in interview question
    "这个项目有哪些遗留问题？你为后续维护留下了什么机制？", // i18n-ok: built-in interview question
    "你在项目中是如何带人或影响他人的？有没有帮助同事解决过卡点？", // i18n-ok: built-in interview question
    "这个项目的成果如何沉淀为可复用的经验或工具？", // i18n-ok: built-in interview question
  ],
  star: [
    "请用 STAR 方法讲一次你在压力下按时交付的经历。", // i18n-ok: built-in interview question
    "请分享一次你说服他人接受不同意见的经历，结果如何？", // i18n-ok: built-in interview question
    "请讲一次你主动发现并解决潜在问题的经历。", // i18n-ok: built-in interview question
    "请举例说明你如何处理一次失败或失误，并从中吸取了什么教训？", // i18n-ok: built-in interview question
    "请讲一次你在资源有限的情况下完成目标的经历。", // i18n-ok: built-in interview question
    "请分享一次你面对模糊需求、主动澄清并推进的经历。", // i18n-ok: built-in interview question
    "请讲一次你与团队成员发生冲突时如何化解的经历。", // i18n-ok: built-in interview question
    "请举例说明你如何快速学习一项新技能并应用到工作中。", // i18n-ok: built-in interview question
    "请讲一次你拒绝了不合理要求，同时维护好合作关系的经历。", // i18n-ok: built-in interview question
    "请分享一次你承担超出职责范围工作的经历，带来了什么影响？", // i18n-ok: built-in interview question
    "请讲一次你发现流程低效并推动改进的经历。", // i18n-ok: built-in interview question
    "请举例说明你如何同时处理多项任务并保证优先级正确。", // i18n-ok: built-in interview question
  ],
  hr: [
    "请用三分钟介绍一下你自己，重点说说与这个岗位相关的经历。", // i18n-ok: built-in interview question
    "你为什么选择我们公司？对我们的业务和产品了解多少？", // i18n-ok: built-in interview question
    "你未来三到五年的职业规划是什么？", // i18n-ok: built-in interview question
    "你如何看待加班？如果项目紧急需要连续冲刺，你会怎么安排？", // i18n-ok: built-in interview question
    "你目前最大的优势是什么？又有哪些需要改进的地方？", // i18n-ok: built-in interview question
    "你期望的薪资范围是多少？是如何考虑的？", // i18n-ok: built-in interview question
    "你为什么离开上一家公司？请客观说说离职原因。", // i18n-ok: built-in interview question
    "你如何评价你的上一任直属上级？", // i18n-ok: built-in interview question
    "你更喜欢独立工作还是团队协作？请举例说明。", // i18n-ok: built-in interview question
    "如果同时收到多个录用通知，你会如何做选择？", // i18n-ok: built-in interview question
    "你如何理解这个岗位的核心价值？你认为自己还差什么？", // i18n-ok: built-in interview question
    "你还有什么问题想问我？", // i18n-ok: built-in interview question
  ],
  case: [
    "某产品新用户次日留存下降了 15%，你会如何分析原因并制定方案？", // i18n-ok: built-in interview question
    "公司要在三个月内把某城市的订单量提升 30%，你会怎么拆解目标？", // i18n-ok: built-in interview question
    "一个核心功能的使用率很低，你如何判断是需求问题还是体验问题？", // i18n-ok: built-in interview question
    "如果竞争对手突然降价 20%，你会建议公司采取什么策略？", // i18n-ok: built-in interview question
    "请估算这个城市每天有多少人点外卖，并说明你的推导过程。", // i18n-ok: built-in interview question
    "某次活动导致客服咨询量暴增，你会如何设计应急与长期方案？", // i18n-ok: built-in interview question
    "你会如何为一家新开的社区书店做用户增长方案？", // i18n-ok: built-in interview question
    "数据显示用户注册转化率低，你会设计哪些实验来验证改进方案？", // i18n-ok: built-in interview question
    "老板要求你在一周内调研一个新市场，你会如何安排工作？", // i18n-ok: built-in interview question
    "如果团队只能保留三个核心指标，你会选哪三个？为什么？", // i18n-ok: built-in interview question
    "某功能上线后差评较多但数据表现不错，你会如何决策？", // i18n-ok: built-in interview question
    "请分析一个你熟悉的产品，说说它最大的增长机会和风险。", // i18n-ok: built-in interview question
  ],
  english: [
    "Please introduce yourself and explain why you are interested in this position.",
    "Walk me through a project you are most proud of and your role in it.",
    "What is your greatest strength, and how have you used it at work?",
    "Tell me about a time you faced a difficult challenge and how you handled it.",
    "How do you prioritize your tasks when you have several deadlines at once?",
    "Describe a situation where you disagreed with a teammate and how you resolved it.",
    "What are the most important skills for this role, and how do you meet them?",
    "Tell me about a mistake you made and what you learned from it.",
    "How do you keep learning and staying up to date in your field?",
    "Where do you see yourself in three to five years?",
    "Why are you leaving your current job, and what are you looking for next?",
    "Do you have any questions for me about the team or the role?",
  ],
  stress: [
    "你的回答听起来很空泛，能给出具体数据和结果吗？", // i18n-ok: built-in interview question
    "你刚才说的这些成绩，有多少是真正由你完成的？", // i18n-ok: built-in interview question
    "如果我认为你的项目经历和这个岗位没有关系，你如何回应？", // i18n-ok: built-in interview question
    "你在上一段经历中只待了这么短时间，是不是抗压能力不足？", // i18n-ok: built-in interview question
    "这个问题我已经追问三次了，你还是没有正面回答，为什么？", // i18n-ok: built-in interview question
    "如果我们今天不录用你，你觉得最大的原因会是什么？", // i18n-ok: built-in interview question
    "你说自己学习能力强，请用一分钟证明给我看。", // i18n-ok: built-in interview question
    "你的方案成本太高，如果只给你一半资源，你怎么办？", // i18n-ok: built-in interview question
    "你如何证明自己不是只会执行，而是能够独立判断？", // i18n-ok: built-in interview question
    "假设你的直属上级当众否定了你的方案，你会怎么做？", // i18n-ok: built-in interview question
    "你认为我们为什么要选择你，而不是背景更好的候选人？", // i18n-ok: built-in interview question
    "最后一个问题：你觉得自己今天表现最差的地方在哪里？", // i18n-ok: built-in interview question
  ],
};
