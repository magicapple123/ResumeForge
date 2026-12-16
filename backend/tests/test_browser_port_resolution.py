# SPDX-License-Identifier: Apache-2.0
"""#1 端口三分类探测、避让扫描、持久化复用与占用冲突文案的离线用例。

全部 ``inspect`` 都注入替身，不碰真实网络与系统命令；数据目录用 ``tmp_path``，
持久化文件按 ``config.DATA_DIR`` 落到隔离目录。
"""

from __future__ import annotations

import json

import pytest
from app import config
from app.schemas.apply import ApplyConfigIn
from app.services.apply._base import ApplyConflict
from app.services.apply._config import get_apply_config, save_apply_config
from app.services.apply.port_resolution import (
    PERSIST_FILE_NAME,
    construction_port,
    occupied_message,
    resolve_browser_port,
)
from app.services.browser.port_probe import (
    PortProbeResult,
    find_free_or_cdp_port,
)


def _inspect_from(map_: dict[int, PortProbeResult]) -> object:
    """按端口表返回探测结论；表外端口按空闲处理。"""

    def inspect(port: int) -> PortProbeResult:
        return map_.get(port, PortProbeResult(state="free"))

    return inspect


def _persist_path(monkeypatch, tmp_path):
    monkeypatch.setattr(config, "DATA_DIR", tmp_path / "data")
    return tmp_path / "data" / PERSIST_FILE_NAME


def test_auto_uses_derived_port_when_free(db_session, monkeypatch, tmp_path) -> None:
    persist = _persist_path(monkeypatch, tmp_path)
    derived = config.apply_browser_port()

    result = resolve_browser_port(db_session, inspect=_inspect_from({}))

    assert result.port == derived
    assert result.explicit is False
    assert result.source == "auto"
    assert result.probe.state == "free"
    assert result.auto_avoided is False
    # 选中的自动端口落盘，下次重启沿用。
    assert json.loads(persist.read_text(encoding="utf-8"))["port"] == derived


def test_auto_avoids_an_occupied_derived_port_and_persists(
    db_session, monkeypatch, tmp_path
) -> None:
    persist = _persist_path(monkeypatch, tmp_path)
    derived = config.apply_browser_port()

    result = resolve_browser_port(
        db_session,
        inspect=_inspect_from({derived: PortProbeResult(state="occupied")}),
    )

    assert result.port != derived
    assert result.auto_avoided is True
    assert result.probe.state == "free"
    assert json.loads(persist.read_text(encoding="utf-8"))["port"] == result.port


def test_auto_reuses_the_persisted_port_on_next_start(db_session, monkeypatch, tmp_path) -> None:
    _persist_path(monkeypatch, tmp_path)
    derived = config.apply_browser_port()
    first = resolve_browser_port(
        db_session,
        inspect=_inspect_from({derived: PortProbeResult(state="occupied")}),
    )

    # 第二次解析：持久端口空闲，派生端口仍被占——必须沿用持久端口，不再重新避让。
    second = resolve_browser_port(
        db_session,
        inspect=_inspect_from({derived: PortProbeResult(state="occupied")}),
    )

    assert second.port == first.port
    assert second.port != derived


def test_persisted_port_now_occupied_falls_back_to_scan(db_session, monkeypatch, tmp_path) -> None:
    persist = _persist_path(monkeypatch, tmp_path)
    persist.parent.mkdir(parents=True, exist_ok=True)
    persist.write_text(json.dumps({"port": 9055}), encoding="utf-8")
    derived = config.apply_browser_port()

    result = resolve_browser_port(
        db_session,
        inspect=_inspect_from({9055: PortProbeResult(state="occupied")}),
    )

    # 持久端口被占：不能沿用 9055，重新扫描到一个非占用端口。
    assert result.port != 9055
    assert result.probe.state != "occupied"
    assert result.port == derived or result.auto_avoided


def test_auto_conflicts_when_the_whole_range_is_occupied(db_session, monkeypatch, tmp_path) -> None:
    _persist_path(monkeypatch, tmp_path)
    busy = PortProbeResult(state="occupied")

    def inspect(_port: int) -> PortProbeResult:
        return busy

    with pytest.raises(ApplyConflict) as exc:
        resolve_browser_port(db_session, inspect=inspect)

    assert exc.value.status_code == 409
    assert "9000–9299" in str(exc.value)


def test_explicit_dataset_port_occupied_reports_port_and_process(
    db_session, monkeypatch, tmp_path
) -> None:
    persist = _persist_path(monkeypatch, tmp_path)
    save_apply_config(db_session, ApplyConfigIn(browser_port=9051))
    probe = PortProbeResult(state="occupied", process_name="notepad.exe")

    result = resolve_browser_port(
        db_session,
        inspect=_inspect_from({9051: probe}),
    )

    assert result.explicit is True
    assert result.source == "dataset"
    assert result.port == 9051
    assert result.probe.state == "occupied"
    # 显式端口被占不避让、不落盘。
    assert not persist.exists()
    message = occupied_message(result.port, result.probe)
    assert "9051" in message
    assert "notepad.exe" in message


def test_explicit_dataset_port_free_stays_explicit(db_session, monkeypatch, tmp_path) -> None:
    _persist_path(monkeypatch, tmp_path)
    save_apply_config(db_session, ApplyConfigIn(browser_port=9051))

    result = resolve_browser_port(db_session, inspect=_inspect_from({}))

    assert result.explicit is True
    assert result.port == 9051
    assert result.probe.state == "free"


def test_occupied_message_without_process_name_guesses_nothing() -> None:
    message = occupied_message(9051, PortProbeResult(state="occupied"))
    assert "9051" in message
    assert "（" not in message


def test_find_scan_treats_cdp_as_available() -> None:
    cdp = PortProbeResult(state="cdp")
    free = PortProbeResult(state="free")
    found = find_free_or_cdp_port(
        9000,
        inspect=lambda port: cdp if port == 9000 else free,
    )
    assert found == (9000, cdp)


def test_find_scan_returns_none_when_everything_is_occupied() -> None:
    busy = PortProbeResult(state="occupied")
    found = find_free_or_cdp_port(9000, inspect=lambda _port: busy)
    assert found is None


def test_construction_port_ignores_persisted_value_for_explicit(
    db_session, monkeypatch, tmp_path
) -> None:
    persist = _persist_path(monkeypatch, tmp_path)
    persist.parent.mkdir(parents=True, exist_ok=True)
    persist.write_text(json.dumps({"port": 9055}), encoding="utf-8")
    save_apply_config(db_session, ApplyConfigIn(browser_port=9051))

    assert construction_port(get_apply_config(db_session)) == 9051


def test_construction_port_reuses_persisted_value_for_auto(
    db_session, monkeypatch, tmp_path
) -> None:
    persist = _persist_path(monkeypatch, tmp_path)
    persist.parent.mkdir(parents=True, exist_ok=True)
    persist.write_text(json.dumps({"port": 9055}), encoding="utf-8")

    assert construction_port(get_apply_config(db_session)) == 9055
