# SPDX-License-Identifier: Apache-2.0
"""L-20d：``skill_install`` 必须能在全新解释器里导入，且模块自身不拉起子进程。

循环导入（``net_client`` ↔ ``net_proxy``）在已经加载过部分模块的进程里可能被缓存掩盖，
所以这条守卫另起一个子进程做真实导入；进程内再扫一遍源码确认没有 subprocess 出口。
"""

import inspect
import subprocess
import sys
from pathlib import Path

import app.services.skill_install as skill_install


def test_module_loads_in_a_fresh_interpreter():
    backend_dir = Path(__file__).resolve().parents[1]
    result = subprocess.run(
        [sys.executable, "-c", "import app.services.skill_install"],
        cwd=str(backend_dir),
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode == 0, result.stderr


def test_module_does_not_spawn_subprocess():
    source = inspect.getsource(skill_install)
    assert "subprocess" not in source
