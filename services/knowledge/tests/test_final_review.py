"""PR #132 第二轮复审 S1–S3 的回归测试。"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

import cli
from knowledge.api import create_app
from knowledge.importer import import_authorized, load_authorizations
from knowledge.lexical import retrieve
from knowledge.store import IndexModeMismatch, Store
from knowledge.version import metadata_fingerprint

from conftest import copy_corpus, sha256_of, write_authorizations

SERVICE_DIR = Path(__file__).resolve().parent.parent
CLI = SERVICE_DIR / "cli.py"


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


def _fixture_store(tmp_path: Path, root: Path) -> Store:
    return Store(
        tmp_path / "index.db",
        mode="fixture",
        namespace=cli.namespace_for("fixture", root),
    )


def _seed(tmp_path: Path, files: list[str] | None = None) -> tuple[Store, Path, Path]:
    root = copy_corpus(tmp_path / "corpus", names=files)
    auth = write_authorizations(root, tmp_path / "auth.json", source_url="/help")
    store = _fixture_store(tmp_path, root)
    authorizations, errors = load_authorizations(auth)
    assert errors == []
    report = import_authorized(store, root=root, authorizations=authorizations, prefix="")
    assert report.totals["failed"] == 0
    return store, root, auth


# ---------------- S1 授权异常 ----------------


def _record(source_id: str, *, approved: bool = True, source_url: str = "/help") -> dict:
    return {
        "source_id": source_id,
        "approved": approved,
        "approver": "owner",
        "approved_at": "2026-12-09",
        "license": "project",
        "scope": "public-user-help",
        "version": "2026-12-09.1",
        "content_sha256": "a" * 64,
        "source_url": source_url,
    }


def test_duplicate_source_id_invalidates_all(tmp_path: Path) -> None:
    store, root, auth = _seed(tmp_path, files=["publish-note.md"])
    assert store.stats()["docs"] == 1

    payload = json.loads(auth.read_text(encoding="utf-8"))
    record = payload["records"][0]
    payload["records"] = [record, {**record, "approved": False}]
    auth.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")

    authorizations, errors = load_authorizations(auth)
    assert authorizations == {}
    assert any("重复" in error for error in errors)
    import_authorized(store, root=root, authorizations=authorizations, prefix="", schema_errors=errors)
    assert store.stats()["docs"] == 0
    assert retrieve(store, "发布笔记最多几张图", 5).hits == []
    store.close()


def test_duplicate_both_approved_also_invalid(tmp_path: Path) -> None:
    root = copy_corpus(tmp_path / "corpus", names=["build.md"])
    payload = {"version": 1, "records": [_record("build.md"), _record("build.md")]}
    auth = tmp_path / "auth.json"
    auth.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    authorizations, errors = load_authorizations(auth)
    assert authorizations == {}
    assert any("重复" in error for error in errors)
    store = _fixture_store(tmp_path, root)
    report = import_authorized(store, root=root, authorizations=authorizations, prefix="", schema_errors=errors)
    assert report.totals["imported"] == 0
    assert report.errors
    store.close()


@pytest.mark.parametrize(
    "content",
    [
        "{not json",
        json.dumps({"version": 1}),
        json.dumps({"records": {"a": 1}}),
        json.dumps([1, 2, 3]),
    ],
)
def test_broken_manifest_fails_closed_without_touching_index(tmp_path: Path, content: str) -> None:
    store, root, _ = _seed(tmp_path, files=["publish-note.md"])
    version = store.index_version()
    stats = store.stats()
    store.close()

    auth = tmp_path / "broken.json"
    auth.write_text(content, encoding="utf-8")
    db = tmp_path / "index.db"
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
        ]
    )
    assert result.returncode == 2
    assert "error" in result.stderr

    reopened = _fixture_store(tmp_path, root)
    assert reopened.index_version() == version
    assert reopened.stats() == stats
    reopened.close()


def test_missing_manifest_fails_closed(tmp_path: Path) -> None:
    store, root, _ = _seed(tmp_path, files=["build.md"])
    version = store.index_version()
    store.close()
    missing = tmp_path / "does-not-exist.json"
    result = _run_cli(
        [
            "--db",
            str(tmp_path / "index.db"),
            "--mode",
            "fixture",
            "--root",
            str(root),
            "import",
            "--auth",
            str(missing),
        ]
    )
    assert result.returncode == 2
    reopened = _fixture_store(tmp_path, root)
    assert reopened.index_version() == version
    assert reopened.stats()["docs"] == 1
    reopened.close()


def test_duplicate_manifest_cli_nonzero_and_offline(tmp_path: Path) -> None:
    store, root, auth = _seed(tmp_path, files=["publish-note.md"])
    store.close()
    payload = json.loads(auth.read_text(encoding="utf-8"))
    payload["records"] = [payload["records"][0], payload["records"][0]]
    auth.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")

    result = _run_cli(
        [
            "--db",
            str(tmp_path / "index.db"),
            "--mode",
            "fixture",
            "--root",
            str(root),
            "import",
            "--auth",
            str(auth),
        ]
    )
    assert result.returncode == 1
    reopened = _fixture_store(tmp_path, root)
    assert reopened.stats()["docs"] == 0
    reopened.close()


# ---------------- S2 模式隔离 ----------------


def test_store_refuses_cross_mode_reuse(tmp_path: Path) -> None:
    root = copy_corpus(tmp_path / "corpus", names=["build.md"])
    db = tmp_path / "index.db"
    Store(db, mode="formal", namespace="docs/help").close()
    with pytest.raises(IndexModeMismatch):
        Store(db, mode="fixture", namespace=cli.namespace_for("fixture", root))
    with pytest.raises(IndexModeMismatch):
        Store(db, mode="diagnostic", namespace="diagnostic:abc123")


def test_formal_service_refuses_fixture_index(tmp_path: Path) -> None:
    root = copy_corpus(tmp_path / "corpus", names=["build.md"])
    db = tmp_path / "fixture.db"
    from conftest import FrozenStubEmbedder

    stub = FrozenStubEmbedder()
    # 用冻结 revision 建库，让"拒绝"只可能来自 mode 不一致（而不是模型格式校验）。
    store = Store(
        db, mode="fixture", namespace=cli.namespace_for("fixture", root), model_revision=stub.revision
    )
    store.close()

    # 配置校验先过（冻结模型 + 冻结 engine），随后 Store 因 mode 不一致拒绝复用。
    with pytest.raises(IndexModeMismatch):
        create_app(
            db,
            mode="formal",
            namespace="docs/help",
            embedder=stub,
            engine="keyword",
        )


def test_mode_survives_cwd_and_custom_db_path(tmp_path: Path) -> None:
    root = copy_corpus(tmp_path / "corpus", names=["build.md"])
    custom = tmp_path / "nested" / "custom.db"
    custom.parent.mkdir()
    auth = write_authorizations(root, tmp_path / "auth.json")
    import_ok = _run_cli(
        [
            "--db",
            str(custom),
            "--mode",
            "fixture",
            "--root",
            str(root),
            "import",
            "--auth",
            str(auth),
        ]
    )
    assert import_ok.returncode == 0, import_ok.stderr

    # 换一个工作目录（仍用绝对 --db）也能按 meta 校验，而不是靠 cwd/default 猜。
    other_cwd = tmp_path / "elsewhere"
    other_cwd.mkdir()
    env = {**os.environ, "PYTHONIOENCODING": "utf-8"}
    stats = subprocess.run(
        [sys.executable, str(CLI), "--db", str(custom), "--mode", "fixture", "--root", str(root), "stats"],
        cwd=str(other_cwd),
        capture_output=True,
        text=True,
        encoding="utf-8",
        env=env,
    )
    assert stats.returncode == 0, stats.stderr
    payload = json.loads(stats.stdout)
    assert payload["mode"] == "fixture"
    assert payload["namespace"].startswith("fixture:")

    # 同一库用 formal 打开：必须拒绝。
    refused = subprocess.run(
        [sys.executable, str(CLI), "--db", str(custom), "stats"],
        cwd=str(other_cwd),
        capture_output=True,
        text=True,
        encoding="utf-8",
        env=env,
    )
    assert refused.returncode != 0


def test_ancestor_symlink_rejected(tmp_path: Path) -> None:
    from knowledge.paths import UnsafePathError, assert_corpus_root

    real = tmp_path / "real"
    (real / "corpus").mkdir(parents=True)
    (real / "corpus" / "a.md").write_text("# A\n", encoding="utf-8")
    link = tmp_path / "linked-parent"
    try:
        link.symlink_to(real, target_is_directory=True)
    except (OSError, NotImplementedError):
        pytest.skip("平台不允许创建目录链接")
    with pytest.raises(UnsafePathError):
        assert_corpus_root(link / "corpus")


# ---------------- S3 元数据一致性 ----------------


def test_metadata_fingerprint_covers_all_fields() -> None:
    base = dict(
        title="T",
        license="project",
        review_status="approved",
        visibility="public",
        authorization_status="approved",
        authorization_ref="auth:x@2026-12-09:1",
        source_url="/help",
        source_updated_at="2026-12-09",
        doc_version="1",
        active=1,
    )
    original = metadata_fingerprint(**base)
    for field, value in [
        ("title", "T2"),
        ("license", "licensed"),
        ("review_status", "pending"),
        ("visibility", "private"),
        ("authorization_status", "revoked"),
        ("authorization_ref", "auth:y@2026-12-09:1"),
        ("source_url", "/tools"),
        ("source_updated_at", "2026-12-10"),
        ("doc_version", "2"),
        ("active", 0),
    ]:
        changed = dict(base)
        changed[field] = value
        assert metadata_fingerprint(**changed) != original, field


def test_metadata_only_change_updates_version_without_touching_chunks(tmp_path: Path) -> None:
    store, root, auth = _seed(tmp_path, files=["publish-note.md"])
    before_version = store.index_version()
    before_chunks = store.chunk_hashes(str(store.get_document("publish-note.md")["doc_id"]))
    before_row = store.get_document("publish-note.md")
    assert str(before_row["source_url"]) == "/help"

    # 只改授权元数据（source_url + version），文件内容不动。
    payload = json.loads(auth.read_text(encoding="utf-8"))
    payload["records"][0]["source_url"] = "/tools"
    payload["records"][0]["version"] = "2026-12-09.2"
    auth.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")

    authorizations, errors = load_authorizations(auth)
    assert errors == []
    report = import_authorized(store, root=root, authorizations=authorizations, prefix="")
    assert report.totals["updated"] == 1

    after_row = store.get_document("publish-note.md")
    after_chunks = store.chunk_hashes(str(after_row["doc_id"]))
    assert str(after_row["source_url"]) == "/tools"
    assert after_chunks == before_chunks  # 切片未变
    assert store.index_version() != before_version  # 版本变

    expected = metadata_fingerprint(
        title=str(after_row["title"]),
        license=str(after_row["license"]),
        review_status=str(after_row["review_status"]),
        visibility=str(after_row["visibility"]),
        authorization_status=str(after_row["authorization_status"]),
        authorization_ref=str(after_row["authorization_ref"]),
        source_url=str(after_row["source_url"]),
        source_updated_at=str(after_row["source_updated_at"]),
        doc_version=str(after_row["doc_version"]),
        active=int(after_row["active"]),
    )
    assert str(after_row["metadata_hash"]) == expected
    store.close()


def test_metadata_only_change_is_idempotent_second_time(tmp_path: Path) -> None:
    store, root, auth = _seed(tmp_path, files=["build.md"])
    payload = json.loads(auth.read_text(encoding="utf-8"))
    payload["records"][0]["title"] = "自定义标题"
    auth.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    authorizations, _ = load_authorizations(auth)
    first = import_authorized(store, root=root, authorizations=authorizations, prefix="")
    assert first.totals["updated"] == 1
    version = store.index_version()
    second = import_authorized(store, root=root, authorizations=authorizations, prefix="")
    assert second.totals["skipped"] == 1
    assert store.index_version() == version
    store.close()
