# SPDX-License-Identifier: Apache-2.0
"""#46 面试速览与抽题自测：知识库条目的分桶组装与题库筛选。

与 ``knowledge_service`` 的 CRUD / 列表口径分开：这里只做"按业务视角重组已有条目"，
不写库；摘要形状仍由 ``knowledge_service.knowledge_entry_summary`` 统一组装，避免两处漂移。
"""

from sqlalchemy import func
from sqlalchemy.orm import Session

from ..models.knowledge_entry import KnowledgeEntry
from ..schemas.knowledge import KnowledgeOverviewGroup
from . import trash

#: 面试速览分桶：分类 → 桶 key。公司调研 / 面经 / 问答卡各取摘要与要点。
_OVERVIEW_CATEGORY_BUCKETS: tuple[tuple[str, str], ...] = (
    ("company_research", "公司信息"),
    ("interview_review", "面经"),
    ("quiz", "面试问答"),
)
#: 反问条目用标签「反问」识别（不另立分类）。
_FOLLOWUP_TAG = "反问"


def interview_overview(
    db: Session, *, company: str = "", per_bucket: int = 3
) -> list[KnowledgeOverviewGroup]:
    """#46 面试速览：按公司聚合，四个桶各取前 ``per_bucket`` 条，只下摘要/要点视图。

    不新增表；桶内排序与列表口径一致（updated_at 倒序、id 倒序）。公司名可空，空串 = 全库。
    返回的就是响应契约 ``KnowledgeOverviewGroup``（不是"长得像它的 dict"）：形状只有一份，
    接口层直接把它交给 ``KnowledgeOverviewOut``，不用再做一次字段名对齐。
    """
    # 延迟取摘要组装：避免与 knowledge_service 形成模块级循环导入。
    from .knowledge_service import knowledge_entry_summary

    query = db.query(KnowledgeEntry).filter(trash.live_only(KnowledgeEntry))
    if company.strip():
        query = query.filter(KnowledgeEntry.company == company.strip())
    entries = query.order_by(KnowledgeEntry.updated_at.desc(), KnowledgeEntry.id.desc()).all()
    groups: list[KnowledgeOverviewGroup] = []
    for key, category in _OVERVIEW_CATEGORY_BUCKETS:
        bucket = [entry for entry in entries if entry.category == category][:per_bucket]
        groups.append(
            KnowledgeOverviewGroup(
                key=key, items=[knowledge_entry_summary(entry) for entry in bucket]
            )
        )
    followups = [entry for entry in entries if _FOLLOWUP_TAG in (entry.tags or [])][:per_bucket]
    groups.append(
        KnowledgeOverviewGroup(
            key="followup", items=[knowledge_entry_summary(entry) for entry in followups]
        )
    )
    return groups


def quiz_cards(db: Session, *, limit: int = 20, shuffle: bool = True) -> list[KnowledgeEntry]:
    """#46 抽题自测：有题干（``question`` 非空）的条目，答案复用正文。

    ``shuffle=True``（默认）随机打散，连开两轮顺序不同；``False`` 回到更新时间倒序。
    打散只在服务端组装侧使用，API 不暴露该参数。
    """
    query = db.query(KnowledgeEntry).filter(
        trash.live_only(KnowledgeEntry), KnowledgeEntry.question != ""
    )
    if shuffle:
        query = query.order_by(func.random())
    else:
        query = query.order_by(KnowledgeEntry.updated_at.desc(), KnowledgeEntry.id.desc())
    return query.limit(max(1, limit)).all()


__all__ = ["interview_overview", "quiz_cards"]
