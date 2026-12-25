# SPDX-License-Identifier: Apache-2.0
"""ActionSpec → FastAPI 路由（**只生成，不注册**）。

注册位置仍由 ``application_routers.ROUTERS`` 显式决定：本模块不 import application、
不往任何全局 router 挂东西。路由顺序是行为契约（``job_match`` 先于 ``jobs``、
``interview_history`` 先于 ``interview`` 等，见该文件行内注释），自动注册会让这条契约失效。

错误语义与工具侧同源：输入校验失败 / ``ActionError`` 都走 ``ERROR_SEMANTICS``，路由返回
``{"detail": {"code": <tool_error>, "message": ...}}``；工具侧的 ``record["error"]`` 以同一个
token 开头（见 ``ActionError.__str__``）——T28 的奇偶校验据此比对。

**未知参数两侧不同**（有意为之）：GET/DELETE 在 HTTP 边界剥离 ``input_model`` 未声明的
query/path 键（迁移前的 FastAPI handler 就是忽略，不能让一次重构收紧对外契约），
而工具侧仍按 ``extra="forbid"`` 拒绝未知参数。实现见 ``_drop_undeclared``。
"""

from __future__ import annotations

import json
from typing import Any, cast

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.routing import APIRoute
from pydantic import TypeAdapter
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool
from starlette.responses import Response

from .spec import ActionError, ActionOutcome, ActionSpec, HttpRoute, validate_input
from .tool_adapter import to_tool_schema

_QUERY_METHODS = frozenset({"GET", "DELETE"})


def _materialize(response_model: Any, data: Any) -> Any:
    """在 worker 线程里把 ``data`` 需要读的属性**全部读掉**，然后把原对象原样返回。

    为什么必须在这里读：``spec.run`` 拿到的 Session 属于请求，而 SQLAlchemy 的
    relationship / 列属性可能是**懒加载**的——真正触发 SQL 的时刻是"第一次读属性"。
    如果只把 ``run`` 搬进线程池就返回 ORM 对象，FastAPI 在事件循环上做
    ``response_model`` 校验时仍会逐属性读取（= 在事件循环里发 SQL），问题只是从
    "动作体阻塞"变成"响应序列化阻塞"。

    **为什么返回原对象而不是 dumped dict**：``Model.dump_python()`` 会按字段配置丢弃
    被 ``exclude=True`` 的字段（如 ``JobListOut.description``），而 ``has_description``
    这类 ``computed_field`` 是从被丢弃的字段算出来的——返回 dict 后 FastAPI 会拿它重新
    校验成模型，``description`` 回落到默认空串，``has_description`` 就从 true 变成 false
    （这是本改动第一版的真实回归，被 ``test_api_jobs`` 的列表用例抓到）。

    所以这里用 ``TypeAdapter(response_model).validate_python(..., from_attributes=True)``
    做一次**只为触发读取**的校验：结果丢弃，副作用是所有属性都已进 ``__dict__``；随后
    FastAPI 的校验与序列化（含 computed_field、别名、exclude）语义与改动前逐字一致。
    """
    if data is None:
        # 204/空响应：没有可物化的内容，交给 FastAPI 原样处理。
        return None
    if isinstance(data, Response):
        # 已经构造好的响应（409/404 的 JSONResponse、流式响应等）必须原样透传：
        # 动作里"提前返回一个带状态码的响应"是既有契约（如保存冲突 409），
        # 拿 response_model 去校验它只会变成 500。
        return data
    TypeAdapter(response_model).validate_python(data, from_attributes=True)
    return data


def _execute(spec: ActionSpec, response_model: Any, db: Session, raw: dict[str, Any]) -> Any:
    """**整个同步动作阶段**：校验 → 执行 → 物化。只在 worker 线程里调用。

    会话所有权不变：``db`` 仍由 ``Depends(get_db)`` 创建/关闭，本函数只在一个 worker
    线程里串行使用它；``endpoint`` 在 ``await`` 期间不会碰同一个 Session。动作自己
    提交/回滚的事务边界照旧（动作体内的 ``db.commit()`` 仍在这个线程里完成）。
    """
    payload = validate_input(spec, raw)
    outcome = spec.run(db, payload)
    if not isinstance(outcome, ActionOutcome):
        raise ActionError("internal", f"action {spec.name} 的 run 未返回 ActionOutcome")
    return _materialize(response_model, outcome.data)


def _http_error(exc: ActionError) -> HTTPException:
    # W18 QA-4：404 的 detail 与 legacy FastAPI 路由一致为可读中文字符串（不塞 dict）；
    # 其它错误仍保留契约形状 {code, message}（T27/T28 既有守卫）。
    if exc.http_status == 404:
        return HTTPException(status_code=404, detail=exc.message)
    return HTTPException(
        status_code=exc.http_status,
        detail={"code": exc.tool_error, "message": exc.message},
    )


def _query_payload(request: Request) -> dict[str, Any]:
    """query 参数按出现次数归并：重复键变成 list（``?ids=1&ids=2``）。"""
    payload: dict[str, Any] = {}
    for key, value in request.query_params.multi_items():
        if key not in payload:
            payload[key] = value
        elif isinstance(payload[key], list):
            payload[key].append(value)
        else:
            payload[key] = [payload[key], value]
    return payload


def _declared_query_payload(route: HttpRoute, request: Request) -> dict[str, Any]:
    """只取 ``HttpRoute.query_parameters`` 声明的 query 参数（非 GET/DELETE 用）。"""
    if not route.query_parameters:
        return {}
    names = set(route.query_parameters)
    return {key: value for key, value in _query_payload(request).items() if key in names}


async def _request_payload(route: HttpRoute, request: Request) -> dict[str, Any]:
    """解析请求参数：query/body 先入，**URL path 参数最后覆盖**（路径优先级最高）。

    W18 P1-2 / QA-4：非 GET/DELETE 路由显式声明的 ``query_parameters`` 从 URL query
    读取，且 body 里同名键被剔除（与真实 FastAPI「Query 参数只从 URL 读」一致）；
    ``/4?record_id=999999`` 仍以 path 的 4 为准，与 legacy 行为一致。
    """
    payload: dict[str, Any] = {}
    if route.method in _QUERY_METHODS:
        payload.update(_query_payload(request))
    else:
        body = await request.body()
        if body:
            try:
                decoded = json.loads(body)
            except json.JSONDecodeError as exc:
                raise ActionError("invalid_input", "请求体不是合法 JSON") from exc
            if not isinstance(decoded, dict):
                raise ActionError("invalid_input", "请求体必须是 JSON 对象")
            query_names = set(route.query_parameters)
            payload.update({key: value for key, value in decoded.items() if key not in query_names})
        payload.update(_declared_query_payload(route, request))
    # path 参数优先级最高：同名 query 不得覆盖 URL 路径里的值。
    payload.update(request.path_params)
    return payload


def _drop_undeclared(payload: dict[str, Any], spec: ActionSpec) -> dict[str, Any]:
    """route 侧丢弃 ``input_model`` 未声明的键（**仅** GET/DELETE 的 query/path 参数）。

    **路由侧宽容、工具侧仍 forbid**——这是迁移前后行为对齐的分界线：

    - 迁移前的 FastAPI handler 只从 ``request.query_params`` 里挑自己声明的键，多传的
      query 参数一律**静默忽略**（``GET /api/claims?page=1&page_size=20`` 就是 200）。
    - 迁移后参数真源是 ``extra="forbid"`` 的 ``input_model``（工具侧必须严格拒绝未知
      字段，否则模型能塞任意键进来），同一个 URL 就变成 422 "Extra inputs are not
      permitted"——等于**无意收紧了对外 HTTP 契约**，前端多带一个分页参数就挂。
    - 所以这里在 HTTP 边界按"多传字段 = 剥离而非报错"处理，恢复迁移前的忽略语义；
      **不要**改用 ``ActionSpec.ignore_unknown_arguments`` 开关：那是给**工具侧**用它
      自己的语义（历史工具 handler 忽略非工具字段），改成全局开关会让工具侧也失去
      对未知字段的拒绝能力。

    剥离只发生在 GET/DELETE：body 类方法（POST/PUT/PATCH）仍按 ``input_model`` 严格
    校验，请求体里的未知字段照旧 422。已声明字段**一项都不放过**：剥离之后照样走
    ``validate_input``，required/范围/枚举与迁移前同一份 schema。
    """
    allowed = set(spec.input_model.model_fields)
    return {key: value for key, value in payload.items() if key in allowed}


def _openapi_parameters(route: HttpRoute, schema: dict[str, Any]) -> list[dict[str, Any]]:
    properties: dict[str, Any] = schema.get("properties") or {}
    required = set(schema.get("required") or ())
    parameters: list[dict[str, Any]] = []
    for name in route.path_parameters:
        parameters.append(
            {
                "name": name,
                "in": "path",
                "required": True,
                "schema": properties.get(name) or {"type": "string"},
            }
        )
    if route.method in _QUERY_METHODS:
        query_names = [name for name in properties if name not in route.path_parameters]
    else:
        # W18 P1-2：非 GET/DELETE 默认没有 query 参数；只有显式声明的才出成 in: query。
        query_names = [name for name in route.query_parameters if name in properties]
    for name in query_names:
        parameters.append(
            {
                "name": name,
                "in": "query",
                "required": name in required,
                "schema": properties[name],
            }
        )
    return parameters


def _body_schema(route: HttpRoute, schema: dict[str, Any]) -> dict[str, Any]:
    """body schema 去掉路径/显式 query 参数：它们由 URL 提供，不应再要求出现在请求体。"""
    url_only = set(route.path_parameters) | set(route.query_parameters)
    properties = {
        name: prop
        for name, prop in (schema.get("properties") or {}).items()
        if name not in url_only
    }
    body_schema = {**schema, "properties": properties}
    required = [name for name in schema.get("required") or () if name not in url_only]
    if required:
        body_schema["required"] = required
    else:
        body_schema.pop("required", None)
    return body_schema


def _openapi_extra(route: HttpRoute, schema: dict[str, Any]) -> dict[str, Any]:
    """请求侧 schema：GET/DELETE 用 query 参数，其余用 JSON body（与解析规则同源）。"""
    extra: dict[str, Any] = {}
    parameters = _openapi_parameters(route, schema)
    if parameters:
        extra["parameters"] = parameters
    if route.method not in _QUERY_METHODS:
        body_schema = _body_schema(route, schema)
        if body_schema.get("properties"):
            extra["requestBody"] = {
                "required": bool(body_schema.get("required")),
                "content": {"application/json": {"schema": body_schema}},
            }
    return extra


def as_route(spec: ActionSpec) -> APIRouter:
    """生成承载该动作的路由（单条 route）。挂在哪、排第几由调用方显式决定。"""
    if not isinstance(spec, ActionSpec):
        raise TypeError(f"as_route 只接受 ActionSpec：{type(spec)!r}")
    route = spec.http
    if route is None:
        raise ValueError(f"action {spec.name} 没有 http 元数据，无法生成路由")
    # 局部导入：spec/tool 适配层可以离线单测，不必在 import 期就依赖数据库引擎。
    from ...database import get_db

    schema = to_tool_schema(spec.input_model, by_alias=False)

    async def endpoint(request: Request, db: Session = Depends(get_db)) -> Any:
        try:
            raw = await _request_payload(route, request)
            if route.method in _QUERY_METHODS:
                # 路由侧宽容、工具侧仍 forbid（见 _drop_undeclared）。
                raw = _drop_undeclared(raw, spec)
        except ActionError as exc:
            raise _http_error(exc) from exc
        # 动作体是同步的（``RunFunc`` 只收同步函数），它的 SQL / 懒加载 / 事务提交
        # 一律在 worker 线程里完成：``async def`` 里直接调用会占住事件循环，
        # 同一进程内的 SSE、轮询和健康检查都会跟着卡住（busy_timeout 最长 5s 的等待
        # 同样发生在这个线程上）。校验与响应物化也放进同一个 worker，避免把"读属性"
        # 留到事件循环上的 response_model 校验里。
        try:
            return await run_in_threadpool(_execute, spec, route.response_model, db, raw)
        except ActionError as exc:
            raise _http_error(exc) from exc

    router = APIRouter()
    router.add_api_route(
        route.path,
        endpoint,
        methods=[route.method],
        response_model=route.response_model,
        status_code=route.status_code,
        summary=spec.description,
        name=spec.name,
        tags=list(route.tags) or None,
        openapi_extra=_openapi_extra(route, schema),
    )
    return router


def add_action_route(router: APIRouter, spec: ActionSpec, *, route_path: str | None = None) -> None:
    """把 action 生成的路由**原样**追加到既有 APIRouter（增量迁移用，不改变注册顺序）。

    as_route() 产出的是**绝对路径**路由（含 /api 前缀）；挂到带 prefix 的既有 router 时
    不能再走 include_router（父级 prefix 会被再拼一次）。这里直接并入路由表：父级 router
    只有 prefix/tags（见各 api 模块），行为等价；追加位置 = 调用处在模块里的位置，注册
    顺序仍是显式契约（``application_routers.ROUTERS`` 决定模块顺序）。

    route_path：给嵌套子路由包用（如 app/api/resumes/versions_routes.py）。子模块
    router 会被父级以 prefix="/api/resumes" include，此时要传相对路径，否则绝对路径
    会被父 prefix 再拼一次。
    """
    if not isinstance(spec, ActionSpec):
        raise TypeError(f"add_action_route 只接受 ActionSpec：{type(spec)!r}")
    generated = as_route(spec).routes
    if route_path is not None:
        # 与 FastAPI 的 APIRouter.add_api_route 保持一致：本 router 若有 prefix，
        # 注册时就要把 prefix 拼到 path 上（否则 include 时会报 prefix/path 双空）。
        # 嵌套子路由包（子模块 router 无 prefix、由父级 include 时加 prefix）保持相对路径。
        prefix = (router.prefix or "").rstrip("/")
        for route in generated:
            # as_route() 产出的必定是 FastAPI 的 APIRoute（BaseRoute 是它的类型上界，
            # 本身没有 path 属性，所以这里按实际类型收窄再改写）。
            cast("APIRoute", route).path = prefix + route_path
    router.routes.extend(generated)


__all__ = ["add_action_route", "as_route"]
