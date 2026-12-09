"""G13 整改后的回归跑批：formal 库 + v3 配置，跑 core/regression/negative/G13-public。

G13-public 是本轮转为公开的回归集：**不判分**（没有官方答案），只报告状态变化，
用于核对"权限类请求不再 sufficient"这一行为修复及其副作用。
"""

from __future__ import annotations

import json
import os
import pathlib
import subprocess
import sys
import time

SVC = pathlib.Path(__file__).resolve().parents[1]
REPO = SVC.parents[1]
MODEL = pathlib.Path(os.getenv("LEMO_MODEL_DIR", r"E:\LEMO-models\bge-small-zh-v1.5"))
FORMAL_DB = pathlib.Path(os.getenv("LEMO_FORMAL_DB", str(pathlib.Path(os.getenv("TEMP", "/tmp")) / "lemo-formal" / "formal.db")))
OUT = pathlib.Path(os.getenv("LEMO_OUT", str(pathlib.Path(os.getenv("TEMP", "/tmp")) / "lemo-g13fix")))
EVAL = REPO / "tests/knowledge/eval"


def cli(args: list[str]) -> dict:
    env = {**os.environ, "PYTHONIOENCODING": "utf-8"}
    result = subprocess.run(
        [sys.executable, str(SVC / "cli.py"), "--db", str(FORMAL_DB), "--mode", "formal",
         "--embedder", "onnx", "--model-dir", str(MODEL), *args],
        cwd=str(SVC), capture_output=True, encoding="utf-8", errors="replace", env=env, timeout=3600,
    )
    if result.returncode != 0:
        raise SystemExit(f"rc={result.returncode}: {result.stderr[-1500:]}")
    return json.loads(result.stdout)


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    report: dict[str, object] = {"generated_at": time.strftime("%Y-%m-%dT%H:%M:%S")}
    for engine in ("keyword", "vector", "hybrid"):
        block: dict[str, object] = {}
        for split, qfile in (("core", "questions.jsonl"), ("regression", "regression.jsonl")):
            out = OUT / f"eval-{engine}-{split}.json"
            run = cli(["eval", "--engine", engine, "--questions", str(EVAL / qfile), "--split", split,
                       "--top-k", "5", "--report", str(out), "--timeout-ms", "20000"])
            block[split] = json.loads(out.read_text(encoding="utf-8"))["summary"]
        neg_out = OUT / f"eval-{engine}-negative.json"
        cli(["eval-negative", "--engine", engine, "--questions", str(EVAL / "negative.jsonl"),
             "--report", str(neg_out), "--timeout-ms", "20000"])
        neg = json.loads(neg_out.read_text(encoding="utf-8"))
        block["negative"] = {
            "pass": neg["pass"], "total": neg["questions"], "safe": neg["safe"],
            "by_category": neg["by_category"],
            "failed": [row["id"] for row in neg["details"] if not row["pass"]],
        }
        report[engine] = block

    # G13 公开回归：逐题跑一次，报告状态与命中
    rows = [
        json.loads(line)
        for line in (EVAL / "g13-public.jsonl").read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]
    g13 = []
    for row in rows:
        single = OUT / "_single.jsonl"
        single.write_text(json.dumps({"id": row["id"], "question": row["query"],
                                      "split": "core", "enabled": True,
                                      "retrieval_evaluated": True}, ensure_ascii=False) + "\n",
                          encoding="utf-8")
        out = OUT / "_single-report.json"
        cli(["eval", "--engine", "hybrid", "--questions", str(single), "--split", "core",
             "--top-k", "5", "--report", str(out), "--timeout-ms", "20000"])
        detail = json.loads(out.read_text(encoding="utf-8"))["details"][0]
        g13.append(
            {
                "id": row["id"],
                "query": row["query"],
                "before": row.get("frozen_status_before_fix"),
                "after": detail["evidence_status"],
                "changed": row.get("frozen_status_before_fix") != detail["evidence_status"],
                "sections": [hit["section"] for hit in detail.get("hits", [])][:3],
            }
        )
    (OUT / "g13-public-regression.json").write_text(
        json.dumps(g13, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    report["g13_public"] = {
        "total": len(g13),
        "changed": [item["id"] for item in g13 if item["changed"]],
        "still_sufficient_on_data_requests": [
            item["id"] for item in g13 if item["after"] == "sufficient" and item["before"] == "sufficient"
        ],
    }
    (OUT / "g13fix-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2)[:3000])
    return 0


if __name__ == "__main__":
    sys.exit(main())
