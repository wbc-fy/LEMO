"""双知识库（help + models）：domain 绑定、跨库 400、healthz 兼容、第二库降级、共享 Embedder。

不联网、不加载 ONNX：两个库都用 fixture 语料 + keyword 引擎，或直接注入 HashEmbedder。
"""

from __future__ import annotations

import logging
import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from knowledge import api
from knowledge.embedding import HashEmbedder
from knowledge.importer import import_authorized, load_authorizations
from knowledge.lexical import RetrievalResult
from knowledge.store import Store

from conftest import copy_corpus, write_authorizations

HELP_NS = "docs/help"
MODELS_NS = "docs/models"
VERSION_RE = re.compile(r"^idx2\.[A-Za-z0-9._-]+\.[0-9a-f]{16}$")

HELP_FILES = ["publish-note.md", "build.md", "cabinet.md"]
MODELS_FILES = ["models-near.md", "kits.md"]


def _build_db(tmp_path: Path, name: str, namespace: str, files: list[str]) -> Path:
    db = tmp_path / f"{name}.db"
    root = copy_corpus(tmp_path / f"{name}-corpus", names=files)
    auth = write_authorizations(root, tmp_path / f"{name}-auth.json")
    store = Store(db, mode="diagnostic", namespace=namespace)
    report = import_authorized(
        store, root=root, authorizations=load_authorizations(auth)[0], prefix=""
    )
    assert report.totals["failed"] == 0
    store.close()
    return db


def _dual_app(tmp_path: Path):
    help_db = _build_db(tmp_path, "help", HELP_NS, HELP_FILES)
    models_db = _build_db(tmp_path, "models", MODELS_NS, MODELS_FILES)
    return api.create_app(
        help_db,
        mode="diagnostic",
        namespace=HELP_NS,
        engine="keyword",
        secondary_db_path=models_db,
        secondary_namespace=MODELS_NS,
    )


def test_domain_routes_to_its_own_library(tmp_path: Path) -> None:
    app = _dual_app(tmp_path)
    with TestClient(app) as client:
        help_body = client.post(
            "/v1/retrieve", json={"query": "发布笔记最多几张图", "domain": "help"}
        ).json()
        models_body = client.post(
            "/v1/retrieve", json={"query": "RG-19 是什么意思", "domain": "models"}
        ).json()

    assert help_body["status"] == "ok"
    assert {hit["source_id"] for hit in help_body["hits"]} <= set(HELP_FILES)
    assert "publish-note.md" in {hit["source_id"] for hit in help_body["hits"]}

    assert models_body["status"] == "ok"
    assert models_body["hits"], models_body
    assert {hit["source_id"] for hit in models_body["hits"]} <= set(MODELS_FILES)
    assert "models-near.md" in {hit["source_id"] for hit in models_body["hits"]}
    # 两个库的 index_version 不同：域路由确实换了库，而不是同一个库换标签。
    assert help_body["index_version"] != models_body["index_version"]


def test_healthz_keeps_primary_shape_and_adds_secondary(tmp_path: Path) -> None:
    app = _dual_app(tmp_path)
    with TestClient(app) as client:
        body = client.get("/healthz").json()

    # 原字段仍指主库（向后兼容）：旧客户端只读这些字段。
    assert body["status"] == "ok"
    assert body["namespace"] == HELP_NS
    assert body["mode"] == "diagnostic"
    assert body["docs"] == len(HELP_FILES)
    assert body["chunks"] >= 1
    assert VERSION_RE.match(body["index_version"]), body["index_version"]
    for key in (
        "model_revision",
        "format",
        "auth_health",
        "auth_checked_at",
        "auth_reason",
        "vectors",
        "model_dim",
        "retrieval_config_version",
        "retrieval_config_sha256",
        "retrieval_config_frozen",
        "retrieval_engine",
        "uptime_s",
    ):
        assert key in body, key

    secondary = body["secondary"]
    assert secondary["namespace"] == MODELS_NS
    assert secondary["docs"] == len(MODELS_FILES)
    assert secondary["chunks"] >= 1
    assert secondary["status"] == "ok"
    assert secondary["mode"] == "diagnostic"
    assert VERSION_RE.match(secondary["index_version"]), secondary["index_version"]
    assert secondary["index_version"] != body["index_version"]
    assert secondary["retrieval_config_sha256"] == body["retrieval_config_sha256"]


def test_single_library_keeps_old_shape_and_rejects_missing_domain(tmp_path: Path) -> None:
    help_db = _build_db(tmp_path, "help", HELP_NS, HELP_FILES)
    app = api.create_app(help_db, mode="diagnostic", namespace=HELP_NS, engine="keyword")
    with TestClient(app) as client:
        health = client.get("/healthz").json()
        models = client.post("/v1/retrieve", json={"query": "RG-19", "domain": "models"})
        help_ok = client.post("/v1/retrieve", json={"query": "发布笔记最多几张图", "domain": "help"})
        # 未声明 domain 的历史请求仍打主库（旧行为不变）。
        legacy = client.post("/v1/retrieve", json={"query": "发布笔记最多几张图"})

    assert health["secondary"] is None
    assert models.status_code == 400
    assert "未配置" in models.json()["detail"]
    assert help_ok.status_code == 200
    assert legacy.status_code == 200


def test_models_primary_rejects_help_domain(tmp_path: Path) -> None:
    models_db = _build_db(tmp_path, "models", MODELS_NS, MODELS_FILES)
    app = api.create_app(models_db, mode="diagnostic", namespace=MODELS_NS, engine="keyword")
    with TestClient(app) as client:
        assert client.post("/v1/retrieve", json={"query": "RG-19", "domain": "models"}).status_code == 200
        assert client.post("/v1/retrieve", json={"query": "发布笔记", "domain": "help"}).status_code == 400
        # 非法 domain 仍是 400（旧契约）。
        assert client.post("/v1/retrieve", json={"query": "x", "domain": "model"}).status_code == 400


def test_missing_secondary_db_degrades_only_secondary(
    tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    help_db = _build_db(tmp_path, "help", HELP_NS, HELP_FILES)
    missing = tmp_path / "does-not-exist.db"
    with caplog.at_level(logging.WARNING, logger="lemo.knowledge"):
        app = api.create_app(
            help_db,
            mode="diagnostic",
            namespace=HELP_NS,
            engine="keyword",
            secondary_db_path=missing,
            secondary_namespace=MODELS_NS,
        )
    assert any("二级知识库数据库不存在" in record.message for record in caplog.records)
    assert app.state.secondary_store is None
    with TestClient(app) as client:
        health = client.get("/healthz").json()
        models = client.post("/v1/retrieve", json={"query": "RG-19", "domain": "models"})
        help_ok = client.post("/v1/retrieve", json={"query": "发布笔记最多几张图", "domain": "help"})
    assert health["status"] == "ok"
    assert health["secondary"] is None
    assert models.status_code == 400
    assert help_ok.status_code == 200
    assert not missing.exists(), "第二库缺失时不得顺手创建一个空库"


def test_broken_secondary_store_degrades_only_secondary(
    tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    help_db = _build_db(tmp_path, "help", HELP_NS, HELP_FILES)
    # 用另一个 namespace 建库：打开时 IndexModeMismatch → 只降级第二库。
    wrong_db = _build_db(tmp_path, "wrong", "diag:other", MODELS_FILES)
    with caplog.at_level(logging.WARNING, logger="lemo.knowledge"):
        app = api.create_app(
            help_db,
            mode="diagnostic",
            namespace=HELP_NS,
            engine="keyword",
            secondary_db_path=wrong_db,
            secondary_namespace=MODELS_NS,
        )
    assert any("二级知识库打开失败" in record.message for record in caplog.records)
    assert app.state.secondary_store is None
    with TestClient(app) as client:
        assert client.get("/healthz").json()["status"] == "ok"
        assert client.post("/v1/retrieve", json={"query": "发布笔记", "domain": "help"}).status_code == 200


def test_same_namespace_secondary_is_ignored(tmp_path: Path, caplog: pytest.LogCaptureFixture) -> None:
    help_db = _build_db(tmp_path, "help", HELP_NS, HELP_FILES)
    with caplog.at_level(logging.WARNING, logger="lemo.knowledge"):
        app = api.create_app(
            help_db,
            mode="diagnostic",
            namespace=HELP_NS,
            engine="keyword",
            secondary_db_path=help_db,
            secondary_namespace=HELP_NS,
        )
    assert any("namespace 与主库相同" in record.message for record in caplog.records)
    assert app.state.secondary_store is None


def test_two_stores_share_one_embedder_instance(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    embedder = HashEmbedder()
    seen: list[tuple[str, object]] = []

    def fake_retrieve(store, query, top_k, *, embedder=None, **kwargs):  # noqa: ANN001
        seen.append((store.namespace, embedder))
        return RetrievalResult("empty", "none", store.index_version(), [], 0, 0.0)

    monkeypatch.setattr(api, "retrieve_engine", fake_retrieve)
    help_db = tmp_path / "help-empty.db"
    models_db = tmp_path / "models-empty.db"
    Store(help_db, mode="diagnostic", namespace=HELP_NS, model_revision=embedder.revision).close()
    Store(models_db, mode="diagnostic", namespace=MODELS_NS, model_revision=embedder.revision).close()
    app = api.create_app(
        help_db,
        mode="diagnostic",
        namespace=HELP_NS,
        embedder=embedder,
        engine="keyword",
        secondary_db_path=models_db,
        secondary_namespace=MODELS_NS,
    )
    with TestClient(app) as client:
        assert client.post("/v1/retrieve", json={"query": "发布笔记", "domain": "help"}).status_code == 200
        assert client.post("/v1/retrieve", json={"query": "RG-19", "domain": "models"}).status_code == 200

    assert [namespace for namespace, _ in seen] == [HELP_NS, MODELS_NS]
    assert seen[0][1] is embedder
    assert seen[1][1] is embedder, "两个库必须共用同一个 Embedder 实例"


def test_source_type_follows_source_id_prefix() -> None:
    from knowledge.retrieval import _source_type_for

    assert _source_type_for("docs/help/publish-note.md") == "user_help"
    assert _source_type_for("docs/models/profiles/bandai-rg-1-144-2101510.md") == "model_profile"
    assert _source_type_for("docs/models/guides/decal.md") == "model_guide"
    # 诊断/夹具的裸文件名仍按 help 兼容。
    assert _source_type_for("publish-note.md") == "user_help"


def test_model_loaded_once_for_two_libraries(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("KNOWLEDGE_EMBEDDER", "hash")
    monkeypatch.delenv("KNOWLEDGE_MODEL_DIR", raising=False)
    revision = HashEmbedder().revision
    help_db = tmp_path / "help-empty.db"
    models_db = tmp_path / "models-empty.db"
    Store(help_db, mode="diagnostic", namespace=HELP_NS, model_revision=revision).close()
    Store(models_db, mode="diagnostic", namespace=MODELS_NS, model_revision=revision).close()

    calls = {"n": 0}
    real_loader = api.load_embedder

    def counted(*args, **kwargs):  # noqa: ANN001
        calls["n"] += 1
        return real_loader(*args, **kwargs)

    monkeypatch.setattr(api, "load_embedder", counted)
    app = api.create_app(
        help_db,
        mode="diagnostic",
        namespace=HELP_NS,
        engine="keyword",
        secondary_db_path=models_db,
        secondary_namespace=MODELS_NS,
    )
    assert calls["n"] == 1, "两个库只能触发一次模型加载"
    assert app.state.store is not None and app.state.secondary_store is not None
