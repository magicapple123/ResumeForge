# SPDX-License-Identifier: Apache-2.0
"""从链接 / GitHub 安装技能包（#25）的接口测试。

**全程离线**：DNS 由 ``fake_public_dns`` 固定，网络由 ``httpx.MockTransport`` 注入。
这里真正要守的是安全边界——私网、重定向跳内网、超大响应都必须在本机就停下来，
而不是"请求发出去之后再检查"。
"""

import io
import tarfile
import zipfile

import httpx
import pytest
from app.api import skills as skills_api
from app.services.net_client import build_client
from app.services.skill_install import MAX_DOWNLOAD_BYTES

STANDARD_SKILL = (
    "---\n"
    "name: pdf-extract\n"
    "description: 从 PDF 里抽取文本\n"
    "license: Apache-2.0\n"
    "---\n\n"
    "按步骤抽取文本。\n"
)

PRIVATE_URLS = [
    "http://127.0.0.1/skill.zip",
    "http://10.0.0.5/skill.zip",
    "http://169.254.169.254/latest/meta-data/skill.zip",
    "http://100.64.0.1/skill.zip",
]


def _install(client, **payload):
    return client.post("/api/assistant/skills/install", json=payload)


@pytest.fixture
def mock_network(monkeypatch):
    """把安装链路的 HTTP 层换成注入的 handler；返回「装 handler」的入口与请求记录。"""
    seen: list[str] = []

    def use(handler):
        def transport_handler(request: httpx.Request) -> httpx.Response:
            seen.append(str(request.url))
            return handler(request)

        monkeypatch.setattr(
            skills_api,
            "default_client_factory",
            lambda url: build_client(
                transport=httpx.MockTransport(transport_handler), follow_redirects=False
            ),
        )

    return use, seen


def _zip_bytes(members: dict[str, str | bytes]) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for name, content in members.items():
            archive.writestr(name, content)
    return buffer.getvalue()


def _tar_gz_bytes(members: dict[str, str]) -> bytes:
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode="w:gz") as archive:
        for name, content in members.items():
            payload = content.encode()
            info = tarfile.TarInfo(name)
            info.size = len(payload)
            archive.addfile(info, io.BytesIO(payload))
    return buffer.getvalue()


def _bytes_response(content: bytes, content_type: str = "application/zip") -> httpx.Response:
    return httpx.Response(200, content=content, headers={"content-type": content_type})


# ---------------------------------------------------------------------------
# 私网 / SSRF
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("url", PRIVATE_URLS)
def test_install_rejects_non_public_targets_before_any_request(
    client, fake_public_dns, mock_network, url
):
    use, seen = mock_network
    use(lambda request: pytest.fail("私网地址不该发出任何请求"))

    response = _install(client, source="url", url=url)

    assert response.status_code == 400, response.text
    assert "公网" in response.json()["detail"]
    assert seen == []


def test_a_public_host_that_resolves_to_a_private_address_is_rejected(
    client, fake_public_dns, mock_network
):
    """域名不是护身符：解析结果落在内网同样拒绝。"""
    use, seen = mock_network
    use(lambda request: pytest.fail("解析到内网的主机不该发出请求"))

    response = _install(client, source="url", url="http://files.internal.example/skill.zip")

    assert response.status_code == 400, response.text
    assert seen == []


def test_a_redirect_into_the_private_network_is_rejected_at_that_hop(
    client, fake_public_dns, mock_network
):
    """公网地址 302 到内网：第二个请求根本不能发出（每跳重新判定）。"""
    use, seen = mock_network
    use(lambda request: httpx.Response(302, headers={"location": "http://10.0.0.5/skill.zip"}))

    response = _install(client, source="url", url="https://skills.example.com/skill.zip")

    assert response.status_code == 400, response.text
    assert len(seen) == 1
    assert "10.0.0.5" not in seen[0]


def test_redirects_beyond_the_hop_limit_are_abandoned(client, fake_public_dns, mock_network):
    use, seen = mock_network
    use(
        lambda request: httpx.Response(
            302, headers={"location": "https://skills.example.com/next.zip"}
        )
    )

    response = _install(client, source="url", url="https://skills.example.com/skill.zip")

    assert response.status_code == 400, response.text
    assert "重定向" in response.json()["detail"]
    # 首跳 + 3 次跟随，第 4 次跟随被拒。
    assert len(seen) == 4


# ---------------------------------------------------------------------------
# 大小与类型
# ---------------------------------------------------------------------------


def test_a_declared_oversized_payload_is_rejected_without_reading_it(
    client, fake_public_dns, mock_network
):
    use, _seen = mock_network
    use(
        lambda request: httpx.Response(
            200,
            headers={
                "content-length": str(MAX_DOWNLOAD_BYTES + 1),
                "content-type": "application/zip",
            },
        )
    )

    response = _install(client, source="url", url="https://skills.example.com/big.zip")

    assert response.status_code == 413, response.text
    assert "20 MB" in response.json()["detail"]


def test_a_streamed_payload_over_the_limit_is_aborted(client, fake_public_dns, mock_network):
    """没有（或谎报）content-length 时，按实际读取量中止。"""
    use, _seen = mock_network
    payload = b"0" * (MAX_DOWNLOAD_BYTES + 1024)
    use(lambda request: _bytes_response(payload))

    response = _install(client, source="url", url="https://skills.example.com/big.zip")

    assert response.status_code == 413, response.text


def test_an_unsupported_content_type_is_rejected(client, fake_public_dns, mock_network):
    use, _seen = mock_network
    use(lambda request: _bytes_response(b"<html></html>", "text/html"))

    response = _install(client, source="url", url="https://skills.example.com/page.html")

    assert response.status_code == 415, response.text


# ---------------------------------------------------------------------------
# URL 安装
# ---------------------------------------------------------------------------


def test_a_markdown_url_installs_directly(client, fake_public_dns, mock_network):
    """没写 license 的包照样装，但必须提示"未声明许可证，请自行确认授权"。"""
    without_license = (
        "---\nname: pdf-extract\ndescription: 从 PDF 里抽取文本\n---\n\n按步骤抽取文本。\n"
    )
    use, _seen = mock_network
    use(lambda request: _bytes_response(without_license.encode(), "text/markdown"))

    response = _install(client, source="url", url="https://skills.example.com/pdf-extract.md")

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["imported"]["name"] == "pdf-extract"
    assert body["candidates"] == []
    assert any("许可证" in warning for warning in body["imported"]["warnings"])


def test_a_url_zip_with_one_skill_installs_it(client, fake_public_dns, mock_network):
    members = {
        "pdf-extract/SKILL.md": STANDARD_SKILL,
        "pdf-extract/references/notes.md": "注意事项。",
        "pdf-extract/scripts/run.py": "print('只存不执行')",
    }
    use, _seen = mock_network
    use(lambda request: _bytes_response(_zip_bytes(members)))

    response = _install(client, source="url", url="https://skills.example.com/pdf-extract.zip")

    assert response.status_code == 200, response.text
    imported = response.json()["imported"]
    assert imported["name"] == "pdf-extract"
    assert imported["files"] == ["references/notes.md", "scripts/run.py"]
    assert any("不会执行" in warning for warning in imported["warnings"])


def test_a_missing_url_is_a_422(client):
    response = _install(client, source="url")

    assert response.status_code == 422, response.text


# ---------------------------------------------------------------------------
# GitHub 安装
# ---------------------------------------------------------------------------


def _multi_skill_repo() -> bytes:
    return _tar_gz_bytes(
        {
            "repo-main/alpha/SKILL.md": "---\nname: alpha\n---\n\n甲技能。\n",
            "repo-main/alpha/references/a.md": "甲的参考",
            "repo-main/beta/SKILL.md": "---\nname: beta\n---\n\n乙技能。\n",
        }
    )


def test_a_repository_with_several_skills_lists_candidates_first(
    client, fake_public_dns, mock_network
):
    use, seen = mock_network
    use(lambda request: _bytes_response(_multi_skill_repo(), "application/gzip"))

    response = _install(client, source="github", repo="owner/repo")

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["imported"] is None
    assert [item["name"] for item in body["candidates"]] == ["alpha", "beta"]
    assert [item["path"] for item in body["candidates"]] == ["repo-main/alpha", "repo-main/beta"]
    assert seen[0] == "https://codeload.github.com/owner/repo/tar.gz/HEAD"


def test_only_the_selected_candidate_is_imported(client, fake_public_dns, mock_network):
    use, _seen = mock_network
    use(lambda request: _bytes_response(_multi_skill_repo(), "application/gzip"))

    response = _install(client, source="github", repo="owner/repo", path="repo-main/beta")

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["candidates"] == []
    assert body["imported"]["name"] == "beta"
    assert body["imported"]["files"] == []


def test_selecting_a_path_that_is_not_a_candidate_is_rejected(
    client, fake_public_dns, mock_network
):
    use, _seen = mock_network
    use(lambda request: _bytes_response(_multi_skill_repo(), "application/gzip"))

    response = _install(client, source="github", repo="owner/repo", path="repo-main/../../etc")

    assert response.status_code == 400, response.text


def test_a_repository_without_skill_md_says_what_was_searched(
    client, fake_public_dns, mock_network
):
    use, _seen = mock_network
    use(
        lambda request: _bytes_response(
            _tar_gz_bytes({"repo-main/README.md": "没有技能"}), "application/gzip"
        )
    )

    response = _install(client, source="github", repo="owner/repo")

    assert response.status_code == 400, response.text
    assert "SKILL.md" in response.json()["detail"]


def test_a_private_or_missing_repository_explains_the_public_only_rule(
    client, fake_public_dns, mock_network
):
    use, _seen = mock_network
    use(lambda request: httpx.Response(404))

    response = _install(client, source="github", repo="owner/private-repo")

    assert response.status_code == 400, response.text
    assert "公开仓库" in response.json()["detail"]


def test_a_bad_repository_name_is_rejected_before_any_request(
    client, fake_public_dns, mock_network
):
    use, seen = mock_network
    use(lambda request: pytest.fail("仓库名不合法时不该发请求"))

    response = _install(client, source="github", repo="../../etc/passwd")

    assert response.status_code == 400, response.text
    assert seen == []


def test_installing_by_github_rejects_a_url_field(client):
    response = _install(client, source="github", url="https://example.com/x.zip")

    assert response.status_code == 422, response.text


# ---------------------------------------------------------------------------
# L-20：超限成员不连坐 / 网络异常成人话 / 总截止时限
# ---------------------------------------------------------------------------


def _skill_text(name: str) -> str:
    return f"---\nname: {name}\ndescription: 示例技能\nlicense: MIT\n---\n\n按步骤执行。\n"


def test_oversized_main_file_is_skipped_not_fatal(client, fake_public_dns, mock_network):
    """主文件超限：所在候选置灰带原因，另一个候选照常可装，边界警告非空。"""
    use, _seen = mock_network
    members = {
        "alpha/SKILL.md": _skill_text("alpha"),
        "beta/SKILL.md": b"#" * 100_000,
    }
    use(lambda request: _bytes_response(_zip_bytes(members)))

    response = _install(client, source="url", url="https://skills.example.com/pack.zip")

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["imported"] is None
    by_path = {item["path"]: item for item in body["candidates"]}
    assert set(by_path) == {"alpha", "beta"}
    assert by_path["alpha"]["blocked"] is False
    blocked = by_path["beta"]
    assert blocked["blocked"] is True
    assert blocked["blocked_reason"]
    assert body["warnings"], "被跳过的成员必须带出边界警告"


def test_warnings_only_count_skipped_members_inside_candidate_dirs(
    client, fake_public_dns, mock_network
):
    """18b：边界警告只统计入选候选目录下被跳过的成员；包根目录的二进制不连坐。"""
    members = {
        "alpha/SKILL.md": _skill_text("alpha"),
        "alpha/assets/icon.png": b"\x89PNG binary",
        "logo.png": b"\x89PNG root binary",
    }
    use, _seen = mock_network
    use(lambda request: _bytes_response(_zip_bytes(members)))

    response = _install(client, source="url", url="https://skills.example.com/pack.zip")

    assert response.status_code == 200, response.text
    body = response.json()
    joined = " ".join(body["warnings"])
    assert "alpha/assets/icon.png" in joined
    assert "logo.png" not in joined


def test_github_install_records_owner_repo_as_source_name(
    client, fake_public_dns, mock_network
):
    """18d：GitHub 来源的来源名落 ``owner/repo``，不落成 tarball 地址尾部的 ``HEAD``。"""
    use, _seen = mock_network
    use(lambda request: _bytes_response(_multi_skill_repo(), "application/gzip"))

    response = _install(client, source="github", repo="anthropics/skills", path="repo-main/beta")

    assert response.status_code == 200, response.text
    assert response.json()["imported"]["source_name"] == "anthropics/skills"


def test_blocked_candidate_cannot_be_installed(client, fake_public_dns, mock_network):
    use, _seen = mock_network
    members = {
        "alpha/SKILL.md": _skill_text("alpha"),
        "beta/SKILL.md": b"#" * 100_000,
    }
    use(lambda request: _bytes_response(_zip_bytes(members)))

    response = _install(client, source="url", url="https://skills.example.com/pack.zip", path="beta")

    assert response.status_code == 400, response.text
    assert response.json()["detail"]


def test_normal_candidate_still_installs_after_a_blocked_one(
    client, fake_public_dns, mock_network
):
    use, _seen = mock_network
    members = {
        "alpha/SKILL.md": _skill_text("alpha"),
        "beta/SKILL.md": b"#" * 100_000,
    }
    use(lambda request: _bytes_response(_zip_bytes(members)))

    response = _install(client, source="url", url="https://skills.example.com/pack.zip", path="alpha")

    assert response.status_code == 200, response.text
    assert response.json()["imported"]["name"] == "alpha"


def test_network_read_timeout_maps_to_502_with_guidance(
    client, fake_public_dns, mock_network
):
    use, _seen = mock_network

    def handler(_request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("read timed out")

    use(handler)

    response = _install(client, source="url", url="https://skills.example.com/x.zip")

    assert response.status_code == 502, response.text
    assert response.json()["detail"]


def test_route_enforces_total_download_deadline(
    client, fake_public_dns, mock_network, monkeypatch
):
    # 总截止时限压到 0：外层 wait_for 必须兜底成 504，而不是 500 或无限转圈。
    monkeypatch.setattr(skills_api, "DOWNLOAD_DEADLINE_SECONDS", 0)
    use, _seen = mock_network
    use(lambda request: _bytes_response(_zip_bytes({"x/SKILL.md": _skill_text("x")})))

    response = _install(client, source="url", url="https://skills.example.com/x.zip")

    assert response.status_code == 504, response.text
    assert response.json()["detail"]


def test_download_deadline_exceeded_maps_to_504(fake_public_dns):
    from time import monotonic

    from app.services.skill_install import SkillSourceTimeout, download

    def factory(_url: str) -> httpx.Client:
        return build_client(
            transport=httpx.MockTransport(lambda _req: _bytes_response(b"x")),
            follow_redirects=False,
        )

    with pytest.raises(SkillSourceTimeout) as caught:
        download(
            "https://skills.example.com/x.md",
            client_factory=factory,
            deadline=monotonic() - 1,
        )

    assert caught.value.status_code == 504
