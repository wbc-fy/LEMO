"""按模型校准向量阈值，再用校准值重跑三引擎（core-only 校准）。"""

from __future__ import annotations

import json
import os
import pathlib
import subprocess
import sys

# 工作树无关：全部相对本文件解析，任意 worktree 都能跑。
SVC = pathlib.Path(__file__).resolve().parents[1]
REPO = SVC.parents[1]
DOCS = REPO / "docs/help"


def cli(args, env=None, timeout=3600):
    merged = {**os.environ, "PYTHONIOENCODING": "utf-8", **(env or {})}
    result = subprocess.run(
        [sys.executable, str(SVC / "cli.py"), *args],
        cwd=str(SVC), capture_output=True, encoding="utf-8", errors="replace",
        timeout=timeout, env=merged,
    )
    if result.returncode != 0:
        raise RuntimeError(f"rc={result.returncode}: {result.stderr[-800:]}")
    return json.loads(result.stdout)


def main() -> int:
    model_dir = pathlib.Path(sys.argv[1])
    db = pathlib.Path(sys.argv[2])
    out = pathlib.Path(sys.argv[3])
    label = model_dir.name
    base = [
        "--db", str(db), "--mode", "diagnostic", "--root", str(DOCS),
        "--prefix", "docs/help/", "--namespace", f"diagnostic:{label}",
        "--embedder", "onnx", "--model-dir", str(model_dir),
    ]
    calibration = cli(
        base + ["calibrate", "--questions", str(REPO / "tests/knowledge/eval/questions.jsonl"),
                "--split", "core", "--engine", "vector", "--timeout-ms", "20000"]
    )
    threshold = str(calibration["chosen"]["threshold"])
    env = {"KNOWLEDGE_VECTOR_SUFFICIENT": threshold}
    payload = {"model": label, "calibration": calibration["chosen"], "threshold": float(threshold),
               "engines": {}}

    for engine in ["keyword", "vector", "hybrid"]:
        block = {}
        for split, qfile in [("core", "questions.jsonl"), ("regression", "regression.jsonl")]:
            report = cli(base + ["eval", "--questions", str(REPO / "tests/knowledge/eval" / qfile),
                                 "--split", split, "--top-k", "5", "--engine", engine,
                                 "--timeout-ms", "20000"], env=env)
            block[split] = report["summary"]
            block[f"{split}_details"] = report["details"]
        negative = cli(base + ["eval-negative", "--questions", str(REPO / "tests/knowledge/eval/negative.jsonl"),
                               "--engine", engine, "--timeout-ms", "20000"], env=env)
        block["negative"] = {
            "pass": negative["pass"], "total": negative["questions"],
            "by_category": negative["by_category"], "details": negative["details"],
        }
        latency_wide = cli(base + ["latency", "--questions", str(REPO / "tests/knowledge/eval/questions.jsonl"),
                                   "--split", "core", "--engine", engine, "--repeat", "4",
                                   "--timeout-ms", "20000"], env=env)
        block["latency_wide"] = latency_wide
        if engine != "keyword":
            block["latency_800ms"] = cli(
                base + ["latency", "--questions", str(REPO / "tests/knowledge/eval/questions.jsonl"),
                        "--split", "core", "--engine", engine, "--repeat", "2",
                        "--timeout-ms", "800"], env=env
            )
        payload["engines"][engine] = block

    out.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"model": label, "threshold": threshold, "calibration": calibration["chosen"]},
                     ensure_ascii=False))
    for engine, block in payload["engines"].items():
        print(engine, block["core"]["evidence_recall@5"], block["regression"]["evidence_recall@5"],
              block["negative"]["pass"], block["latency_wide"]["p95_ms"],
              block.get("latency_800ms", {}).get("p95_ms"), block.get("latency_800ms", {}).get("max_ms"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
