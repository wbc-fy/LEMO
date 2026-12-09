"""正式库撤销授权验证（在副本上进行，不动正式库）。

流程：复制 formal 库 → 复制授权清单并撤销一篇 → 重新导入 → 检索该来源必须为空 →
恢复授权 → 重新导入 → 检索恢复。
"""

from __future__ import annotations

import json
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile

SVC = pathlib.Path(__file__).resolve().parents[1]
REPO = SVC.parents[1]
FORMAL_DIR = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else pathlib.Path(os.getenv("TEMP", "/tmp")) / "lemo-formal"
MODEL = pathlib.Path(os.getenv("LEMO_MODEL_DIR", r"E:\LEMO-models\bge-small-zh-v1.5"))
AUTH = SVC / "corpus/authorizations.json"
TARGET = "docs/help/publish-note.md"
QUERY = "发布笔记最多几张图"


def cli(db: pathlib.Path, args: list[str]) -> dict:
    env = {**os.environ, "PYTHONIOENCODING": "utf-8"}
    result = subprocess.run(
        [sys.executable, str(SVC / "cli.py"), "--db", str(db), "--mode", "formal",
         "--embedder", "onnx", "--model-dir", str(MODEL), *args],
        cwd=str(SVC), capture_output=True, encoding="utf-8", errors="replace", env=env, timeout=3600,
    )
    if result.returncode not in (0, 1):
        raise RuntimeError(result.stderr[-1200:])
    return {"rc": result.returncode, "data": json.loads(result.stdout) if result.stdout.strip().startswith("{") else None}


def sources(db: pathlib.Path, auth: pathlib.Path) -> list[str]:
    """用 CLI eval 之外的方式看命中：直接调 retrieve_engine（只读）。"""
    sys.path.insert(0, str(SVC))
    from knowledge.embedding import OnnxEmbedder
    from knowledge.retrieval import retrieve_engine
    from knowledge.store import Store

    store = Store(db, mode="formal", namespace="docs/help", model_revision=OnnxEmbedder(MODEL).revision)
    try:
        result = retrieve_engine(store, QUERY, 5, embedder=OnnxEmbedder(MODEL), engine="hybrid")
        return sorted({hit.source_id for hit in result.hits})
    finally:
        store.close()


def main() -> int:
    work = pathlib.Path(tempfile.mkdtemp(prefix="lemo-revoke-"))
    db = work / "formal.db"
    shutil.copy2(FORMAL_DIR / "formal.db", db)
    auth = work / "authorizations.json"
    shutil.copy2(AUTH, auth)

    before = sources(db, auth)
    payload = json.loads(auth.read_text(encoding="utf-8"))
    for record in payload["records"]:
        if record["source_id"] == TARGET:
            record["approved"] = False
            record["approver"] = "LEMO 所有者"
            record["approved_at"] = "2026-12-09"
    auth.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")

    revoked_import = cli(db, ["import", "--auth", str(auth)])
    after_revoke = sources(db, auth)

    shutil.copy2(AUTH, auth)
    restored_import = cli(db, ["import", "--auth", str(auth)])
    after_restore = sources(db, auth)

    report = {
        "target": TARGET,
        "query": QUERY,
        "before": before,
        "revoke_import": revoked_import["data"]["totals"] if revoked_import["data"] else None,
        "after_revoke": after_revoke,
        "restore_import": restored_import["data"]["totals"] if restored_import["data"] else None,
        "after_restore": after_restore,
        "revoke_effective": TARGET not in after_revoke,
        "restore_effective": TARGET in after_restore,
    }
    (FORMAL_DIR / "revocation-check.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(json.dumps(report, ensure_ascii=False, indent=2))
    shutil.rmtree(work, ignore_errors=True)
    return 0 if report["revoke_effective"] and report["restore_effective"] else 1


if __name__ == "__main__":
    sys.exit(main())
