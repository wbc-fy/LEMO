"""正式语料 + 冻结 v2 + 真实 BGE-small 的容器实测（512MB / 1CPU）。

每轮独立文件：container_formal.round{N}.json
- 冷启动与首次查询
- 热态 p50/p95/p99（仅 200）
- 连续请求（区分成功/503）
- 并发过载保护
- 超时后容量回收
- cgroup 当前/峰值
- 重启后索引与证据一致性

用法：SOAK_ROUND=1 python tools/container_formal.py
"""

from __future__ import annotations

import json
import os
import pathlib
import subprocess
import sys
import time
import urllib.error
import urllib.request

SVC = pathlib.Path(__file__).resolve().parents[1]
REPO = SVC.parents[1]
MODELS = pathlib.Path(os.getenv("LEMO_MODELS_ROOT", r"E:\LEMO-models"))
MODEL = MODELS / "bge-small-zh-v1.5"
AUTH = SVC / "corpus/authorizations.json"
IMAGE = "lemo-knowledge:p1b-test"
NAME = "lemo-kb-formal"
PORT = 18101

INNER = r"""
import json, threading, time, urllib.error, urllib.request

def call(query):
    body = json.dumps({"query": query, "top_k": 5}).encode()
    req = urllib.request.Request("http://127.0.0.1:8091/v1/retrieve", data=body,
                                 headers={"Content-Type": "application/json"})
    started = time.perf_counter()
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            payload = json.loads(resp.read())
            return resp.status, (time.perf_counter() - started) * 1000, payload
    except urllib.error.HTTPError as exc:
        exc.read()
        return exc.code, (time.perf_counter() - started) * 1000, None

def memory():
    cur = int(open("/sys/fs/cgroup/memory.current").read().strip())
    peak = int(open("/sys/fs/cgroup/memory.peak").read().strip())
    return round(cur / 1e6, 1), round(peak / 1e6, 1)

def pct(values, q):
    values = sorted(values)
    if not values:
        return None
    idx = max(0, min(len(values) - 1, int(len(values) * q) - 1))
    return round(values[idx], 1)

# 冷启动：容器重启后第一次查询
cold_code, cold_ms, cold_body = call("发布笔记最多几张图")
warm_mem = memory()

seq = [call("发布笔记最多几张图") for _ in range(40)]
seq_ok = [ms for code, ms, _ in seq if code == 200]
seq_503 = [ms for code, ms, _ in seq if code != 200]

results = []
lock = threading.Lock()
def worker():
    code, ms, _ = call("预拼装进度会保存吗")
    with lock:
        results.append((code, ms))
threads = [threading.Thread(target=worker) for _ in range(8)]
for t in threads: t.start()
for t in threads: t.join(180)
conc_ok = [ms for code, ms in results if code == 200]
conc_fail = [ms for code, ms in results if code != 200]
time.sleep(5.0)  # 等被放弃等待的推理结束、容量归还

recover = [call("小乐每天能问几次") for _ in range(20)]
rec_ok = [ms for code, ms, _ in recover if code == 200]
cgroup = memory()

# 证据一致性：同一问题两次结果必须一致
_, _, first = call("发布笔记最多几张图")
_, _, second = call("发布笔记最多几张图")
ids_first = [h["chunk_id"] for h in first["hits"]] if first else []
ids_second = [h["chunk_id"] for h in second["hits"]] if second else []

print(json.dumps({
    "cold": {"code": cold_code, "ms": round(cold_ms, 1),
             "hits": len(cold_body["hits"]) if cold_body else 0,
             "index_version": cold_body["index_version"] if cold_body else None,
             "status": cold_body["status"] if cold_body else None},
    "sequential": {"ok": f"{len(seq_ok)}/40", "fail": len(seq_503),
                   "p50": pct(seq_ok, 0.50), "p95": pct(seq_ok, 0.95), "p99": pct(seq_ok, 0.99),
                   "max": round(max(seq_ok), 1) if seq_ok else None,
                   "fail_ms": [round(v, 1) for v in seq_503]},
    "concurrent": {"ok": f"{len(conc_ok)}/8", "fail": len(conc_fail),
                   "max_ok_ms": round(max(conc_ok), 1) if conc_ok else None,
                   "fail_ms": [round(v, 1) for v in conc_fail]},
    "recover": {"ok": f"{len(rec_ok)}/20", "p50": pct(rec_ok, 0.50), "p95": pct(rec_ok, 0.95)},
    "memory": {"warm": warm_mem, "final": cgroup},
    "consistency": {"same_ids": ids_first == ids_second, "ids": ids_first[:5]},
}, ensure_ascii=False))
"""


def run(args: list[str], timeout: int = 1800) -> subprocess.CompletedProcess[str]:
    return subprocess.run(args, capture_output=True, encoding="utf-8", errors="replace", timeout=timeout)


def main() -> int:
    round_no = int(os.getenv("SOAK_ROUND", "1"))
    run(["docker", "rm", "-f", NAME])
    started = run([
        "docker", "run", "-d", "--name", NAME,
        "-e", "KNOWLEDGE_DB=/tmp/formal.db",
        "-e", "KNOWLEDGE_MODE=formal",
        "-e", "KNOWLEDGE_NAMESPACE=docs/help",
        "-e", "KNOWLEDGE_EMBEDDER=onnx",
        "-e", "KNOWLEDGE_ENGINE=hybrid",
        "-e", "KNOWLEDGE_MODEL_DIR=/models",
        "-e", "KNOWLEDGE_EMBED_WORKERS=1",
        "-e", "KNOWLEDGE_EMBED_QUEUE=2",
        "-e", "LEMO_REPO_ROOT=/app",
        "-v", f"{MODELS / 'bge-small-zh-v1.5'}:/models:ro",
        "-v", f"{REPO / 'docs/help'}:/app/docs/help:ro",
        "-v", f"{AUTH}:/app-corpus/authorizations.json:ro",
        "--memory", "512m", "--cpus", "1",
        IMAGE,
    ])
    assert started.returncode == 0, started.stderr[-1200:]
    report: dict[str, object] = {"round": round_no, "recorded_at": time.strftime("%Y-%m-%dT%H:%M:%S")}
    try:
        deadline = time.time() + 180
        while time.time() < deadline:
            probe = run(["docker", "exec", NAME, "python", "-c",
                         "import urllib.request;print(urllib.request.urlopen('http://127.0.0.1:8091/healthz',timeout=3).status)"])
            if probe.returncode == 0 and probe.stdout.strip() == "200":
                break
            time.sleep(1)
        else:
            logs = run(["docker", "logs", "--tail", "40", NAME]).stdout[-1500:]
            raise AssertionError(f"容器未就绪：{logs}")

        imported = run([
            "docker", "exec", NAME, "python", "cli.py",
            "--db", "/tmp/formal.db", "--mode", "formal",
            "--embedder", "onnx", "--model-dir", "/models",
            "import", "--auth", "/app-corpus/authorizations.json",
        ])
        assert imported.returncode == 0, imported.stderr[-1500:]
        report["import"] = json.loads(imported.stdout)["totals"]

        stats = run(["docker", "exec", NAME, "python", "cli.py",
                     "--db", "/tmp/formal.db", "--mode", "formal",
                     "--embedder", "onnx", "--model-dir", "/models", "stats"])
        report["stats"] = json.loads(stats.stdout)

        run(["docker", "restart", NAME])
        time.sleep(12)

        measured = run(["docker", "exec", NAME, "python", "-c", INNER], timeout=1800)
        assert measured.returncode == 0, measured.stderr[-1500:]
        report["measurement"] = json.loads(measured.stdout.strip().splitlines()[-1])
        report["limits"] = {"memory": "512m", "cpus": "1"}
        report["note"] = "容器内 127.0.0.1 直连（不含 Docker Desktop NAT）；延迟只统计 HTTP 200"

        # 重启后一致性：再次重启并核对 index_version
        run(["docker", "restart", NAME])
        time.sleep(12)
        stats2 = run(["docker", "exec", NAME, "python", "cli.py",
                      "--db", "/tmp/formal.db", "--mode", "formal",
                      "--embedder", "onnx", "--model-dir", "/models", "stats"])
        report["stats_after_restart"] = json.loads(stats2.stdout)
        report["restart_consistent"] = (
            report["stats"]["index_version"] == report["stats_after_restart"]["index_version"]
            and report["stats"]["chunks"] == report["stats_after_restart"]["chunks"]
            and report["stats"]["vectors"]["vectors"] == report["stats_after_restart"]["vectors"]["vectors"]
        )
    finally:
        run(["docker", "rm", "-f", NAME])

    out = MODELS / f"container_formal.round{round_no}.json"
    out.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print("FORMAL", json.dumps(report, ensure_ascii=False)[:2000])
    return 0


if __name__ == "__main__":
    sys.exit(main())
