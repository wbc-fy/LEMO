"""R6/四：真实模型在 512MB / 1 CPU 容器内的启动与检索验证。

512MB 是 compose 里的爆炸半径上限。small 预计可跑，M3（2.28GB 权重）预计 OOM——
两种结果都要如实记录，不通过改生产配置绕过。
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

SERVICE_DIR = Path(__file__).resolve().parent.parent
REPO = SERVICE_DIR.parents[1]
MODELS = Path(os.getenv("LEMO_MODELS_ROOT", r"E:\LEMO-models"))
IMAGE = "lemo-knowledge:p1b-test"


def docker(args: list[str], timeout: int = 900) -> subprocess.CompletedProcess[str]:
    return subprocess.run(args, capture_output=True, encoding="utf-8", errors="replace", timeout=timeout)


def wait_health(port: int, timeout: float = 90) -> dict | None:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/healthz", timeout=3) as response:
                return json.loads(response.read())
        except Exception:
            time.sleep(0.5)
    return None


def run_model(model: str, port: int, tmp: Path) -> dict:
    corpus = tmp / "corpus"
    corpus.mkdir(parents=True, exist_ok=True)
    shutil.rmtree(corpus, ignore_errors=True)
    corpus.mkdir(parents=True)
    for path in sorted((SERVICE_DIR / "fixtures/corpus").glob("*.md")):
        (corpus / path.name).write_text(path.read_text(encoding="utf-8"), encoding="utf-8")
    import hashlib

    records = []
    for path in sorted(corpus.glob("*.md")):
        records.append({
            "source_id": path.name, "approved": True, "approver": "owner",
            "approved_at": "2026-12-09", "license": "project", "scope": "public-user-help",
            "version": "2026-12-09.1",
            "content_sha256": hashlib.sha256(path.read_bytes()).hexdigest(), "source_url": "/help",
        })
    auth = tmp / "auth.json"
    auth.write_text(json.dumps({"version": 1, "records": records}, ensure_ascii=False), encoding="utf-8")
    data = tmp / "data"
    data.mkdir(exist_ok=True)
    os.chmod(data, 0o777)

    name = f"lemo-kb-{model}"
    docker(["docker", "rm", "-f", name])
    started = docker([
        "docker", "run", "-d", "--name", name,
        "-p", f"127.0.0.1:{port}:8091",
        "-e", "KNOWLEDGE_DB=/data/model.db",
        "-e", "KNOWLEDGE_MODE=fixture",
        "-e", "KNOWLEDGE_NAMESPACE=fixture:model",
        "-e", "KNOWLEDGE_EMBEDDER=onnx",
        "-e", "KNOWLEDGE_ENGINE=hybrid",
        "-e", "KNOWLEDGE_MODEL_DIR=/models",
        "-v", f"{data}:/data",
        "-v", f"{corpus}:/corpus:ro",
        "-v", f"{auth}:/corpus-auth.json:ro",
        "-v", f"{MODELS / model}:/models:ro",
        "--memory", "512m", "--cpus", "1",
        IMAGE,
    ])
    result: dict[str, object] = {"model": model}
    try:
        health = wait_health(port, 180 if model == "bge-m3" else 90)
        if health is None:
            logs = docker(["docker", "logs", "--tail", "40", name]).stdout[-1200:]
            inspect = docker(["docker", "inspect", "-f",
                              "{{.State.Status}} oom={{.State.OOMKilled}} exit={{.State.ExitCode}}",
                              name]).stdout.strip()
            result.update({
                "ok": False,
                "reason": "容器未就绪（512m 限额下加载失败/OOM）",
                "state": inspect,
                "logs": logs,
            })
            return result
        result["health"] = health
        imported = docker([
            "docker", "exec", name, "python", "cli.py",
            "--db", "/data/model.db", "--mode", "fixture", "--root", "/corpus",
            "--namespace", "fixture:model", "--embedder", "onnx", "--model-dir", "/models",
            "import", "--auth", "/corpus-auth.json",
        ], timeout=1800)
        result["import_rc"] = imported.returncode
        if imported.returncode != 0:
            result.update({"ok": False, "reason": "容器内导入失败", "stderr": imported.stderr[-800:]})
            return result
        docker(["docker", "restart", name])
        health = wait_health(port, 120)
        result["health_after_restart"] = health
        payload = json.dumps({"query": "发布笔记最多几张图", "top_k": 5}).encode()
        request = urllib.request.Request(
            f"http://127.0.0.1:{port}/v1/retrieve", data=payload,
            headers={"Content-Type": "application/json"},
        )
        started_at = time.perf_counter()
        try:
            with urllib.request.urlopen(request, timeout=120) as response:
                body = json.loads(response.read())
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", "replace")[:400]
            result.update({
                "ok": False,
                "reason": f"检索返回 HTTP {exc.code}",
                "http_body": detail,
                "query_ms": round((time.perf_counter() - started_at) * 1000, 1),
            })
            return result
        result["query_ms"] = round((time.perf_counter() - started_at) * 1000, 1)
        result["hits"] = len(body["hits"])
        result["status"] = body["status"]
        cgroup = docker(["docker", "exec", name, "cat", "/sys/fs/cgroup/memory.current"]).stdout.strip()
        peak = docker(["docker", "exec", name, "cat", "/sys/fs/cgroup/memory.peak"]).stdout.strip()
        result["cgroup_current_mb"] = round(int(cgroup or 0) / 1e6, 1)
        result["cgroup_peak_mb"] = round(int(peak or 0) / 1e6, 1)
        result["ok"] = bool(body["hits"])
        return result
    finally:
        docker(["docker", "rm", "-f", name])


def main() -> int:
    import tempfile

    tmp = Path(tempfile.mkdtemp(prefix="lemo-container-models-"))
    report = []
    for index, model in enumerate(["bge-small-zh-v1.5", "bge-m3"]):
        try:
            report.append(run_model(model, 18093 + index, tmp))
        except Exception as exc:  # noqa: BLE001
            report.append({"model": model, "ok": False, "reason": f"异常：{exc}"})
    out = Path(os.getenv("LEMO_MODELS_ROOT", r"E:\LEMO-models")) / "container_models.json"
    out.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
