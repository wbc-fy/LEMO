"""索引版本：格式、重启一致、状态位与内容变化触发换版。"""

from __future__ import annotations

import re
import shutil
from pathlib import Path

from knowledge.importer import import_authorized, load_authorizations
from knowledge.store import Store

from conftest import copy_corpus, write_authorizations

VERSION_RE = re.compile(r"^idx1\.none\.([0-9a-f]{8})\.([0-9a-f]{16})$")


def _indexed(tmp_path: Path) -> tuple[Path, Path]:
    root = copy_corpus(tmp_path / "corpus")
    auth = write_authorizations(root, tmp_path / "auth.json")
    db = tmp_path / "index.db"
    store = Store(db)
    report = import_authorized(store, root=root, authorizations=load_authorizations(auth)[0], prefix="")
    assert report.totals["failed"] == 0
    store.close()
    return db, root


def test_version_shape_and_restart(tmp_path: Path) -> None:
    db, _ = _indexed(tmp_path)
    store = Store(db)
    version = store.index_version()
    store.close()

    match = VERSION_RE.match(version)
    assert match, version
    assert len(match.group(2)) == 16

    reopened = Store(db)
    assert reopened.index_version() == version
    reopened.close()


def test_visibility_and_authorization_change_version(tmp_path: Path) -> None:
    db, _ = _indexed(tmp_path)
    store = Store(db)
    base = store.index_version()

    source_id = "publish-note.md"
    store.conn.execute("UPDATE docs SET visibility = 'private' WHERE source_id = ?", (source_id,))
    private_version = store.recompute_version()
    assert private_version != base

    store.conn.execute("UPDATE docs SET visibility = 'public' WHERE source_id = ?", (source_id,))
    assert store.recompute_version() == base

    store.conn.execute(
        "UPDATE docs SET authorization_status = 'revoked' WHERE source_id = ?", (source_id,)
    )
    revoked_version = store.recompute_version()
    assert revoked_version != base
    store.close()


def test_content_change_triggers_version(tmp_path: Path) -> None:
    db, root = _indexed(tmp_path)
    store = Store(db)
    before = store.index_version()
    target = root / "cabinet.md"
    target.write_text(
        target.read_text(encoding="utf-8") + "\n\n## 新章节\n\n新增一段展柜说明。\n",
        encoding="utf-8",
    )
    auth = write_authorizations(root, tmp_path / "auth.json")
    report = import_authorized(store, root=root, authorizations=load_authorizations(auth)[0], prefix="")
    assert report.totals["failed"] == 0
    assert store.index_version() != before
    store.close()


def test_backup_restore_and_full_rebuild(tmp_path: Path) -> None:
    db, root = _indexed(tmp_path)
    store = Store(db)
    version = store.index_version()
    stats = store.stats()
    store.close()

    # 备份：直接复制 SQLite 文件即可恢复（WAL 已关闭连接，主文件完整）。
    backup = tmp_path / "backup.db"
    shutil.copy2(db, backup)
    restored = Store(backup)
    assert restored.index_version() == version
    assert restored.stats() == stats
    restored.close()

    # 全量重建：同一语料 + 同一授权，重新导入必须得到同一版本（确定性）。
    rebuilt_db = tmp_path / "rebuilt.db"
    rebuilt = Store(rebuilt_db)
    auth = write_authorizations(root, tmp_path / "auth.json")
    report = import_authorized(rebuilt, root=root, authorizations=load_authorizations(auth)[0], prefix="")
    assert report.totals["failed"] == 0
    assert rebuilt.index_version() == version
    assert rebuilt.stats() == stats
    rebuilt.close()

