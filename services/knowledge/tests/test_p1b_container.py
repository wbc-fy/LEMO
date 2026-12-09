"""R6：真实容器启动 / 导入 / 查询 / 撤销 / 降级 / 重启恢复 + RSS/cgroup 实测。

需要 Docker daemon。没有 daemon 时整组 skip（并在报告里标记为未完成）。
"""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

import pytest

SERVICE_DIR = Path(__file__).resolve().parent.parent
REPO_ROOT = SERVICE_DIR.parents[1]
IMAGE = "lemo-knowledge:p1b-test"


def _docker_available() -> bool:
    try:
        result = subprocess.run(["docker", "version", "--format", "{{.Server.Version}}"],
                                capture_output=True, text=True, timeout=20)
        return result.returncode == 0 and bool(result.stdout.strip())
    except Exception:
        return False


pytestmark = pytest.mark.skipif(not _docker_available(), reason="Docker daemon 不可用")


def _run(args: list[str], timeout: int = 300) -> subprocess.CompletedProcess[str]:
    # 容器输出是 UTF-8，Windows 默认 GBK 会让 stderr 解码失败变成 None。
    return subprocess.run(
        args, capture_output=True, encoding="utf-8", errors="replace", timeout=timeout
    )


def _free_port() -> int:
    import socket

    sock = socket.socket()
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
    sock.close()
    return port


@pytest.fixture(scope="module")
def image_built() -> str:
    # 本地已有镜像时复用（registry 抽风不该让功能用例失败）；CI 每次从干净环境构建。
    exists = _run(["docker", "image", "inspect", IMAGE])
    if exists.returncode != 0:
        build = _run(["docker", "build", "-t", IMAGE, str(SERVICE_DIR)], timeout=900)
        assert build.returncode == 0, build.stderr[-2000:]
    return IMAGE


def _prepare(tmp_path: Path) -> tuple[Path, Path]:
    corpus = tmp_path / "corpus"
    corpus.mkdir()
    for path in sorted((SERVICE_DIR / "fixtures/corpus").glob("*.md")):
        (corpus / path.name).write_text(path.read_text(encoding="utf-8"), encoding="utf-8")
    records = []
    for path in sorted(corpus.glob("*.md")):
        records.append(
            {
                "source_id": path.name,
                "approved": True,
                "approver": "owner",
                "approved_at": "2026-12-09",
                "license": "project",
                "scope": "public-user-help",
                "version": "2026-12-09.1",
                "content_sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
                "source_url": "/help",
            }
        )
    auth = tmp_path / "auth.json"
    auth.write_text(json.dumps({"version": 1, "records": records}, ensure_ascii=False), encoding="utf-8")
    return corpus, auth


def _wait_health(port: int, timeout: float = 60) -> dict:
    deadline = time.time() + timeout
    last = None
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/healthz", timeout=3) as response:
                return json.loads(response.read())
        except Exception as exc:  # noqa: BLE001
            last = exc
            time.sleep(0.5)
    raise AssertionError(f"health timeout: {last}")


def _query(port: int, query: str) -> dict:
    payload = json.dumps({"query": query, "top_k": 5}).encode()
    request = urllib.request.Request(
        f"http://127.0.0.1:{port}/v1/retrieve", data=payload, headers={"Content-Type": "application/json"}
    )
    with urllib.request.urlopen(request, timeout=15) as response:
        return json.loads(response.read())


def _cgroup_stats(name: str) -> dict[str, int]:
    usage = _run(["docker", "exec", name, "cat", "/sys/fs/cgroup/memory.current"]).stdout.strip()
    peak = _run(["docker", "exec", name, "cat", "/sys/fs/cgroup/memory.peak"]).stdout.strip()
    return {"current_bytes": int(usage or 0), "peak_bytes": int(peak or 0)}


def test_container_full_lifecycle(tmp_path: Path, image_built: str) -> None:
    corpus, auth = _prepare(tmp_path)
    db_dir = tmp_path / "data"
    db_dir.mkdir()
    # 容器以 uid 10001 运行；Linux 上 bind mount 归 root，必须放开写权限（Windows/9p 不强制）。
    os.chmod(db_dir, 0o777)
    name = "lemo-kb-e2e"
    port = _free_port()
    _run(["docker", "rm", "-f", name])

    def start() -> None:
        started = _run([
            "docker", "run", "-d", "--name", name,
            "-p", f"127.0.0.1:{port}:8091",
            "-e", "KNOWLEDGE_DB=/data/fixture.db",
            "-e", "LEMO_REPO_ROOT=/app",
            "-e", "KNOWLEDGE_MODE=fixture",
            "-e", "KNOWLEDGE_NAMESPACE=fixture:e2e",
            "-e", "KNOWLEDGE_EMBEDDER=hash",
            "-e", "KNOWLEDGE_ENGINE=hybrid",
            "-v", f"{db_dir}:/data",
            "-v", f"{corpus}:/corpus:ro",
            "-v", f"{auth}:/corpus-auth.json:ro",
            "--memory", "512m", "--cpus", "1",
            image_built,
        ])
        assert started.returncode == 0, started.stderr[-1500:]

    def import_corpus() -> subprocess.CompletedProcess[str]:
        return _run([
            "docker", "exec", name, "python", "cli.py",
            "--db", "/data/fixture.db", "--mode", "fixture", "--root", "/corpus",
            "--namespace", "fixture:e2e",
            "--embedder", "hash", "import", "--auth", "/corpus-auth.json",
        ])

    try:
        start()
        try:
            health = _wait_health(port)
        except AssertionError:
            raise AssertionError(
                f"容器未就绪：{_run(['docker', 'logs', '--tail', '60', name]).stdout[-1500:]}"
            )
        # 空库允许 ok；导入前不应有命中。
        assert health["status"] in {"ok", "degraded"}

        imported = import_corpus()
        assert imported.returncode == 0, imported.stderr[-1500:]
        stats = json.loads(_run([
            "docker", "exec", name, "python", "cli.py", "--db", "/data/fixture.db",
            "--mode", "fixture", "--root", "/corpus", "--namespace", "fixture:e2e",
            "--embedder", "hash", "stats",
        ]).stdout)
        assert stats["vectors"]["vectors"] == stats["chunks"] > 0
        version_after_import = stats["index_version"]

        # 容器内导入后，服务进程需重启才能看到新索引（同一进程持有旧快照），这是预期行为。
        _run(["docker", "restart", name])
        health = _wait_health(port)
        assert health["status"] == "ok"
        hit = _query(port, "发布笔记最多几张图")
        assert hit["status"] == "ok" and hit["hits"]

        stats_cgroup = _cgroup_stats(name)
        assert stats_cgroup["current_bytes"] > 0

        # 撤销一份授权 → 重启 → 检索不再返回该来源。
        payload = json.loads(auth.read_text(encoding="utf-8"))
        for record in payload["records"]:
            if record["source_id"] == "publish-note.md":
                record["approved"] = False
        auth.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
        revoked = import_corpus()
        assert revoked.returncode == 0, revoked.stderr[-1500:]
        _run(["docker", "restart", name])
        _wait_health(port)
        after = _query(port, "发布笔记最多几张图")
        assert all(hit["source_id"] != "publish-note.md" for hit in after["hits"])

        # 降级：清单损坏 → 不可用。
        auth.write_text("{broken", encoding="utf-8")
        broken = import_corpus()
        assert broken.returncode == 2
        _run(["docker", "restart", name])
        health = _wait_health(port)
        assert health["status"] == "degraded"
        with pytest.raises(urllib.error.HTTPError) as excinfo:
            _query(port, "发布笔记最多几张图")
        assert excinfo.value.code == 503

        # 恢复清单 → 重新导入 → 恢复 ok。
        payload = json.loads(json.dumps(payload))
        for record in payload["records"]:
            record["approved"] = True
            path = corpus / record["source_id"]
            record["content_sha256"] = hashlib.sha256(path.read_bytes()).hexdigest()
        auth.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
        restored = import_corpus()
        assert restored.returncode == 0, restored.stderr[-1500:]
        _run(["docker", "restart", name])
        health = _wait_health(port)
        assert health["status"] == "ok"
        final = _query(port, "发布笔记最多几张图")
        assert final["hits"]

        print("CGROUP", json.dumps(stats_cgroup))
        print("VERSION", version_after_import)
    finally:
        logs = _run(["docker", "logs", "--tail", "40", name])
        _run(["docker", "rm", "-f", name])
        print("CONTAINER_LOGS_TAIL", logs.stdout[-1500:])
