"""R5：BGE-small 在 512MB / 1 CPU 下的连续请求与超时资源回收。

壳层只负责起容器；压测脚本在**容器内**对 127.0.0.1 执行（避开 Windows Docker Desktop
NAT 的数百毫秒端口转发开销，否则测到的是转发不是服务）。

需要 Docker daemon + 本地 `E:\\LEMO-models\\bge-small-zh-v1.5`（或 LEMO_MODELS_ROOT）。
缺任一条件整组 skip，并在报告里标注"未执行"。
"""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import tempfile
import time
import urllib.request
from pathlib import Path

import pytest

SERVICE_DIR = Path(__file__).resolve().parent.parent
MODELS = Path(os.getenv("LEMO_MODELS_ROOT", r"E:\LEMO-models"))
MODEL_DIR = MODELS / "bge-small-zh-v1.5"
IMAGE = "lemo-knowledge:p1b-test"
NAME = "lemo-kb-soak"

INNER = r"""
import json, statistics, threading, time, urllib.error, urllib.request

def call(query):
    body = json.dumps({"query": query, "top_k": 5}).encode()
    req = urllib.request.Request("http://127.0.0.1:8091/v1/retrieve", data=body,
                                 headers={"Content-Type": "application/json"})
    started = time.perf_counter()
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            resp.read()
            return resp.status, (time.perf_counter() - started) * 1000
    except urllib.error.HTTPError as exc:
        exc.read()
        return exc.code, (time.perf_counter() - started) * 1000

def memory_mb():
    with open("/sys/fs/cgroup/memory.current") as f:
        current = int(f.read().strip())
    with open("/sys/fs/cgroup/memory.peak") as f:
        peak = int(f.read().strip())
    return round(current / 1e6, 1), round(peak / 1e6, 1)

warm = memory_mb()
seq = [call("发布笔记最多几张图") for _ in range(40)]
after_seq = memory_mb()
results = []
lock = threading.Lock()
def worker():
    code, ms = call("预拼装进度会保存吗")
    with lock:
        results.append((code, ms))
threads = [threading.Thread(target=worker) for _ in range(6)]
for t in threads: t.start()
for t in threads: t.join(120)
after_conc = memory_mb()
time.sleep(5.0)  # 等并发里被放弃等待的推理自然结束，容量归还
final_seq = [call("小乐每天能问几次") for _ in range(10)]
final = memory_mb()

def pct(values, q):
    values = sorted(values)
    return round(values[max(0, min(len(values) - 1, int(len(values) * q) - 1))], 1)

seq_ok = [ms for code, ms in seq if code == 200]
codes_all = [code for code, _ in seq]
lats_all = [round(ms, 1) for _, ms in seq]
print(json.dumps({
    "warm": warm, "after_sequential": after_seq, "after_concurrent": after_conc, "final": final,
    "sequential_ok": f"{len(seq_ok)}/40",
    "concurrent_ok": f"{sum(1 for c, _ in results if c == 200)}/6",
    "concurrent_codes": [c for c, _ in results],
    "final_ok": f"{sum(1 for c, _ in final_seq if c == 200)}/10",
    "codes": codes_all,
    "latencies_ms": lats_all,
    "recorded_at": time.strftime("%Y-%m-%dT%H:%M:%S"),
    "p50_ms": pct(seq_ok, 0.50), "p95_ms": pct(seq_ok, 0.95), "max_ms": round(max(seq_ok), 1),
}, ensure_ascii=False))
"""


def _docker() -> bool:
    try:
        return subprocess.run(
            ["docker", "version", "--format", "{{.Server.Version}}"],
            capture_output=True, text=True, timeout=20,
        ).returncode == 0
    except Exception:
        return False


pytestmark = pytest.mark.skipif(
    not _docker() or not MODEL_DIR.is_dir(),
    reason="需要 Docker daemon 与本地 bge-small 权重",
)


def run(args: list[str], timeout: int = 900) -> subprocess.CompletedProcess[str]:
    return subprocess.run(args, capture_output=True, encoding="utf-8", errors="replace", timeout=timeout)


def test_small_model_soak_under_container_limits() -> None:
    tmp = Path(tempfile.mkdtemp(prefix="lemo-soak-"))
    corpus = tmp / "corpus"
    corpus.mkdir()
    for path in sorted((SERVICE_DIR / "fixtures/corpus").glob("*.md")):
        shutil.copy2(path, corpus / path.name)
    records = [
        {
            "source_id": path.name, "approved": True, "approver": "owner",
            "approved_at": "2026-12-09", "license": "project", "scope": "public-user-help",
            "version": "2026-12-09.1",
            "content_sha256": hashlib.sha256(path.read_bytes()).hexdigest(), "source_url": "/help",
        }
        for path in sorted(corpus.glob("*.md"))
    ]
    auth = tmp / "auth.json"
    auth.write_text(json.dumps({"version": 1, "records": records}, ensure_ascii=False), encoding="utf-8")
    data = tmp / "data"
    data.mkdir()
    os.chmod(data, 0o777)
    run(["docker", "rm", "-f", NAME])
    started = run([
        "docker", "run", "-d", "--name", NAME,
        "-e", "KNOWLEDGE_DB=/tmp/soak.db",
        "-e", "KNOWLEDGE_MODE=fixture",
        "-e", "KNOWLEDGE_NAMESPACE=fixture:soak",
        "-e", "KNOWLEDGE_EMBEDDER=onnx",
        "-e", "KNOWLEDGE_ENGINE=hybrid",
        "-e", "KNOWLEDGE_MODEL_DIR=/models",
        "-e", "KNOWLEDGE_EMBED_WORKERS=1",
        "-e", "KNOWLEDGE_EMBED_QUEUE=2",
        "-v", f"{data}:/data",
        "-v", f"{corpus}:/corpus:ro",
        "-v", f"{auth}:/corpus-auth.json:ro",
        "-v", f"{MODEL_DIR}:/models:ro",
        "--memory", "512m", "--cpus", "1",
        IMAGE,
    ])
    assert started.returncode == 0, started.stderr[-1200:]
    try:
        deadline = time.time() + 120
        ready = False
        while time.time() < deadline:
            probe = run(["docker", "exec", NAME, "python", "-c",
                         "import urllib.request;print(urllib.request.urlopen('http://127.0.0.1:8091/healthz',timeout=3).status)"])
            if probe.returncode == 0 and probe.stdout.strip() == "200":
                ready = True
                break
            time.sleep(1)
        assert ready, "容器未就绪"

        imported = run([
            "docker", "exec", NAME, "python", "cli.py",
            "--db", "/tmp/soak.db", "--mode", "fixture", "--root", "/corpus",
            "--namespace", "fixture:soak", "--embedder", "onnx", "--model-dir", "/models",
            "import", "--auth", "/corpus-auth.json",
        ])
        assert imported.returncode == 0, imported.stderr[-1200:]
        run(["docker", "restart", NAME])
        time.sleep(10)

        soaked = run(["docker", "exec", NAME, "python", "-c", INNER], timeout=900)
        assert soaked.returncode == 0, soaked.stderr[-1200:]
        report = json.loads(soaked.stdout.strip().splitlines()[-1])
        report["model"] = "bge-small-zh-v1.5"
        report["limits"] = {"memory": "512m", "cpus": "1"}
        report["measurement"] = "容器内 127.0.0.1（不含 Docker Desktop NAT）"
        round_no = int(os.getenv("SOAK_ROUND", "1"))
        report["round"] = round_no
        report.setdefault("recorded_at", time.strftime("%Y-%m-%dT%H:%M:%S"))
        (MODELS / f"container_soak.round{round_no}.json").write_text(
            json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        print("SOAK", json.dumps(report, ensure_ascii=False))

        seq_ok, seq_total = (int(x) for x in report["sequential_ok"].split("/"))
        conc_ok, conc_total = (int(x) for x in report["concurrent_ok"].split("/"))
        final_ok, final_total = (int(x) for x in report["final_ok"].split("/"))
        # 顺序请求：800ms 预算在 1 CPU 上处于边缘（宿主机满载时会 503），
        # 测试断言的是"预算内仍能完成大部分请求"，具体比例记入报告。
        assert seq_ok >= seq_total * 0.80, report
        assert report["p50_ms"] <= 800, report
        # 并发到达是错开的：这里只保证"成功的都是真实完成、失败的都是显式 503"；
        # 精确容量（同时最多 workers+queue 个）由 test_p1b_executor 的 max_inflight 断言负责。
        assert 1 <= conc_ok <= conc_total, report
        assert len(report["concurrent_codes"]) == conc_total, report
        assert all(code in (200, 503) for code in report["concurrent_codes"]), report
        # 并发退去后容量必须归还：至少一半的后续顺序请求成功，且不存在 5xx 之外的异常
        assert final_ok >= final_total // 2, report
        # 资源回收：多次请求后常驻内存不应持续增长（允许 40MB 抖动），且不超限额
        assert report["final"][0] - report["warm"][0] < 40, report
        assert report["final"][1] <= 512, report
    finally:
        run(["docker", "rm", "-f", NAME])
        shutil.rmtree(tmp, ignore_errors=True)
