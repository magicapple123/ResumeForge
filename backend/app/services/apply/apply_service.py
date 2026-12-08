# SPDX-License-Identifier: Apache-2.0
"""投递台业务逻辑：配置、队列、准入、简历/招呼语解析、回写与记录。

设计要点（决定它为什么长这样）：

- **准入闸门只认一处**：能不能自动投、要不要逐条确认，全部通过 ``models.apply``
  的 ``admission_of`` / ``requires_confirmation`` 判断，本模块**不再另写一份**映射。
- **队列去重是第一道闸**：同一岗位在队列里只能有一条（数据库唯一约束 + 这里的显式 409）。
- **记录只保存展示快照**，不含任何完整个人资料；招呼语按"记全文但截断到上限"处理。

实现按职责拆到 ``_base``（常量/异常/通用剪裁）、``_config``（配置）、``_match``（匹配结论）、
``_queue``（队列与简历/招呼语）、``_records``（回写与记录）、``_tasks``（任务批次）、
``_site_browser``（站点与浏览器）；本文件只做对外门面，重新导出公共符号。
"""

from ...schemas.apply import ApplyConfigIn, ApplyTaskCreate  # noqa: F401 - 历史导出
from ..browser.browser_manager import BrowserManager  # noqa: F401 - 历史导出
from ._base import (
    ACTIVE_TASK_STATUSES,
    APPLY_CONFIG_KEY,
    COLLECT_CONFIG_KEY,
    ApplyBadRequest,
    ApplyConflict,
    ApplyNotFound,
    ApplyServiceError,
    ApplyUnprocessable,
    _clip_greeting,  # noqa: F401 - 历史导出
)
from ._config import (
    collect_config_out,
    config_out,
    get_apply_config,
    get_collect_config,
    save_apply_config,
    save_collect_config,
)
from ._match import delete_match, latest_match, persist_match, persist_match_in_new_session
from ._queue import (
    add_to_queue,
    build_apply_data,
    count_queue,
    job_apply_site,  # noqa: F401 - 历史导出
    list_queue,
    queue_overview,
    remove_queue_item,
    reorder_queue,
    resolve_greeting,
    resolve_resume,
    unsupported_site_message,  # noqa: F401 - 历史导出
    update_queue_item,
)
from ._records import (
    daily_success_count,
    delete_record,
    delete_record_batch,
    list_batch_items,
    list_record_batches,
    list_records,
    mark_queue_done,
    record_batch_page,
    select_retryable_items,
    write_back_job_status,
)
from ._site_browser import (
    browser_status,
    collect_filter_options,
    current_site,
    current_site_key,
    default_entry_url,
    get_browser_manager,
    list_sites,
    open_browser_url,
    refresh_browser,
    reset_browser_manager,
    restart_browser,
    start_browser,
    stop_browser,
    test_collect_filters,
)
from ._site_browser_dock import dock_browser
from ._tasks import (
    create_apply_task,
    create_backfill_task,
    create_collect_task,
    current_task,
    fail_orphaned_tasks,
    get_task_detail,
    list_apply_tasks,
    list_apply_tasks_page,
    list_task_items,
)
from .resume_link import (
    ResumePlan,
    external_names,
    resume_plan,
    stored_link,
)

__all__ = [
    "ACTIVE_TASK_STATUSES",
    "APPLY_CONFIG_KEY",
    "COLLECT_CONFIG_KEY",
    "ApplyBadRequest",
    "ApplyConflict",
    "ApplyNotFound",
    "ApplyServiceError",
    "ApplyUnprocessable",
    "ResumePlan",
    "add_to_queue",
    "browser_status",
    "build_apply_data",
    "collect_config_out",
    "config_out",
    "create_apply_task",
    "create_backfill_task",
    "create_collect_task",
    "current_site",
    "current_site_key",
    "collect_filter_options",
    "current_task",
    "daily_success_count",
    "default_entry_url",
    "delete_match",
    "delete_record",
    "delete_record_batch",
    "dock_browser",
    "external_names",
    "fail_orphaned_tasks",
    "get_apply_config",
    "get_browser_manager",
    "get_collect_config",
    "count_queue",
    "queue_overview",
    "get_task_detail",
    "list_apply_tasks",
    "list_apply_tasks_page",
    "list_task_items",
    "latest_match",
    "list_batch_items",
    "list_queue",
    "list_record_batches",
    "record_batch_page",
    "list_records",
    "list_sites",
    "mark_queue_done",
    "open_browser_url",
    "refresh_browser",
    "restart_browser",
    "persist_match",
    "persist_match_in_new_session",
    "remove_queue_item",
    "reorder_queue",
    "reset_browser_manager",
    "resolve_greeting",
    "resume_plan",
    "select_retryable_items",
    "stored_link",
    "resolve_resume",
    "save_apply_config",
    "save_collect_config",
    "start_browser",
    "stop_browser",
    "test_collect_filters",
    "update_queue_item",
    "write_back_job_status",
]
