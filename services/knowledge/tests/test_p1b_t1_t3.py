"""P1-B 首个提交：T1 授权健康/失败关闭、T2 重复覆盖非法记录、T3 CLI 不提前 resolve。"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

import cli
from knowledge.importer import import_authorized, load_authorizations
from knowledge.lexical import retrieve
from knowledge.store import IndexUnavailable, Store

from conftest import copy_corpus, write_authorizations

SERVICE_DIR = Path(__file__).resolve().parent.parent
CLI = SERVICE_DIR / "cli.py"


def _run_cli(args: list[str], cwd: Path = SERVICE_DIR) -> subprocess.CompletedProcess[str]:
    env = {**os.environ, "PYTHONIOENCODING": "utf-8"}
    return subprocess.run(
        [sys.executable, str(CLI), *args],
        cwd=str(cwd),
        capture_output=True,
        text=True,
        encoding="utf-8",
        env=env,
    )


def _fixture(tmp_path: Path, files: list[str] | None = None):
    root = copy_corpus(tmp_path / "corpus", names=files)
    auth = write_authorizations(root, tmp_path / "auth.json", source_url="/help")
    db = tmp_path / "index.db"
    store = Store(db, mode="fixture", namespace=cli.namespace_for("fixture", root))
    authorizations, errors = load_authorizations(auth)
    assert errors == []
    report = import_authorized(
        store, root=root, authorizations=authorizations, prefix="", manifest_sha256="deadbeef"
    )
    assert report.totals["failed"] == 0
    return store, root, auth, db


# ---------------- T1 ----------------


def test_auth_health_ok_and_failed_close(tmp_path: Path) -> None:
    store, root, auth, db = _fixture(tmp_path, files=["publish-note.md"])
    assert store.auth_status()["health"] == "ok"
    assert retrieve(store, "发布笔记最多几张图", 5).hits
    store.close()

    auth.write_text("{bad json", encoding="utf-8")
    result = _run_cli(
        ["--db", str(db), "--mode", "fixture", "--root", str(root), "import", "--auth", str(auth)]
    )
    assert result.returncode == 2

    reopened = Store(db, mode="fixture", namespace=cli.namespace_for("fixture", root))
    status = reopened.auth_status()
    assert status["health"] == "degraded"
    assert "无法解析" in status["reason"]
    with pytest.raises(IndexUnavailable):
        retrieve(reopened, "发布笔记最多几张图", 5)
    reopened.close()

    # 恢复清单后重新校验 → 健康恢复、检索恢复。
    write_authorizations(root, auth, source_url="/help")
    result = _run_cli(
        ["--db", str(db), "--mode", "fixture", "--root", str(root), "import", "--auth", str(auth)]
    )
    assert result.returncode == 0, result.stderr
    reopened = Store(db, mode="fixture", namespace=cli.namespace_for("fixture", root))
    assert reopened.auth_status()["health"] == "ok"
    assert retrieve(reopened, "发布笔记最多几张图", 5).hits
    reopened.close()


def test_missing_manifest_marks_existing_index_degraded(tmp_path: Path) -> None:
    store, root, _, db = _fixture(tmp_path, files=["build.md"])
    store.close()
    missing = tmp_path / "gone.json"
    result = _run_cli(
        ["--db", str(db), "--mode", "fixture", "--root", str(root), "import", "--auth", str(missing)]
    )
    assert result.returncode == 2
    reopened = Store(db, mode="fixture", namespace=cli.namespace_for("fixture", root))
    assert reopened.auth_status()["health"] == "degraded"
    assert "缺失" in reopened.auth_status()["reason"]
    reopened.close()


def test_api_returns_503_when_degraded(tmp_path: Path) -> None:
    from fastapi.testclient import TestClient

    from knowledge.api import create_app

    store, root, auth, db = _fixture(tmp_path, files=["build.md"])
    store.set_auth_health("degraded", "", reason="manifest broken")
    store.close()

    app = create_app(db, mode="fixture", namespace=cli.namespace_for("fixture", root))
    with TestClient(app) as client:
        health = client.get("/healthz").json()
        response = client.post("/v1/retrieve", json={"query": "预拼装是什么"})
    assert health["status"] == "degraded"
    assert health["auth_health"] == "degraded"
    assert response.status_code == 503


# ---------------- T2 ----------------


def _record(source_id: str, *, approved: bool = True, license: str = "project") -> dict:
    return {
        "source_id": source_id,
        "approved": approved,
        "approver": "owner",
        "approved_at": "2026-12-09",
        "license": license,
        "scope": "public-user-help",
        "version": "2026-12-09.1",
        "content_sha256": "a" * 64,
        "source_url": "/help",
    }


def test_duplicate_scan_covers_invalid_records(tmp_path: Path) -> None:
    payload = {
        "version": 1,
        "records": [
            _record("build.md"),
            {**_record("build.md", approved=False), "approved": "false"},  # 字段非法但 source_id 同名
        ],
    }
    auth = tmp_path / "auth.json"
    auth.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    authorizations, errors = load_authorizations(auth)
    assert authorizations == {}
    assert any("重复" in error for error in errors)
    # 不能因为第二条非法就保留第一条合法批准。
    assert not any(auth.source_id == "build.md" for auth in authorizations.values())


def test_duplicate_with_bad_license_offlines_existing(tmp_path: Path) -> None:
    store, root, auth, _ = _fixture(tmp_path, files=["build.md"])
    assert store.stats()["docs"] == 1
    payload = {
        "version": 1,
        "records": [
            _record("build.md"),
            _record("build.md", license="unknown"),
        ],
    }
    auth.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    authorizations, errors = load_authorizations(auth)
    assert authorizations == {}
    import_authorized(store, root=root, authorizations=authorizations, prefix="", schema_errors=errors)
    assert store.stats()["docs"] == 0
    assert retrieve(store, "预拼装是什么", 5).hits == []
    store.close()


# ---------------- T3 ----------------


def test_cli_rejects_root_symlink_without_resolving(tmp_path: Path) -> None:
    real = tmp_path / "real"
    real.mkdir()
    (real / "build.md").write_text("# 构建\n", encoding="utf-8")
    link = tmp_path / "root-link"
    try:
        link.symlink_to(real, target_is_directory=True)
    except (OSError, NotImplementedError):
        pytest.skip("平台不允许创建目录链接")

    auth = write_authorizations(real, tmp_path / "auth.json", files=["build.md"])
    db = tmp_path / "link.db"
    result = _run_cli(
        ["--db", str(db), "--mode", "fixture", "--root", str(link), "import", "--auth", str(auth)]
    )
    assert result.returncode == 2
    assert not db.exists()


def test_cli_rejects_ancestor_symlink(tmp_path: Path) -> None:
    real = tmp_path / "real"
    (real / "corpus").mkdir(parents=True)
    (real / "corpus" / "build.md").write_text("# 构建\n", encoding="utf-8")
    link = tmp_path / "linked-parent"
    try:
        link.symlink_to(real, target_is_directory=True)
    except (OSError, NotImplementedError):
        pytest.skip("平台不允许创建目录链接")

    auth = write_authorizations(real / "corpus", tmp_path / "auth.json", files=["build.md"])
    result = _run_cli(
        [
            "--db",
            str(tmp_path / "ancestor.db"),
            "--mode",
            "fixture",
            "--root",
            str(link / "corpus"),
            "import",
            "--auth",
            str(auth),
        ]
    )
    assert result.returncode == 2


def test_namespace_does_not_resolve_links(tmp_path: Path) -> None:
    real = tmp_path / "real"
    real.mkdir()
    link = tmp_path / "link"
    try:
        link.symlink_to(real, target_is_directory=True)
    except (OSError, NotImplementedError):
        pytest.skip("平台不允许创建目录链接")
    assert cli.namespace_for("fixture", link) != cli.namespace_for("fixture", real)
