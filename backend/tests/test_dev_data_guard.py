# SPDX-License-Identifier: Apache-2.0
"""dev_data_guard 测试：开发版不许连桌面数据目录。

钉住的是边界，不是实现：同目录 + 非桌面形态才拒绝；桌面形态、别的目录、
判不出桌面目录时都必须放行——否则正常开发与打包启动会被这道闸门误伤。
"""

from __future__ import annotations

import sys
from pathlib import Path

import pytest
from app import config
from app.services import dev_data_guard, schema_epoch, startup_gate


def _reason(data_dir: Path, *, desktop_shell: bool, desktop_dir: Path | None):
    return dev_data_guard.refusal_reason(
        data_dir, desktop_shell=desktop_shell, desktop_dir=desktop_dir
    )


def test_refuses_dev_on_desktop_data_dir(tmp_path: Path) -> None:
    desktop = tmp_path / "ResumeForge" / "data"
    reason = _reason(desktop, desktop_shell=False, desktop_dir=desktop)
    assert reason is not None
    # 面向用户：必须说清"为什么拒绝"和"该怎么办"，只给异常名等于没给线索。
    assert "开发版" in reason
    assert "backend/data" in reason


def test_desktop_shell_is_allowed(tmp_path: Path) -> None:
    desktop = tmp_path / "ResumeForge" / "data"
    assert _reason(desktop, desktop_shell=True, desktop_dir=desktop) is None


def test_other_data_dir_is_allowed(tmp_path: Path) -> None:
    assert (
        _reason(
            tmp_path / "scratch", desktop_shell=False, desktop_dir=tmp_path / "ResumeForge" / "data"
        )
        is None
    )


def test_unknown_desktop_dir_is_allowed(tmp_path: Path) -> None:
    # 平台判不出桌面目录（例如 APPDATA 缺失）时宁可放行：误拦截会挡住正常开发。
    assert _reason(tmp_path, desktop_shell=False, desktop_dir=None) is None


def test_same_dir_written_differently_still_refused(tmp_path: Path) -> None:
    # "…/a/.." 与 "…" 是同一目录；写成别的形式不能绕过闸门。
    desktop = tmp_path / "data"
    alias = tmp_path / "nested" / ".." / "data"
    assert _reason(alias, desktop_shell=False, desktop_dir=desktop) is not None


def test_desktop_data_dir_per_platform(monkeypatch, tmp_path: Path) -> None:
    monkeypatch.setattr(sys, "platform", "win32")
    monkeypatch.setenv("APPDATA", str(tmp_path))
    assert dev_data_guard.desktop_data_dir() == tmp_path / "ResumeForge" / "data"

    monkeypatch.delenv("APPDATA")
    assert dev_data_guard.desktop_data_dir() is None


def test_payload_location_counts_as_desktop(monkeypatch, tmp_path: Path) -> None:
    monkeypatch.delenv("RF_DESKTOP_SHELL", raising=False)
    monkeypatch.setattr(config, "BACKEND_DIR", tmp_path / "resources" / "payload" / "backend")
    assert dev_data_guard.runs_as_desktop_shell() is True

    monkeypatch.setattr(config, "BACKEND_DIR", tmp_path / "repo" / "backend")
    assert dev_data_guard.runs_as_desktop_shell() is False


def test_enforce_reads_environment(monkeypatch, tmp_path: Path) -> None:
    monkeypatch.setattr(sys, "platform", "win32")
    monkeypatch.setenv("APPDATA", str(tmp_path))
    monkeypatch.delenv("RF_DESKTOP_SHELL", raising=False)
    monkeypatch.setattr(config, "BACKEND_DIR", tmp_path / "repo" / "backend")
    monkeypatch.setattr(config, "DATA_DIR", tmp_path / "ResumeForge" / "data")

    with pytest.raises(schema_epoch.StartupGateError, match="开发版"):
        dev_data_guard.enforce()

    # 打包壳形态下同一目录必须放行，否则安装版起不来。
    monkeypatch.setenv("RF_DESKTOP_SHELL", "1")
    dev_data_guard.enforce()


def test_startup_gate_refuses_before_touching_database(monkeypatch, tmp_path: Path) -> None:
    """接线测试：闸门在 enforce() 第一行生效，用 None 当 engine 也不会走到库操作。"""
    monkeypatch.setattr(sys, "platform", "win32")
    monkeypatch.setenv("APPDATA", str(tmp_path))
    monkeypatch.delenv("RF_DESKTOP_SHELL", raising=False)
    monkeypatch.setattr(config, "BACKEND_DIR", tmp_path / "repo" / "backend")
    monkeypatch.setattr(config, "DATA_DIR", tmp_path / "ResumeForge" / "data")

    with pytest.raises(schema_epoch.StartupGateError, match="开发版"):
        startup_gate.enforce(None)  # type: ignore[arg-type]
