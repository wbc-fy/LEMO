"""PR #134 第一轮复审 R1–R4：CLI 向量链路、模型契约、快照一致、检索质量。"""

from __future__ import annotations

import hashlib
import json
import os
import sqlite3
import subprocess
import sys
import threading
import time
from pathlib import Path

import numpy as np
import pytest

import cli
from knowledge import text as text_utils
from knowledge.embedding import (
    EmbeddingError,
    HashEmbedder,
    ModelManifest,
    load_embedder,
)
from knowledge.importer import import_authorized, load_authorizations
from knowledge.retrieval import _rrf, retrieve_engine
from knowledge.store import (
    DocRecord,
    StoredChunk,
    Store,
    VectorIndexMismatch,
)

from conftest import copy_corpus, write_authorizations

def frozen_default_engine() -> str:
    from knowledge import frozen

    return str(frozen.FROZEN_PARAMS["engine_default"])


SERVICE_DIR = Path(__file__).resolve().parent.parent
CLI = SERVICE_DIR / "cli.py"
FIXTURES = SERVICE_DIR / "fixtures" / "corpus"


def _run_cli(args: list[str]) -> subprocess.CompletedProcess[str]:
    env = {**os.environ, "PYTHONIOENCODING": "utf-8"}
    return subprocess.run(
        [sys.executable, str(CLI), *args],
        cwd=str(SERVICE_DIR),
        capture_output=True,
        text=True,
        encoding="utf-8",
        env=env,
    )


def _questions(tmp_path: Path) -> Path:
    items = [
        {
            "id": "help-001",
            "group": "site_help",
            "split": "core",
            "enabled": True,
            "question": "发布笔记最多几张图",
            "retrieval_evaluated": True,
            "retrieval_evidence": [
                {
                    "evidence_id": "ev-1",
                    "doc": "publish-note.md",
                    "section": "图片数量",
                    "anchor": "最多 9 张图",
                    "anchor_kind": "quote",
                }
            ],
        }
    ]
    path = tmp_path / "q.jsonl"
    path.write_text("\n".join(json.dumps(item, ensure_ascii=False) for item in items), encoding="utf-8")
    return path


def test_cli_vector_import_restart_query_update_delete_revoke(tmp_path: Path) -> None:
    root = copy_corpus(tmp_path / "corpus")
    auth = write_authorizations(root, tmp_path / "auth.json", source_url="/help")
    db = tmp_path / "e2e.db"
    base = [
        "--db",
        str(db),
        "--mode",
        "fixture",
        "--root",
        str(root),
        "--embedder",
        "hash",
    ]

    imported = _run_cli(base + ["import", "--auth", str(auth)])
    assert imported.returncode == 0, imported.stderr
    stats = json.loads(_run_cli(base + ["stats"]).stdout)
    assert stats["model"] == "hash512-v1"
    assert stats["vectors"]["vectors"] == stats["chunks"] > 0
    assert stats["vectors"]["dim"] == 512

    questions = _questions(tmp_path)
    for engine in ["vector", "hybrid"]:
        result = _run_cli(base + ["eval", "--questions", str(questions), "--split", "core", "--engine", engine])
        report = json.loads(result.stdout)
        assert report["summary"]["evidence_recall@5"] == 1.0, (engine, report["summary"])

    # 修改内容并重新授权：版本变化、向量数与切片数仍一致（新进程=重启）。
    target = root / "publish-note.md"
    target.write_text(target.read_text(encoding="utf-8") + "\n\n## 补充\n\n新增说明。\n", encoding="utf-8")
    write_authorizations(root, auth, source_url="/help")
    updated = _run_cli(base + ["import", "--auth", str(auth)])
    assert updated.returncode == 0, updated.stderr
    after_update = json.loads(_run_cli(base + ["stats"]).stdout)
    assert after_update["index_version"] != stats["index_version"]
    assert after_update["vectors"]["vectors"] == after_update["chunks"]

    removed = _run_cli(base + ["remove", "--source-id", "publish-note.md"])
    assert removed.returncode == 0, removed.stderr
    after_remove = json.loads(_run_cli(base + ["stats"]).stdout)
    assert after_remove["vectors"]["vectors"] == after_remove["chunks"]

    payload = json.loads(auth.read_text(encoding="utf-8"))
    for record in payload["records"]:
        if record["source_id"] == "build.md":
            record["approved"] = False
    auth.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    revoked = _run_cli(base + ["import", "--auth", str(auth)])
    assert revoked.returncode == 0, revoked.stderr
    after_revoke = json.loads(_run_cli(base + ["stats"]).stdout)
    assert after_revoke["vectors"]["vectors"] == after_revoke["chunks"]


def test_vector_consistency_guard(tmp_path: Path) -> None:
    root = copy_corpus(tmp_path / "corpus", names=["publish-note.md"])
    auth = write_authorizations(root, tmp_path / "auth.json")
    db = tmp_path / "guard.db"
    base = ["--db", str(db), "--mode", "fixture", "--root", str(root), "--embedder", "hash"]
    assert _run_cli(base + ["import", "--auth", str(auth)]).returncode == 0

    raw = sqlite3.connect(db)
    raw.execute("DELETE FROM chunk_vectors WHERE rowid = (SELECT MIN(rowid) FROM chunk_vectors)")
    raw.commit()
    raw.close()

    stats = _run_cli(base + ["stats"])
    assert stats.returncode == 2
    assert "向量索引不一致" in stats.stderr


def test_formal_mode_rejects_hash_embedder(tmp_path: Path) -> None:
    code = cli.main(["--db", str(tmp_path / "x.db"), "--mode", "formal", "--embedder", "hash", "stats"])
    assert code == 2


def test_model_manifest_paths_and_fingerprint(tmp_path: Path) -> None:
    model_dir = tmp_path / "model"
    model_dir.mkdir()
    (model_dir / "model.onnx").write_bytes(b"x")
    (model_dir / "tokenizer.json").write_bytes(b"y")
    digest_x = hashlib.sha256(b"x").hexdigest()
    digest_y = hashlib.sha256(b"y").hexdigest()

    payload = {
        "name": "bge-small-zh-v1.5",
        "revision": "r1",
        "dim": 8,
        "license": "MIT",
        "files": {"model.onnx": digest_x, "tokenizer.json": digest_y},
        "pooling": "cls",
        "output": "last_hidden_state",
        "query_instruction": "为这个句子生成表示以用于检索相关文章：",
        "max_length": 512,
        "normalize": True,
        "export_version": "onnx-2026-12-09",
    }
    (model_dir / "MANIFEST.json").write_text(json.dumps(payload), encoding="utf-8")
    manifest = ModelManifest.load(model_dir)
    manifest.verify(model_dir)
    fingerprint = manifest.fingerprint()

    # 任一项推理配置或文件哈希变化 → 指纹变化（绑定权重/tokenizer/导出版本/配置）。
    changed = dict(payload)
    changed["pooling"] = "mean"
    (model_dir / "MANIFEST.json").write_text(json.dumps(changed), encoding="utf-8")
    assert ModelManifest.load(model_dir).fingerprint() != fingerprint

    # 路径越界/符号链接被拒绝。
    bad = dict(payload)
    bad["files"] = {"../model.onnx": digest_x}
    (model_dir / "MANIFEST.json").write_text(json.dumps(bad), encoding="utf-8")
    with pytest.raises(EmbeddingError):
        ModelManifest.load(model_dir).verify(model_dir)


def test_hash_embedder_rejected_in_formal_service(tmp_path: Path) -> None:
    from knowledge.api import create_app

    db = tmp_path / "formal.db"
    Store(db, mode="formal", namespace="docs/help", model_revision=HashEmbedder().revision).close()
    with pytest.raises(EmbeddingError):
        create_app(db, mode="formal", namespace="docs/help", embedder=HashEmbedder(), engine=frozen_default_engine())


def _store_with_vectors(tmp_path: Path, files=None) -> tuple[Store, HashEmbedder, Path]:
    root = copy_corpus(tmp_path / "corpus", names=files)
    auth = write_authorizations(root, tmp_path / "auth.json")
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
        store,
        root=root,
        authorizations=authorizations,
        prefix="",
        embedder=embedder,
        manifest_sha256="sha",
    )
    return store, embedder, root


def test_conflict_detected_before_signal_filter(tmp_path: Path) -> None:
    store, embedder, _ = _store_with_vectors(tmp_path, files=["models-near.md"])
    result = retrieve_engine(store, "RG-18 和 RG-19 的配件能通用吗", 5, embedder=embedder, engine="hybrid")
    assert result.evidence_status == "conflict"
    assert result.status == "ok"
    # 过滤后可能没有可展示命中，但状态必须是冲突而不是"无资料"。
    assert all(
        "rg-18" in hit.section.lower() or "rg-19" in hit.section.lower() for hit in result.hits
    )
    store.close()


@pytest.mark.parametrize("query", ["RG-18", "RG 18", "rg18"])
def test_near_model_separators_do_not_leak(tmp_path: Path, query: str) -> None:
    store, embedder, _ = _store_with_vectors(tmp_path, files=["models-near.md"])
    result = retrieve_engine(store, query + " 是哪一款", 5, embedder=embedder, engine="hybrid")
    sections = " ".join(hit.section.lower() for hit in result.hits)
    assert "rg-18" in sections
    assert "rg-19" not in sections.replace("rg-190", "")
    assert "rg-190" not in sections
    store.close()


def test_vector_min_score_filter(tmp_path: Path) -> None:
    store, embedder, _ = _store_with_vectors(tmp_path, files=["publish-note.md"])
    result = retrieve_engine(store, "宇宙飞船驾驶舱操作手册", 5, embedder=embedder, engine="vector")
    # 低于最低余弦的候选被丢弃；不得返回低相关切片冒充证据。
    assert result.hits == [] or all(hit.score >= 0.25 for hit in result.hits)
    store.close()


def test_snapshot_consistent_during_concurrent_write(tmp_path: Path) -> None:
    store, embedder, root = _store_with_vectors(tmp_path, files=["publish-note.md"])
    before = store.index_version()
    started = threading.Event()
    finished = threading.Event()

    def writer() -> None:
        doc = DocRecord(
            doc_id="dnew",
            source_id="new.md",
            title="新增",
            source_type="user_help",
            source_url="/help",
            license="project",
            visibility="public",
            review_status="approved",
            authorization_status="approved",
            authorization_ref="auth:test",
            content_hash="0" * 16,
            metadata_hash="0" * 16,
            doc_version="1",
            source_updated_at="2026-12-09",
        )
        body = "唯一标记 发布笔记 新增说明"
        chunk = StoredChunk(
            chunk_id="cnew",
            ordinal=0,
            heading="唯一标记",
            section_path="唯一标记",
            text=body,
            content_hash="0" * 16,
            token_count=1,
            tokens=text_utils.fts_tokens(body),
        )
        vector = embedder.embed_documents([body])[0]
        started.set()
        time.sleep(0.15)
        store.upsert_document(
            doc,
            [chunk],
            vectors=[(chunk.chunk_id, vector.tobytes(), 1.0, "cnewvec")],
            model_revision=embedder.revision,
        )
        finished.set()

    thread = threading.Thread(target=writer)
    thread.start()
    assert started.wait(2)
    observed: list[tuple[str, bool]] = []
    while not finished.is_set():
        result = retrieve_engine(store, "唯一标记 发布笔记", 5, embedder=embedder, engine="hybrid")
        observed.append((result.index_version, any("唯一标记" in hit.section for hit in result.hits)))
    thread.join(5)
    after = store.index_version()
    for version, saw_new in observed:
        if saw_new:
            assert version == after
        else:
            assert version in {before, after}
    store.close()


def test_rrf_score_is_not_confidence() -> None:
    from knowledge.retrieval import Candidate

    def candidate(chunk_id: str) -> Candidate:
        return Candidate(chunk_id, "d", "s", "t", "tokens", "src", None, None, 0.0)

    fused = _rrf([candidate("a"), candidate("b")], [candidate("b"), candidate("a")])
    assert fused[0].score < 0.1  # RRF 数量级很小，只用于排序


def test_model_inference_timeout(tmp_path: Path) -> None:
    import time as time_module

    from knowledge.lexical import RetrievalTimeout

    class SlowEmbedder(HashEmbedder):
        def embed_query(self, query: str) -> np.ndarray:
            time_module.sleep(0.5)
            return super().embed_query(query)

    store, _, _ = _store_with_vectors(tmp_path, files=["publish-note.md"])
    with pytest.raises(RetrievalTimeout):
        retrieve_engine(store, "发布笔记", 5, embedder=SlowEmbedder(), engine="vector", timeout_ms=100)
    store.close()


def test_dry_run_keeps_auth_state(tmp_path: Path) -> None:
    """R5：dry-run 不得修改已有数据库或授权状态。"""
    root = copy_corpus(tmp_path / "corpus", names=["publish-note.md"])
    auth = write_authorizations(root, tmp_path / "auth.json")
    db = tmp_path / "dry.db"
    base = ["--db", str(db), "--mode", "fixture", "--root", str(root), "--embedder", "hash"]
    assert _run_cli(base + ["import", "--auth", str(auth)]).returncode == 0
    before = json.loads(_run_cli(base + ["stats"]).stdout)

    # 破坏清单后 dry-run：不得把库标成 degraded。
    auth.write_text("{broken", encoding="utf-8")
    dry = _run_cli(base + ["import", "--auth", str(auth), "--dry-run"])
    assert dry.returncode == 2
    after = json.loads(_run_cli(base + ["stats"]).stdout)
    assert after["auth_health"]["health"] == "ok"
    assert after["index_version"] == before["index_version"]


def test_incomplete_import_keeps_degraded(tmp_path: Path) -> None:
    """R5：有失败项时保持不可用，不能"部分成功"就恢复 ok。"""
    root = copy_corpus(tmp_path / "corpus", names=["publish-note.md", "build.md"])
    auth = write_authorizations(root, tmp_path / "auth.json")
    db = tmp_path / "partial.db"
    base = ["--db", str(db), "--mode", "fixture", "--root", str(root), "--embedder", "hash"]
    assert _run_cli(base + ["import", "--auth", str(auth)]).returncode == 0
    assert json.loads(_run_cli(base + ["stats"]).stdout)["auth_health"]["health"] == "ok"

    # 改一个文件但不更新授权 → 该项失败 → 整体 degraded。
    (root / "build.md").write_text("# 改了\n", encoding="utf-8")
    partial = _run_cli(base + ["import", "--auth", str(auth)])
    assert partial.returncode == 1
    stats = json.loads(_run_cli(base + ["stats"]).stdout)
    assert stats["auth_health"]["health"] == "degraded"
    assert "失败" in stats["auth_health"]["reason"] or stats["auth_health"]["reason"]

    # 重新授权后完整成功 → 恢复 ok。
    write_authorizations(root, auth)
    assert _run_cli(base + ["import", "--auth", str(auth)]).returncode == 0
    assert json.loads(_run_cli(base + ["stats"]).stdout)["auth_health"]["health"] == "ok"
