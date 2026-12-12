# SPDX-License-Identifier: Apache-2.0
"""题库生成的材料准备：**唯一实现**，同步端点与 Q-10 任务 handler 共用。

为什么必须下沉到这里：同一份准备逻辑（按 id 解析岗位正文 / 简历正文 / 事实台账、截断
超长上下文、拼 notes）原本只长在 ``api/interview_question_routes.py`` 的路由闭包里。
Q-10 把题库改成服务端任务后，handler 需要**一模一样**的材料准备——照着复制一份是最容易
出错的写法：两边的截断上限、``include_profile`` 对台账的影响、简历 404 的文案会慢慢漂移，
而用户看到的是"同样的输入，任务化之后的题库变了个样"。

因此这里的规则逐条对齐原路由（含响应字段的口径）：

- ``job_text`` / ``resume_text`` 是**显式覆盖值**，优先级高于按 id 解析（导出/粘贴场景）；
- 显式给了 ``job_text`` 时，响应里的 ``job_id`` 置空、``job_title`` 记「临时岗位」——
  用户自带正文时，"这份题库属于哪个岗位记录"就不该再指回记录；
- ``include_profile=False`` 只影响台账（``claims_json`` 置空），岗位与简历照常进提示词
  （Q-28 的决定）；
- 超长材料的截断与"仅使用前 N 字"的 note 由本函数统一产出，调用方直接拼进响应。

``close_session``：同步路由在模型调用前放掉连接（模型要跑十几秒），任务 handler 的会话
归任务运行时所有，不能在这里关。默认值与路由现有行为一致。
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

from fastapi import HTTPException
from sqlalchemy.orm import Session

from ...models.job import Job
from ..profile.profile_relevance import build_job_prompt_text
from ..resume import document_io
from ..resume.document_view import document_text
from .interview_context import _claims_json, resume_record_or_none

MAX_JOB_CONTEXT_FOR_INTERVIEW = 6_000
MAX_RESUME_CONTEXT_FOR_QUESTION_BANK = 50_000
RESUME_NOT_FOUND_DETAIL = "简历记录不存在或已被删除"
TEMP_JOB_TITLE = "临时岗位"

__all__ = [
    "MAX_JOB_CONTEXT_FOR_INTERVIEW",
    "MAX_RESUME_CONTEXT_FOR_QUESTION_BANK",
    "RESUME_NOT_FOUND_DETAIL",
    "QuestionBankPrep",
    "prepare_question_bank",
]


@dataclass(frozen=True)
class QuestionBankPrep:
    """题库生成要用的全部输入（材料已截断、标题已取成字符串）。

    响应字段也一并带上：调用方在准备单元结束时就要连同会话一起放掉，之后再按属性读
    ORM 实例会把已 detached 的对象当活对象用。
    """

    job_id: int | None
    job_title: str
    company: str
    resume_id: int | None
    resume_title: str
    job_text: str
    resume_json: str
    claims_json: str
    requirements: str
    per_type: str
    difficulty: str
    include_profile: bool
    existing_questions: list[str]
    notes: tuple[str, ...]


def _job_context_text(db: Session, job_id: int | None) -> str:
    """按岗位 id 取 JD 文本（与 ``api/interview_shared._job_text`` 同口径）。"""
    if job_id is None:
        return ""
    job = db.get(Job, job_id)
    if job is None:
        return ""
    return build_job_prompt_text(job, MAX_JOB_CONTEXT_FOR_INTERVIEW)


def prepare_question_bank(
    db: Session,
    *,
    job_id: int | None,
    resume_id: int | None,
    job_text: str = "",
    resume_text: str = "",
    resume_title: str = "",
    requirements: str = "",
    per_type: str = "normal",
    difficulty: str = "",
    include_profile: bool = True,
    existing_questions: Sequence[str] | None = None,
    close_session: bool = True,
) -> QuestionBankPrep:
    """读齐题库生成的材料、截断超长上下文、拼好 notes。

    简历记录不存在时抛 ``HTTPException(404)``——与同步端点同一个状态码与文案；任务
    handler 把它翻成 ``AiTaskHandlerError``（同一个句子，用户看到的提示不变）。
    """
    job = db.get(Job, job_id) if job_id else None

    record = None
    resume_json = resume_text
    if resume_id is not None:
        record = resume_record_or_none(db, resume_id)
        if record is None:
            raise HTTPException(status_code=404, detail=RESUME_NOT_FOUND_DETAIL)
        resume_json = document_text(document_io.document_for_record(db, record)[0])

    if job_text:
        resolved_job_text = job_text
    elif job is not None:
        resolved_job_text = build_job_prompt_text(job, MAX_JOB_CONTEXT_FOR_INTERVIEW)
    else:
        # 没有岗位记录时按简历挂的岗位兜底（与同步端点逐字一致）。
        resolved_job_text = _job_context_text(db, record.job_id if record is not None else None)

    notes: list[str] = []
    if len(resolved_job_text) > MAX_JOB_CONTEXT_FOR_INTERVIEW:
        resolved_job_text = resolved_job_text[:MAX_JOB_CONTEXT_FOR_INTERVIEW]
        notes.append(f"岗位材料较长，本次仅使用前 {MAX_JOB_CONTEXT_FOR_INTERVIEW} 字")
    if len(resume_json) > MAX_RESUME_CONTEXT_FOR_QUESTION_BANK:
        resume_json = resume_json[:MAX_RESUME_CONTEXT_FOR_QUESTION_BANK]
        notes.append(f"简历材料较长，本次仅使用前 {MAX_RESUME_CONTEXT_FOR_QUESTION_BANK} 字")

    # 不参考个人资料时：事实台账 JSON 不进提示词（空串由模板兜底成提示文字）。
    claims_json = _claims_json(db) if include_profile else ""

    existing = [str(item).strip() for item in (existing_questions or []) if str(item).strip()]
    prep = QuestionBankPrep(
        # 用户自带岗位正文时，"这份题库属于哪个岗位"不该再指回记录。
        job_id=job.id if job is not None and not job_text else None,
        job_title=TEMP_JOB_TITLE if job_text else (job.title if job is not None else ""),
        company=job.company if job is not None and not job_text else "",
        resume_id=resume_id,
        resume_title=record.title if record is not None else resume_title,
        job_text=resolved_job_text,
        resume_json=resume_json,
        claims_json=claims_json,
        requirements=requirements,
        per_type=per_type,
        difficulty=difficulty,
        include_profile=include_profile,
        existing_questions=existing,
        notes=tuple(notes),
    )
    if close_session:
        # 模型调用要十几秒，不该一直占着 SQLite 连接。
        db.close()
    return prep
