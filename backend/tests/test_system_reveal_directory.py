# SPDX-License-Identifier: Apache-2.0
"""打开目录与定位文件是两种文件管理器语义：目录不能被 ``/select`` 选中。"""

import types
from pathlib import Path

import pytest
from app.services import system_reveal


@pytest.mark.parametrize(
    ("platform", "expected"),
    [
        ("win32", ["explorer"]),
        ("darwin", ["open"]),
        ("linux", ["xdg-open"]),
    ],
)
def test_open_directory_command_enters_the_directory(
    monkeypatch, tmp_path: Path, platform: str, expected: list[str]
) -> None:
    target = tmp_path / "backups with space"
    target.mkdir()
    monkeypatch.setattr(system_reveal.sys, "platform", platform)
    command = system_reveal.open_directory_command(target)
    assert command[0] == expected[0]
    # 路径必须是独立 argv：带空格时不能被拼成一条字符串。
    assert command[-1] == str(target)
    assert len(command) == 2


def test_open_directory_launches_without_waiting(monkeypatch, tmp_path: Path) -> None:
    calls: list[list[str]] = []

    def fake_popen(command: list[str]) -> None:
        calls.append(command)

    monkeypatch.setattr(system_reveal, "subprocess", types.SimpleNamespace(Popen=fake_popen))
    system_reveal.open_directory(tmp_path)
    assert calls == [system_reveal.open_directory_command(tmp_path)]
