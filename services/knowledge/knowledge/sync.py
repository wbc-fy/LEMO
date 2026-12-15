"""发布时构建双库增量快照。活动库不原地写，两个版本只切换一次。"""
import json
import os
import shutil
import sqlite3
import tempfile
from contextlib import closing
from pathlib import Path

from .config_guard import assert_formal_runtime
from .embedding import load_embedder
from .importer import import_authorized
from .public_corpus import digest, render
from .store import Store
from .version import compute_index_version, preprocess_fingerprint, FORMAT_VERSION


def snapshot(source, target):
    # 复制一致快照，不能仅复制可能带 WAL 的主文件。
    with closing(sqlite3.connect(source.as_uri() + "?mode=ro", uri=True)) as src:
        with closing(sqlite3.connect(target)) as dst:
            src.backup(dst)


def check(store, embedder, auth):
    store.assert_vector_consistency(embedder.dim, embedder.revision)
    if (store.index_version() != compute_index_version(store.conn, embedder.revision)
            or store.get_meta("auth_health") != "ok" or store.list_indexed_source_ids() != set(auth)
            or store.conn.execute("PRAGMA quick_check").fetchone()[0] != "ok"):
        raise ValueError("索引不完整")
    for vec, checksum in store.conn.execute("SELECT vec, checksum FROM chunk_vectors"):
        if len(vec) != embedder.dim * 4 or digest(vec + embedder.revision.encode())[:16] != checksum:
            raise ValueError("向量摘要不符")


def build(lib, help_root, data, release, embedder, *, publish=True, mode="formal"):
    if mode == "formal":
        assert_formal_runtime(model_revision=embedder.revision, engine="hybrid")
    data.mkdir(parents=True, exist_ok=True)
    release.mkdir(parents=True, exist_ok=True)
    manifest = release / "current.json"
    current = json.loads(manifest.read_bytes()) if manifest.exists() else {}
    with tempfile.TemporaryDirectory(dir=data, prefix=".staging-") as tmp:
        stage = Path(tmp)
        sources = render(lib, help_root, stage / "sources")
        revision = [mode, FORMAT_VERSION, preprocess_fingerprint(), embedder.revision]
        key = digest(json.dumps([revision, [v[2] for v in sources.values()]]).encode())
        destination = data / key
        previous = current.get("key", "")
        if previous and (len(previous) != 64 or not all(c in "0123456789abcdef" for c in previous)):
            raise ValueError("非法快照标识")
        versions, totals = {}, {}
        candidate = stage / "index"
        candidate.mkdir()
        for name, (root, auth, sha) in sources.items():
            file = name + ".db"
            # 已准备的快照也要在切换前复核，避免复用损坏文件。
            ready = destination.is_dir()
            path = (destination if ready else candidate) / file
            if ready and not path.is_file():
                raise ValueError("快照文件缺失")
            if not ready and previous and current.get("revision") == revision:
                snapshot(data / previous / file, path)
            namespace = "docs/" + name
            with closing(Store(path, mode=mode, namespace=namespace,
                               model_revision=embedder.revision)) as store:
                if not ready:
                    report = import_authorized(store, root=root, authorizations=auth,
                                               prefix=namespace + "/", manifest_sha256=sha,
                                               embedder=embedder)
                    if report.errors or report.totals["failed"]:
                        raise ValueError([item.reason for item in report.items if item.action == "failed"])
                    totals[name] = dict(report.totals, embedded=sum(
                        int(item.detail.get("embedded", 0)) for item in report.items))
                check(store, embedder, auth)
                versions[name] = store.index_version()
                if ready and store.get_meta("auth_manifest_sha256") != sha:
                    raise ValueError("快照与语料清单不一致")
        if not destination.exists():
            candidate.rename(destination)
        result = dict(key=key, revision=revision, versions=versions)
        if publish and current != result:
            with tempfile.NamedTemporaryFile(dir=release, delete=False, mode="w") as f:
                json.dump(result, f)
                f.flush()
                os.fsync(f.fileno())
            os.chmod(f.name, 0o644)
            os.replace(f.name, manifest)
        return result, totals


def healthcheck():
    """启用双库时，两个版本都必须匹配本次发布。"""
    from urllib.request import urlopen

    with urlopen("http://127.0.0.1:8091/healthz", timeout=3) as res:
        health = json.load(res)
    versions = json.loads(Path("/release/current.json").read_bytes())["versions"]
    checks = [(health, versions["help"])]
    if os.getenv("KNOWLEDGE_SECONDARY_DB") or os.getenv("LEMO_KNOWLEDGE_MODELS_URL"):
        checks.append((health.get("secondary") or {}, versions["models"]))
    if not all(h.get("status") == "ok" and h.get("index_version") == version for h, version in checks):
        raise SystemExit(1)


def main():
    import argparse
    import fcntl
    import sys

    parser = argparse.ArgumentParser()
    parser.add_argument("--prepare", action="store_true")
    args = parser.parse_args()
    data, release = Path("/data/releases"), Path("/release")
    if os.getenv("KNOWLEDGE_EMBEDDER") != "onnx" or os.getenv("KNOWLEDGE_ENGINE") != "hybrid":
        raise ValueError("自动同步需要正式 ONNX 混合检索")
    with open("/data/sync.lock", "a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        result, totals = build(Path("/inputs"), Path("/app/docs/help"), data, release,
                               load_embedder("onnx", Path("/models")), publish=not args.prepare)
        print(json.dumps({"snapshot": result["key"], "changes": totals}), flush=True)
    if args.prepare:
        return
    root = data / result["key"]
    os.environ["KNOWLEDGE_DB"] = str(root / "help.db")
    if os.getenv("KNOWLEDGE_SECONDARY_DB") or os.getenv("LEMO_KNOWLEDGE_MODELS_URL"):
        os.environ["KNOWLEDGE_SECONDARY_DB"] = str(root / "models.db")
        os.environ["KNOWLEDGE_SECONDARY_NAMESPACE"] = "docs/models"
    os.execv(sys.executable, [sys.executable, "-m", "uvicorn", "--factory",
                             "knowledge.api:create_app", "--host", "0.0.0.0", "--port", "8091"])


if __name__ == "__main__":
    main()
