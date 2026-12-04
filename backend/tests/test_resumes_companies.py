# SPDX-License-Identifier: Apache-2.0
"""``GET /api/resumes/companies``（001）：公司选项的聚合口径。

三条不变量，任何一条错了都会让"下拉说 5 份、点进去只有 3 份"：

1. 只统计已保存 + 未删的简历（``saved_only()`` + ``trash.live_only()``）；
2. ``GROUP BY trim(company)`` 且排除空串——「未关联公司」是前端固定追加的一项；
3. 排序走 ``rf_pinyin``（中文按拼音、英文按字母），与列表的 ``company_asc`` 一致。

同时验证 ``GET /api/resumes`` 的 ``company`` / ``company_empty`` 与之一致：选项里写多少份，
列表 total 就是多少。
"""

from app.models.resume import ResumeRecord


def _seed(db_session, *, title: str, company: str, draft: bool = False) -> int:
    record = ResumeRecord(title=title, company=company, content={"summary": ""}, draft=draft)
    db_session.add(record)
    db_session.commit()
    return record.id


def test_companies_groups_by_trimmed_name_with_counts(client, db_session):
    """同名（含前后空格差异）归一家；空公司与草稿不进选项。"""
    _seed(db_session, title="A1", company="字节跳动")
    _seed(db_session, title="A2", company="字节跳动 ")
    _seed(db_session, title="B1", company="阿里巴巴")
    _seed(db_session, title="空公司", company="")
    _seed(db_session, title="纯空白", company="   ")
    _seed(db_session, title="草稿", company="字节跳动", draft=True)

    rows = client.get("/api/resumes/companies").json()

    assert rows == [
        {"company": "阿里巴巴", "count": 1},
        {"company": "字节跳动", "count": 2},
    ]
    # 与列表同一份口径：选项写 2 份，列表 total 就是 2。
    assert client.get("/api/resumes", params={"company": "字节跳动"}).json()["total"] == 2
    # 只差前后空格的另一种写法同样命中（trim 归一）。
    assert client.get("/api/resumes", params={"company": " 字节跳动 "}).json()["total"] == 2


def test_companies_keyword_escapes_like_wildcards(client, db_session):
    """``keyword`` 走 ``escape_like``：``%`` / ``_`` 是字面量，不是通配符。"""
    _seed(db_session, title="1", company="100%科技")
    _seed(db_session, title="2", company="1000科技")
    _seed(db_session, title="3", company="a_b 公司")
    _seed(db_session, title="4", company="axb 公司")

    percent = client.get("/api/resumes/companies", params={"keyword": "100%"}).json()
    assert [row["company"] for row in percent] == ["100%科技"]

    underscore = client.get("/api/resumes/companies", params={"keyword": "a_b"}).json()
    assert [row["company"] for row in underscore] == ["a_b 公司"]


def test_companies_respects_limit_and_hides_trashed_resumes(client, db_session):
    """``limit`` 截断（下拉每页 20 家）；回收站里的简历不再贡献份数。"""
    kept = _seed(db_session, title="留下", company="甲公司")
    gone = _seed(db_session, title="删掉", company="乙公司")
    _seed(db_session, title="丙", company="丙公司")

    limited = client.get("/api/resumes/companies", params={"limit": 2}).json()
    assert len(limited) == 2

    client.delete(f"/api/resumes/{gone}")
    assert "乙公司" not in [row["company"] for row in client.get("/api/resumes/companies").json()]
    # 保留下来的那条不受影响（存在性断言，避免"整张表都空了"也算通过）。
    assert kept in client.get("/api/resumes/ids").json()


def test_company_empty_selects_rows_without_company(client, db_session):
    """``company_empty`` 只取公司为空的简历，与 ``company`` 互斥（哨兵优先）。"""
    with_company = _seed(db_session, title="有公司", company="字节跳动")
    blank = _seed(db_session, title="空串", company="")
    spaces = _seed(db_session, title="纯空白", company="  ")

    payload = client.get("/api/resumes", params={"company_empty": True}).json()
    assert {item["id"] for item in payload["items"]} == {blank, spaces}

    # 两个参数同时给：哨兵优先（真实公司名不可能长得像一个开关）。
    both = client.get("/api/resumes", params={"company_empty": True, "company": "字节跳动"}).json()
    assert {item["id"] for item in both["items"]} == {blank, spaces}
    assert with_company not in {item["id"] for item in both["items"]}
