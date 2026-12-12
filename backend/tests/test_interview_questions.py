# SPDX-License-Identifier: Apache-2.0
"""R-11 面试全流程辅助：题库三类分组、答题思路、反向优化只出建议不改正文。

重点验证三条硬约束：
1. 题库三类（基础/项目深挖/反问 HR）分组正确、即时生成不落库；
2. 未配置模型时接口返回清晰中文错误（不伪造结果）；
3. 反向优化只产出 ``ResumeSuggestion`` 建议列表，**不直接改写简历正文**。

HTTP 接口层用例（未配置模型 / 422 / 外部简历 / 内部记录优先等契约）见
``test_interview_questions_endpoints.py``。
"""

import json

import pytest
from app.schemas.resume import ResumeContent
from app.services.interview.interview_questions import (
    analyze_question,
    generate_question_answer,
    generate_question_bank,
    optimize_resume,
    parse_analysis,
    parse_question_answer,
    parse_question_bank,
)
from app.services.llm.base import LLMError

_BANK_JSON = json.dumps(
    {
        "基础题": [
            {"question": "请自我介绍", "purpose": "考察表达", "answer_hint": "按 STAR 展开"},
            {"question": "为什么想来", "purpose": "考察动机", "answer_hint": "结合 JD"},
        ],
        "项目深挖题": [
            {"question": "交易系统难点", "purpose": "考察取舍", "answer_hint": "说清个人边界"},
        ],
        "反问HR题": [
            {"question": "团队如何协作", "purpose": "了解团队", "answer_hint": "问成长路径"},
        ],
        "无关键": [{"question": "不该出现", "purpose": "x", "answer_hint": "y"}],
    },
    ensure_ascii=False,
)

_ANALYSIS_JSON = json.dumps(
    {
        "framework": "用 STAR 结构：先说结论，再讲行动与结果",
        "key_points": ["先明确指标", "拆解到个人贡献"],
        "follow_up": ["这个数字怎么来的"],
        "pitfalls": ["不要只讲团队成果"],
    },
    ensure_ascii=False,
)

_ANSWER_JSON = json.dumps(
    {
        "answer": "我会先介绍我在交易系统里负责的撮合引擎，再说明如何通过内存队列把吞吐提升 40%。",
        "key_points": ["先亮结论", "拆到个人贡献", "给出可验证的数字"],
        "sample_phrasing": "以我在 X 项目里的角色为例，我负责……最终把 Y 指标提升到 Z。",
    },
    ensure_ascii=False,
)


class _FakeProvider:
    def __init__(self, reply: str) -> None:
        self.reply = reply
        self.calls = 0
        # 记下每次请求的消息，便于断言"简历正文真的进了提示词"（Q3 的外部简历分支）。
        self.messages: list[list[dict]] = []

    async def chat(self, messages, *, thinking: bool = True):
        self.calls += 1
        self.messages.append(list(messages))
        return self.reply


def _resume_content() -> ResumeContent:
    return ResumeContent(
        name="张三",
        summary="3 年后端开发",
        projects=[
            {
                "name": "交易系统",
                "role": "主导",
                "tech_stack": ["Go", "MySQL"],
                "description": ["负责撮合引擎"],
                "highlights": ["吞吐提升 40%"],
            }
        ],
    )


def _bank_json_with(count: int) -> str:
    """每类造 ``count`` 道题，便于校验题量档位的截断边界。"""

    def items(prefix: str) -> list[dict[str, str]]:
        return [
            {"question": f"{prefix}第{i}题", "purpose": "考察", "answer_hint": "提示"}
            for i in range(count)
        ]

    return json.dumps(
        {
            "基础题": items("基础"),
            "项目深挖题": items("深挖"),
            "反问HR题": items("反问"),
        },
        ensure_ascii=False,
    )


# ===== 题库三类分组（纯解析） =====


def test_parse_question_bank_groups_three_types_and_drops_noise():
    groups = parse_question_bank(json.loads(_BANK_JSON))
    assert [group.type for group in groups] == ["基础题", "项目深挖题", "反问HR题"]
    by_type = {group.type: group.questions for group in groups}
    assert len(by_type["基础题"]) == 2
    assert len(by_type["项目深挖题"]) == 1
    assert len(by_type["反问HR题"]) == 1


def test_parse_question_bank_drops_items_without_question():
    groups = parse_question_bank({"基础题": [{"purpose": "没有题目"}]})
    assert groups[0].questions == []


# ===== 题库生成 =====


async def test_generate_question_bank_returns_three_groups():
    provider = _FakeProvider(_BANK_JSON)
    result = await generate_question_bank(
        provider, job_text="后端开发 JD", resume_json="{}", claims_json=""
    )
    assert [group.type for group in result["groups"]] == ["基础题", "项目深挖题", "反问HR题"]
    assert any(group.questions for group in result["groups"])


async def test_generate_question_bank_per_type_counts_few_normal_many():
    """三档题量：few=3、normal=5、many=8，many 顶到 ``MAX_QUESTION_BANK_PER_TYPE`` 上限。"""
    for per_type, expected in (("few", 3), ("normal", 5), ("many", 8)):
        provider = _FakeProvider(_bank_json_with(10))
        result = await generate_question_bank(
            provider,
            job_text="后端开发 JD",
            resume_json="{}",
            claims_json="",
            per_type=per_type,
        )
        assert [len(group.questions) for group in result["groups"]] == [
            expected,
            expected,
            expected,
        ]


async def test_generate_question_bank_prompt_carries_requirements_difficulty_existing():
    """补充要求、难度、已有题目都要真的进提示词；normal 档目标题数为 5。"""
    provider = _FakeProvider(_BANK_JSON)
    await generate_question_bank(
        provider,
        job_text="后端开发 JD",
        resume_json="{}",
        claims_json="台账",
        requirements="多问量化结果与项目取舍",
        difficulty="困难",
        existing_questions=["已有题 A", "已有题 B"],
    )
    prompt = provider.messages[-1][-1]["content"]
    assert "多问量化结果与项目取舍" in prompt
    assert "困难" in prompt
    assert "已有题 A" in prompt
    assert "已有题 B" in prompt
    assert "每类 5 题" in prompt


async def test_generate_question_bank_drops_ledger_when_profile_disabled():
    """``include_profile=False`` 时台账 JSON 片段不进提示词；True 时照常带入。"""
    ledger = '{"interview_details": "脱敏台账条目XYZ"}'
    provider = _FakeProvider(_BANK_JSON)
    await generate_question_bank(
        provider,
        job_text="后端开发 JD",
        resume_json="{}",
        claims_json=ledger,
        include_profile=False,
    )
    prompt = provider.messages[-1][-1]["content"]
    assert "脱敏台账条目XYZ" not in prompt

    provider2 = _FakeProvider(_BANK_JSON)
    await generate_question_bank(
        provider2,
        job_text="后端开发 JD",
        resume_json="{}",
        claims_json=ledger,
        include_profile=True,
    )
    prompt2 = provider2.messages[-1][-1]["content"]
    assert "脱敏台账条目XYZ" in prompt2


async def test_generate_question_bank_raises_when_empty():
    provider = _FakeProvider(json.dumps({}))
    with pytest.raises(LLMError):
        await generate_question_bank(provider, job_text="", resume_json="", claims_json="")


# ===== 答题思路 =====


async def test_analyze_question_returns_framework_and_points():
    provider = _FakeProvider(_ANALYSIS_JSON)
    result = await analyze_question(provider, question="这个指标怎么算的", context="")
    assert result.question == "这个指标怎么算的"
    assert "STAR" in result.framework
    assert result.key_points
    assert result.follow_up


def test_parse_analysis_rejects_empty_result():
    with pytest.raises(LLMError):
        parse_analysis({}, "空问题")


# ===== 单题参考答案 =====


async def test_generate_question_answer_returns_answer_key_points_and_phrasing():
    provider = _FakeProvider(_ANSWER_JSON)
    result = await generate_question_answer(
        provider,
        question="讲讲你的项目难点",
        job_payload="后端开发 JD",
        resume_text="交易系统",
    )
    assert result.question == "讲讲你的项目难点"
    assert "撮合引擎" in result.answer
    assert result.key_points
    assert result.sample_phrasing


def test_parse_question_answer_rejects_empty_result():
    with pytest.raises(LLMError):
        parse_question_answer({}, "空问题")


# ===== 反向优化：只出建议、不改正文 =====


async def test_optimize_resume_returns_suggestions_without_mutating_body():
    resume = _resume_content()
    before = resume.model_dump(mode="json")
    suggestions_json = json.dumps(
        {
            "suggestions": [
                {
                    "priority": "high",
                    "section": "项目经历",
                    "issue": "难点说不清",
                    "suggestion": "补充量化结果与个人边界",
                    "evidence": ["吞吐提升 40%"],
                }
            ]
        },
        ensure_ascii=False,
    )
    provider = _FakeProvider(suggestions_json)
    suggestions = await optimize_resume(
        provider,
        resume=resume,
        job_text="后端开发 JD",
        weaknesses=["项目难点说不清"],
        follow_ups=["指标怎么算的"],
    )
    assert len(suggestions) == 1
    assert suggestions[0].priority == "high"
    assert suggestions[0].suggestion
    # 关键：输入简历正文原样未动。
    assert resume.model_dump(mode="json") == before
