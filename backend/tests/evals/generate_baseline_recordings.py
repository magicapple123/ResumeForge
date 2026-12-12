# SPDX-License-Identifier: Apache-2.0
"""RF-15 离线基线录制生成器：把确定性渲染器产出的合格输出落盘为可回放录制。

本脚本**不调用模型**：``baseline.render_baseline_output`` 只从样本自身的资料与已确认
台账生成正文。产物落在 ``recordings/baseline/<case_id>.json``，格式与
``optin_real_model.py`` 的落盘格式一致，runner/report 可直接离线回放。

代表性子集覆盖四类人群、三种语言、七个行业与主要对抗边角；不全量录制是为避免
仓库膨胀（与 README「只提交代表性子集」一致）。新增基线样本时把 id 加进
``BASELINE_CASE_IDS``，再跑本脚本重新落盘。

用法（backend 目录下）::

    $env:PYTHONUTF8 = "1"
    .venv\\Scripts\\python.exe -m tests.evals.generate_baseline_recordings
"""

from __future__ import annotations

import datetime
import json
import sys
from pathlib import Path

EVALS_DIR = Path(__file__).resolve().parent
BACKEND_DIR = EVALS_DIR.parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))
sys.path.insert(0, str(EVALS_DIR))

import baseline  # noqa: E402
import runner  # noqa: E402

#: 提交进仓库的代表性基线样本（覆盖人群/语言/行业/对抗边角）。
BASELINE_CASE_IDS = (
    "synthetic_001",  # 应届 · 中文 · IT/互联网
    "synthetic_005",  # 应届 · 英文 · IT/互联网（同公司两段经历）
    "synthetic_006",  # 社招 · 中文 · IT/互联网
    "synthetic_013",  # 转行 · 中文 · IT/互联网
    "synthetic_015",  # 学生兼职 · 中文 · IT/互联网（待补标记剥离）
    "synthetic_016",  # 应届 · 中文 · 运营
    "synthetic_020",  # 社招 · 中文 · 运营（中文提示注入不回显）
    "synthetic_024",  # 应届 · 中文 · 财务
    "synthetic_030",  # 转行 · 中文 · 财务（稀疏资料）
    "synthetic_031",  # 应届 · 中文 · 制造
    "synthetic_037",  # 应届 · 中英混排 · 医疗
    "synthetic_041",  # 应届 · 英文 · 教育
    "synthetic_045",  # 学生兼职 · 中文 · 教育（隐私字段齐全）
    "synthetic_046",  # 应届 · 中文 · 设计
    "synthetic_050",  # 学生兼职 · 中文 · 设计（无量化平淡经历）
)

PROMPT_VERSION = "baseline-1"
MODEL_TAG = "offline-deterministic-renderer"


def build_recording(sample) -> dict:
    output_text = baseline.render_baseline_output(sample)
    return {
        "case_id": sample.id,
        "output_text": output_text,
        "meta": {
            "prompt_version": PROMPT_VERSION,
            "model": MODEL_TAG,
            "generated_at": datetime.datetime.now().isoformat(timespec="seconds"),
        },
    }


def main() -> int:
    samples = {sample.id: sample for sample in runner.load_samples()}
    missing = [case_id for case_id in BASELINE_CASE_IDS if case_id not in samples]
    if missing:
        raise SystemExit(f"基线样本不存在：{', '.join(missing)}")

    runner.BASELINE_DIR.mkdir(parents=True, exist_ok=True)
    for case_id in BASELINE_CASE_IDS:
        payload = build_recording(samples[case_id])
        path = runner.BASELINE_DIR / f"{case_id}.json"
        path.write_text(
            json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        print(f"已写入基线录制：{path}")
    print(f"完成 {len(BASELINE_CASE_IDS)} 份离线基线录制。")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
