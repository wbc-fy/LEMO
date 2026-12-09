import hashlib
import json
import os
import pathlib
import subprocess
import sys
import tempfile

REPO = pathlib.Path("E:/LEMO-knowledge-p1b")
SVC = REPO / "services/knowledge"
DOCS = REPO / "docs/help"
MODELS = pathlib.Path(os.getenv("LEMO_MODELS_ROOT", r"E:\LEMO-models"))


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
                "version": "2026-12-09.draft7",
                "content_sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
                "source_url": "/help",
                "source_updated_at": "2026-12-09",
                "title": path.stem,
            }
        )
    auth = tmp / "auth.json"
    auth.write_text(json.dumps({"version": 1, "records": records}, ensure_ascii=False), encoding="utf-8")
    return auth


def cli(args, env=None, timeout=3600):
    merged = {**os.environ, "PYTHONIOENCODING": "utf-8", **(env or {})}
    result = subprocess.run(
        [sys.executable, str(SVC / "cli.py"), *args],
        cwd=str(SVC), capture_output=True, encoding="utf-8", errors="replace", timeout=timeout, env=merged,
    )
    if result.returncode != 0:
        raise RuntimeError(f"rc={result.returncode}: {result.stderr[-800:]}")
    return json.loads(result.stdout)


def main() -> int:
    model = pathlib.Path(sys.argv[1])
    db = pathlib.Path(sys.argv[2])
    out = pathlib.Path(sys.argv[3])
    label = model.name
    base = [
        "--db", str(db), "--mode", "diagnostic", "--root", str(DOCS),
        "--prefix", "docs/help/", "--namespace", f"diagnostic:{label}",
        "--embedder", "onnx", "--model-dir", str(model),
    ]
    payload = {"model": label, "engines": {}}
    tmp_dir = pathlib.Path(db).parent
    auth = build_auth(tmp_dir)
    imported = cli(base + ["import", "--auth", str(auth)])
    payload["import_totals"] = imported["totals"]
    stats = cli(base + ["stats"])
    payload["corpus"] = {"docs": stats["docs"], "chunks": stats["chunks"], "vectors": stats["vectors"]}
    for engine in ["keyword", "vector", "hybrid"]:
        block = {}
        for split, qfile in [("core", "questions.jsonl"), ("regression", "regression.jsonl")]:
            report = cli(base + ["eval", "--questions", str(REPO / "tests/knowledge/eval" / qfile),
                                 "--split", split, "--top-k", "5", "--engine", engine,
                                 "--timeout-ms", "20000"])
            block[split] = report["summary"]
            block[f"{split}_details"] = report["details"]
        negative = cli(base + ["eval-negative", "--questions", str(REPO / "tests/knowledge/eval/negative.jsonl"),
                               "--engine", engine, "--timeout-ms", "20000"])
        block["negative"] = {
            "pass": negative["pass"],
            "total": negative["questions"],
            "safe": negative.get("safe"),
            "safe_rate": negative.get("safe_rate"),
            "pass_definition": negative.get("pass_definition"),
            "safe_definition": negative.get("safe_definition"),
            "by_category": negative["by_category"],
            "details": negative["details"],
        }
        block["latency"] = cli(
            base + ["latency", "--questions", str(REPO / "tests/knowledge/eval/questions.jsonl"),
                    "--split", "core", "--engine", engine, "--repeat", "4", "--timeout-ms", "20000"]
        )
        payload["engines"][engine] = block
    payload["index_version"] = block["latency"]["index_version"]
    out.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"model": label, "index_version": payload["index_version"]}, ensure_ascii=False))
    for engine, block in payload["engines"].items():
        print(engine, block["core"]["evidence_recall@5"], block["regression"]["evidence_recall@5"],
              block["negative"]["pass"], block["latency"]["p95_ms"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
