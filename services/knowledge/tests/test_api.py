"""HTTP 契约：健康检查与检索接口的字段、错误码与空态。"""

from __future__ import annotations

import re
from pathlib import Path

from fastapi.testclient import TestClient

from knowledge.api import create_app
from knowledge.importer import import_authorized, load_authorizations
from knowledge.store import Store

from conftest import copy_corpus, write_authorizations

VERSION_RE = re.compile(r"^idx2\.none\.[0-9a-f]{8}\.[0-9a-f]{16}$")


def _client(tmp_path: Path) -> tuple[TestClient, Store]:
    db = tmp_path / "index.db"
    return TestClient(create_app(db, mode="diagnostic", namespace="diag:api", engine="keyword")), Store(
        db, mode="diagnostic", namespace="diag:api"
    )


def _import(tmp_path: Path, db: Path) -> None:
    root = copy_corpus(tmp_path / "corpus")
    auth = write_authorizations(root, tmp_path / "auth.json")
    store = Store(db, mode="diagnostic", namespace="diag:api")
    report = import_authorized(store, root=root, authorizations=load_authorizations(auth)[0], prefix="")
    assert report.totals["failed"] == 0
    store.close()


def test_healthz_empty(tmp_path: Path) -> None:
    client, store = _client(tmp_path)
    with client:
        body = client.get("/healthz").json()
    assert body["status"] == "ok"
    assert body["docs"] == 0 and body["chunks"] == 0
    assert VERSION_RE.match(body["index_version"]), body["index_version"]
    assert body["model_revision"] == "none"
    assert body["format"] == "2"
    store.close()


def test_retrieve_empty_index(tmp_path: Path) -> None:
    client, store = _client(tmp_path)
    with client:
        response = client.post("/v1/retrieve", json={"query": "发布笔记最多几张图"})
    body = response.json()
    assert response.status_code == 200
    assert body["status"] == "empty"
    assert body["evidence_status"] == "none"
    assert body["hits"] == []
    assert body["message"] == "没有找到相关资料"
    store.close()


def test_retrieve_hit(tmp_path: Path) -> None:
    db = tmp_path / "index.db"
    _import(tmp_path, db)
    with TestClient(create_app(db, mode="diagnostic", namespace="diag:api", engine="keyword")) as client:
        body = client.post("/v1/retrieve", json={"query": "发布笔记最多几张图"}).json()
    assert body["status"] == "ok"
    assert body["evidence_status"] == "sufficient"
    assert body["hits"][0]["source_id"] == "publish-note.md"
    assert body["hits"][0]["section"].endswith("图片数量")
    assert body["hits"][0]["source_url"] == "/help"
    assert body["hits"][0]["score"] >= 0.6


def test_retrieve_validation(tmp_path: Path) -> None:
    db = tmp_path / "index.db"
    _import(tmp_path, db)
    with TestClient(create_app(db, mode="diagnostic", namespace="diag:api", engine="keyword")) as client:
        assert client.post("/v1/retrieve", json={"query": "   "}).status_code == 400
        assert client.post("/v1/retrieve", json={"query": "x", "domain": "model"}).status_code == 400
        assert client.post("/v1/retrieve", json={"query": "x", "top_k": 11}).status_code == 422
        assert client.post("/v1/retrieve", json={"query": "x" * 501}).status_code == 422
        assert client.post("/v1/retrieve", json={}).status_code == 422
