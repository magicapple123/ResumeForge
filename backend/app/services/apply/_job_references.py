# SPDX-License-Identifier: Apache-2.0
"""「仅投递队列」隐藏岗位的孤儿判定与清理（ISSUE-005）。

从 ``_queue.py`` 拆出：参考表清单 + 清理动作体积不小，单独成模块避免投递队列主文件越过
500 行预算。只服务于「从队列移除条目」这一条路径：隐藏岗位且无任何业务记录引用时，连
同自动数据一起清掉；有引用或可见岗位一律保留。
"""

from __future__ import annotations

from sqlalchemy.orm import Session

from ...models.apply import ApplyTaskItem, JobMatchAnalysis
from ...models.company_research import CompanyResearchRun
from ...models.external_resume import ExternalResume
from ...models.interview import InterviewSession
from ...models.interview_experience import InterviewExperience
from ...models.interview_review_record import InterviewReviewRecord
from ...models.job import Job
from ...models.job_seen import JobSeen
from ...models.knowledge_entry import KnowledgeEntry
from ...models.question_bank_record import QuestionBankRecord
from ...models.referral import Referral
from ...models.reminder import Reminder
from ...models.resume import ResumeRecord
from ...models.resume_delivery import ResumeDeliveryRecord
from ...models.resume_suggestion_history import ResumeSuggestionHistory
from ...models.share_package import SharePackage
from ...models.tracker import ApplicationTrack

# 以 ``job_id`` 为外键的业务表：任一存在指向本岗位的行即视为有引用，保留岗位。
_REFERENCED = [
    (ApplyTaskItem, ApplyTaskItem.job_id),
    (ApplicationTrack, ApplicationTrack.job_id),
    (ResumeRecord, ResumeRecord.job_id),
    (ExternalResume, ExternalResume.job_id),
    (InterviewSession, InterviewSession.job_id),
    (InterviewExperience, InterviewExperience.job_id),
    (InterviewReviewRecord, InterviewReviewRecord.job_id),
    (QuestionBankRecord, QuestionBankRecord.job_id),
    (KnowledgeEntry, KnowledgeEntry.job_id),
    (Referral, Referral.job_id),
    (Reminder, Reminder.job_id),
    (CompanyResearchRun, CompanyResearchRun.job_id),
    (SharePackage, SharePackage.job_id),
    (ResumeDeliveryRecord, ResumeDeliveryRecord.job_id),
    (ResumeSuggestionHistory, ResumeSuggestionHistory.job_id),
]


def job_has_references(db: Session, job_id: int) -> bool:
    """该岗位是否被任何业务记录引用。"""
    for model, column in _REFERENCED:
        if db.query(model.id).filter(column == job_id).first() is not None:
            return True
    return False


def cleanup_queue_only_job(db: Session, job: Job) -> None:
    """隐藏岗位且无引用时，清掉它的自动数据（匹配分析 / 浏览记录）和 job 行。

    调用方必须先 flush 掉指向该岗位的队列条目；本函数不判断 ``queue_only`` / 引用，由调用方
    决定要不要进来。
    """
    db.query(JobMatchAnalysis).filter(JobMatchAnalysis.job_id == job.id).delete()
    db.query(JobSeen).filter(JobSeen.job_id == job.id).delete()
    db.delete(job)


__all__ = ["cleanup_queue_only_job", "job_has_references"]
