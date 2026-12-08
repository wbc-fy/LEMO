"""诊断语料三引擎实验（非正式）：core/regression/negative/延迟/RSS。

用法：python tools/experiment.py <output.json>
必须在 services/knowledge 下运行；只写 diagnostic 库，不动正式索引。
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

REPO = pathlib.Path(__file__).resolve().parents[3]
SVC = REPO / "services/knowledge"
DOCS = REPO / "docs/help"
KINDS = ["md"]


def build_manifest(tmp: pathlib.Path) -> pathlib.Path:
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
                "version": "2026-12-09.draft5",
                "content_sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
                "source_url": "/help",
                "source_updated_at": "2026-12-09",
                "title": path.stem,
            }
        )
    auth = tmp / "auth.json"
    auth.write_text(json.dumps({"version": 1, "records": records}, ensure_ascii=False), encoding="utf-8")
    return auth


def run(base: list[str], extra: list[str]) -> dict:
    result = subprocess.run(
        [sys.executable, str(SVC / "cli.py"), *base, *extra],
        cwd=str(SVC),
        capture_output=True,
        encoding="utf-8",
        errors="replace",
    )
    if result.returncode != 0:
        raise RuntimeError(f"CLI failed ({result.returncode}): {result.stderr[-800:]}")
    return json.loads(result.stdout)


def main() -> int:
    out_path = pathlib.Path(sys.argv[1])
    tmp = pathlib.Path(tempfile.mkdtemp())
    auth = build_manifest(tmp)
    db = tmp / "diag.db"
    base = [
        "--db", str(db), "--mode", "diagnostic", "--root", str(DOCS),
        "--embedder", "hash", "--prefix", "docs/help/",
        "--namespace", "diagnostic:experiment",
    ]
    imported = run(base, ["import", "--auth", str(auth)])
    stats = run(base, ["stats"])
    payload: dict[str, object] = {
        "corpus": {"docs": stats["docs"], "chunks": stats["chunks"], "vectors": stats["vectors"]},
        "index_version": stats["index_version"],
        "embedder": "hash512-v1 (test-only, 非语义模型)",
        "import_totals": imported["totals"],
        "engines": {},
    }

    for engine in ["keyword", "vector", "hybrid"]:
        block: dict[str, object] = {}
        for split, qfile in [("core", "questions.jsonl"), ("regression", "regression.jsonl")]:
            report = run(
                base,
                ["eval", "--questions", str(REPO / "tests/knowledge/eval" / qfile),
                 "--split", split, "--top-k", "5", "--engine", engine],
            )
            block[split] = report["summary"]
        negative = run(
            base,
            ["eval-negative", "--questions", str(REPO / "tests/knowledge/eval/negative.jsonl"),
             "--engine", engine],
        )
        block["negative"] = {
            "pass": negative["pass"],
            "total": negative["questions"],
            "by_category": negative["by_category"],
            "details": [
                {"id": row["id"], "expected": row["expected_status"], "actual": row["actual_evidence_status"],
                 "pass": row["pass"]}
                for row in negative["details"]
            ],
        }
        calibration = run(
            base,
            ["calibrate", "--questions", str(REPO / "tests/knowledge/eval/questions.jsonl"),
             "--split", "core", "--engine", engine],
        )
        block["calibration"] = {"chosen": calibration["chosen"], "rows": calibration["rows"]}

        # 延迟：同一进程内 100 次查询（热态）；冷态 = 新进程首次查询。
        latencies = run(
            base,
            ["latency", "--questions", str(REPO / "tests/knowledge/eval/questions.jsonl"),
             "--split", "core", "--engine", engine, "--repeat", "4"],
        )
        block["latency"] = latencies
        payload["engines"][engine] = block

    out_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({k: v for k, v in payload.items() if k != "engines"}, ensure_ascii=False))
    for engine, block in payload["engines"].items():
        print(engine, block["core"][f"evidence_recall@5"], block["regression"][f"evidence_recall@5"],
              block["negative"]["pass"], block["calibration"]["chosen"]["threshold"],
              block["latency"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
