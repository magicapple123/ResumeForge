# SPDX-License-Identifier: Apache-2.0
"""当前站点与投递专用浏览器（进程内单例），以及站点筛选栏可选项。"""

from __future__ import annotations

import logging
import threading
from typing import Any, get_args

from sqlalchemy.orm import Session

from ...config import DEFAULT_BROWSER_PORT, apply_browser_port
from ...schemas.apply import (
    ApplyConfigIn,
    BrowserDockBounds,
    BrowserState,
    BrowserStatusOut,
    CollectFilterGroupOut,
    CollectFilterOptionOut,
    CollectFilterOptionsOut,
    CollectFilterTestItemOut,
    CollectFilterTestResultOut,
    CollectFilterVisibleWhenOut,
    SiteListOut,
    SiteOptionOut,
)
from ..browser.boss_keepalive import BossKeepalive
from ..browser.browser_manager import (
    BROWSER_STATE_RUNNING,
    BrowserError,
    BrowserManager,
    BrowserStatus,
    login_hint,
)
from ..browser.cdp_client import CdpError
from ..browser.cookie_migration import migrate_and_record
from ..browser.session_cookie_keepalive import SessionCookieKeepalive
from ..settings_assistant_turn import get_browser_dock_setting
from ..sites.base import SOURCE_SESSION, SiteAdapter
from ..sites.registry import get_registry
from ..ui_locale import get_ui_locale
from ._base import ApplyConflict
from ._config import get_apply_config

logger = logging.getLogger(__name__)

_BROWSER_STATE_VALUES: tuple[BrowserState, ...] = get_args(BrowserState)


def _as_browser_state(value: str) -> BrowserState:
    """管理器快照里的 ``state`` 是 ``str``，出口处收窄为 schema 的 ``Literal``。

    取值由 BrowserManager 用常量写入（stopped / starting / running / unknown），正常不会
    走到兜底；出现未知值时大声失败，不悄悄把非法状态发给前端。
    """
    if value not in _BROWSER_STATE_VALUES:
        raise ValueError(f"未知的浏览器状态：{value!r}")
    return value


def _display_name(adapter: SiteAdapter, locale: str | None) -> str:
    """取**展示用**站点名。

    ``display_name_for`` 是站点适配器上的可选扩展点（默认继承自 ``SiteAdapter``，
    多语言站点覆盖它）。这里用 ``getattr`` 兜一层：测试替身与将来第三方注册的轻量适配器
    可能只声明了 ``display_name``，不该因为缺一个展示方法就让整个接口 500。
    """
    getter = getattr(adapter, "display_name_for", None)
    if callable(getter):
        # getattr 探测得到的可调用对象在类型上只保证返回 ``object``，出口处收口成 ``str``。
        return str(getter(locale))
    return adapter.display_name


def collect_filter_options(db: Session) -> CollectFilterOptionsOut:
    """当前站点筛选栏的可选项（界面据此渲染下拉框）。

    **浏览器在跑就在用户自己的页面上读**：只有那条路能拿到"这个账号真实可见"的清单——
    「求职类型」的选项因人而异（实测：登录账号能看到「实习」，未登录看不到），写死一份等于
    替所有用户决定了他们能选什么。浏览器没启动就退回免登录的公开清单，并把来源如实标出来。

    这里**只读，不导航**：读的是用户当前那个标签页上已有的东西（一次页面内 fetch + 一次 DOM
    读取），所以不会把用户正在看的页面顶掉。读失败一律降级，绝不让配置界面打不开。
    """
    adapter = current_site(db)
    if adapter is None:
        return CollectFilterOptionsOut()

    client = None
    try:
        manager = get_browser_manager(db)
        if manager.status().state == BROWSER_STATE_RUNNING:
            client = manager.client()
    except (BrowserError, CdpError):
        # 浏览器状态探测失败与"没启动"等价：退回公开清单即可，不值得打扰用户。
        logger.debug("读取浏览器状态失败，将使用公开筛选清单", exc_info=True)
        client = None

    try:
        groups = adapter.fetch_filter_options(client)
    except Exception:  # noqa: BLE001 - 清单读不到是降级路径，不能让整个配置界面失败
        logger.warning("读取站点筛选选项失败，界面将不显示筛选项", exc_info=True)
        groups = ()
    finally:
        if client is not None:
            client.close()

    return CollectFilterOptionsOut(
        site_key=adapter.key,
        display_name=_display_name(adapter, get_ui_locale(db)),
        groups=[_filter_group_out(group) for group in groups],
        session_read=any(getattr(group, "source", "") == SOURCE_SESSION for group in groups),
    )


def _filter_group_out(group: Any) -> CollectFilterGroupOut:
    visible_when = getattr(group, "visible_when", None)
    return CollectFilterGroupOut(
        key=group.key,
        param=group.param,
        label=group.label,
        options=[
            CollectFilterOptionOut(code=item.code, label=item.label, group=item.group)
            for item in group.options
        ],
        source=group.source,
        note=group.note,
        multi=bool(getattr(group, "multi", True)),
        visible_when=(
            CollectFilterVisibleWhenOut(key=visible_when[0], values=list(visible_when[1]))
            if visible_when
            else None
        ),
    )


def current_site(db: Session) -> SiteAdapter | None:
    """当前选中的站点适配器。

    先按配置里的 ``site_key`` 精确取；取不到（配置为空 / 站点被移除）就回退到注册表里的
    第一个站点，保证界面与入口地址永远有一个可用值。
    """
    registry = get_registry()
    config = get_apply_config(db)
    adapter = registry.resolve(config.site_key)
    if adapter is not None:
        return adapter
    adapters = registry.all()
    return adapters[0] if adapters else None


def current_site_key(db: Session) -> str:
    adapter = current_site(db)
    return adapter.key if adapter is not None else ""


def _site_option_out(adapter: SiteAdapter, locale: str | None = None) -> SiteOptionOut:
    return SiteOptionOut(
        key=adapter.key,
        # 只取"展示用"名字：``display_name`` 是站点识别用的协议值（见 SiteAdapter）。
        display_name=_display_name(adapter, locale),
        host=adapter.hosts[0] if adapter.hosts else "",
        entry_url=adapter.entry_url,
        supports_collect=adapter.supports_collect,
        supports_apply=adapter.supports_apply,
    )


def list_sites(db: Session) -> SiteListOut:
    """已注册站点列表 + 当前选中项。

    前端据此展示"当前招聘网站"，**不把站点名写死在组件里**；将来后端注册表里多加一行，
    界面自动多出一个站点可选。
    """
    registry = get_registry()
    locale = get_ui_locale(db)
    return SiteListOut(
        current=current_site_key(db),
        sites=[_site_option_out(adapter, locale) for adapter in registry.all()],
    )


# ===== 投递专用浏览器（进程内单例，端口 / 浏览器选择 / 自定义路径共同决定是否重建）=====

_browser_lock = threading.Lock()
_browser_operation_lock = threading.Lock()
_browser_manager: BrowserManager | None = None
_browser_manager_key: tuple[Any, ...] | None = None


def _browser_port(config: ApplyConfigIn) -> int:
    """投递浏览器的实际端口。优先级（高→低）：

    1. 设置页「外部连接 → 浏览器调试端口」（``system_sources.browser_port`` 的覆盖）——
       这台机器的"端口冲突"逃生口，放最前面，否则"端口被占用"在切换数据集后会复发；
    2. 数据集里的 ``ApplyConfig.browser_port`` **显式值**；
    3. ``config.apply_browser_port()`` 按数据目录派生的值（9000–9299）。

    出厂默认值 ``DEFAULT_BROWSER_PORT``（9333）按"没配过"处理：它每次读写配置都会被原样
    持久化，"存着 9333"分不清"就想要 9333"和"从没配过"；而两个后端进程都落 9333 就会
    复用同一个 Chrome、串成另一套数据集的资料（[28]）。要固定成 9333 仍可用第 1 条。
    """
    from .. import system_sources

    explicit = int(config.browser_port or 0)
    configured = explicit if explicit and explicit != DEFAULT_BROWSER_PORT else 0
    return system_sources.browser_port(configured or apply_browser_port())


def _browser_cache_key(config: ApplyConfigIn) -> tuple[Any, ...]:
    """浏览器单例的缓存键：端口、浏览器选择、自定义路径任一变化都要重建。"""
    return (_browser_port(config), config.browser_choice, config.browser_path.strip())


def _build_browser_manager(config: ApplyConfigIn, port: int) -> BrowserManager:
    """构造投递浏览器管理器，并挂上 L1 会话续期与 K2 BOSS 保活。

    挂钩只挂在**投递**这一侧：K2 保活是"投递台要长期保持 BOSS 登录"，网申浏览器
    只挂 L1（见 ``webform/browser.py``）。用 ``getattr`` 探测 ``set_hooks``：本模块的
    ``BrowserManager`` 符号会被用例换成三参替身，替身没有这个方法就不挂（它只验重建）。
    """
    manager = BrowserManager(
        port=port,
        browser_choice=config.browser_choice,
        browser_path=config.browser_path.strip() or None,
    )
    set_hooks = getattr(manager, "set_hooks", None)
    if callable(set_hooks):
        set_hooks((SessionCookieKeepalive(), BossKeepalive()))
    # 排障用：两个后端同时开着时，"面板里是谁的数据"就看这两项（[28]）。替身可能没该属性。
    logger.info("投递浏览器已就绪 port=%s profile=%s", port, getattr(manager, "profile_dir", ""))
    return manager


def get_browser_manager(db: Session) -> BrowserManager:
    """按当前配置返回浏览器管理器单例；配置（端口 / 选择 / 路径）变更时先关旧实例再重建。"""
    global _browser_manager, _browser_manager_key
    config = get_apply_config(db)
    key = _browser_cache_key(config)
    port = key[0]
    with _browser_lock:
        if _browser_manager is None or _browser_manager_key != key:
            previous = _browser_manager
            _browser_manager = _build_browser_manager(config, port)
            _browser_manager_key = key
            if previous is not None:
                # 切换浏览器（身份变了）才迁移 Cookie；同一身份只停旧实例。
                # 失败提示由 migrate_and_record 写进 AppSetting 供面板展示，这里不抛异常
                # ——本函数在状态轮询路径上跑。
                migrate_and_record(previous, _browser_manager, db)
        return _browser_manager


def default_entry_url(db: Session) -> str:
    """投递专用浏览器启动时要打开的**当前站点**入口地址。

    取当前站点的 ``entry_url``；当前站点没有入口地址时退化到"第一个有入口的站点"。
    取不到就返回空串，调用方会让窗口停在 about:blank，界面上仍可用「打开招聘网站」手动导航。
    """
    adapter = current_site(db)
    if adapter is not None and adapter.entry_url:
        return adapter.entry_url
    for candidate in get_registry().all():
        if candidate.entry_url:
            return candidate.entry_url
    return ""


def _browser_status_out(status: BrowserStatus, db: Session) -> BrowserStatusOut:
    """把浏览器状态快照转成对外 schema。字段只在这一处列，避免多个出口漏字段。"""
    return BrowserStatusOut(
        state=_as_browser_state(status.state),
        port=status.port,
        profile_dir=status.profile_dir,
        browser_path=status.browser_path,
        browser_name=status.browser_name,
        entry_url=default_entry_url(db),
        logged_in_hint=login_hint(get_ui_locale(db)),
        owned=status.owned,
    )


def browser_status(db: Session) -> BrowserStatusOut:
    manager = get_browser_manager(db)
    return _browser_status_out(manager.status(), db)


def start_browser(
    db: Session, *, open_entry: bool = True, bounds: BrowserDockBounds | None = None
) -> BrowserStatusOut:
    """启动投递专用浏览器并返回状态；启动失败转 ApplyConflict。

    ``open_entry`` 决定这次启动**要不要打开当前站点的入口页**，两种调用方的需要正好相反：

    - 投递台要（默认）：它接下来要用户在里面扫码登录，只开一个空白窗口的话用户不知道该去哪。
    - 官网采集不要：它借这个浏览器当**渲染引擎**，采集哪一页由采集自己导航；启动时顺手打开
      站点入口页没有好处，反而会让"我只想采某个公司的官网"的用户，一点按钮就跳出一个
      他这次根本用不到的招聘网站——他并没有要求访问那个站点。

    ``bounds`` 是简历通主窗口的矩形（#22）：给了且设置里开着贴靠，新窗口就贴到它旁边；
    没给就仍是固定的 ``120,120``。**已经开着的时候这两个参数都不生效**（``manager.start``
    对运行中的实例直接返回状态，不会导航）：这时浏览器里本来就有用户自己的标签页。
    """
    with _browser_operation_lock:
        manager = get_browser_manager(db)
        try:
            # 不带入口时传 None，窗口停在 about:blank。
            url = (default_entry_url(db) or None) if open_entry else None
            status = manager.start(
                url=url, bounds=dict(bounds) if bounds else None, dock=get_browser_dock_setting(db).model_dump()
            )
        except BrowserError as exc:
            raise ApplyConflict(str(exc)) from exc
        return _browser_status_out(status, db)


def open_browser_url(db: Session) -> BrowserStatusOut:
    """在已启动的专用浏览器里打开站点入口地址。

    用户可能自己把标签页关掉或跳到了别处，这时不必重启浏览器，导航回去即可。
    """
    with _browser_operation_lock:
        manager = get_browser_manager(db)
        url = default_entry_url(db)
        if not url:
            raise ApplyConflict("暂时没有可打开的招聘网站入口地址")
        try:
            manager.open_url(url)
        except (BrowserError, CdpError) as exc:
            raise ApplyConflict(str(exc)) from exc
        return _browser_status_out(manager.status(), db)


def refresh_browser(db: Session) -> BrowserStatusOut:
    """刷新专用浏览器当前标签页，不导航到招聘网站入口。"""
    with _browser_operation_lock:
        manager = get_browser_manager(db)
        try:
            client = manager.client()
            client.send("Page.reload", {"ignoreCache": False})
        except (BrowserError, CdpError) as exc:
            raise ApplyConflict(str(exc)) from exc
        return _browser_status_out(manager.status(), db)


def restart_browser(db: Session) -> BrowserStatusOut:
    """重启本次运行拥有的专用浏览器。不会猜 PID，也不会关闭外部浏览器。"""
    with _browser_operation_lock:
        manager = get_browser_manager(db)
        status = manager.status()
        if status.state == "running" and not status.owned:
            raise ApplyConflict(
                "这个浏览器窗口不是本次运行启动的，应用不会猜进程来重启它；请直接关闭窗口后再点启动。"
            )
        if status.state == "starting":
            raise ApplyConflict("浏览器还在启动中，请稍候几秒再重启")
        try:
            if status.state == "running":
                manager.stop()
            return _browser_status_out(manager.start(url=None), db)
        except BrowserError as exc:
            raise ApplyConflict(str(exc)) from exc


def stop_browser(db: Session) -> None:
    """关闭投递专用浏览器。

    只关得了**本次运行**启动的那个。后端重启后浏览器仍在跑、句柄已经丢了，这时
    ``manager.stop()`` 是静默 no-op——接口必须自己把它变成一条明确的中文提示，
    否则界面会弹"已关闭"，而窗口还开在那里。
    """
    with _browser_operation_lock:
        manager = get_browser_manager(db)
        if not manager.status().owned and manager.is_running():
            raise ApplyConflict(
                "这个浏览器窗口不是本次运行启动的（应用重启时会丢掉它的进程句柄），"
                "应用不会去猜进程来关它——请直接关闭那个窗口。"
            )
        manager.stop()


def reset_browser_manager() -> None:
    """测试用：清掉进程内浏览器单例，避免用例之间互相影响。"""
    global _browser_manager, _browser_manager_key
    with _browser_lock:
        if _browser_manager is not None:
            _browser_manager.stop()
        _browser_manager = None
        _browser_manager_key = None


def _as_code_list(value: Any) -> list[str]:
    """请求体里的编码：新前端给数组，旧客户端给单个字符串——统一成数组。"""
    if value is None:
        return []
    if isinstance(value, str):
        items: list[Any] = [value]
    elif isinstance(value, (list, tuple)):
        items = list(value)
    else:
        items = [value]
    codes: list[str] = []
    for item in items:
        code = "" if item is None else str(item).strip()
        if code and code not in codes:
            codes.append(code)
    return codes


def test_collect_filters(db: Session, selected: Any) -> CollectFilterTestResultOut:
    """在真实站点页面上逐项校验用户选的站点筛选条件是否真的能选到。

    复用采集开始前的同一套解析（``prepare_collect_filters``）：选项编码对不上站点当前
    清单的项会按"未生效"如实报告；必要时它会导航到筛选栏页读一次"这个账号可见"的
    完整清单（这正是用户要的"在真实 boss 页面上测一遍"）。浏览器没启动时直接 409。

    逐项明细刻意**每组单独**走一遍 ``prepare_collect_filters``：聚合结果里只有"标签：值"
    的文案，反查脆弱；单组解析返回的 ``applied[0]`` 就是这一项的人话结论。第一次调用
    之后筛选栏页已经打开（``_bar_present`` 守卫），后续组不会再开新页面。
    """
    adapter = current_site(db)
    if adapter is None:
        raise ApplyConflict("当前没有可用的招聘网站适配器")
    manager = get_browser_manager(db)
    if manager.status().state != BROWSER_STATE_RUNNING:
        raise ApplyConflict("请先在投递台启动投递专用浏览器，再测试筛选条件")
    try:
        client = manager.client()
    except (BrowserError, CdpError) as exc:
        raise ApplyConflict(str(exc) or "无法连接投递专用浏览器") from exc
    try:
        groups = adapter.fetch_filter_options(client)
        # 整组只解析**一次**：联动规则（visible_when）需要看到控制组（求职类型）的值，
        # 逐组单独解析会丢掉上下文——兼职模式下残留的 salary 会被误判成"已生效"。
        resolution = adapter.prepare_collect_filters(selected, client)
        applied: list[CollectFilterTestItemOut] = []
        unapplied: list[CollectFilterTestItemOut] = []
        unlimited: list[CollectFilterTestItemOut] = []
        for key in sorted(selected):
            codes = _as_code_list(selected.get(key))
            label, value = _describe_selection(groups, key, codes)
            item = CollectFilterTestItemOut(key=key, label=label, value=value, detail="")
            applied_reason = _reason_for(resolution.applied, label)
            unapplied_reasons = _reasons_for(resolution.unapplied, label, key)
            if applied_reason is not None and not unapplied_reasons:
                item.detail = applied_reason
                applied.append(item)
            elif unapplied_reasons:
                # 多选组可能同时报"部分码失效"与"只支持单选"：优先显示后者（更可操作）。
                single_only = [reason for reason in unapplied_reasons if "只支持单选" in reason]
                item.detail = single_only[-1] if single_only else unapplied_reasons[-1]
                unapplied.append(item)
            else:
                item.detail = "选择的是「不限」或未选择，不会向站点发送这个筛选参数"
                unlimited.append(item)
        return CollectFilterTestResultOut(applied=applied, unapplied=unapplied, unlimited=unlimited)
    except (BrowserError, CdpError) as exc:
        raise ApplyConflict(str(exc)) from exc
    finally:
        client.close()


def _reason_for(reasons: list[str], label: str) -> str | None:
    """从聚合结论里挑出属于某一组的那一条（文案以「组名：」开头）。"""
    prefix = label + "："
    for reason in reasons:
        if reason.startswith(prefix):
            return reason
    return None


def _reasons_for(reasons: list[str], label: str, key: str) -> list[str]:
    """某一组的未生效原因；分组本身读不到时只有裸组名/key，交给界面展示通用说明。"""
    matched: list[str] = []
    for reason in reasons:
        if reason.startswith(label + "：") or reason.startswith(label + "（"):
            matched.append(reason)
        elif reason in (label, key):
            matched.append("这个选项不在站点当前提供的清单里（站点可能改版，或它只对部分账号可见）")
    return matched


def _describe_selection(groups: Any, key: str, codes: list[str]) -> tuple[str, str]:
    """从站点清单里找出分组名与用户所选选项的文案；找不到就回退到原始 key/编码。

    多选组按「、」连接（与 applied 文案同一套写法），让"本科、大专"一眼可读。
    """
    for group in groups or ():
        if getattr(group, "key", "") != key:
            continue
        labels: list[str] = []
        for code in codes:
            matched: str | None = None
            for option in getattr(group, "options", ()) or ():
                if str(getattr(option, "code", "")) == str(code):
                    matched = str(getattr(option, "label", code))
                    break
            labels.append(matched if matched is not None else str(code))
        return str(getattr(group, "label", key)), "、".join(labels)
    return key, "、".join(codes)
