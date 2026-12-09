"""PR #132 复审 R1–R14 的回归测试（按条目标注）。"""

from __future__ import annotations

import json
import sqlite3
import subprocess
import sys
import threading
import time
from pathlib import Path

import pytest

from knowledge import text as text_utils
from knowledge.api import create_app
from knowledge.config import DEFAULT_DB_PATH
from knowledge.importer import import_authorized, load_authorizations
from knowledge.lexical import RetrievalTimeout, retrieve
from knowledge.store import IndexFormatMismatch, Store

from conftest import copy_corpus, sha256_of, write_authorizations

SERVICE_DIR = Path(__file__).resolve().parent.parent
CLI = SERVICE_DIR / "cli.py"


def _load(tmp_path: Path, root: Path, files: list[str] | None = None):
    auth = write_authorizations(root, tmp_path / "auth.json", files=files)
    authorizations, errors = load_authorizations(auth)
    assert errors == []
    return auth, authorizations


def _indexed(tmp_path: Path, files: list[str] | None = None) -> tuple[Store, Path, Path]:
    root = copy_corpus(tmp_path / "corpus", names=files)
    auth, authorizations = _load(tmp_path, root, files)
    store = Store(tmp_path / "index.db", mode="diagnostic", namespace="diag:rem")
    report = import_authorized(store, root=root, authorizations=authorizations, prefix="")
    assert report.totals["failed"] == 0
    return store, root, auth


# ---------------- R1 授权失效对账 ----------------


def test_revoke_offlines_index(tmp_path: Path) -> None:
    store, root, auth = _indexed(tmp_path)
    before = store.index_version()
    assert retrieve(store, "发布笔记最多几张图", 5).hits

    payload = json.loads(auth.read_text(encoding="utf-8"))
    for record in payload["records"]:
        if record["source_id"] == "publish-note.md":
            record["approved"] = False
    auth.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    authorizations, errors = load_authorizations(auth)
    import_authorized(store, root=root, authorizations=authorizations, prefix="", schema_errors=errors)

    hits = retrieve(store, "发布笔记最多几张图", 5).hits
    assert all(hit.source_id != "publish-note.md" for hit in hits)
    assert store.get_document("publish-note.md") is None
    assert store.index_version() != before
    store.close()


def test_removed_record_offlines_index(tmp_path: Path) -> None:
    store, root, auth = _indexed(tmp_path, files=["publish-note.md"])
    assert store.stats()["docs"] == 1
    payload = json.loads(auth.read_text(encoding="utf-8"))
    payload["records"] = []
    auth.write_text(json.dumps(payload), encoding="utf-8")
    authorizations, errors = load_authorizations(auth)
    report = import_authorized(store, root=root, authorizations=authorizations, prefix="")
    assert report.totals["revoked"] == 1
    assert store.stats()["docs"] == 0
    assert retrieve(store, "发布笔记最多几张图", 5).hits == []
    store.close()


def test_missing_source_file_offlines_index(tmp_path: Path) -> None:
    store, root, auth = _indexed(tmp_path, files=["build.md"])
    (root / "build.md").unlink()
    authorizations, errors = load_authorizations(auth)
    report = import_authorized(store, root=root, authorizations=authorizations, prefix="", schema_errors=errors)
    assert report.totals["failed"] == 1
    assert store.stats()["docs"] == 0
    assert retrieve(store, "预拼装是什么", 5).hits == []
    store.close()


@pytest.mark.parametrize("field,value", [("license", "unknown"), ("scope", "internal")])
def test_invalid_authorization_offlines_old_index(tmp_path: Path, field: str, value: str) -> None:
    store, root, auth = _indexed(tmp_path, files=["cabinet.md"])
    payload = json.loads(auth.read_text(encoding="utf-8"))
    payload["records"][0][field] = value
    auth.write_text(json.dumps(payload), encoding="utf-8")
    authorizations, errors = load_authorizations(auth)
    assert not authorizations and errors
    import_authorized(store, root=root, authorizations=authorizations, prefix="", schema_errors=errors)
    assert store.stats()["docs"] == 0
    assert retrieve(store, "展柜有哪三种状态", 5).hits == []
    store.close()


def test_hash_mismatch_offlines_old_index(tmp_path: Path) -> None:
    store, root, auth = _indexed(tmp_path, files=["cabinet.md"])
    (root / "cabinet.md").write_text("# 展柜\n\n## 展柜状态\n\n被改过了。\n", encoding="utf-8")
    authorizations, errors = load_authorizations(auth)
    report = import_authorized(store, root=root, authorizations=authorizations, prefix="")
    assert report.totals["failed"] == 1
    assert store.stats()["docs"] == 0
    store.close()


def test_counters_require_authorization_approved(tmp_path: Path) -> None:
    store, _, _ = _indexed(tmp_path, files=["publish-note.md"])
    before = store.index_version()
    store.conn.execute("UPDATE docs SET authorization_status = 'revoked'")
    after = store.recompute_version()
    assert after != before
    assert store.stats()["docs"] == 0
    assert retrieve(store, "发布笔记最多几张图", 5).hits == []
    store.close()


# ---------------- R3 路径与模式 ----------------


def test_paths_reject_non_markdown_and_links(tmp_path: Path) -> None:
    from knowledge.paths import UnsafePathError, read_corpus_bytes

    root = tmp_path / "corpus"
    root.mkdir()
    (root / "a.txt").write_text("x", encoding="utf-8")
    with pytest.raises(UnsafePathError):
        read_corpus_bytes(root, "a.txt")

    target = tmp_path / "outside"
    target.mkdir()
    (target / "b.md").write_text("x", encoding="utf-8")
    link = root / "link"
    try:
        link.symlink_to(target, target_is_directory=True)
    except (OSError, NotImplementedError):
        pytest.skip("平台不允许创建目录链接")
    with pytest.raises(UnsafePathError):
        read_corpus_bytes(root, "link/b.md")


def test_formal_mode_rejects_custom_root(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import cli

    code = cli.main(["--mode", "formal", "--root", str(tmp_path), "stats"])
    assert code == 2


def test_fixture_mode_rejects_default_db(tmp_path: Path) -> None:
    """仓库开发默认库（REPO_ROOT/data/knowledge.db）不得被夹具模式写入。"""
    import cli

    code = cli.main(
        ["--db", str(cli.DEV_DEFAULT_DB), "--mode", "fixture", "--root", str(tmp_path), "stats"]
    )
    assert code == 2


def test_fixture_mode_allows_other_db_with_matching_namespace(tmp_path: Path) -> None:
    """容器场景：显式 --namespace 可与 service 对齐，不被默认库守卫误杀。"""
    import cli

    root = copy_corpus(tmp_path / "corpus", names=["build.md"])
    db = tmp_path / "other.db"
    code = cli.main(
        [
            "--db",
            str(db),
            "--mode",
            "fixture",
            "--root",
            str(root),
            "--namespace",
            "fixture:container",
            "stats",
        ]
    )
    assert code == 0


def test_root_symlink_rejected(tmp_path: Path) -> None:
    real = tmp_path / "real"
    real.mkdir()
    (real / "a.md").write_text("# A\n", encoding="utf-8")
    link = tmp_path / "root-link"
    try:
        link.symlink_to(real, target_is_directory=True)
    except (OSError, NotImplementedError):
        pytest.skip("平台不允许创建目录链接")
    from knowledge.paths import UnsafePathError, assert_corpus_root

    with pytest.raises(UnsafePathError):
        assert_corpus_root(link)


# ---------------- R4 事务、快照、格式 ----------------


def test_transaction_rolls_back_on_version_failure(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    store, root, _ = _indexed(tmp_path, files=["publish-note.md"])
    before_version = store.index_version()
    before_stats = store.stats()

    def boom() -> str:
        raise RuntimeError("injected failure")

    monkeypatch.setattr(store, "_refresh_version", boom)
    extra = root / "extra.md"
    extra.write_text("# 额外\n\n## 章节\n\n新内容。\n", encoding="utf-8")
    _, authorizations = _load(tmp_path, root)
    with pytest.raises(RuntimeError):
        import_authorized(store, root=root, authorizations=authorizations, prefix="")
    monkeypatch.undo()
    assert store.stats() == before_stats
    assert store.index_version() == before_version
    assert store.get_document("extra.md") is None
    store.close()


def test_startup_rejects_format_mismatch(tmp_path: Path) -> None:
    store, _, _ = _indexed(tmp_path, files=["build.md"])
    store.conn.execute("UPDATE meta SET value = '0' WHERE key = 'format'")
    store.close()
    with pytest.raises(IndexFormatMismatch):
        Store(tmp_path / "index.db")


def test_concurrent_reads_are_consistent(tmp_path: Path) -> None:
    store, _, _ = _indexed(tmp_path)
    version = store.index_version()
    errors: list[str] = []

    def worker() -> None:
        try:
            for _ in range(20):
                result = retrieve(store, "发布笔记最多几张图", 5)
                if result.index_version != version or not result.hits:
                    errors.append("不一致")
        except Exception as exc:  # pragma: no cover
            errors.append(str(exc))

    threads = [threading.Thread(target=worker) for _ in range(4)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert errors == []
    store.close()


def test_version_includes_authorization_ref(tmp_path: Path) -> None:
    from knowledge.version import metadata_fingerprint

    store, _, _ = _indexed(tmp_path, files=["build.md"])
    before = store.index_version()
    row = store.get_document("build.md")
    ref = "auth:other@2026-12-10:2"
    new_hash = metadata_fingerprint(
        title=str(row["title"]),
        license=str(row["license"]),
        review_status=str(row["review_status"]),
        visibility=str(row["visibility"]),
        authorization_status=str(row["authorization_status"]),
        authorization_ref=ref,
        source_url=None if row["source_url"] is None else str(row["source_url"]),
        source_updated_at=None if row["source_updated_at"] is None else str(row["source_updated_at"]),
        doc_version=str(row["doc_version"]),
        active=int(row["active"]),
    )
    store.conn.execute(
        "UPDATE docs SET authorization_ref = ?, metadata_hash = ? WHERE source_id = 'build.md'",
        (ref, new_hash),
    )
    assert store.recompute_version() != before
    store.close()


# ---------------- R7 product_ids ----------------


def test_product_ids_rejected(tmp_path: Path) -> None:
    from fastapi.testclient import TestClient

    store, _, _ = _indexed(tmp_path, files=["build.md"])
    store.close()
    with TestClient(
        create_app(tmp_path / "index.db", mode="diagnostic", namespace="diag:rem", engine="keyword")
    ) as client:
        response = client.post("/v1/retrieve", json={"query": "预拼装", "product_ids": ["kit:rg-unicorn"]})
    assert response.status_code == 400
    assert "product_ids" in response.json()["detail"]


def test_sufficient_message_marks_heuristic(tmp_path: Path) -> None:
    from fastapi.testclient import TestClient

    store, _, _ = _indexed(tmp_path, files=["publish-note.md"])
    store.close()
    with TestClient(
        create_app(tmp_path / "index.db", mode="diagnostic", namespace="diag:rem", engine="keyword")
    ) as client:
        body = client.post("/v1/retrieve", json={"query": "发布笔记最多几张图"}).json()
    assert body["evidence_status"] == "sufficient"
    assert "不代表事实已核验" in body["message"]


# ---------------- R8 型号等价与反例 ----------------


def test_model_token_equivalence_and_negatives() -> None:
    tokens = set(text_utils.tokenize("RG-19"))
    assert "rg19" in tokens
    assert "rg18" not in tokens
    assert "rg190" not in tokens


def test_model_query_does_not_mix_near_models(tmp_path: Path) -> None:
    store, _, _ = _indexed(tmp_path, files=["models-near.md"])

    # 纯型号查询必须精确命中，不能把 RG-18 / RG-190 当成 RG-19。
    exact = retrieve(store, "rg19", 5)
    assert exact.hits
    assert all("rg-19" in hit.section.lower() for hit in exact.hits)
    assert exact.evidence_status == "sufficient"

    other = retrieve(store, "RG-190", 5)
    assert other.hits
    assert "rg-190" in other.hits[0].section.lower()

    # 带中文的查询允许出现弱相关候选，但第一名必须是 RG-19 且判为 sufficient。
    mixed = retrieve(store, "rg19 是哪一款", 5)
    assert mixed.hits[0].section.lower() == "rg-19"
    assert mixed.evidence_status == "sufficient"
    store.close()


# ---------------- R9/R10 CLI ----------------


def _run_cli(args: list[str], cwd: Path = SERVICE_DIR) -> subprocess.CompletedProcess[str]:
    import os

    env = {**os.environ, "PYTHONIOENCODING": "utf-8"}
    return subprocess.run(
        [sys.executable, str(CLI), *args],
        cwd=str(cwd),
        capture_output=True,
        text=True,
        encoding="utf-8",
        env=env,
    )


def test_cli_exit_codes_and_output(tmp_path: Path) -> None:
    root = copy_corpus(tmp_path / "corpus")
    auth = write_authorizations(root, tmp_path / "auth.json")
    db = tmp_path / "cli.db"

    ok = _run_cli(
        ["--db", str(db), "--mode", "fixture", "--root", str(root), "import", "--auth", str(auth)]
    )
    assert ok.returncode == 0, ok.stderr
    assert '"imported"' in ok.stdout

    stats = _run_cli(
        ["--db", str(db), "--mode", "fixture", "--root", str(root), "stats"]
    )
    assert stats.returncode == 0, stats.stderr
    payload = json.loads(stats.stdout)
    assert payload["docs"] == len(list(root.glob("*.md")))
    assert payload["index_version"].startswith("idx2.none.")

    # 文件被改但授权哈希未更新 → failed → 非零退出码。
    (root / "build.md").write_text("# 改了\n", encoding="utf-8")
    bad = _run_cli(
        ["--db", str(db), "--mode", "fixture", "--root", str(root), "import", "--auth", str(auth)]
    )
    assert bad.returncode == 1
    assert '"failed"' in bad.stdout


def test_cli_dry_run_creates_no_database(tmp_path: Path) -> None:
    root = copy_corpus(tmp_path / "corpus")
    auth = write_authorizations(root, tmp_path / "auth.json")
    db = tmp_path / "dry.db"
    result = _run_cli(
        [
            "--db",
            str(db),
            "--mode",
            "fixture",
            "--root",
            str(root),
            "import",
            "--auth",
            str(auth),
            "--dry-run",
        ]
    )
    assert result.returncode == 0, result.stderr
    assert not db.exists()


def test_module_import_has_no_database_side_effect(tmp_path: Path) -> None:
    import os

    env = {
        **os.environ,
        "PYTHONIOENCODING": "utf-8",
        "PYTHONPATH": str(SERVICE_DIR),
        "KNOWLEDGE_DB": str(tmp_path / "unused.db"),
    }
    result = subprocess.run(
        [sys.executable, "-c", "from knowledge.api import create_app; print('ok')"],
        cwd=str(tmp_path),
        capture_output=True,
        text=True,
        encoding="utf-8",
        env=env,
    )
    assert result.returncode == 0, result.stderr
    assert result.stdout.strip() == "ok"
    assert not (tmp_path / "unused.db").exists()
    assert not (tmp_path / "data").exists()


# ---------------- R12 超时与预算 ----------------


class _SlowStore:
    def __init__(self) -> None:
        self._rows: list[object] = []

    def assert_retrieval_allowed(self) -> None:
        return None

    def retrieve_snapshot(self, tokens, top_k):
        time.sleep(0.05)
        from knowledge.store import Snapshot

        return Snapshot(index_version="idx1.none.deadbeef.0123456789abcdef", rows=self._rows)

    def index_version(self) -> str:
        return "idx1.none.deadbeef.0123456789abcdef"


def test_retrieval_timeout() -> None:
    with pytest.raises(RetrievalTimeout):
        retrieve(_SlowStore(), "发布笔记", 5, timeout_ms=1)  # type: ignore[arg-type]


def test_excerpt_budget(tmp_path: Path) -> None:
    store, _, _ = _indexed(tmp_path)
    result = retrieve(store, "模型 拼装 图纸 说明 进度 账号 帮助 资料", 5)
    assert result.hits
    assert all(len(hit.excerpt) <= 320 for hit in result.hits)  # 240 + 省略号
    assert sum(len(hit.excerpt) for hit in result.hits) <= 1300
    store.close()


# ---------------- R14 FTS 降级与恢复 ----------------


def test_fts_rebuilt_when_missing(tmp_path: Path) -> None:
    store, root, _ = _indexed(tmp_path, files=["publish-note.md", "build.md"])
    expected_version = store.index_version()
    store.close()

    raw = sqlite3.connect(tmp_path / "index.db")
    raw.execute("DROP TABLE chunks_fts")
    raw.commit()
    raw.close()

    reopened = Store(tmp_path / "index.db", mode="diagnostic", namespace="diag:rem")
    assert reopened.fts_available
    # 重启时发现 FTS 缺失并完整重建，检索与版本都不受影响。
    result = retrieve(reopened, "发布笔记最多几张图", 5)
    assert result.hits
    assert result.index_version == expected_version
    chunk_text = reopened.conn.execute(
        "SELECT text FROM chunks WHERE chunk_id = ?", (result.hits[0].chunk_id,)
    ).fetchone()[0]
    assert "9 张" in str(chunk_text)
    reopened.close()


def test_fts_offline_import_then_recovery(tmp_path: Path) -> None:
    root = copy_corpus(tmp_path / "corpus", names=["cabinet.md"])
    auth, authorizations = _load(tmp_path, root)
    store = Store(tmp_path / "offline.db")
    store.fts_available = False  # 模拟降级：只写 chunks，不写 FTS
    report = import_authorized(store, root=root, authorizations=authorizations, prefix="")
    assert report.totals["failed"] == 0
    store.close()

    recovered = Store(tmp_path / "offline.db")
    assert recovered.fts_available
    result = retrieve(recovered, "展柜有哪三种状态", 5)
    assert result.hits
    assert any("展柜状态" in hit.section for hit in result.hits)
    recovered.close()
