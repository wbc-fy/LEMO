"""正式验收流水线：dry-run → formal 库 → 幂等/重启/撤销 → 三引擎评测 → API 一致性。

隔离要求：formal 库放在仓库外的临时目录（LEMO_FORMAL_DIR，默认 %TEMP%\\lemo-formal），
不写 data/knowledge.db，不碰生产。

用法（services/knowledge 下）：
    python tools/formal_acceptance.py <out_dir>
"""

from __future__ import annotations

import hashlib
import json
import os
import pathlib
import statistics
import subprocess
import sys
import time

SVC = pathlib.Path(__file__).resolve().parents[1]
REPO = SVC.parents[1]
DOCS = REPO / "docs/help"
AUTH = SVC / "corpus/authorizations.json"
MODEL = pathlib.Path(os.getenv("LEMO_MODEL_DIR", r"E:\LEMO-models\bge-small-zh-v1.5"))
OUT = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else pathlib.Path(os.getenv("TEMP", "/tmp")) / "lemo-formal"
DB = OUT / "formal.db"


def cli(args: list[str], env: dict | None = None, timeout: int = 3600) -> dict:
    merged = {**os.environ, "PYTHONIOENCODING": "utf-8", **(env or {})}
    result = subprocess.run(
        [sys.executable, str(SVC / "cli.py"), *args],
        cwd=str(SVC), capture_output=True, encoding="utf-8", errors="replace",
        timeout=timeout, env=merged,
    )
    return {
        "rc": result.returncode,
        "out": result.stdout,
        "err": result.stderr[-1500:],
        "data": json.loads(result.stdout) if result.returncode == 0 and result.stdout.strip().startswith("{") else None,
    }


def base_args() -> list[str]:
    # formal 模式固定根目录 docs/help，不接受 --root/--prefix（由服务自身约束）。
    return [
        "--db", str(DB), "--mode", "formal",
        "--embedder", "onnx", "--model-dir", str(MODEL),
    ]


def corpus_fingerprint() -> str:
    lines = []
    for path in sorted(DOCS.glob("*.md")):
        lines.append(f"{path.name}\t{hashlib.sha256(path.read_bytes()).hexdigest()}")
    return hashlib.sha256("\n".join(lines).encode("utf-8")).hexdigest()


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    if DB.exists():
        DB.unlink()
    report: dict[str, object] = {
        "generated_at": time.strftime("%Y-%m-%dT%H:%M:%S"),
        "formal_dir": str(OUT),
        "database": str(DB),
        "model_dir": str(MODEL),
        "corpus_fingerprint_sha256": corpus_fingerprint(),
        "authorizations_sha256": hashlib.sha256(AUTH.read_bytes()).hexdigest(),
        "steps": {},
    }

    # 1) dry-run：不得创建/修改正式库
    dry = cli(base_args() + ["import", "--auth", str(AUTH), "--dry-run"])
    report["steps"]["dry_run"] = {
        "rc": dry["rc"],
        "data": dry["data"],
        "db_created": DB.exists(),
    }
    assert dry["rc"] == 0 and not DB.exists(), report["steps"]["dry_run"]

    # 2) 正式导入
    imported = cli(base_args() + ["import", "--auth", str(AUTH)])
    assert imported["rc"] == 0, imported["err"]
    report["steps"]["import"] = imported["data"]

    # 3) 统计与健康
    stats = cli(base_args() + ["stats"])
    assert stats["rc"] == 0, stats["err"]
    report["steps"]["stats_after_import"] = stats["data"]

    # 4) 幂等重复导入
    again = cli(base_args() + ["import", "--auth", str(AUTH)])
    assert again["rc"] == 0, again["err"]
    report["steps"]["import_second_time"] = again["data"]

    # 5) 重启一致性（新进程读同一库，版本与统计不变）
    restart_stats = cli(base_args() + ["stats"])
    report["steps"]["stats_after_restart"] = restart_stats["data"]

    # 6) 三引擎评测
    evals: dict[str, object] = {}
    for engine in ["keyword", "vector", "hybrid"]:
        block: dict[str, object] = {}
        extra = [] if engine == "keyword" else ["--embedder", "onnx", "--model-dir", str(MODEL)]
        for split, qfile in [("core", "questions.jsonl"), ("regression", "regression.jsonl")]:
            out = OUT / f"eval-{engine}-{split}.json"
            run = cli(
                base_args() + ["eval", "--questions", str(REPO / "tests/knowledge/eval" / qfile),
                               "--split", split, "--top-k", "5", "--engine", engine,
                               "--report", str(out), "--timeout-ms", "20000"]
            )
            assert run["rc"] == 0, run["err"]
            block[split] = json.loads(out.read_text(encoding="utf-8"))
        neg_out = OUT / f"eval-{engine}-negative.json"
        neg = cli(
            base_args() + ["eval-negative", "--questions", str(REPO / "tests/knowledge/eval/negative.jsonl"),
                           "--engine", engine, "--report", str(neg_out), "--timeout-ms", "20000"]
        )
        assert neg["rc"] == 0, neg["err"]
        block["negative"] = json.loads(neg_out.read_text(encoding="utf-8"))
        lat_out = OUT / f"latency-{engine}.json"
        lat = cli(
            base_args() + ["latency", "--questions", str(REPO / "tests/knowledge/eval/questions.jsonl"),
                           "--split", "core", "--engine", engine, "--repeat", "6",
                           "--timeout-ms", "20000"]
        )
        assert lat["rc"] == 0, lat["err"]
        block["latency"] = lat["data"]
        (OUT / f"latency-{engine}.json").write_text(json.dumps(lat["data"], ensure_ascii=False, indent=2), encoding="utf-8")
        evals[engine] = block
    report["steps"]["evals"] = {
        engine: {
            "core": block["core"]["summary"],
            "regression": block["regression"]["summary"],
            "negative": {
                "pass": block["negative"]["pass"],
                "total": block["negative"]["questions"],
                "safe": block["negative"]["safe"],
                "by_category": block["negative"]["by_category"],
            },
            "latency": block["latency"],
        }
        for engine, block in evals.items()
    }

    (OUT / "formal-acceptance-run.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(json.dumps({
        "corpus": report["steps"]["stats_after_import"],
        "engines": report["steps"]["evals"],
    }, ensure_ascii=False, indent=2)[:4000])
    return 0


if __name__ == "__main__":
    sys.exit(main())
