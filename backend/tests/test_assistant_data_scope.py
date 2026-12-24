# SPDX-License-Identifier: Apache-2.0
"""助手「可读取的数据范围」（#4）：10 个范围 + 3 个预设 + 五条数据出网路径。

这是**数据出网边界**（哪些数据能进模型上下文），不是界面过滤。守卫按"漏一条等于
没关"来写，五条路径各至少一条用例：

1. 工具下发与执行：``tool_definitions`` 不再下发、``execute_tool*`` 直接调用被拒
   （防"提示词注入直呼工具名"）；
2. 显式引用上下文：被关范围的 ``job_ref`` / ``resume_ref`` 返回**结构化错误**，
   不是静默忽略；
3. 界面选中上下文：``build_client_context_block`` 丢弃选中项且不带标题；
4. 总览：``get_overview`` 按范围裁剪并返回 ``disabled_scopes``——不能把"关掉"答成
   "0 条"；
5. 系统提示：动态写入"用户关闭了 X/Y"，模型不得承诺查询。

另外钉住：``TOOL_SCOPE`` 覆盖**全部**已注册工具（漏标/重标/未知键即红）、
默认全开与升级前逐项一致、设置 API 的读写与未知键 422、注册表默认值可"恢复默认"。
"""

from __future__ import annotations

import asyncio
import json

import pytest
from app.models.job import Job
from app.models.setting import AppSetting
from app.schemas.assistant_message import (
    AssistantClientContext,
    AssistantClientSelection,
    AssistantMessageCreate,
)
from app.services.assistant.assistant_client_context import build_client_context_block
from app.services.assistant.assistant_context import load_local_context
from app.services.assistant.assistant_system_prompt import build_system_prompt_parts
from app.services.assistant_tools import data_scope, tool_names
from app.services.assistant_tools import policy as tool_policy
from app.services.assistant_tools._registry import (
    execute_tool,
    execute_tool_async,
    tool_definitions,
)
from app.services.assistant_tools.job_tools import _tool_get_overview
from sqlalchemy.orm import Session

ALL = data_scope.DEFAULT_SCOPES

#: 不受范围门禁的工具（``TOOL_SCOPE`` 里值为 ``None``）。**显式清单**：新加一个
#: 不受门禁的工具必须同批改这里，否则"某个工具悄悄变成永远可见"不会有人发现。
UNSCOPED_TOOLS = {
    "get_overview",
    "web_search",
    "research_company",
    "web_extract",
    "list_web_form_fills",
    "get_web_form_fill",
    "list_chat_conversations",
    "get_chat_conversation",
    "task_create",
    "task_status",
    "task_cancel",
    # ISSUE-017 工具按需发现元工具（只读注册表/MCP 元数据）。
    "search_tools",
    "load_tool_schema",
}


def _write_scopes(db: Session, scopes: list[str] | None) -> None:
    """直接写 KV（``None`` = 删行 = 缺键）；API 路径另有自己的用例。"""
    row = db.get(AppSetting, data_scope.SETTING_KEY)
    if scopes is None:
        if row is not None:
            db.delete(row)
    elif row is None:
        db.add(AppSetting(key=data_scope.SETTING_KEY, value=json.dumps(scopes, ensure_ascii=False)))
    else:
        row.value = json.dumps(scopes, ensure_ascii=False)
    db.commit()


@pytest.fixture(autouse=True)
def _clean_scope_setting(db_session: Session):
    """每个用例都从"缺键"这个真实升级态出发，跑完删行，不污染其它用例。"""
    _write_scopes(db_session, None)
    yield
    _write_scopes(db_session, None)


# ===== 1. 归属表本身：覆盖、不重复、键稳定 =====


def test_every_registered_tool_has_exactly_one_home():
    """``TOOL_SCOPE`` 与注册表**双向相等**：漏标（工具没归属）与多标（写了不存在的
    工具名）都会红；值只能是 10 个范围键或 ``None``。"""
    registered = set(tool_names())
    mapped = set(data_scope.TOOL_SCOPE)
    assert registered - mapped == set(), "这些已注册工具没有登记数据范围"
    assert mapped - registered == set(), "TOOL_SCOPE 里登记了不存在的工具"
    unknown = {
        name: scope
        for name, scope in data_scope.TOOL_SCOPE.items()
        if scope not in data_scope.SCOPE_KEYS and scope is not None
    }
    assert unknown == {}, f"未知的范围键：{unknown}"


def test_unscoped_tools_are_exactly_the_documented_set():
    """不受门禁的工具必须是**显式清单**里的那几个（``None`` 不能随手多起来）。"""
    actual = {name for name, scope in data_scope.TOOL_SCOPE.items() if scope is None}
    assert actual == UNSCOPED_TOOLS


def test_scope_keys_and_presets_are_stable():
    """10 个键与 3 个预设是前后端契约（前端文案按这些键取），顺序与成员都钉住。"""
    assert data_scope.SCOPE_KEYS == (
        "jobs",
        "applications",
        "outreach",
        "resumes",
        "external_resumes",
        "profile_claims",
        "materials",
        "knowledge",
        "interview",
        "mail",
    )
    assert set(data_scope.PRESETS) == {"all", "job_loop", "minimal"}
    # Q-17：按钮写着「全部」，就必须真的是全部（含求职邮件）。**默认值**仍不含 mail
    # ——那是"缺键时"的升级口径（见 test_missing_key_means_all_on_except_mail），
    # 与用户主动点「全部」是两件事。
    assert set(data_scope.PRESETS["all"]) == set(data_scope.SCOPE_KEYS)
    assert "mail" in data_scope.PRESETS["all"]
    assert set(data_scope.PRESETS["job_loop"]) == {
        "jobs",
        "applications",
        "outreach",
        "resumes",
        "external_resumes",
        "profile_claims",
    }
    assert set(data_scope.PRESETS["minimal"]) == {"jobs", "resumes"}
    # 每个键都有中文名（结构化错误文案与系统提示直接用它）。
    assert set(data_scope.SCOPE_LABELS) == set(data_scope.SCOPE_KEYS)


# ===== 2. 存储语义：缺键=全开、空数组=全关、未知键忽略 =====


def test_missing_key_means_all_on_except_mail(db_session: Session):
    """升级后的默认：既有 9 个范围全开，新增的 mail 范围默认关闭。"""
    scopes = data_scope.get_enabled_scopes(db_session)
    assert scopes == ALL
    assert "mail" not in scopes
    assert "jobs" in scopes


def test_mail_scope_needs_explicit_enable(db_session: Session):
    """只有用户显式保存含 mail 的数组才打开它（缺键全开不适用于邮件）。"""
    _write_scopes(db_session, [*data_scope.SCOPE_KEYS])
    assert "mail" in data_scope.get_enabled_scopes(db_session)
    _write_scopes(db_session, ["jobs"])
    assert "mail" not in data_scope.get_enabled_scopes(db_session)


def test_empty_array_means_all_off(db_session: Session):
    _write_scopes(db_session, [])
    assert data_scope.get_enabled_scopes(db_session) == frozenset()
    assert len(data_scope.disabled_scopes(data_scope.get_enabled_scopes(db_session))) == 10


def test_unknown_keys_are_ignored_with_warning(db_session: Session, caplog):
    _write_scopes(db_session, ["jobs", "no_such_scope"])
    with caplog.at_level("WARNING"):
        scopes = data_scope.get_enabled_scopes(db_session)
    assert scopes == frozenset({"jobs"})
    assert any("no_such_scope" in record.getMessage() for record in caplog.records)


def test_corrupt_value_falls_back_to_default_without_mail(db_session: Session):
    """坏值按缺键处理：宁可回到"与升级前一致"，也不要一个坏字节把助手锁死；
    mail 仍保持默认关闭（坏值不构成用户开启邮件的授权）。"""
    row = db_session.get(AppSetting, data_scope.SETTING_KEY)
    if row is None:
        row = AppSetting(key=data_scope.SETTING_KEY, value="{not json")
        db_session.add(row)
    else:
        row.value = "{not json"
    db_session.commit()
    scopes = data_scope.get_enabled_scopes(db_session)
    assert scopes == ALL
    assert "mail" not in scopes


def test_preset_of_recognizes_the_three_presets():
    # 「全部」预设含 mail（Q-17）；默认值（9 个范围、不含 mail）因此不再等于「全部」，
    # 反证：拿 DEFAULT_SCOPES 去比对必须落到 custom，而不是被误认成"用户选了全部"。
    assert data_scope.preset_of(frozenset(data_scope.SCOPE_KEYS)) == "all"
    assert data_scope.preset_of(ALL) == "custom"
    assert data_scope.preset_of(frozenset(data_scope.PRESETS["minimal"])) == "minimal"
    assert data_scope.preset_of(frozenset({"jobs"})) == "custom"


# ===== 3. 路径 1：工具下发与执行（默认全开与升级前逐项一致）=====


def _names(ctx) -> set[str]:
    return {item["function"]["name"] for item in tool_definitions(ctx)}


def test_default_scopes_send_exactly_the_same_tools_as_before():
    """缺键（升级后首次运行）时的工具列表 = 升级前可见集合（仅少掉新增的 mail 工具）。"""
    mail_tools = {name for name, scope in data_scope.TOOL_SCOPE.items() if scope == "mail"}
    for relaxed in (False, True):
        for web in (False, True):
            legacy = _names(
                tool_policy.build_context(web_search=web, relaxed=relaxed)  # scopes=None
            )
            with_scopes = _names(
                tool_policy.build_context(web_search=web, relaxed=relaxed, scopes=ALL)
            )
            assert with_scopes == legacy - mail_tools, f"relaxed={relaxed} web={web} 下发集合变了"
            with_mail = _names(
                tool_policy.build_context(web_search=web, relaxed=relaxed, scopes=ALL | {"mail"})
            )
            assert with_mail == legacy, f"relaxed={relaxed} web={web} 开启邮件后不一致"


def test_disabling_a_scope_removes_its_tools():
    ctx = tool_policy.build_context(web_search=True, relaxed=True, scopes=frozenset({"resumes"}))
    names = _names(ctx)
    assert "list_jobs" not in names and "get_job" not in names
    assert "list_materials" not in names
    assert {"list_resumes", "get_resume", "run_resume_quality_check"} <= names
    # 不受门禁的工具仍在（否则全部关闭时连"已关闭"都答不出来）。
    assert {"get_overview", "web_search"} <= names


def test_direct_call_is_refused_even_if_model_ignores_the_tool_list(db_session: Session):
    """提示词注入直呼工具名也过不去：执行层再判一次，且拒绝原因点名范围。"""
    ctx = tool_policy.build_context(scopes=frozenset({"resumes"}))
    result = asyncio.run(execute_tool_async(db_session, "list_jobs", {}, ctx=ctx))
    assert result.changed is False
    assert "工具未获授权" in result.text
    assert "岗位" in result.text and "数据范围" in result.text

    sync_result = execute_tool(db_session, "list_jobs", {}, ctx=ctx)
    assert "数据范围" in sync_result.text


def test_scoped_tool_still_runs_when_its_scope_is_on(db_session: Session):
    """反证的另一半：范围开着时执行层放行（拒绝不是无差别的）。"""
    ctx = tool_policy.build_context(scopes=ALL)
    result = asyncio.run(execute_tool_async(db_session, "list_jobs", {}, ctx=ctx))
    assert "工具未获授权" not in result.text


# ===== 4. 路径 3：界面选中上下文 =====


def _selection(kind: str, item_id: int = 1) -> AssistantClientContext:
    return AssistantClientContext(
        route="/jobs", selected=AssistantClientSelection(type=kind, id=item_id)
    )


def test_client_context_drops_selection_from_disabled_scope(db_session: Session):
    _write_scopes(db_session, [key for key in data_scope.SCOPE_KEYS if key != "jobs"])
    block = build_client_context_block(db_session, _selection("job"))
    assert "已被关闭的数据范围「岗位」" in block
    # 位置线索保留（否则模型失去"用户在哪一页"），但对象内容一个字都不给。
    assert "用户当前所在页面：/jobs" in block
    assert "用户当前选中的岗位" not in block


def test_client_context_keeps_selection_when_scope_is_on(db_session: Session):
    """范围开着时行为与以前一致：只是"查不到"（没有这条记录），不是"被丢弃"。"""
    block = build_client_context_block(db_session, _selection("job", 999_999))
    assert "已被关闭的数据范围" not in block
    assert "查不到" in block


def test_every_selectable_type_has_a_scope():
    """界面选中类型必须都能映射到范围：漏一个就是一个静默的越权出口。"""
    from app.services.assistant.assistant_client_context import SELECTION_MODELS, SELECTION_SCOPES

    assert set(SELECTION_SCOPES) == set(SELECTION_MODELS)
    assert set(SELECTION_SCOPES.values()) <= set(data_scope.SCOPE_KEYS)


# ===== 5. 路径 2：显式引用（job_ref / resume_ref）返回结构化错误 =====


def test_job_ref_in_disabled_scope_is_a_structured_error(db_session: Session):
    _write_scopes(db_session, [key for key in data_scope.SCOPE_KEYS if key != "jobs"])
    payload = AssistantMessageCreate(content="看看这个岗位", job_id=1)
    with pytest.raises(ValueError) as excinfo:
        load_local_context(db_session, payload)
    assert getattr(excinfo.value, "status_code", None) == 409
    assert "岗位" in str(excinfo.value) and "数据范围" in str(excinfo.value)


def test_resume_ref_kind_decides_which_scope_applies(db_session: Session):
    """内部简历与外部简历是两个独立范围：关外部不该连内部一起停用。"""
    _write_scopes(db_session, [key for key in data_scope.SCOPE_KEYS if key != "external_resumes"])
    payload = AssistantMessageCreate(content="看下这份外部简历", resume_ref="external:7")
    with pytest.raises(ValueError) as excinfo:
        load_local_context(db_session, payload)
    assert getattr(excinfo.value, "status_code", None) == 409
    assert "外部简历" in str(excinfo.value)

    inner = AssistantMessageCreate(content="看下这份简历", resume_ref="internal:7")
    with pytest.raises(ValueError) as inner_exc:
        load_local_context(db_session, inner)
    # 内部简历范围开着：不是 409（记录不存在 → 404），说明门禁按 kind 生效。
    assert getattr(inner_exc.value, "status_code", None) == 404


def test_disabled_profile_scope_skips_profile_context(db_session: Session):
    _write_scopes(db_session, [key for key in data_scope.SCOPE_KEYS if key != "profile_claims"])
    blocks, _metadata = load_local_context(db_session, AssistantMessageCreate(content="我是谁"))
    assert all("个人资料" not in block for block in blocks)


# ===== 6. 路径 4：总览裁剪 + disabled_scopes =====


def test_overview_trims_counts_and_reports_disabled_scopes(db_session: Session):
    # 本用例验"关闭某个范围后总览怎么裁剪"：先显式全开（含 mail）作为起点，
    # 否则 mail 的默认关闭会让"没有 disabled_scopes"这条断言从第一天起就是假红。
    _write_scopes(db_session, list(data_scope.SCOPE_KEYS))
    job = Job(title="后端工程师（范围门禁用例）", company="范围门禁公司")
    db_session.add(job)
    db_session.commit()
    try:
        full = json.loads(_tool_get_overview(db_session, {}).text)
        assert full["数量"]["岗位"] >= 1
        assert "disabled_scopes" not in full

        _write_scopes(db_session, [key for key in data_scope.SCOPE_KEYS if key != "jobs"])
        trimmed = json.loads(_tool_get_overview(db_session, {}).text)
        assert "岗位" not in trimmed["数量"], "关掉范围后不能再出现在数量里"
        assert "最近更新的岗位" not in trimmed
        assert "jobs" in trimmed["disabled_scopes"]
        assert "岗位" in trimmed["已关闭的数据范围"]
        # 关键：说明里明确"不是 0 条"，避免模型把"关掉"答成"没有数据"。
        assert "不是 0 条" in trimmed["说明"]
    finally:
        db_session.delete(job)
        db_session.commit()


# ===== 7. 路径 5：系统提示动态写入关闭项 =====


def test_system_prompt_lists_disabled_scopes(db_session: Session):
    # 同上：先显式全开（含 mail）再验"全部开启时不多出这一段"。
    _write_scopes(db_session, list(data_scope.SCOPE_KEYS))
    enabled = build_system_prompt_parts(db_session)["base"]
    assert "本轮数据范围" not in enabled, "全部开启时不应多出这一段（默认提示逐字不变）"

    _write_scopes(db_session, ["resumes"])
    base = build_system_prompt_parts(db_session)["base"]
    assert "本轮数据范围" in base
    assert "岗位" in base and "资料箱" in base
    assert "不要为这些范围承诺" in base


# ===== 8. 设置 API：读、写、未知键 422、恢复默认 =====


def test_settings_api_reads_existing_scopes_on_and_mail_off_by_default(client):
    """升级后默认：既有 9 个范围全开，求职邮件仍关闭，等用户显式开启。

    Q-17 之后「全部」预设包含 mail，所以**默认态不再等于「全部」**——接口如实返回
    `custom`（用户没选过任何预设）。这不是回归：断言的重点仍是"9 个开、mail 关"。
    """
    response = client.get("/api/settings/assistant-data-scope")
    assert response.status_code == 200
    body = response.json()
    assert body["preset"] == "custom"
    assert set(body["scopes"]) == set(data_scope.SCOPE_KEYS) - {"mail"}
    assert "mail" not in body["scopes"]
    assert body["scope_keys"] == list(data_scope.SCOPE_KEYS)
    assert {item["key"] for item in body["presets"]} == {"all", "job_loop", "minimal"}


def test_settings_api_put_persists_and_round_trips(client):
    response = client.put(
        "/api/settings/assistant-data-scope", json={"scopes": ["jobs", "resumes"]}
    )
    assert response.status_code == 200
    assert response.json()["preset"] == "minimal"
    assert client.get("/api/settings/assistant-data-scope").json()["scopes"] == ["jobs", "resumes"]


def test_settings_api_rejects_unknown_scope_with_422(client):
    response = client.put(
        "/api/settings/assistant-data-scope", json={"scopes": ["jobs", "chat_history"]}
    )
    assert response.status_code == 422
    # 拒绝之后不得写库：仍是"9 个开、mail 关"的出厂默认（Q-17 起该状态是 custom）。
    assert client.get("/api/settings/assistant-data-scope").json()["preset"] == "custom"


def test_settings_api_allows_empty_list_meaning_all_off(client):
    response = client.put("/api/settings/assistant-data-scope", json={"scopes": []})
    assert response.status_code == 200
    assert response.json()["scopes"] == []
    assert response.json()["preset"] == "custom"


def test_registry_default_is_all_scopes(db_session: Session):
    """注册表出厂值 = 9 个范围全开（「恢复默认」就是回到升级后第一天的样子）。"""
    from app.services import settings_defaults

    assert settings_defaults.default_for(data_scope.SETTING_KEY) == sorted(
        data_scope.DEFAULT_SCOPES
    )
    _write_scopes(db_session, ["jobs"])
    assert sorted(data_scope.get_enabled_scopes(db_session)) == ["jobs"]
