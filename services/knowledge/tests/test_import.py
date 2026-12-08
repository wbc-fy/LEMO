"""导入：幂等、更新、删除、撤销、未授权拒绝、版本变化。"""

from __future__ import annotations

import json
import re
from pathlib import Path

from knowledge.importer import (
    import_authorized,
    load_authorizations,
    remove_by_source_id,
)
from knowledge.store import Store

from conftest import copy_corpus, sha256_of, write_authorizations

VERSION_RE = re.compile(r"^idx1\.none\.[0-9a-f]{8}\.[0-9a-f]{16}$")


def _setup(tmp_path: Path) -> tuple[Path, Path, Path]:
    root = copy_corpus(tmp_path / "corpus")
    auth = write_authorizations(root, tmp_path / "auth.json")
    return root, auth, tmp_path / "index.db"


def _run(store: Store, root: Path, auth: Path, *, dry_run: bool = False):
    return import_authorized(
        store,
        root=root,
        authorizations=load_authorizations(auth)[0],
        prefix="",
        dry_run=dry_run,
    )


def test_import_idempotent(tmp_path: Path) -> None:
    root, auth, db = _setup(tmp_path)
    store = Store(db)
    first = _run(store, root, auth)
    assert first.totals["failed"] == 0
    assert first.totals["imported"] == len(list(root.glob("*.md")))
    stats_after_first = store.stats()
    version_after_first = store.index_version()
    assert VERSION_RE.match(version_after_first)
    assert stats_after_first["chunks"] > 0

    second = _run(store, root, auth)
    assert second.totals["imported"] == 0
    assert second.totals["skipped"] == len(list(root.glob("*.md")))
    assert store.stats() == stats_after_first
    assert store.index_version() == version_after_first
    store.close()


def test_update_requires_fresh_authorization(tmp_path: Path) -> None:
    root, auth, db = _setup(tmp_path)
    store = Store(db)
    _run(store, root, auth)
    before = store.index_version()

    target = root / "build.md"
    target.write_text(target.read_text(encoding="utf-8") + "\n\n新增一段：换设备也能继续拼。\n", encoding="utf-8")
    stale = _run(store, root, auth)
    assert stale.totals["failed"] == 1
    assert any("内容哈希与授权记录不一致" in item.reason for item in stale.items)
    # 失效策略：哈希对不上就下线旧索引，而不是继续服务旧内容。
    assert store.get_document("build.md") is None
    assert store.index_version() != before

    write_authorizations(root, auth)
    rebuilt = _run(store, root, auth)
    # 旧索引已下线，重新导入按"新增"计，而不是更新。
    assert rebuilt.totals["imported"] == 1
    store.close()


def test_delete_document(tmp_path: Path) -> None:
    root, auth, db = _setup(tmp_path)
    store = Store(db)
    _run(store, root, auth)
    version = store.index_version()
    total = store.stats()["docs"]

    assert remove_by_source_id(store, "build.md") is True
    assert store.stats()["docs"] == total - 1
    assert store.index_version() != version
    assert remove_by_source_id(store, "build.md") is False
    store.close()


def test_revoke_deletes_index(tmp_path: Path) -> None:
    root, auth, db = _setup(tmp_path)
    store = Store(db)
    _run(store, root, auth)
    before = store.stats()["docs"]

    # 撤销授权：approved=false 时导入器删除旧索引，而不是保留。
    payload = json.loads(auth.read_text(encoding="utf-8"))
    for record in payload["records"]:
        if record["source_id"] == "cabinet.md":
            record["approved"] = False
    auth.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")

    report = _run(store, root, auth)
    assert report.totals["revoked"] == 1
    assert store.stats()["docs"] == before - 1
    store.close()


def test_unauthorized_file_never_indexed(tmp_path: Path) -> None:
    root, auth, db = _setup(tmp_path)
    store = Store(db)
    (root / "secret.md").write_text("# 内部资料\n\n不得入库。\n", encoding="utf-8")
    report = _run(store, root, auth)
    assert any("未授权，已跳过" in warning for warning in report.warnings)
    assert store.get_document("secret.md") is None
    store.close()


def test_dry_run_writes_nothing(tmp_path: Path) -> None:
    root, auth, db = _setup(tmp_path)
    store = Store(db)
    report = _run(store, root, auth, dry_run=True)
    assert report.totals["imported"] > 0
    assert store.stats()["docs"] == 0
    store.close()


def test_authorization_hash_must_match_file(tmp_path: Path) -> None:
    root, auth, db = _setup(tmp_path)
    payload = json.loads(auth.read_text(encoding="utf-8"))
    payload["records"][0]["content_sha256"] = sha256_of(root / "build.md")
    auth.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    store = Store(db)
    report = _run(store, root, auth)
    failed = [item for item in report.items if item.action == "failed"]
    assert failed and "内容哈希与授权记录不一致" in failed[0].reason
    store.close()
