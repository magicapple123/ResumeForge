# SPDX-License-Identifier: Apache-2.0
"""求职进度：一家公司一个岗位一条记录，随通知往前推进。

投递台记录的是**动作**（这个岗位投出去了、失败了），本模块记录的是**结果**（对方走到哪一步了）。
两者刻意分开：一次投递成功只写一条「已投递」记录，之后的状态变化来自对方发来的通知，
而不是投递行为本身。

设计要点：

- **合并键是归一化后的「公司 + 岗位」**，同一组合只有一条记录，后来的通知覆盖早期的
  「已投递」——这正是漏斗视图成立的前提。归一化只做去空白、统一大小写与全角转半角，
  不做模糊匹配：把两家不同公司合并到一起比留两条重复要糟糕得多。
- **状态只能前进，除非是拒信**。乱序粘贴旧通知（先贴了面试邀请、又贴了三个月前的
  「申请已收到」）不该把进度打回去；而拒信是决定性的，任何时候都覆盖当前状态。
  这条规则收口在 :func:`resolve_status`，界面与接口都从这里取结论。
- **不做推断**：普通自动回执只能落到「已投递」，不能推断出面试或 Offer。识别不出来就
  是「待确认」，由用户自己判断——这是本模块唯一会误导用户的失误来源。
"""
from datetime import date, datetime, time, timedelta

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.vocabulary.tracker import (
    CHANNEL_HEADHUNTER,
    CHANNEL_OTHER,
    CHANNEL_PLATFORM,
    CHANNEL_REFERRAL,
    CHANNEL_UNKNOWN,
    CHANNEL_WEBSITE,
    CHANNELS,
    SOURCE_APPLY,
    SOURCE_MANUAL,
    SOURCE_RECOGNIZED,
    SOURCES,
    STATUS_APPLIED,
    STATUS_ASSESSMENT,
    STATUS_INTERVIEW,
    STATUS_OFFER,
    STATUS_REJECTED,
    STATUS_SCREENING,
    STATUS_UNKNOWN,
    STATUSES,
)

from ..database import Base
from .profile import utcnow

# ===== ① 状态：秋招漏斗的六个阶段 =====
# 词表（``STATUSES`` 与 7 个稳定码）已下沉到 ``app/vocabulary/tracker.py``（D8：契约层
# 不再经由 models 取词表）；这里逐个显式 re-export，既有导入路径不变。

STATUS_LABELS = {
    STATUS_APPLIED: "已投递",
    STATUS_SCREENING: "筛选中",
    STATUS_ASSESSMENT: "测评/笔试",
    STATUS_INTERVIEW: "面试",
    STATUS_OFFER: "Offer",
    STATUS_REJECTED: "已结束",
    STATUS_UNKNOWN: "待确认",
}

# 漏斗推进顺序。**已结束不参与排序**——它不是"比 Offer 更进一步"，而是另一条分支，
# 所以单独走 :func:`resolve_status` 里的判定。
STATUS_RANK = {
    STATUS_UNKNOWN: 0,
    STATUS_APPLIED: 1,
    STATUS_SCREENING: 2,
    STATUS_ASSESSMENT: 3,
    STATUS_INTERVIEW: 4,
    STATUS_OFFER: 5,
}

# 「进行中」的定义：还没走到终态，界面上要突出显示。
ACTIVE_STATUSES = frozenset(
    {STATUS_APPLIED, STATUS_SCREENING, STATUS_ASSESSMENT, STATUS_INTERVIEW}
)

# ===== ② 记录来源 =====
# 词表已下沉到 ``app/vocabulary/tracker.py``（D8）；这里逐个显式 re-export。

SOURCE_LABELS = {
    SOURCE_APPLY: "投递台自动记录",
    SOURCE_MANUAL: "手动添加",
    SOURCE_RECOGNIZED: "识别导入",
}

# ===== ②′ 投递渠道（RF-18）：用户自己选的"这份工作从哪来的" =====
# 与 ``source``（记录来源：这一行**怎么进系统的**）是两个维度，不许混用。
# 未知是合法取值且是默认值：不知道就是不知道，宁可留空也不替用户编一个渠道。
# 词表已下沉到 ``app/vocabulary/tracker.py``（D8）；这里逐个显式 re-export。

CHANNEL_LABELS = {
    CHANNEL_UNKNOWN: "未知",
    CHANNEL_REFERRAL: "内推",
    CHANNEL_WEBSITE: "官网",
    CHANNEL_PLATFORM: "招聘平台",
    CHANNEL_HEADHUNTER: "猎头/中介",
    CHANNEL_OTHER: "其他",
}

# ===== ②″ 状态变化事件的来源（RF-18）：谁写的这条事件 =====
# ``user`` = 用户在表单里亲手改的；``system`` = 识别合并 / 投递台自动记录等程序写入。
# 是否"用户确认"单独一列（``user_confirmed``）：识别导入虽然由程序落库，
# 但经过了用户在确认页勾选，与全自动的投递台写入不是一回事。
EVENT_SOURCE_USER = "user"
EVENT_SOURCE_SYSTEM = "system"
EVENT_SOURCES = (EVENT_SOURCE_USER, EVENT_SOURCE_SYSTEM)

EVENT_SOURCE_LABELS = {
    EVENT_SOURCE_USER: "用户手动",
    EVENT_SOURCE_SYSTEM: "系统记录",
}

# ===== ③ 合并结论：让"这次识别改变了什么"能被如实回报 =====
# 只有三种。没有"跳过"——用户取消勾选的条目根本不会进入请求，让服务层再去区分
# "没被选中"和"选中了但没变化"只会把两件不同的事混成一个字段。
MERGE_CREATED = "created"
MERGE_UPDATED = "updated"
MERGE_UNCHANGED = "unchanged"
MERGE_RESULTS = (MERGE_CREATED, MERGE_UPDATED, MERGE_UNCHANGED)

MERGE_LABELS = {
    MERGE_CREATED: "新增记录",
    MERGE_UPDATED: "更新进度",
    MERGE_UNCHANGED: "已是最新，未改动",
}


def status_label(status: str) -> str:
    """面向用户的状态名；未知取值给出中性描述，不猜成「已投递」。"""
    return STATUS_LABELS.get(status, "未知状态")


def resolve_status(current: str, incoming: str) -> str:
    """合并时的状态取舍：**只能前进，拒信除外**。

    - 收到拒信：无条件覆盖（流程已经结束了，之后不该再有任何推送把它复活）。
    - 其它情况：只有不比当前更早的阶段才采纳。乱序粘贴旧通知时保留较新的结论，
      调用方据此把这次识别标成「未改变」而不是当作更新。
    - 当前是「待确认」时任何明确状态都能覆盖它（包括已结束）。
    - 当前已是「已结束」：这是**终态**，非拒信的通知一律不改写（RF-06）。已结束
      不在 ``STATUS_RANK`` 里，是漏斗之外的另一条分支——没有比它"更晚"的阶段，
      乱序旧回执更不可能把它复活。用户确要重开一条已结束的记录，走表单显式编辑
      （``update_track``），那是可追溯的用户动作，不经过自动合并。
    """
    if incoming == STATUS_REJECTED:
        return incoming
    if current == STATUS_REJECTED:
        # 终态语义：拒信之后到来的任何非拒信通知（乱序回执、延迟推送）都不能
        # 把这条记录拉回进行中的阶段。
        return current
    if incoming not in STATUS_RANK:
        return current
    if current not in STATUS_RANK:
        # 当前是待确认或未知：收到的第一个明确状态就是最新结论。
        return incoming
    if STATUS_RANK[incoming] >= STATUS_RANK[current]:
        return incoming
    return current


def is_active(status: str) -> bool:
    """是否仍在流程中（用于统计与高亮）。"""
    return status in ACTIVE_STATUSES


# 「卡住」的判定阈值：进行中的记录超过这么多天**没有发生状态变化**。
#
# 口径（2026-11-10 第 17 条修正）：以前判的是 ``updated_at``，但它会被**任何**编辑刷新
# （改一条备注里的错别字也算）——导入的历史数据更新时间一律很旧，于是"停滞"变成"全部
# 停滞"，这个指标就失去了"找出真正卡住的那几条"的作用。现在的证据优先级：
#
#   1. 状态变化事件表里该记录最新的 ``event_at``（真的改过状态）；
#   2. 没有事件时退回用户填的 ``status_date``（当前状态对应的业务日期）；
#   3. 两者都没有才退回 ``updated_at``（没有时间戳就不该被点名，返回 False）。
#
# **不是**「面试卡住」：它只说明"很久没有推进状态"，至于对方回没回，这个函数不知道。
# 放在领域模型这一层而不是某个路由里：它是关于 ApplicationTrack 的规则，
# ``/api/stats`` 与求职看板必须用同一份（``test_stalled_count_matches_stats_endpoint``
# 钉住两处结论一致）。
STALLED_DAYS = 7

# 期一跟进巡检的两个阈值（与 STALLED_DAYS 同源放在领域模型层，服务层只引用不复制）：
# - 跟进卡：>7 天**没有任何活动**（按 updated_at 判沉默）。它与看板的"停滞"共享同一个
#   天数常量（看板现在看的是"最后一次状态变化"），但**判据不同**：跟进卡要的是"这行
#   彻底没人动过"，看板要的是"状态没推进"；
#   改了 STALLED_DAYS，看板、/api/stats 与巡检候选必须一起变（有守卫钉住）。
# - 确认状态卡：>21 天没有更新。长期不更新多半是用户忘了维护，这时催跟进是拿旧数据
#   制造噪音，先说"请确认状态"才是对的；两类卡互斥（>21 天只出确认卡）。
FOLLOWUP_SILENCE_DAYS = STALLED_DAYS
CONFIRM_SILENCE_DAYS = 21


def parse_business_date(value: str) -> datetime | None:
    """把 YYYY-MM-DD 业务日期解析成当天 0 点（naive）；空串/紧凑写法/写坏的返回 None。

    与 analytics_breakdowns.parse_iso_date、track_events._parse_date 同一判据（都要求
    十字形状）——同一份数据在"停滞判定 / 耗时统计 / 趋势"三处必须得到同一个答案。
    """
    text = (value or "").strip()
    if len(text) != 10 or text[4] != "-" or text[7] != "-":
        return None
    try:
        return datetime.combine(date.fromisoformat(text), time.min)
    except ValueError:
        return None


def last_status_change_at(
    *,
    updated_at: datetime | None,
    status_date: str = "",
    event_at: datetime | None = None,
) -> datetime | None:
    """最后一次**状态变化**的时间：事件 > 用户填的业务日期 > 落库更新时间。

    三个来源的可信度依次下降：事件表是"真的改过状态"的铁证；status_date 是用户填的
    业务日期（可能为空）；updated_at 只能证明"这行被保存过"（改错别字也算），所以
    只在前两者都拿不到时兜底。全部缺失返回 None——没有证据就不点名（不默认卡住）。
    """
    if event_at is not None:
        return event_at
    parsed = parse_business_date(status_date)
    if parsed is not None:
        return parsed
    return updated_at


def is_stalled(
    status: str,
    last_status_change_at: datetime | None,
    now: datetime,
    *,
    days: int = STALLED_DAYS,
) -> bool:
    """进行中、且超过 ``days`` 天没有发生状态变化。

    参数是 :func:`last_status_change_at` 的返回值（事件 > status_date > updated_at）；
    这样"停滞"不会再被一次改备注刷新掉。终态（Offer / 已结束 / 待确认）不叫卡住——
    流程已经走完了，再久没动也只是归档。恰好 ``days`` 天算"还没超"（严格大于才计入），
    与原先 ``updated_at < now - 7d`` 的边界等价。时间缺失时返回 False：没有证据就不点名。
    """
    if not is_active(status) or last_status_change_at is None:
        return False
    return (now - last_status_change_at) > timedelta(days=days)


def normalize_key(value: str) -> str:
    """归一化合并键：去空白、统一大小写、全角转半角。

    只做这几件事是因为它们**不会把不同的东西变成同一个**。加"去掉「有限公司」后缀"
    之类的规则看着聪明，实际会把「XX科技」和「XX科技有限公司」合并——同一家还好，
    但「XX科技」和「XX科技有限公司（上海）」就是两家了，而用户没法撤销一次错误合并。
    """
    text = (value or "").strip()
    # 全角字符（！到～）映射回 ASCII，中文标点不在这个区间，不受影响。
    text = "".join(chr(ord(ch) - 0xFEE0) if "！" <= ch <= "～" else ch for ch in text)
    text = "".join(text.split()).casefold()
    return text[:128]


class ApplicationTrack(Base):
    """一家公司一个岗位的求职进度。"""

    __tablename__ = "application_track"
    __table_args__ = (
        UniqueConstraint("company_key", "title_key", name="uq_application_track_company_title"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    company: Mapped[str] = mapped_column(String(128), default="")
    title: Mapped[str] = mapped_column(String(128), default="")
    # 归一化后的合并键：空白/大小写/全角差异不该产生第二条记录。
    company_key: Mapped[str] = mapped_column(String(128), default="", index=True)
    title_key: Mapped[str] = mapped_column(String(128), default="", index=True)

    status: Mapped[str] = mapped_column(String(24), default=STATUS_APPLIED, index=True)
    # 状态补充说明，例如「二面」「HR 面」「技术面挂了」。状态本身只有六种，
    # 具体到第几轮放在这里，避免状态枚举无限膨胀。
    stage_note: Mapped[str] = mapped_column(String(64), default="")

    # 日期统一用 YYYY-MM-DD 字符串，与资料库既有的日期字段保持一致。
    applied_at: Mapped[str] = mapped_column(String(16), default="")
    # 当前状态对应的日期（通知里写的日期，没有则留空）。
    status_date: Mapped[str] = mapped_column(String(16), default="")

    next_action: Mapped[str] = mapped_column(String(255), default="")
    next_action_date: Mapped[str] = mapped_column(String(16), default="")
    note: Mapped[str] = mapped_column(Text, default="")
    # 状态来源摘录（来自哪封通知/哪句话）。只存简短片段，不存整封邮件。
    evidence: Mapped[str] = mapped_column(Text, default="")
    # 由哪封邮件确认写入（求职邮件中心，迁移 0040）。刻意不加外键：邮件被外部删除后
    # 本记录必须保留，界面上标注「原邮件已删除」；加 SET NULL 会连"来源是哪封"都丢掉。
    # 读侧按 id 查 mail_message，查不到或已墓碑即显示已删除。
    source_mail_message_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)

    # 关联的岗位与简历：删掉之后记录仍要可读，所以 SET NULL + 保留快照字段。
    job_id: Mapped[int | None] = mapped_column(
        ForeignKey("job.id", ondelete="SET NULL"), nullable=True, index=True
    )
    resume_id: Mapped[int | None] = mapped_column(
        ForeignKey("resume_record.id", ondelete="SET NULL"), nullable=True, index=True
    )
    # 外部简历的关联（T6）：用户在别处生成的 PDF / docx 原件（``external_resume``）。
    # 与 ``resume_id`` **互斥**（同一时刻只能说"用的哪一份"），互斥由
    # ``schemas/tracker.py`` 的 ``TrackCreate`` 契约守着，服务层不重复判。
    # 两张表的 id 空间独立、会撞号，所以界面上的值域是复合串 ``internal:3`` /
    # ``external:3``（见前端 ``useTrackResumeSelect``），**不许用裸数字**。
    # 删掉外部简历时 SET NULL：记录与标题快照都要留下，关联消失不等于
    # "当时投的是哪一版"也无从回答。
    external_resume_id: Mapped[int | None] = mapped_column(
        ForeignKey("external_resume.id", ondelete="SET NULL"), nullable=True, index=True
    )
    # 所用简历的标题快照（RF-17 / T6）：**两种来源共用这一列**——
    #
    # - 内部简历（``resume_id``）：取 ``resume_record.title``，随
    #   :func:`app.services.tracker._freeze_linked_resume` 一起冻结；
    # - 外部简历（``external_resume_id``）：取 ``external_resume.name``（用户可改名，
    #   默认是安全化后的原文件名），同一处冻结。
    #
    # 简历/外部简历被删（外键置 NULL）后仍能回答"当时投的是哪一版"。旧行/未关联为
    # 空串，界面如实标注「历史关联」而不是臆造还关联着。清空关联**不清空**这里。
    resume_title: Mapped[str] = mapped_column(String(256), default="")
    # 投递渠道（RF-18）：用户自选的"这份工作从哪来的"。默认未知——历史行一律未知，
    # 不从任何现有字段推断。与 ``source``（记录来源）是两个维度。
    channel: Mapped[str] = mapped_column(String(24), default=CHANNEL_UNKNOWN)
    # 关联链接：这一条对应的入口地址（招聘页 / 网申页 / 会议链接…），由用户自己填。
    # 它是「状态回读」的替代品——不再由程序去门户页猜进度，而是把用户需要的那个链接
    # 留在记录上，点一下就跳过去。空串 = 没填。**不建索引**：只跟随行读取，从不按它查。
    link: Mapped[str] = mapped_column(String(2048), nullable=False, default="")
    source: Mapped[str] = mapped_column(String(16), default=SOURCE_MANUAL)

    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)
    # 软删除时间戳：NULL 表示「没删」。列表查询一律加 `deleted_at IS NULL`，
    # 回收站里则只看非 NULL 的行（见 ``services/trash.py``）。
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class ApplicationTrackEvent(Base):
    """一次状态变化的留痕（RF-18）：真实时间线的最小单元。

    **只对新增的状态变化写**：功能上线之前的旧记录没有历史可回填——从当前状态或
    ``updated_at`` 反推"曾经到过哪一步"就是在编造历史，这里刻意不做。旧行没有事件，
    分析侧据此如实标注覆盖率（见 ``services/track_events.py``）。

    日期有两列、各管一件事：

    - ``event_at``：落库时刻（naive UTC），永远存在，是"这事是什么时候被记录的"。
    - ``status_date``：通知上写的日期 / 用户填的日期，**可能为空**。阶段耗时用
      它来算（两列都有时才有资格参与"通知口径"的间隔），因为它代表业务上真实的
      时间点；``event_at`` 只能代表"什么时候粘贴的"。

    拒信也写事件：终态是时间线上真实发生过的一步，记录它**不会**抹掉之前到过的
    阶段——事件是追加的，状态字段的合并规则（:func:`resolve_status`）管不了这里。
    """

    __tablename__ = "application_track_event"

    id: Mapped[int] = mapped_column(primary_key=True)
    # 进度记录被彻底删除时事件跟着删（CASCADE）：孤儿事件对指标毫无意义。
    track_id: Mapped[int] = mapped_column(
        ForeignKey("application_track.id", ondelete="CASCADE"), nullable=False, index=True
    )
    event_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    status_date: Mapped[str] = mapped_column(String(16), default="")
    source: Mapped[str] = mapped_column(String(16), default=EVENT_SOURCE_SYSTEM)
    user_confirmed: Mapped[bool] = mapped_column(Boolean, default=False)
    from_status: Mapped[str] = mapped_column(String(24), default="")
    to_status: Mapped[str] = mapped_column(String(24), default="")


__all__ = [
    "ACTIVE_STATUSES",
    "ApplicationTrack",
    "CONFIRM_SILENCE_DAYS",
    "FOLLOWUP_SILENCE_DAYS",
    "ApplicationTrackEvent",
    "CHANNELS",
    "CHANNEL_HEADHUNTER",
    "CHANNEL_LABELS",
    "CHANNEL_OTHER",
    "CHANNEL_PLATFORM",
    "CHANNEL_REFERRAL",
    "CHANNEL_UNKNOWN",
    "CHANNEL_WEBSITE",
    "EVENT_SOURCES",
    "EVENT_SOURCE_LABELS",
    "EVENT_SOURCE_SYSTEM",
    "EVENT_SOURCE_USER",
    "MERGE_CREATED",
    "MERGE_LABELS",
    "MERGE_RESULTS",
    "MERGE_UNCHANGED",
    "MERGE_UPDATED",
    "SOURCE_APPLY",
    "SOURCE_LABELS",
    "SOURCE_MANUAL",
    "SOURCE_RECOGNIZED",
    "SOURCES",
    "STALLED_DAYS",
    "STATUSES",
    "STATUS_APPLIED",
    "STATUS_ASSESSMENT",
    "STATUS_INTERVIEW",
    "STATUS_LABELS",
    "STATUS_OFFER",
    "STATUS_RANK",
    "STATUS_REJECTED",
    "STATUS_SCREENING",
    "STATUS_UNKNOWN",
    "is_active",
    "is_stalled",
    "last_status_change_at",
    "parse_business_date",
    "normalize_key",
    "resolve_status",
    "status_label",
]
