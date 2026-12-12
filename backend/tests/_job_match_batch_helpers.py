# SPDX-License-Identifier: Apache-2.0
"""岗位批量匹配测试的共享夹具与构造器（供 background 与 api 两个测试文件复用）。"""

from app.models.job import JOB_STATUS_OPEN, Job
from app.services.job.job_match_batch import BatchMatchInput
from app.services.profile.entry_store import upsert_entry


def _seed_profile(db_session) -> None:
    """资料自 F2 起落在新模型：批量匹配读全量新资料（旧 user_profile 已退役）。"""
    upsert_entry(db_session, "basic_info", values={"basic_info.name": "张示例"})
    upsert_entry(db_session, "summary", values={"summary.content": "Python 后端开发"})


def _job(db_session, title: str = "后端开发") -> Job:
    job = Job(
        title=title,
        company="示例公司",
        status=JOB_STATUS_OPEN,
        description="负责 Python 服务开发",
        requirements="熟悉 Python",
    )
    db_session.add(job)
    db_session.commit()
    db_session.refresh(job)
    return job


def _input(job_id: int, title: str = "后端开发") -> BatchMatchInput:
    return BatchMatchInput(
        job_id=job_id,
        job_title=title,
        company="示例公司",
        payload={"title": title},
        profile_text="Python",
        resume_text="",
        existing_result=None,
        existing_model="",
    )
