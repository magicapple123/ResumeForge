# SPDX-License-Identifier: Apache-2.0
"""求职助手的数据域覆盖守卫：**每一张表都要有一个明确交代**。

用户的要求是"一定要保证助手知道简历通内所有信息，并且可以操作每一个数据"。
靠人工对着 41 张表逐个回忆是靠不住的——加一张表、加一个功能，没人会记得回来补工具，
而失败方式是**静默的**：助手只是回答"没有这个信息"，用户看不出这是缺陷。

所以这里把"表 → 覆盖它的工具 / 不暴露的理由"写成一张明表：
- 少写一张表 → 测试红（新增模型时必须回来做决定）；
- 写了一个不存在的工具名 → 测试红（工具改名/删除时立刻发现）；
- 写「不暴露」但理由空洞 → 测试红（防止用一句"暂不支持"糊过去）。

"不暴露"本身是允许的，而且有些是**必须**的：密钥（llm_config_record）、照片、
投递任务的执行日志、回收站等。区别在于——**它得是个决定了的事，不是一个漏了的事**。
"""

from __future__ import annotations

from app.database_migrations import application_tables
from app.services.assistant_tools import tool_names

# 表名 → 覆盖它的助手工具名（元组）；或 "不暴露：<理由>"。
#
# 判断标准：
# - 「知道信息」= 至少有一个工具能读到这张表里的内容；
# - 「操作数据」= 至少有工具能改它（只读也算覆盖，但要在理由里说清是只读）。
COVERAGE: dict[str, tuple[str, ...] | str] = {
    # ===== 求职邮件中心（2026-12）：只读邮件索引；授权凭据与同步内部状态刻意不暴露 =====
    "mail_account": ("search_mail", "list_mail_threads"),
    "mail_folder": "不暴露：文件夹是同步内部状态（远端名 / UIDVALIDITY / 游标），"
    "助手需要的是邮件本身，暴露它只会让模型把实现细节当业务信息。",
    "mail_message": ("search_mail", "get_mail_message"),
    "mail_thread": ("list_mail_threads", "summarize_mail_actions"),
    "mail_attachment": ("get_mail_message",),
    "mail_credential": "不暴露：邮箱授权凭据（授权码 / OAuth 令牌）。是否可读由用户单独"
    "授权的邮件数据范围决定，凭据本身永不进入模型上下文。",
    "mail_sync_run": "不暴露：同步批次是内部状态（游标 / 计数 / 错误码），助手读邮件即可，"
    "同步诊断留给界面上的同步状态条。",
    "mail_draft": "不暴露：用户正在编辑的草稿正文属于未发送的私有内容，助手不读也不改。",
    # ===== 设置与密钥：刻意不暴露 =====
    "app_setting": "不暴露：全局设置（数据集、界面偏好）。改动会影响整个应用的行为，"
    "应当由用户在设置页显式操作，助手不代为修改。",
    "llm_config_record": "不暴露：模型配置里含 API Key。助手既不读也不写这份配置，"
    "避免密钥进入对话上下文或被间接改动。",
    "profile_photo": "不暴露：照片是二进制图片。助手无法理解图片内容，换照片在「我的资料」里做。",
    # 2.0：库版本闸门的单行内部状态（当前 schema 代）。它不是用户业务数据，
    # 助手读写只会破坏启动判定，没有任何信息增量。
    "app_schema_epoch": "不暴露：这是 2.0 库版本闸门使用的**单行内部状态**（当前 schema 代），"
    "不是用户资料；助手读写它会破坏启动时的库形态判定，没有任何信息增量。",
    # 通知是"系统投递给用户"的回执：已读/未读本身就是用户状态，助手代读会把它改掉。
    "notification": "不暴露：通知是系统投递给用户的回执，已读状态属于用户自己的"
    "动作；助手代读会让未读角标失真，也因此不提供任何代写（生成通知的是各业务写点）。",
    # MCP 服务器配置里有 env（令牌）与信任边界，属于"用户显式授权"的设置项：
    # 助手既不读也不写它，工具白名单的勾选只能在设置页由用户本人完成。
    "mcp_server": "不暴露：MCP 服务器配置含 env 令牌与信任边界（启用即代表用户信任该服务器），"
    "只能由用户在设置页显式增删与勾选工具；助手代改会把「我信任谁」这件事从用户手里拿走。",
    # ===== 资料（个人档案与各分区）=====
    "user_profile": ("get_profile", "update_profile"),
    "education": ("get_profile", "update_profile", "add_profile_entry"),
    "experience": ("get_profile", "update_profile", "add_profile_entry"),
    "campus_experience": ("get_profile", "update_profile", "add_profile_entry"),
    "project": ("get_profile", "update_profile", "add_profile_entry"),
    "award": ("get_profile", "update_profile", "add_profile_entry"),
    # ===== 岗位与匹配 =====
    "job": ("list_jobs", "get_job", "create_job", "update_job"),
    "job_match_analysis": ("get_job", "list_jobs", "list_apply_queue", "list_match_analyses"),
    "job_match_batch": ("list_match_analyses",),
    "candidate_job": (
        "list_candidate_jobs",
        "get_candidate_job",
        "create_candidate_job",
        "update_candidate_job",
        "import_candidate_job",
    ),
    # ===== 简历 =====
    "resume_record": (
        "list_resumes",
        "get_resume",
        "get_resume_status",
        "get_entry",
        "update_resume_layout",
        "update_resume",
        "update_resume_field",
        "add_resume_entry",
        "reorder_sections",
        "set_entry_layout",
    ),
    "resume_template": (
        "create_format_template",
        "update_format_template",
        "list_format_templates",
    ),
    "resume_generate_task": "不暴露：生成任务的实时进度（已收到多少字符、在做什么）。"
    "它是瞬时的过程状态，界面上已经能看到；助手在任务结束后读的是生成好的简历本身。",
    # 第 21 条（0010）：外部简历是用户上传的**只读快照**（原件 + 上传时本地提取的正文），
    # 与 resume_record 刻意隔离（PDF/docx 没有结构化条目，硬还原必然错位），也进不了
    # 制作台、导出与版式。
    # #3 起助手能自己**枚举与读正文**（`list_external_resumes` / `get_external_resume`，
    # 归属 `external_resumes` 数据范围）：用户问"我上传的简历里哪份提到 XX"不再需要先在
    # 输入框里手动引用 `external:7`。两个工具都只读——外部简历对助手永远只读，
    # 任何 `external:*` 写入仍被 `rewrite_policy.EXTERNAL_READ_ONLY` 拒绝。
    "external_resume": ("list_external_resumes", "get_external_resume"),
    # 上面的版本历史（T11/T12 在线改字，每次另存一版）：助手只读得到"当前正文"，
    # 历史版本是用户回溯用的，翻旧版本对回答没有增量，还会让模型引用一段已作废的文字。
    "external_resume_revision": "不暴露：这是外部简历每次在线改字留下的**历史版本**"
    "（时间、字数、指向哪个原件）。助手读的是当前正文，历史版本只会让模型引用已作废的文字；"
    "回溯与对比在「外部简历 → 历史版本」里做，那是逐版本的人工判断。",
    # Q14：岗位优化建议的生成历史（每次生成存一版建议清单）。它是"看过的结论"的存档，
    # 助手需要建议时应基于当前正文与岗位重新给，而不是翻一份可能已被作废的旧建议。
    "resume_suggestion_history": "不暴露：岗位优化建议每次生成留下的历史存档（Q14），"
    "用于在建议面板里只读回看。助手回答应基于当前正文与岗位重新判断，翻旧建议会让模型"
    "引用已经过时的结论；历史本身只读，也不该由助手代写。",
    "external_resume_suggestion_history": "不暴露：外部简历的对应建议历史（Q14），"
    "理由同上——回看入口在「建议 → 历史」里，助手不读也不写这份存档。",
    # 通用 AI 任务表只登记生命周期（状态/payload/result_ref），业务结果仍在各业务表里；
    # 助手经既有工具读到的就是结果本身，任务进度是界面轮询的瞬时过程状态。
    "ai_task": "不暴露：这张表只承载 AI 任务的进度与取消状态（跑没跑完、剩多少），"
    "是瞬时的过程数据，界面上已能看到；业务结果本身保存在简历、匹配记录等业务表里，"
    "助手经既有工具直接读结果，再读一份任务登记没有增量，也不应代改任务状态。",
    "resume_delivery_record": "不暴露：这是投递/导出那一刻冻结的简历快照，含简历全文与"
    "照片 base64，属敏感证据记录；摘要（投给了谁、时间、指纹）已由"
    "「GET /api/resumes/{id}/deliveries」供页面查询，助手不需要再读一份。",
    # A1（0061）：职业场景是"本窗口引导配置"，不是业务事实；助手代改会悄悄改变后续
    # 生成上下文，必须由用户在场景入口显式操作。
    "career_scenario": "不暴露：职业场景只影响本窗口的引导与「用于本次生成」的可选表达"
    "偏好，属于界面态；助手代为修改会在用户不知情时改变生成上下文。",
    # 2026-10-25 F1（0064）：新资料模型（13 大字段/组/当前组/字段偏好）。
    # F1 只落存储与接口，助手仍读旧资料表；F2 会把 get_profile/update_profile 适配到新模型
    # 全量资料（R-64：助手不按当前组限制）。在那之前不暴露，避免助手读到两套并存的数据。
    "profile_custom_section": "不暴露：F1 存储批次下，自建大字段定义属于新资料模型，"
    "助手尚未适配；F2 会通过 get_profile / update_profile 读取新模型的全量资料（不受组限制），"
    "届时本条改为工具覆盖。",
    "profile_custom_field": "不暴露：F1 存储批次下，自建小字段定义属于新资料模型，"
    "助手尚未适配；F2 通过 get_profile 适配后随条目值一起被读取，届时本条改为工具覆盖。",
    "profile_entry": "不暴露：F1 存储批次下，新资料模型的条目与值（含自定义字段）尚未接进"
    "助手工具；F2 会把 get_profile / update_profile / add_profile_entry 适配到新模型全量资料，"
    "届时本条改为工具覆盖（R-64：不按当前组裁剪）。",
    "profile_field_preference": "不暴露：字段的隐藏/展开记忆是纯界面偏好，不是业务事实；"
    "助手读写它只会悄悄改变用户看到的表单形态，没有信息增量。",
    "profile_group": "不暴露：组只是「名称 + 参与清单」的命名清单，决定生成/新建/网申用哪些"
    "大字段；助手按 R-64 始终读全量资料、不受组限制，因此不需要也不应代改组。",
    "profile_group_member": "不暴露：组与参与清单的关联行，语义同上——助手不受组限制，"
    "没有读写这类配置的增量。",
    "profile_workspace_state": "不暴露：数据集级单行状态（当前组指针、全局分区顺序、待告知"
    "事件）属于资料页的界面态；助手代改会静默改变用户三条链路的取数范围。",
    "profile_usage_snapshot": "不暴露：生成/任务时刻冻结的资料使用快照（组名、参与清单、"
    "定义与资料修订）是可追溯证据，内容等同当次资料全量；与 resume_delivery_record 同一"
    "隐私口径，助手不读不写，追溯在简历详情与生成记录里查看。",
    "share_package": ("list_share_packages",),
    # ===== 投递 =====
    "apply_queue_item": (
        "list_apply_queue",
        "queue_list",
        "queue_update_priority",
        "apply_start",
    ),
    "apply_task": ("list_apply_records",),
    "apply_task_item": ("list_apply_records",),
    # 15A/15B：采集历史（每次看到岗位记一行）。**派生结论**已经通过队列行暴露给助手
    # （ghost_score / jd_changed / ghost_evidence），原始 sighting 不再单独下发。
    "job_seen": "不暴露：这是采集历史的派生事实表（每次看到岗位记一行），"
    "助手要看的是 list_apply_queue / queue_list 已经算好的 ghost_score 与 jd_changed 结论，"
    "不需要原始 sighting 记录——把几百条重复快照灌进上下文既没有信息增量，"
    "也会让模型拿采样条数当证据去下结论。",
    "web_form_fill_record": (
        "list_web_form_fills",
        "get_web_form_fill",
    ),
    "web_form_profile_entry": "不暴露：这是用户专门为网申表单录的补充资料"
    "（四六级分数、档案所在地、紧急联系人、父母工作单位、身高视力、入党时间…），"
    "**专供网申填表读取**。里面含证件、家庭与健康类敏感值，暴露给助手会让它们随提问进入"
    "对话上下文并发往模型服务商；而且工具化的读写在网申表单那条链路上已经有了，"
    "助手再读一遍没有增量。用户要看/改去「我的资料 → 网申资料」。",
    "web_form_profile_record": "不暴露：这是网申资料中的教育、经历、作品和联系人补充记录，"
    "可能含个人经历及他人联系方式，只在网申填表链路本地使用；助手不读取也不修改，"
    "用户要看/改去「我的资料 → 网申资料」。",
    "web_form_url_history": "不暴露：这是用户打开过的网申网址历史，可能暴露投递目标与账号上下文；"
    "它只服务于网申浏览器的网址选择和删除，助手不读取也不修改。",
    # ===== 进度、统计、内推 =====
    "application_track": (
        "list_application_tracks",
        "get_application_track",
        "create_application_track",
        "update_application_track",
    ),
    # 事件留痕表只读可见于 cohort 指标（/api/analytics 随看板下发聚合结果），
    # 不单独开工具：单条事件对对话没有增量，聚合口径在 track_events.py 一处。
    "application_track_event": "不暴露：状态变化留痕只以聚合指标（cohort）出现在"
    "统计看板里，单条事件对助手没有增量；写入由进度状态变化的既有写点自动完成，"
    "助手不应代写。",
    "referral": ("list_referrals", "create_referral"),
    "reminder": ("list_reminders", "create_reminder", "update_reminder"),
    # occurrence 是提醒的**内部调度行**（一次到期 = 一行），用户语义由上面三个工具覆盖；
    # 直接读写它会让"跳过/稍后/完成"绕过服务层的重复规则，助手不该有这条捷径。
    "reminder_occurrence": "不暴露：它是提醒的内部调度行（一次到期一行），用户语义已由"
    " list_reminders / create_reminder / update_reminder 覆盖；直接读写会绕过「稍后/跳过/完成」"
    "的重复规则，让下一次到期算错。",
    # ===== 事实台账 =====
    "claim_record": ("list_claims", "get_claim", "create_claim", "update_claim"),
    # ===== 资料箱、知识库、技能、题库 =====
    "material": ("list_materials", "get_material", "create_material", "update_material"),
    # 文件副本库只读元数据；内容/落盘名/指纹不进对话，预览与删除在页面做。
    "user_file": ("list_user_files",),
    "knowledge_entry": (
        "list_knowledge",
        "get_knowledge",
        "create_knowledge",
        "update_knowledge",
    ),
    # 调研历史（T07）是每次调研的快照：助手已有 list_knowledge 读最新结论，旧快照只在
    # 调研页/岗位详情回看——给工具反而会让模型把过期结论当成现行事实。
    "company_research_run": (
        "不暴露：历史快照仅供页面回看，助手读知识库最新结论即可，避免把旧结论当现行事实。"
    ),
    "skill": ("list_skills", "get_skill", "create_skill", "update_skill"),
    "question_bank_record": ("list_question_banks",),
    # ===== 面试与演练 =====
    "interview_session": ("list_interview_sessions", "get_interview_report"),
    "interview_message": ("get_interview_report",),
    "interview_experience": ("list_interview_experiences", "create_interview_experience"),
    "interview_review_record": ("list_reviews",),
    "drill_session": ("list_drill_sessions", "get_drill_report"),
    "drill_contract": ("get_drill_report",),
    "drill_turn": ("get_drill_report",),
    # ===== 期一跟进巡检 / 期二求职偏好（2026-11） =====
    "application_follow_up": "不暴露：跟进决策是用户对巡检卡（已联系 / 对方已回 / 不跟了）"
    "的显式动作，由用户在首页任务卡里逐条选择后落库；助手不代做跟进决策、也不读它，"
    "巡检候选与文案由服务端确定性生成，不需要模型参与。",
    # 偏好档刻意**只开三个工具**：读全量 + 两个必须走提案的写工具；没有删除/撤销工具
    # （那两类是用户在设置页的显式动作，与「没有删除类工具」的既有口径一致）。
    "job_preference": (
        "get_job_preferences",
        "create_job_preference",
        "update_job_preference",
    ),
    # ===== 助手自身的会话与技能 =====
    # 历史对话默认不暴露（内容就在上下文里）；放宽模式（用户知情开启）下开放只读回看。
    "chat_conversation": ("list_chat_conversations",),
    "chat_message": ("get_chat_conversation",),
    # L-12：分组是侧栏的导航/展示状态（把哪些会话归到一组、组名与折叠），
    # 由用户在界面上建、改名、移动、归档；助手在上下文里拿到的是会话本身，
    # 不需要也不应该替用户重排侧栏，因此不暴露读写工具。
    "chat_conversation_group": "不暴露：会话分组是侧栏的导航与展示状态，由用户在界面上"
    "创建、改名、移动和归档；助手不需要也不应该替用户重排侧栏。",
    "assistant_skill": ("read_skill_knowledge",),
    "assistant_skill_file": ("read_skill_knowledge",),
    # T14：一个对话启用了哪些技能。注入由服务端按当前会话读取（系统提示里的技能块），
    # 给模型读写这张关联表只会让它自行"启用/停用"技能、改变自己的指令——这必须由用户
    # 在界面上点，和写入提案同级。技能内容本身经 read_skill_knowledge 可达。
    "assistant_conversation_skill": "不暴露：这是「对话 × 技能」的启用关联行，助手按当前对话"
    "被服务端注入，不需要也不应该自读自写；启用/停用是用户在输入区技能菜单里的显式动作，"
    "允许模型改它等于让它给自己换指令。",
    # 0015（#31A/#31C/#18D）：语义记忆由服务端按相关性注入固定区块，助手既不需要
    # 也不应该自读写——让它改自己的长期记忆等于让它给自己换人格设定，而且抽取本来
    # 就是异步任务；用户在设置页「助手记忆」里逐条编辑/删除/标永不使用。
    "assistant_memory_event": "不暴露：记忆变更历史是审计数据（谁在什么时候把哪条记忆"
    "改成了什么），只供设置页「历史」按需读取；给助手读写等于让它改写自己的审计轨迹，"
    "与「用户可见可改」的边界冲突。",
    "assistant_memory": "不暴露：语义记忆（目标岗位/意向城市/薪资底线等）由服务端按当前"
    "用户消息相关性取 top 5 注入固定区块，助手在对话里已经能看到；它的写入来自异步抽取"
    "与用户在设置页的手填（source=manual/extracted），由模型自读自写会形成自我强化循环、"
    "并绕过「用户可见可改」的硬要求（编辑/删除/永不使用只能在设置页做）。",
    # T01：写操作提案是**授权状态**（待确认参数 + 目标指纹 + 终态），不是业务数据。
    # 模型只通过系统提示里的状态块得知结果；给它读写工具等于让它查参数甚至自批，
    # 会破坏"用户是唯一确认人"的边界。状态只由服务端批准/拒绝/清理推进。
    "assistant_write_proposal": "不暴露：写操作提案是服务端授权与幂等状态表（含待确认参数、"
    "目标指纹与终态）；模型只看系统提示的状态块，不能读参数、不能改状态，"
    "否则「用户是唯一确认人」的边界失效。",
    # 18A：任务层由服务端任务服务推进，模型只能经三个任务工具建/查/取消（写操作走提案卡）；
    # 任务卡仍由页面展示，模型看不到别人的任务。
    "agent_task": (
        "task_create",
        "task_status",
        "task_cancel",
    ),
    "agent_task_step": "不暴露：步骤行仍只在页面任务区展示（task_status 只回进度计数与当前步标题，"
    "不回 output_ref/attempt 等内部状态）；模型不应读写单步行。",
    # ===== W12 来源/事实锁/用量 + W13 版本/变体 + W17 表达资产：刻意不暴露 =====
    "resume_source": "不暴露：W12 来源实体是制作台「核对这条要点来自哪份资料」的关系数据；"
    "助手已能经 claim_record / 简历正文回答内容问题，来源链属于界面核对流程，"
    "且它记录的是资料引用标识而不是可直接复述的内容。",
    "resume_source_revision": "不暴露：来源修订历史只服务于制作台的 stale 判定与逐条采纳；"
    "单条修订对对话没有增量，暴露它反而要求助手解释「第几版」这种界面概念。",
    "resume_block_source": "不暴露：块与来源的关联行是内部关系表，没有独立内容；"
    "助手读简历正文即可，链路查询在制作台完成。",
    "resume_fact_lock": "不暴露：事实锁是服务端 AI 改写前的硬校验记录。"
    "助手既不读也不改它——让锁定值以「可讨论的字段」进入对话上下文，会诱导模型"
    "把用户的锁定事实当成可改写内容；校验必须由服务端执行而不是由模型自觉。",
    "llm_usage_record": "不暴露：R04 用量账本只存 token/耗时/结束原因等数字，"
    "不含提示词与回复；它服务「用量汇总」界面与诊断，单表读取对助手无增量，"
    "且避免诊断口径混入对话。",
    # 0067：模型单价档案是设置类数据（换模型、调价、做预算对比在用量页显式操作）；
    # 单价数值本身已在用量汇总界面呈现，助手代改单价会悄悄改变费用估算口径。
    "usage_pricing_record": "不暴露：模型单价档案是费用估算的设置类数据，"
    "用户在「用量汇总」页显式维护（命名、切换生效、删除）；单价的数值与构成"
    "已由用量汇总界面呈现，助手读它没有增量，代改则会在用户不知情时改变计费口径。",
    # #38 P1：版本/变体开放**只读**工具（list_versions / list_variants）。恢复与派生
    # 仍属版本工作流，由用户在制作台「版本」里显式操作——助手不代为覆盖当前正文。
    "resume_version": ("list_versions",),
    "resume_variant": ("list_variants",),
    "resume_phrase": "不暴露：私有表达资产是用户收藏的句库，正文只在本机、默认私有；"
    "若暴露给助手，这些话术会随用户提问进入模型服务商的上下文（隐私边界）；"
    "检索与插入都在制作台本地完成，不调用模型、不自动外发。",
    "resume_export_preset": "不暴露：W19 导出预设是用户保存的导出选项（格式组合/命名模板/"
    "后处理），属于交付工作流配置；助手不代为导出、改文件名或改后处理开关，"
    "导出是用户显式动作。",
    "resume_export_artifact": "不暴露：W19 原件归档是导出产物的**文件字节**在磁盘上的登记，"
    "内容含完整个人资料；助手既不读也不删（删除是不可恢复动作，必须由用户在归档列表确认）。",
    "resume_glossary_term": "不暴露：W16 术语表是数据集级的个人译法偏好（人名/机构/公司/技能"
    "的固定译法），只服务于翻译路径的术语一致性；助手不应读写它（否则会随对话改变用户的"
    "固定译名），翻译与术语维护都在本地 UI 完成（不调用模型）。",
    "resume_review_annotation": "不暴露：W18 批注来自**外部收件人**的回传文件，属于不可信输入；"
    "它按对象锚点挂在评审往返流程里，助手既不该读（会把外部文本带进模型上下文），"
    "也不该改状态（解决/重开是收件人与分享人的显式动作）；且批注永不进入简历导出产物。",
}


def test_every_application_table_has_a_decision():
    """新增一张表就必须在这里做一个决定：给它工具，或者写明为什么不给。"""
    tables = set(application_tables())
    missing = sorted(tables - set(COVERAGE))
    assert not missing, (
        "这些表既没有对应的助手工具、也没有写明不暴露的理由："
        f"{missing}。新增模型后请到 tests/test_assistant_coverage.py 的 COVERAGE 里做决定。"
    )
    stale = sorted(set(COVERAGE) - tables)
    assert not stale, f"COVERAGE 里有已经不存在于数据库的表：{stale}"


def test_named_tools_actually_exist():
    """写了工具名就得真的有这个工具——改名字时这里立刻红。"""
    known = set(tool_names())
    for table, value in COVERAGE.items():
        if isinstance(value, str):
            continue
        unknown = [name for name in value if name not in known]
        assert not unknown, f"表 {table} 写的工具不存在：{unknown}"


def test_not_exposed_entries_carry_a_real_reason():
    """「不暴露」是允许的，但必须说明为什么——否则它就从"决定"退化成"漏了"。"""
    for table, value in COVERAGE.items():
        if not isinstance(value, str):
            continue
        assert value.startswith("不暴露："), f"表 {table} 的说明不是「不暴露：…」格式"
        reason = value.removeprefix("不暴露：").strip()
        assert len(reason) >= 10, f"表 {table} 的不暴露理由太短，等于没写：{reason!r}"
        assert "暂不" not in reason[:6], f"表 {table} 用了「暂不支持」这类没信息量的说法"


def test_core_user_facing_domains_are_readable():
    """这几个域是用户最常问的，**必须**有工具能读到，不接受"不暴露"。"""
    must_be_readable = (
        "job",
        "resume_record",
        "application_track",
        "candidate_job",
        "claim_record",
        "knowledge_entry",
        "material",
        "skill",
        "interview_session",
        "drill_session",
        "referral",
        "reminder",
    )
    for table in must_be_readable:
        value = COVERAGE[table]
        assert not isinstance(value, str), f"{table} 是核心数据域，必须能被助手读到"


def test_assistant_never_gets_a_delete_tool():
    """助手不提供删除类工具是产品决定（删除只能在页面或回收站里做）。

    这条守卫的意义：将来有人"顺手"加了个 delete_xxx，这里会红。
    """
    forbidden = [name for name in tool_names() if "delete" in name or "remove" in name]
    assert not forbidden, f"助手不应有删除类工具：{forbidden}"


def test_the_learning_path_stays_off_every_assistant_tool():
    """**学到的字段也只能待在网申那条链路上**，不能因为"它现在自动增长了"就漏进助手。

    ``learnable()`` 的产物会被写进 ``web_form_profile_entry``，而那张表的内容会随用户每次
    填表**自动变多**——所以"助手读不到"这条边界不能靠"用户没录"来成立，必须靠结构。
    这里从**工具**那一侧钉住：任何工具都不接受网申**资料**里的字段做参数，也不返回它们。

    边界演化（2026-10-09 放宽模式）：网申**填充记录**（``WebFormFillRecord``，操作日志）
    在用户知情开启放宽模式后开放了只读工具（``requires_relaxed=True``），但网申**资料**
    表（profile_entry / profile_record / url_history）在任何模式下都不允许出现。
    读源码里的表名与工具签名，比调用每个工具更稳：调用要造数据，而这里要证明的是
    "根本不存在这条通路"。
    """
    import inspect

    from app.services.assistant_tools import _registry

    # 放宽模式下合法接触网申**填充记录**的两个工具——它们只能碰这一张表。
    _ALLOWED_WEBFORM_TOOLS = {"list_web_form_fills", "get_web_form_fill"}

    for tool in _registry._TOOLS:
        source = inspect.getsource(tool.handler)
        assert "web_form_profile_entry" not in source, f"{tool.name} 读到了网申资料表"
        assert "web_form_profile_record" not in source, f"{tool.name} 读到了网申资料表"
        assert "web_form_url_history" not in source, f"{tool.name} 读到了网申网址历史"
        if tool.name in _ALLOWED_WEBFORM_TOOLS:
            # 门控必须钉死：没开放宽模式就不下发（双保险，下发处另有断言）。
            assert tool.requires_relaxed, f"{tool.name} 必须标记 requires_relaxed"
            continue
        assert "web_form" not in source, f"{tool.name} 碰了网申资料那条链路"
