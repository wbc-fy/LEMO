"""真实模型检索实验（diagnostic 语料）：keyword / vector / hybrid × small / m3。

用法（services/knowledge 下，用 p1a venv）：
    python tools/real_experiment.py <model_dir> <out.json>
不动正式索引；只建 diagnostic 库。
"""

from __future__ import annotations

import hashlib
import json
import os
import pathlib
import statistics
import subprocess
import sys
import tempfile
import time
import traceback

# 工作树无关：全部相对本文件解析。
SVC = pathlib.Path(__file__).resolve().parents[1]
REPO = SVC.parents[1]
DOCS = REPO / "docs/help"


def build_auth(tmp: pathlib.Path) -> pathlib.Path:
    records = []
    for path in sorted(DOCS.glob("*.md")):
        records.append(
            {
                "source_id": f"docs/help/{path.name}",
                "approved": True,
                "approver": "draft-diagnostic",
                "approved_at": "2026-12-09",
                "license": "project",
                "scope": "public-user-help",
                "version": "2026-12-09.draft6",
                "content_sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
                "source_url": "/help",
                "source_updated_at": "2026-12-09",
                "title": path.stem,
            }
        )
    auth = tmp / "auth.json"
    auth.write_text(json.dumps({"version": 1, "records": records}, ensure_ascii=False), encoding="utf-8")
    return auth


def cli(args: list[str], timeout: int = 3600) -> dict:
    result = subprocess.run(
        [sys.executable, str(SVC / "cli.py"), *args],
        cwd=str(SVC),
        capture_output=True,
        encoding="utf-8",
        errors="replace",
        timeout=timeout,
    )
    if result.returncode != 0:
        raise RuntimeError(f"CLI failed rc={result.returncode}: {result.stderr[-1200:]}")
    return json.loads(result.stdout)


def main() -> int:
    model_dir = pathlib.Path(sys.argv[1])
    out_path = pathlib.Path(sys.argv[2])
    label = model_dir.name
    tmp = pathlib.Path(tempfile.mkdtemp(prefix=f"lemo-real-{label}-"))
    auth = build_auth(tmp)
    db = tmp / "diag.db"
    base = [
        "--db", str(db), "--mode", "diagnostic", "--root", str(DOCS),
        "--prefix", "docs/help/", "--namespace", f"diagnostic:{label}",
        "--embedder", "onnx", "--model-dir", str(model_dir),
    ]

    payload: dict[str, object] = {"model": label, "model_dir": str(model_dir)}
    try:
        started = time.perf_counter()
        imported = cli(base + ["import", "--auth", str(auth)])
        payload["import_seconds"] = round(time.perf_counter() - started, 2)
        payload["import_totals"] = imported["totals"]
        stats = cli(base + ["stats"])
        payload["corpus"] = {"docs": stats["docs"], "chunks": stats["chunks"], "vectors": stats["vectors"]}
        payload["index_version"] = stats["index_version"]
        payload["model_revision"] = stats["model"]
    except Exception as exc:  # noqa: BLE001
        payload["error"] = f"导入失败：{exc}"
        payload["traceback"] = traceback.format_exc()[-1500:]
        out_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        print(json.dumps(payload, ensure_ascii=False))
        return 1

    # 质量评测用宽预算（慢模型也要能量出召回），延迟另测；800ms 超时率单独统计。
    wide = str(os.getenv("EXPERIMENT_TIMEOUT_MS", "20000"))
    engines: dict[str, object] = {}
    for engine in ["keyword", "vector", "hybrid"]:
        block: dict[str, object] = {}
        try:
            for split, qfile in [("core", "questions.jsonl"), ("regression", "regression.jsonl")]:
                report = cli(
                    base + ["eval", "--questions", str(REPO / "tests/knowledge/eval" / qfile),
                            "--split", split, "--top-k", "5", "--engine", engine, "--timeout-ms", wide]
                )
                block[split] = report["summary"]
                block[f"{split}_details"] = report["details"]
            negative = cli(
                base + ["eval-negative", "--questions", str(REPO / "tests/knowledge/eval/negative.jsonl"),
                        "--engine", engine, "--timeout-ms", wide]
            )
            block["negative"] = {
                "pass": negative["pass"], "total": negative["questions"],
                "by_category": negative["by_category"], "details": negative["details"],
            }
            calibration = cli(
                base + ["calibrate", "--questions", str(REPO / "tests/knowledge/eval/questions.jsonl"),
                        "--split", "core", "--engine", engine, "--timeout-ms", wide]
            )
            block["calibration"] = {"chosen": calibration["chosen"], "rows": calibration["rows"]}
            latency = cli(
                base + ["latency", "--questions", str(REPO / "tests/knowledge/eval/questions.jsonl"),
                        "--split", "core", "--engine", engine, "--repeat", "4", "--timeout-ms", wide]
            )
            block["latency"] = latency
        except Exception as exc:  # noqa: BLE001
            block["error"] = str(exc)
            block["traceback"] = traceback.format_exc()[-1200:]
        engines[engine] = block
    payload["engines"] = engines

    import psutil

    process = psutil.Process(os.getpid())
    payload["rss_mb"] = round(process.memory_info().rss / 1e6, 1)
    payload["model_files_bytes"] = sum(p.stat().st_size for p in model_dir.iterdir() if p.is_file())
    out_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({k: v for k, v in payload.items() if k != "engines"}, ensure_ascii=False))
    for engine, block in engines.items():
        if "error" in block:
            print(engine, "ERROR", block["error"][:200])
        else:
            print(engine, block["core"]["evidence_recall@5"], block["regression"]["evidence_recall@5"],
                  block["negative"]["pass"], block["latency"]["p95_ms"], block["calibration"]["chosen"]["threshold"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
