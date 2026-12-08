# SPDX-License-Identifier: Apache-2.0
"""[28] 调试端口按数据目录派生：同目录稳定、不同目录不同、两段区间互不重叠。

桌面版（Electron 壳）与浏览器版（start.cmd）是两个独立后端进程，各用自己的
``DATA_DIR``；端口若写死，后启动的一方会把先启动的浏览器当成"自己的"复用，
面板里显示出另一个数据集的资料。
"""

from __future__ import annotations

from pathlib import Path

import pytest
from app import config
from app.schemas.apply import ApplyConfigIn
from app.services import system_sources
from app.services.apply import _site_browser
from app.services.apply._config import get_apply_config, save_apply_config
from app.services.webform import browser as webform_browser


def _ports(data_dir: Path) -> tuple[int, int]:
    """在"这个数据目录"下算出的两个端口（网申, 投递台）。

    派生函数在**调用时**读 ``config.DATA_DIR``，所以 ``monkeypatch.setattr`` 就够了，
    不必重载整个 config 模块（重载会把 ``DATA_DIR`` 这类导入期快照牵连出去）。
    """
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(config, "DATA_DIR", data_dir)
        return config.webform_browser_port(), config.apply_browser_port()


def _distinct_from(data_dir: Path, base: Path) -> Path:
    """找一个在两个区间里都与 ``data_dir`` 派生出不同端口的兄弟目录。

    sha1 取模不是单射（9300–9899 只有 600 个坑），"任意两个目录必然不同"是伪命题；
    这里挑一对**确定不撞**的目录，验的是"派生值确实随数据目录变化"。
    """
    here = _ports(data_dir)
    for index in range(1, 40):
        candidate = base / f"other-{index}"
        ports = _ports(candidate)
        if ports[0] != here[0] and ports[1] != here[1]:
            return candidate
    raise AssertionError("40 个候选目录里都没凑出互不相撞的一对（sha1 取模碰撞）")


def test_same_data_dir_is_stable_across_calls(monkeypatch, tmp_path) -> None:
    """同一个数据目录重启后端口必须不变，否则接不上自己上次启动的浏览器。"""
    monkeypatch.setattr(config, "DATA_DIR", tmp_path / "desktop-data")
    first = (config.webform_browser_port(), config.apply_browser_port())
    second = (config.webform_browser_port(), config.apply_browser_port())
    assert first == second


def test_different_data_dirs_get_different_ports(tmp_path) -> None:
    desktop = tmp_path / "desktop-data"
    console = _distinct_from(desktop, tmp_path)
    desktop_ports = _ports(desktop)
    console_ports = _ports(console)

    assert desktop_ports[0] != console_ports[0]
    assert desktop_ports[1] != console_ports[1]


def test_ports_stay_inside_their_own_ranges(tmp_path) -> None:
    web_low, web_high = config.WEBFORM_BROWSER_PORT_RANGE
    apply_low, apply_high = config.APPLY_BROWSER_PORT_RANGE
    for index in range(60):
        web, apply = _ports(tmp_path / f"data-{index}")
        assert web_low <= web <= web_high, web
        assert apply_low <= apply <= apply_high, apply


def test_two_ranges_never_overlap_and_avoid_the_legacy_apply_port() -> None:
    """两类浏览器本来就不能共用实例，端口段分开后"谁是谁"不再靠运气。"""
    web_low, web_high = config.WEBFORM_BROWSER_PORT_RANGE
    apply_low, apply_high = config.APPLY_BROWSER_PORT_RANGE
    assert web_low <= web_high and apply_low <= apply_high
    assert web_high < apply_low or apply_high < web_low
    # 投递台的派生段不含历史上写死的 9333：旧仓库里的配置存着 9333 时按"没配过"处理，
    # 派生值若也落在 9333 就正好又撞回那个实例。
    assert not apply_low <= config.DEFAULT_BROWSER_PORT <= apply_high


def test_webform_manager_uses_the_derived_port(db_session) -> None:
    webform_browser.reset_browser_manager()
    try:
        manager = webform_browser.get_browser_manager(db_session)
        assert manager.port == config.webform_browser_port()
    finally:
        webform_browser.reset_browser_manager()


def test_apply_manager_uses_the_derived_port(db_session) -> None:
    key = _site_browser._browser_cache_key(get_apply_config(db_session))
    assert key[0] == config.apply_browser_port()


def test_factory_default_port_counts_as_not_configured(db_session) -> None:
    """出厂默认值每次读写都会被原样持久化，它不能当成"用户显式要 9333"。"""
    save_apply_config(db_session, ApplyConfigIn(browser_port=config.DEFAULT_BROWSER_PORT))
    key = _site_browser._browser_cache_key(get_apply_config(db_session))
    assert key[0] == config.apply_browser_port()


def test_explicit_dataset_port_wins_over_the_derived_value(db_session) -> None:
    save_apply_config(db_session, ApplyConfigIn(browser_port=9051))
    key = _site_browser._browser_cache_key(get_apply_config(db_session))
    assert key[0] == 9051


def test_system_level_override_wins_over_the_dataset_value(db_session, monkeypatch) -> None:
    """设置页的端口是这台机器的"端口冲突"逃生口，优先级必须最高。"""
    monkeypatch.setattr(system_sources, "browser_port", lambda _fallback=None: 9407)
    save_apply_config(db_session, ApplyConfigIn(browser_port=9051))
    key = _site_browser._browser_cache_key(get_apply_config(db_session))
    assert key[0] == 9407
