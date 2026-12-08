"""P1-B 六项技术债：查询超时、token 预算、FTS 内容校验、读连接并发、阈值校准、万级版本。"""

from __future__ import annotations

import json
import threading
import time
from pathlib import Path

import numpy as np
import pytest
import yaml

import cli
from knowledge import text as text_utils
from knowledge.embedding import HashEmbedder
from knowledge.importer import import_authorized, load_authorizations
from knowledge.retrieval import retrieve_engine
from knowledge.store import QueryTimeout, Store

from conftest import copy_corpus, write_authorizations

SERVICE_DIR = Path(__file__).resolve().parent.parent


def _store(tmp_path: Path, files: list[str] | None = None, embedder: HashEmbedder | None = None):
    root = copy_corpus(tmp_path / "corpus", names=files)
    auth = write_authorizations(root, tmp_path / "auth.json", source_url="/help")
    embedder = embedder or HashEmbedder(dim=64)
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
    return store, root, auth, embedder


def _bulk(store: Store, count: int = 4000) -> None:
    store.conn.execute("BEGIN IMMEDIATE")
    store.conn.execute(
        "INSERT INTO docs(doc_id, source_id, title, source_type, source_url, license, visibility, "
        "review_status, authorization_status, authorization_ref, active, content_hash, metadata_hash, "
        "doc_version, source_updated_at, indexed_at) VALUES (?,?,?,?,?,?,?,?,?,?,1,?,?,?,?,?)",
        ("dbulk", "bulk.md", "bulk", "user_help", "/help", "project", "public", "approved",
         "approved", "auth:bulk", "0" * 16, "0" * 16, "1", "2026-12-09", "2026-12-09"),
    )
    for i in range(count):
        store.conn.execute(
            "INSERT INTO chunks(chunk_id, doc_id, ordinal, heading, section_path, text, content_hash, "
            "token_count, tokens) VALUES (?,?,?,?,?,?,?,?,?)",
            (f"bulk{i:05d}", "dbulk", i, f"h{i}", f"h{i}", f"正文 {i} 发布笔记", "0" * 16, 2, "发布 布笔 笔记"),
        )
    store.conn.execute("COMMIT")
    store.fts_available = False  # 强制全表扫描，验证 progress handler 能中断


def test_query_timeout_interrupts_long_scan(tmp_path: Path) -> None:
    store, _, _, _ = _store(tmp_path, files=["publish-note.md"])
    _bulk(store)
    with pytest.raises(QueryTimeout):
        store.retrieve_snapshot(["发布", "布笔"], 5, deadline_ms=0)
    store.close()


def test_fts_content_digest_detects_same_count_tamper(tmp_path: Path) -> None:
    store, _, _, embedder = _store(tmp_path, files=["publish-note.md"])
    original = store.get_meta("fts_digest")
    assert original
    store.conn.execute(
        "UPDATE chunks_fts SET tokens = 'tampered' WHERE rowid = (SELECT MIN(rowid) FROM chunks_fts)"
    )
    store.close()

    reopened = Store(
        tmp_path / "index.db",
        mode="fixture",
        namespace=cli.namespace_for("fixture", tmp_path / "corpus"),
        model_revision=embedder.revision,
    )
    # 行数相同但内容被改：启动时按 digest 发现并完整重建。
    assert reopened.get_meta("fts_digest") == reopened.ft_digest()
    result = retrieve_engine(reopened, "发布笔记最多几张图", 5, engine="keyword")
    assert result.hits
    reopened.close()


def test_read_connection_does_not_block_on_writer(tmp_path: Path) -> None:
    store, _, _, _ = _store(tmp_path, files=["publish-note.md", "build.md"])
    started = threading.Event()
    release = threading.Event()

    def writer() -> None:
        store.conn.execute("BEGIN IMMEDIATE")
        store.conn.execute("UPDATE meta SET value = value WHERE key = 'format'")
        started.set()
        release.wait(2)
        store.conn.execute("ROLLBACK")

    thread = threading.Thread(target=writer)
    thread.start()
    assert started.wait(2)
    begin = time.perf_counter()
    result = retrieve_engine(store, "发布笔记最多几张图", 5, engine="keyword")
    elapsed = time.perf_counter() - begin
    release.set()
    thread.join(5)
    assert result.hits
    assert elapsed < 1.0, elapsed
    store.close()


def test_calibration_picks_threshold_from_core(tmp_path: Path) -> None:
    store, root, auth, embedder = _store(tmp_path, files=["publish-note.md"], embedder=HashEmbedder())
    store.close()
    questions = tmp_path / "q.jsonl"
    questions.write_text(
        json.dumps(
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
            },
            ensure_ascii=False,
        )
        + "\n",
        encoding="utf-8",
    )
    report = tmp_path / "cal.json"
    code = cli.main(
        [
            "--db",
            str(tmp_path / "index.db"),
            "--mode",
            "fixture",
            "--root",
            str(root),
            "--embedder",
            "hash",
            "calibrate",
            "--questions",
            str(questions),
            "--split",
            "core",
            "--engine",
            "hybrid",
            "--report",
            str(report),
        ]
    )
    assert code == 0
    payload = json.loads(report.read_text(encoding="utf-8"))
    assert payload["chosen"] is not None
    # hybrid 走向量阈值校准（core top-1 余弦最小值 - 1pt），不再用覆盖率高网格。
    assert payload["chosen"]["method"] == "min(core top-1 cosine) - 0.01"
    assert payload["chosen"]["core_min"] is not None
    assert len(payload["rows"]) == 1


def test_keyword_calibration_uses_coverage_grid(tmp_path: Path) -> None:
    store, root, auth, embedder = _store(tmp_path, files=["publish-note.md"], embedder=HashEmbedder())
    store.close()
    questions = tmp_path / "q.jsonl"
    questions.write_text(
        json.dumps(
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
            },
            ensure_ascii=False,
        )
        + "\n",
        encoding="utf-8",
    )
    report = tmp_path / "cal-keyword.json"
    code = cli.main(
        [
            "--db", str(tmp_path / "index.db"), "--mode", "fixture", "--root", str(root),
            "--embedder", "hash", "calibrate", "--questions", str(questions),
            "--split", "core", "--engine", "keyword", "--report", str(report),
        ]
    )
    assert code == 0
    payload = json.loads(report.read_text(encoding="utf-8"))
    assert 0.3 <= payload["chosen"]["threshold"] <= 0.9
    assert len(payload["rows"]) == 7


def test_bench_scale_reports_cost(tmp_path: Path) -> None:
    report = tmp_path / "bench.json"
    code = cli.main(
        ["--db", str(tmp_path / "bench.db"), "bench-scale", "--chunks", "300", "--dim", "32", "--report", str(report)]
    )
    assert code == 0
    payload = json.loads(report.read_text(encoding="utf-8"))
    assert payload["chunks"] == 300
    assert payload["version_ms"] >= 0
    assert payload["within_target"] is True


def test_compose_profile_is_isolated() -> None:
    compose = yaml.safe_load((SERVICE_DIR.parents[1] / "docker-compose.yml").read_text(encoding="utf-8"))
    service = compose["services"]["knowledge"]
    assert service["profiles"] == ["knowledge"]
    assert "ports" not in service  # 不映射公网端口
    assert service["mem_limit"] and service["cpus"]
    assert "healthcheck" in service
    command = " ".join(str(item) for item in service.get("command", [])) + str(service.get("entrypoint", ""))
    assert "wget" not in command and "curl" not in command

    dockerfile = (SERVICE_DIR / "Dockerfile").read_text(encoding="utf-8")
    for forbidden in ("huggingface.co", "wget ", "curl "):
        assert forbidden not in dockerfile
    assert "MANIFEST" in (SERVICE_DIR / "models" / "README.md").read_text(encoding="utf-8")


def test_token_budget_uses_counter() -> None:
    long_text = "发布笔记最多 9 张图。" * 100
    assert text_utils.count_tokens(long_text) > 250
    truncated = text_utils.truncate_tokens(long_text, 250)
    assert text_utils.count_tokens(truncated) <= 250
    assert truncated
