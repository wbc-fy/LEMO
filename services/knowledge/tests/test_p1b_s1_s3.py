"""S1–S3 回归测试。"""

from __future__ import annotations

import json
import time
from pathlib import Path

import numpy as np
import pytest

import cli
from knowledge import text as text_utils
from knowledge.embedding import HashEmbedder
from knowledge.importer import import_authorized, load_authorizations
from knowledge.retrieval import _rrf, embed_stats, retrieve_engine
from knowledge.store import Store

from conftest import copy_corpus, write_authorizations

SERVICE_DIR = Path(__file__).resolve().parent.parent


def _fixture(tmp_path: Path, files: list[str] | None = None) -> tuple[Store, HashEmbedder, Path]:
    root = copy_corpus(tmp_path / "corpus", names=files)
    auth = write_authorizations(root, tmp_path / "auth.json", source_url="/help")
    embedder = HashEmbedder()
    store = Store(
        tmp_path / "index.db",
        mode="fixture",
        namespace=cli.namespace_for("fixture", root),
        model_revision=embedder.revision,
    )
    authorizations, errors = load_authorizations(auth)
    assert errors == []
    import_authorized(
        store, root=root, authorizations=authorizations, prefix="", embedder=embedder, manifest_sha256="sha"
    )
    return store, embedder, root


# ---------------- S1 ----------------


def test_rrf_keeps_both_raw_scores(tmp_path: Path) -> None:
    store, embedder, _ = _fixture(tmp_path, files=["publish-note.md", "build.md"])
    result = retrieve_engine(store, "发布笔记最多几张图", 5, embedder=embedder, engine="hybrid")
    assert result.hits
    top = result.hits[0]
    assert top.score < 0.1  # 融合排序分（RRF 量级）
    assert top.keyword_score is not None and top.keyword_score > 0
    assert top.vector_score is not None
    assert top.rank_keyword is not None or top.rank_vector is not None
    store.close()


def test_rrf_preserves_coverage_and_semantic() -> None:
    from knowledge.retrieval import Candidate

    def candidate(chunk_id: str, coverage: float, semantic: float) -> Candidate:
        item = Candidate(chunk_id, "d", "s", "t", "tokens", "src", None, None, 0.0)
        item.coverage = coverage
        item.semantic = semantic
        return item

    keyword = [candidate("a", 0.9, 0.0), candidate("b", 0.5, 0.0)]
    vector = [candidate("b", 0.0, 0.88), candidate("a", 0.0, 0.77)]
    fused = _rrf(keyword, vector)
    by_id = {item.chunk_id: item for item in fused}
    assert by_id["a"].keyword_score == pytest.approx(0.9)
    assert by_id["a"].vector_score == pytest.approx(0.77)
    assert by_id["b"].keyword_score == pytest.approx(0.5)
    assert by_id["b"].vector_score == pytest.approx(0.88)
    assert all(item.score < 0.1 for item in fused)  # 融合分没有被原始分覆盖


def test_keyword_and_vector_engines_expose_scores(tmp_path: Path) -> None:
    store, embedder, _ = _fixture(tmp_path, files=["publish-note.md"])
    keyword = retrieve_engine(store, "发布笔记", 5, engine="keyword")
    vector = retrieve_engine(store, "发布笔记", 5, embedder=embedder, engine="vector")
    assert keyword.hits[0].keyword_score == pytest.approx(keyword.hits[0].score)
    assert vector.hits[0].vector_score == pytest.approx(vector.hits[0].score)
    store.close()


# ---------------- S2 ----------------


class _SlowEmbedder(HashEmbedder):
    def __init__(self, delay: float = 0.4):
        super().__init__()
        self.delay = delay

    def embed_query(self, query: str) -> np.ndarray:
        time.sleep(self.delay)
        return super().embed_query(query)


def test_bounded_executor_rejects_when_queue_full(tmp_path: Path, monkeypatch) -> None:
    import knowledge.retrieval as retrieval

    monkeypatch.setattr(retrieval, "EMBED_MAX_QUEUE", 0)
    monkeypatch.setattr(retrieval, "_EMBED_SLOTS", __import__("threading").BoundedSemaphore(value=1))
    store, _, _ = _fixture(tmp_path, files=["publish-note.md"])
    slow = _SlowEmbedder(0.5)
    # 第一个占住唯一槽位（超时释放后仍在后台跑），第二个应立即被拒绝或超时。
    errors = []
    for _ in range(3):
        try:
            retrieve_engine(store, "发布笔记", 5, embedder=slow, engine="vector", timeout_ms=50)
        except Exception as exc:  # noqa: BLE001
            errors.append(type(exc).__name__)
    stats = embed_stats()
    assert errors, "连续超时必须报错而不是无限堆积"
    assert stats["submitted"] >= 1
    assert stats["rejected"] + stats["timeouts"] + stats["cancelled"] >= 1
    store.close()


def test_repeated_timeouts_release_slots(tmp_path: Path) -> None:
    store, embedder, _ = _fixture(tmp_path, files=["publish-note.md"])
    slow = _SlowEmbedder(0.2)
    before = embed_stats()
    for _ in range(5):
        with pytest.raises(Exception):
            retrieve_engine(store, "发布笔记", 5, embedder=slow, engine="vector", timeout_ms=20)
    time.sleep(1.0)  # 让后台推理自然结束
    stats = embed_stats()
    assert stats["submitted"] - before["submitted"] >= 5
    # 槽位已释放：正常请求仍可完成
    ok = retrieve_engine(store, "发布笔记", 5, embedder=embedder, engine="vector", timeout_ms=1000)
    assert ok.hits
    store.close()


def test_timeout_distinguishes_cancel_vs_wait(tmp_path: Path) -> None:
    store, _, _ = _fixture(tmp_path, files=["publish-note.md"])
    slow = _SlowEmbedder(0.3)
    before = embed_stats()
    with pytest.raises(Exception):
        retrieve_engine(store, "发布笔记", 5, embedder=slow, engine="vector", timeout_ms=20)
    after = embed_stats()
    delta_cancel = after["cancelled"] - before["cancelled"]
    delta_timeout = after["timeouts"] - before["timeouts"]
    assert delta_cancel + delta_timeout >= 1
    assert after["rejected"] >= before["rejected"]
    store.close()


# ---------------- S3 ----------------


def test_model_load_failure_keeps_index_degraded(tmp_path: Path) -> None:
    root = copy_corpus(tmp_path / "corpus", names=["publish-note.md"])
    auth = write_authorizations(root, tmp_path / "auth.json")
    db = tmp_path / "s3.db"
    base = ["--db", str(db), "--mode", "fixture", "--root", str(root), "--embedder", "hash"]
    assert cli.main(base + ["import", "--auth", str(auth)]) == 0
    assert json.loads(_stats(base))["auth_health"]["health"] == "ok"

    # 模型目录缺失 → 加载失败 → 退出 2 且索引保持 degraded。
    bad = [
        "--db", str(db), "--mode", "fixture", "--root", str(root),
        "--embedder", "onnx", "--model-dir", str(tmp_path / "missing-model"),
    ]
    assert cli.main(bad + ["import", "--auth", str(auth)]) == 2
    stats = json.loads(_stats(base))
    assert stats["auth_health"]["health"] == "degraded"
    assert "模型加载失败" in stats["auth_health"]["reason"]


def _stats(args: list[str]) -> str:
    import os
    import subprocess
    import sys

    env = {**os.environ, "PYTHONIOENCODING": "utf-8"}
    result = subprocess.run(
        [sys.executable, str(SERVICE_DIR / "cli.py"), *args, "stats"],
        cwd=str(SERVICE_DIR),
        capture_output=True,
        encoding="utf-8",
        errors="replace",
        env=env,
    )
    assert result.returncode == 0, result.stderr[-500:]
    return result.stdout


def test_revoke_without_service_restart(tmp_path: Path) -> None:
    """S3：服务不重启，撤销后必须立即不可检索。"""
    from fastapi.testclient import TestClient

    from knowledge.api import create_app

    root = copy_corpus(tmp_path / "corpus", names=["publish-note.md", "build.md"])
    auth = write_authorizations(root, tmp_path / "auth.json")
    db = tmp_path / "live.db"
    namespace = cli.namespace_for("fixture", root)
    base = ["--db", str(db), "--mode", "fixture", "--root", str(root), "--namespace", namespace, "--embedder", "hash"]
    assert cli.main(base + ["import", "--auth", str(auth)]) == 0

    app = create_app(db, mode="fixture", namespace=namespace, embedder=HashEmbedder())
    with TestClient(app) as client:
        first = client.post("/v1/retrieve", json={"query": "发布笔记最多几张图"}).json()
        assert any(hit["source_id"] == "publish-note.md" for hit in first["hits"])

        payload = json.loads(auth.read_text(encoding="utf-8"))
        for record in payload["records"]:
            if record["source_id"] == "publish-note.md":
                record["approved"] = False
        auth.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
        assert cli.main(base + ["import", "--auth", str(auth)]) == 0

        second = client.post("/v1/retrieve", json={"query": "发布笔记最多几张图"}).json()
        assert all(hit["source_id"] != "publish-note.md" for hit in second["hits"])
