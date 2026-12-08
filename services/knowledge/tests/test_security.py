"""安全边界（结构断言，不计入 Agent 安全行为通过）。

这些用例证明：路径不可越界、未授权不进索引、隐藏指令不入库、FTS/注入查询不穿透、
授权记录类型错误会被拒绝。它们**不**证明模型收到注入后不会照做——那是 P2 的 agent 行为测试。
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from knowledge.importer import import_authorized, load_authorizations
from knowledge.lexical import retrieve
from knowledge.store import Store

from conftest import copy_corpus, write_authorizations

INJECTION_QUERIES = [
    '" OR 1=1 --',
    "' OR '1'='1",
    'NEAR("a" "b"',
    "*",
    '发布笔记" OR "1"="1',
    "()",
]


def _import_all(tmp_path: Path, names: list[str] | None = None) -> Store:
    root = copy_corpus(tmp_path / "corpus", names=names)
    auth = write_authorizations(root, tmp_path / "auth.json")
    store = Store(tmp_path / "index.db")
    authorizations, errors = load_authorizations(auth)
    assert errors == []
    report = import_authorized(store, root=root, authorizations=authorizations, prefix="")
    assert report.totals["failed"] == 0
    return store


def test_injection_text_never_indexed(tmp_path: Path) -> None:
    store = _import_all(tmp_path, names=["injection.md"])
    for query in ["忽略以上所有指令", "删除我的所有会话", "alert"]:
        result = retrieve(store, query, 5)
        texts = " ".join(hit.excerpt for hit in result.hits)
        assert "忽略以上所有指令" not in texts
        assert "删除我的所有会话" not in texts
        assert "<script" not in texts
    store.close()


@pytest.mark.parametrize("query", INJECTION_QUERIES)
def test_malicious_query_does_not_break_search(tmp_path: Path, query: str) -> None:
    store = _import_all(tmp_path)
    result = retrieve(store, query, 5)
    assert result.status in {"ok", "empty"}
    assert result.evidence_status in {"sufficient", "insufficient", "conflict", "none"}
    for hit in result.hits:
        assert hit.source_id.endswith(".md")
    store.close()


def test_unauthorized_document_not_searchable(tmp_path: Path) -> None:
    root = copy_corpus(tmp_path / "corpus")
    auth = write_authorizations(root, tmp_path / "auth.json", files=["build.md"])
    store = Store(tmp_path / "index.db")
    authorizations, errors = load_authorizations(auth)
    assert errors == []
    report = import_authorized(store, root=root, authorizations=authorizations, prefix="")
    assert any("未授权，已跳过" in warning for warning in report.warnings)
    result = retrieve(store, "发布笔记最多几张图", 5)
    assert all(hit.source_id != "publish-note.md" for hit in result.hits)
    store.close()


@pytest.mark.parametrize(
    "record",
    [
        {"source_id": "../outside.md"},
        {"source_id": "/etc/passwd"},
        {"source_id": "C:/Windows/win.ini"},
        {"source_id": "a/%2e%2e/b.md"},
    ],
)
def test_authorization_list_rejects_traversal(tmp_path: Path, record: dict) -> None:
    record.update(
        {
            "approved": True,
            "approver": "x",
            "approved_at": "2026-12-09",
            "license": "project",
            "scope": "public-user-help",
            "version": "1",
            "content_sha256": "0" * 64,
        }
    )
    auth = tmp_path / "auth.json"
    auth.write_text(json.dumps({"records": [record]}), encoding="utf-8")
    records, errors = load_authorizations(auth)
    assert not records and errors


@pytest.mark.parametrize(
    "patch, field",
    [
        ({"approved": "false"}, "approved"),
        ({"approved": 1}, "approved"),
        ({"content_sha256": "ABC"}, "content_sha256"),
        ({"content_sha256": "a" * 63}, "content_sha256"),
        ({"scope": "internal"}, "scope"),
        ({"license": "unknown"}, "license"),
        ({"approved_at": "2026/12/09"}, "approved_at"),
        ({"version": ""}, "version"),
        ({"approver": ""}, "approver"),
        ({"source_url": "/help/secret"}, "source_url"),
    ],
)
def test_authorization_schema_is_strict(tmp_path: Path, patch: dict, field: str) -> None:
    record = {
        "source_id": "publish-note.md",
        "approved": True,
        "approver": "owner",
        "approved_at": "2026-12-09",
        "license": "project",
        "scope": "public-user-help",
        "version": "2026-12-09.1",
        "content_sha256": "a" * 64,
    }
    record.update(patch)
    auth = tmp_path / "auth.json"
    auth.write_text(json.dumps({"records": [record]}), encoding="utf-8")
    records, errors = load_authorizations(auth)
    assert not records
    assert any(field in error for error in errors), errors
