"""P1-B：Embedding 接口、向量存储、混合检索与型号保护。"""

from __future__ import annotations

import numpy as np
import pytest

import cli
from knowledge import text as text_utils
from knowledge.embedding import (
    EmbeddingError,
    HashEmbedder,
    ModelManifest,
    cosine_scores,
    load_embedder,
    validate_vector,
)
from knowledge.importer import import_authorized, load_authorizations
from knowledge.retrieval import retrieve_engine
from knowledge.store import Store

from conftest import copy_corpus, write_authorizations


def _indexed(tmp_path, files=None, dim=64):
    root = copy_corpus(tmp_path / "corpus", names=files)
    auth = write_authorizations(root, tmp_path / "auth.json", source_url="/help")
    embedder = HashEmbedder(dim=dim)
    db = tmp_path / "index.db"
    store = Store(
        db,
        mode="fixture",
        namespace=cli.namespace_for("fixture", root),
        model_revision=embedder.revision,
    )
    authorizations, errors = load_authorizations(auth)
    assert errors == []
    report = import_authorized(
        store,
        root=root,
        authorizations=authorizations,
        prefix="",
        embedder=embedder,
        manifest_sha256="deadbeef",
    )
    assert report.totals["failed"] == 0
    return store, embedder, root, auth, db


def test_hash_embedder_is_deterministic_and_normalized() -> None:
    embedder = HashEmbedder(dim=64)
    first = embedder.embed_documents(["发布笔记最多 9 张图", "预拼装"])
    second = embedder.embed_documents(["发布笔记最多 9 张图", "预拼装"])
    assert np.allclose(first, second)
    assert first.shape == (2, 64)
    assert np.allclose(np.linalg.norm(first, axis=1), 1.0, atol=1e-5)
    scores = cosine_scores(first, first[0])
    assert scores[0] == pytest.approx(1.0, abs=1e-5)


def test_invalid_vectors_rejected() -> None:
    with pytest.raises(EmbeddingError):
        validate_vector(np.zeros(8), 8)
    with pytest.raises(EmbeddingError):
        validate_vector(np.ones(8), 4)
    with pytest.raises(EmbeddingError):
        validate_vector(np.array([np.nan] * 8), 8)
    with pytest.raises(EmbeddingError):
        cosine_scores(np.ones((2, 4)), np.ones(3))


def test_model_manifest_requires_hashes(tmp_path) -> None:
    model_dir = tmp_path / "model"
    model_dir.mkdir()
    (model_dir / "model.onnx").write_bytes(b"x")
    (model_dir / "tokenizer.json").write_bytes(b"y")
    with pytest.raises(EmbeddingError):
        ModelManifest.load(model_dir)

    import hashlib
    import json

    payload = {
        "name": "test",
        "revision": "rev1",
        "dim": 8,
        "license": "MIT",
        "files": {
            "model.onnx": hashlib.sha256(b"x").hexdigest(),
            "tokenizer.json": hashlib.sha256(b"y").hexdigest(),
        },
    }
    (model_dir / "MANIFEST.json").write_text(json.dumps(payload), encoding="utf-8")
    manifest = ModelManifest.load(model_dir)
    manifest.verify(model_dir)

    (model_dir / "model.onnx").write_bytes(b"tampered")
    with pytest.raises(EmbeddingError):
        manifest.verify(model_dir)
    with pytest.raises(EmbeddingError):
        load_embedder("onnx", model_dir)


def test_vector_import_and_engines(tmp_path) -> None:
    store, embedder, _, _, _ = _indexed(tmp_path, files=["publish-note.md", "build.md"])
    assert store.vector_stats(embedder.revision)["vectors"] == store.stats()["chunks"]
    assert store.model_revision == embedder.revision

    keyword = retrieve_engine(store, "发布笔记最多几张图", 5, engine="keyword")
    vector = retrieve_engine(store, "发布笔记最多几张图", 5, embedder=embedder, engine="vector")
    hybrid = retrieve_engine(store, "发布笔记最多几张图", 5, embedder=embedder, engine="hybrid")

    for result in (keyword, vector, hybrid):
        assert result.status == "ok"
        assert result.hits
        assert result.index_version.startswith(f"idx2.{embedder.revision}.")
    assert any(hit.source_id == "publish-note.md" for hit in hybrid.hits)
    store.close()


def test_vector_version_changes_and_delete_cascades(tmp_path) -> None:
    store, embedder, root, auth, _ = _indexed(tmp_path, files=["publish-note.md"])
    before = store.index_version()
    doc = store.get_document("publish-note.md")
    assert store.doc_vector_count(str(doc["doc_id"]), embedder.revision) > 0

    # 修改内容 → 重新嵌入 → 版本变化，向量数量与切片一致。
    target = root / "publish-note.md"
    target.write_text(target.read_text(encoding="utf-8") + "\n\n## 补充\n\n新增一条说明。\n", encoding="utf-8")
    write_authorizations(root, auth, files=["publish-note.md"], source_url="/help")
    authorizations, _ = load_authorizations(auth)
    import_authorized(store, root=root, authorizations=authorizations, prefix="", embedder=embedder)
    assert store.index_version() != before
    doc = store.get_document("publish-note.md")
    assert store.doc_vector_count(str(doc["doc_id"]), embedder.revision) == len(
        store.chunk_hashes(str(doc["doc_id"]))
    )

    # 删除文档 → 向量级联删除。
    store.delete_document("publish-note.md")
    assert store.vector_stats(embedder.revision)["vectors"] == 0
    store.close()


def test_model_protection_blocks_near_models(tmp_path) -> None:
    store, embedder, _, _, _ = _indexed(tmp_path, files=["models-near.md"])

    result = retrieve_engine(store, "RG-18 是哪一款", 5, embedder=embedder, engine="hybrid")
    assert result.hits
    sections = " ".join(hit.section.lower() for hit in result.hits)
    assert "rg-18" in sections
    assert "rg-19" not in sections
    assert "rg-190" not in sections

    other = retrieve_engine(store, "RG-190 是哪一款", 5, embedder=embedder, engine="hybrid")
    assert all("rg-190" in hit.section.lower() for hit in other.hits)
    store.close()


def test_hybrid_excerpt_token_budget(tmp_path) -> None:
    store, embedder, _, _, _ = _indexed(tmp_path)
    # hash 向量无语义，向量门限会判"无证据"；这里用 keyword 引擎验证 token 预算逻辑。
    result = retrieve_engine(store, "发布笔记 拼装 展柜 额度 举报 搜索", 5, embedder=embedder, engine="keyword")
    assert result.hits
    total = 0
    for hit in result.hits:
        tokens = text_utils.count_tokens(hit.excerpt)
        assert tokens <= 250
        total += tokens
    assert total <= 1500
    store.close()
