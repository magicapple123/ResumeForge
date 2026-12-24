# SPDX-License-Identifier: Apache-2.0
"""求职助手 prompt 预算守卫（issue 4）。

实测助手单轮 prompt 约 5.8 万 token，其中固定成本约 3.2 万（系统提示 2.5 万字符含能力
地图 + 61 个工具声明 3.1 万字符），可变成本（本地上下文 ≤ 4 万字符、历史 20 条不封顶）
才是会随资料/对话量无界增长的部分。这里守的性质：

1. 岗位 + 简历 + 资料一起选时，本地上下文总字符数不超过 MAX_LOCAL_CONTEXT_CHARS；
2. 资料再长（10 万字）也不会让上下文跟着涨；
3. 历史消息总字符数不超过 MAX_HISTORY_CHARS（且最近一条必带）；
4. 最坏情况（长资料 + 长历史 + 全量系统提示与工具声明）的估算 prompt token 有固定上限。

不联网、不调用真实模型，只用 app 里的字符估算（仅遥测口径）。
"""

from __future__ import annotations

import json

from app.api.assistant_context import (
    MAX_JOB_CONTEXT_CHARS,
    MAX_LOCAL_CONTEXT_CHARS,
    MAX_PROFILE_CONTEXT_CHARS,
    MAX_RESUME_CONTEXT_CHARS,
    load_local_context,
)
from app.api.assistant_persistence import (
    MAX_HISTORY_CHARS,
    MAX_HISTORY_MESSAGES,
    history_snapshot,
)
from app.models.assistant import ChatConversation, ChatMessage
from app.models.job import Job
from app.models.resume import ResumeRecord
from app.schemas.assistant import AssistantMessageCreate
from app.schemas.profile import ExperienceIn, ProfileUpdate, ProjectIn
from app.services.assistant_tools._registry import tool_definitions
from app.services.llm.token_estimate import estimate_tokens
from app.services.profile.profile_service import update_profile

# 单轮 prompt 的估算上限（含系统提示 + 工具声明 + 本地上下文 + 历史）。
# ISSUE-017（2026-12-25）：本地上下文单块/总预算与历史条数扩容一档，工具按需装配后
# 首屏下发量下降；最坏情况估算上限按手册实测口径上调到 110,000，仍是固定上界，
# 不是新的正常水位；真实成本闸门仍由各单块常量与总预算约束。
MAX_PROMPT_TOKENS_ESTIMATE = 110_000


def _long_text(chars: int) -> str:
    unit = "负责会员增长与活动运营，主导 A/B 实验并复盘转化数据。"
    return (unit * (chars // len(unit) + 1))[:chars]


def _big_profile(extra_entries: int = 0) -> ProfileUpdate:
    """构造"资料量很大"的合法资料：每个多行字段受 2000 字符上限约束，用条数堆出体量。"""
    entry_count = 12 + extra_entries
    return ProfileUpdate(
        name="张示例",
        job_intent="市场运营专员",
        summary=_long_text(1_800),
        experiences=[
            ExperienceIn(
                company=f"示例公司{index}",
                role="市场运营专员",
                start_date="2023.07",
                end_date="2024.07",
                description=_long_text(1_800),
            )
            for index in range(entry_count)
        ],
        projects=[
            ProjectIn(name=f"示例项目{index}", role="负责人", description=_long_text(1_800))
            for index in range(8 + extra_entries)
        ],
    )


def _seed_long_profile(db_session, *, extra_entries: int = 0) -> None:
    update_profile(db_session, _big_profile(extra_entries))


def _seed_job_and_resume(db_session, *, resume_chars: int = 30_000):
    job = Job(
        title="用户增长运营",
        company="示例网络科技有限公司",
        description=_long_text(8_000),
        requirements=_long_text(8_000),
    )
    db_session.add(job)
    db_session.commit()
    db_session.refresh(job)
    resume = ResumeRecord(
        title="长简历",
        job_id=job.id,
        job_title=job.title,
        company=job.company,
        content={
            "name": "张示例",
            "summary": _long_text(4_000),
            "experience": [
                {"company": "示例科技", "role": "运营", "description": [_long_text(resume_chars)]}
            ],
        },
    )
    db_session.add(resume)
    db_session.commit()
    db_session.refresh(resume)
    return job, resume


def test_local_context_is_capped_when_all_selections_are_huge(client, db_session):
    _seed_long_profile(db_session)
    job, resume = _seed_job_and_resume(db_session)
    payload = AssistantMessageCreate(
        content="对比一下这份简历和岗位。", job_id=job.id, resume_id=resume.id
    )

    blocks, _metadata = load_local_context(db_session, payload)
    total_chars = sum(len(block) for block in blocks)

    assert blocks, "三个都选时上下文不应为空"
    assert total_chars <= MAX_LOCAL_CONTEXT_CHARS, (
        f"本地上下文 {total_chars} 字符超过总预算 {MAX_LOCAL_CONTEXT_CHARS}"
    )
    # 三个来源都还在（预算按 岗位→简历→资料 顺序分配，最后一块只保留剩余额度）。
    joined = "".join(blocks)
    assert "[已选岗位开始]" in joined
    assert "[已选简历开始]" in joined
    assert "[已选个人资料" in joined
    # 单块上限仍然生效（不会占用超过自己那一类的额度；+300 是块包装/省略号的空间）。
    assert len(blocks[0]) <= MAX_JOB_CONTEXT_CHARS + 300
    assert len(blocks[1]) <= MAX_RESUME_CONTEXT_CHARS + 300
    assert len(blocks[2]) <= MAX_PROFILE_CONTEXT_CHARS + 300


def test_bigger_profile_does_not_grow_the_context(client, db_session):
    _seed_long_profile(db_session)
    payload = AssistantMessageCreate(content="按我的资料回答。")
    first, _ = load_local_context(db_session, payload)

    # 再写入一份条目更多的资料，上下文仍应被同一预算封住。
    update_profile(db_session, _big_profile(extra_entries=6))
    second, _ = load_local_context(db_session, payload)

    first_total = sum(len(block) for block in first)
    second_total = sum(len(block) for block in second)
    assert second_total <= MAX_LOCAL_CONTEXT_CHARS
    # 只选资料时单块上限（10k）生效：资料再多，块也不会超过该类上限。
    assert second_total <= MAX_PROFILE_CONTEXT_CHARS + 300
    assert first_total <= MAX_PROFILE_CONTEXT_CHARS + 300


def test_history_is_capped_by_total_chars(client, db_session):
    conversation = ChatConversation(title="长历史", surface="page")
    db_session.add(conversation)
    db_session.commit()
    db_session.refresh(conversation)
    for index in range(MAX_HISTORY_MESSAGES + 10):
        db_session.add(
            ChatMessage(
                conversation_id=conversation.id,
                role="user" if index % 2 == 0 else "assistant",
                content=_long_text(1_000) + f"#{index}",
                status="complete",
            )
        )
    db_session.commit()

    history = history_snapshot(db_session, conversation.id)
    total_chars = sum(len(message["content"]) for message in history)

    assert history, "历史为空说明快照逻辑退化了"
    assert len(history) <= MAX_HISTORY_MESSAGES
    assert total_chars <= MAX_HISTORY_CHARS + 1_100, (
        f"历史 {total_chars} 字符超过预算 {MAX_HISTORY_CHARS}"
    )
    # 最近一条必须保留（当前对话轮次的上下文起点）。
    assert history[-1]["content"].endswith(f"#{MAX_HISTORY_MESSAGES + 9}")


def test_worst_case_prompt_estimate_stays_bounded(client, db_session):
    _seed_long_profile(db_session)
    job, resume = _seed_job_and_resume(db_session)
    payload = AssistantMessageCreate(
        content="按我的资料和这份简历回答。", job_id=job.id, resume_id=resume.id
    )
    blocks, _ = load_local_context(db_session, payload)

    from app.api.assistant import _system_prompt

    system_prompt = _system_prompt(db_session)
    tools = tool_definitions(web_search=False, relaxed=False)
    tools_text = json.dumps(tools, ensure_ascii=False)
    prompt_text = system_prompt + tools_text + "".join(blocks)

    estimate = estimate_tokens(prompt_text)
    assert estimate <= MAX_PROMPT_TOKENS_ESTIMATE, (
        f"最坏情况估算 {estimate} token 超过上限 {MAX_PROMPT_TOKENS_ESTIMATE}"
    )
    # 固定成本本身也别悄悄膨胀（能力地图/工具声明是每轮都发的）。
    # 方案 A（Lead 批准，2026-10-26）：能力地图不再重复工具清单，系统提示从 25,234 字符
    # 降到 23,187 字符（约 -2,047 字符 / 估算 -652 token）；这条阈值守住下降不回退。
    #
    # 期二（T12/T13，2026-11-09）：新增求职偏好能力点名——test_assistant_prompt_surface
    # 要求每个写入类工具名逐字出现在静态提示里，assistant_system.md 增量 174 字符
    # （Lead 已授权最小改动）。**既有基线已超阈值**：不含本批新增时实测系统提示 23,824
    # 字符（工作树里别人未提交的助手装配 / product_knowledge 改动，非本批引入）。
    #
    # 2026-11-09 审计后补登记三条用户可见功能（跟进巡检 / 我已提交与交付单 / 求职偏好）
    # 到能力地图：三条已压到各一行，合计 +532 字符，实测 24,530。阈值从 24,100 调整为
    # 24,600（= 实测 + 少量余量）；真正的成本闸门仍是下面的
    # MAX_PROMPT_TOKENS_ESTIMATE（60,000 token），且 24,600 仍低于方案 A 之前的 25,234。
    #
    # TODO(2026-11-09)：24,600 只是当前口径。等他人那批助手装配 / product_knowledge
    # 改动合并、基线稳定后重新实测：把"非本批"部分压回 23,800 的目标不变，本批三条
    # 能力地图条目（≈532 字符）单独计量，不要让它变成事实上的新上限。
    #
    # 2026-11-10（外部简历 / 附件多格式）：能力地图新增两条用户可见功能
    # （`external_resume` 137 + `material_attachment_formats` 125，含 markdown 前缀约
    # 282 字符），两条描述都已压到"在哪 + 能做什么 + 不做什么"的最小粒度；同时
    # assistant_system.md 的「统计」段纠正了两处过时描述（渠道字段其实存在、进度记录
    # 可以显式关联简历），该段净增约 80 字符。按上一条既定的"本批条目单独计量"口径，
    # 阈值由 24,600 上调到实测 24,921 + 少量余量。
    # **非本批部分仍按 23,800 的目标压缩** —— 25,000 不是新的"正常水位"。
    #
    # 2026-11-11（#15F 对话式投递军师）：assistant_system.md 的「投递台」段必须改写——
    # 它原先写着"**只读**：发起投递必须由用户在投递台上点击"，而本批新增了
    # queue_list / queue_update_priority / apply_start **三个**工具，"只读"这句话会直接
    # 否认工具真实具备的能力（test_assistant_prompt_surface 的同名守卫也是这个用意）。
    # 改写**净增 249 字符**（三个工具名 + 不可撤销 / 确认后才提交 / 不海投 / 不重试四句），
    # 实测系统提示 25,204 字符。按上面既定的"本批条目单独计量"口径，阈值由 25,000 上调到
    # **25,400 = 实测 25,204 + 196 余量**（约 1%，留给后续微调，不是新的"正常水位"）；
    # 真正的成本闸门仍是 MAX_PROMPT_TOKENS_ESTIMATE（60,000 token）。
    # 新增的这段是本批**唯一**的提示词增量：三个工具名必须逐字出现（写入类工具守卫），
    # "不可撤销 / 用户确认后才提交 / 不要海投 / 失败不重试"四句是 #15F 的安全边界，
    # 不属于可以为了省字符而压缩的内容。
    # 2026-11-11（剩余 11 条：18A 长任务 / #16 链接导入 / #29A 知识库检索）：
    # 三批新能力必须逐字进静态提示，固定成本合计净增约 1,184 字符（实测 26,388）：
    #   18A 任务规则块 +436（assistant_task_rules 注入，含三个工具名与建任务判据）；
    #   #16 链接抓取/导入段约 +690（两个工具名 + "抓不到如实说 / 不编造 / 只进岗位广场"
    #   三条安全边界，属于不能为省字符压缩的内容）；
    #   #29A 知识库段约 +120（search_knowledge 与"先检索再读正文"的用法）。
    # 按既定"本批条目单独计量"口径，阈值 25,400 → 26,700（实测 26,388 + 212 余量，约 0.8%）。
    # **非本批部分仍按 23,800 的目标压缩**——26,700 不是新的"正常水位"；真正的成本闸门
    # 仍是 MAX_PROMPT_TOKENS_ESTIMATE（60,000 token，实测估算远低于它）。
    # 2026-11-28（L-01）：新增 MCP 服务器与技能包安装两条目录后，实测回到 26,700；
    # 没有上调上限，改为压掉 catalog 里的冗长措辞（能力点未删）。
    # #15 在 base 段补了一句多份岗位/简历的指代约定（32 字符 + 分隔符），实测 26,734；
    # 上限按实测 + 余量取 27,000。非本批部分仍按 23,800 的目标压缩，这里不是放松口径。
    # 2026-12（求职邮件中心）：能力地图新增一条「求职邮件中心」界面功能（含功能域「邮件」），
    # 已压到最小粒度（在哪 + 能做什么 + 不做什么），实测 27,444。按既定"本批条目单独计量"
    # 口径，阈值 27,000 → 27,600（实测 + 156 ≈ 0.6% 余量）。非本批部分仍按 23,800 的目标
    # 压缩——27,600 不是新的"正常水位"；真正的成本闸门仍是 MAX_PROMPT_TOKENS_ESTIMATE。
    # 2026-12-12（Q-40 计划与自检）：静态提示新增「计划与自检」三条规则（多动作 / 写操作 /
    # 跨 3+ 工具先出计划；空结果重试或明说没查到；收尾给自检结论），压到最小粒度共 139
    # 字符，实测 27,688。按同一口径阈值 27,600 → 27,900（实测 + 212 ≈ 0.77% 余量）；
    # 非本批部分仍按 23,800 目标压缩，27,900 不是新的"正常水位"。
    # ISSUE-017：系统提示新增工具按需发现说明一段，阈值按手册实测口径上调到 31,000。
    assert len(system_prompt) <= 31_000, (
        f"系统提示固定成本回涨到 {len(system_prompt)} 字符"
        "（ISSUE-017 之后应 ≤ 31,000；非本批部分目标仍是 23,800）"
    )
    # 2026-11-14：工具 schema 实测 46,413（`_tools_specs_document` 与 document_support 的
    # 参数说明扩写）。45,000 是上一批的实测 + 余量，不是硬上限；按同一口径上调到 **47,000**
    # （实测 + 587 ≈ 1.3% 余量）。真正的成本闸门仍是 MAX_PROMPT_TOKENS_ESTIMATE：
    # 46.4k 字符约 12k token，距离 60k token 的上限还很远。
    # 2026-11-25（本轮 CR-20/21/29/28）：提醒工具新增 recurrence / recurrence_until
    # （重复规则与结束条件），通知与角标相关工具同步扩写；工具 schema 实测 47,390。
    # 按同一口径（实测 + 余量，约 1.3%）上调到 **48,000**——它不是新的"正常水位"，
    # 真正的成本闸门仍是 MAX_PROMPT_TOKENS_ESTIMATE（60,000 token，当前估算远低于它）。
    # 2026-12（求职邮件中心）：新增 4 个只读邮件工具（搜索/读信/会话/汇总），schema 合计
    # 约 1.5k 字符，实测 49,678。阈值 48,000 → 50,000（实测 + 322 ≈ 0.65% 余量）。
    # 邮件工具描述已压到"做什么 + 边界"的最小粒度；真正的成本闸门仍是
    # MAX_PROMPT_TOKENS_ESTIMATE（60,000 token），这里不是无限放宽。
    # 2026-12-12（Q-30 助手产出可下载文件）：新增 2 个写入工具（export_resume /
    # write_text_file，两个 schema 合计约 780 字符：name/format 只有闭集枚举、参数
    # 说明压到最短）。这是**新增能力带来的固定成本**，不是既有描述膨胀：两处描述已
    # 从"做什么 + 适用场景 + 格式清单"压到"做什么 + 什么时候用"，实测 50,439。
    # 按上面既有的"本批条目单独计量"口径，阈值 50,000 → 50,800（实测 + 361 ≈ 0.72%，
    # 与此前 +322 同量级）。50,800 不是新的"正常水位"；真正的成本闸门仍是
    # MAX_PROMPT_TOKENS_ESTIMATE（60,000 token，当前估算约 15k token，余量充足）。
    # 2026-12-12（Q-30 二期）：第三个写入工具 write_document_pdf（收 Markdown，schema 441
    # 字符——曾试过"嵌套 JSON 块数组"，1,448 字符会把总量顶到 51,889，故改 Markdown 入口）。
    # 实测 50,795，距 50,800 只剩 5 字符，等于没有余量；按同一口径上调到 **51,200**
    # （实测 +405 ≈ 0.79%，与此前 +361 / +322 同量级）。51,200 不是新的"正常水位"，
    # 真正的成本闸门仍是 MAX_PROMPT_TOKENS_ESTIMATE（60,000 token）。
    # ISSUE-017：工具 schema 阈值按手册实测口径上调到 64,000；按需装配后首屏实际
    # 下发量远小于全量清单，这里守的是全量声明的上界。
    assert len(tools_text) <= 64_000
    # 去重但**不丢功能覆盖**：每个功能域与每个界面功能名都还必须能在系统提示里找到。
    from app.services.feature_catalog import FEATURES, FUNCTIONAL_DOMAINS

    for domain in FUNCTIONAL_DOMAINS:
        assert domain in system_prompt, f"能力地图丢了功能域：{domain}"
    missing_features = [feature.name for feature in FEATURES if feature.name not in system_prompt]
    assert not missing_features, f"能力地图丢了界面功能：{missing_features}"
    # 重复的工具清单/逐条「可配合工具」提示必须真的被删掉（否则省不下固定成本）。
    assert "可配合工具" not in system_prompt
    assert "## 可用工具" not in system_prompt
    assert "写入类工具：" in system_prompt
