# SPDX-License-Identifier: Apache-2.0
"""邮件 AI 服务（子 Agent C）：起草、分类、投投只读范围与查询。

模块：
- llm：固定 deepseek-flash + DEEPSEEK_API_KEY 的唯一模型入口（未配置抛异常）；
- context / prompt / drafts：起草上下文、不可信材料包裹与外发预览、默认偏好；
- classify：只对本地规则不确定的候选请求模型，只返回建议、不写业务数据；
- scope：投投邮件读取范围（默认关闭）与查询收窄；
- read / summary：投投只读工具背后的查询与汇总实现。

边界：本包不 import api/**，不写 tracker/reminder/mail 业务行（保存草稿与范围设置由
API 层调用用户显式动作）。邮箱凭据永远不进入本包的任何 prompt/日志/返回值。
"""
