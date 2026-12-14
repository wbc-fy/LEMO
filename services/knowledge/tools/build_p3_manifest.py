"""汇总 P3 正式索引产物，生成 manifest.json（不加载模型、不写索引）。

读取 SQLite meta/计数、授权清单、导入报告与检索验证结果；逐文件复核哈希；
若提供 P2 冻结库哈希，则断言其未被改动。

用法：
    python services/knowledge/tools/build_p3_manifest.py \
        --db E:/LEMO-eval-data/knowledge/knowledge-models.db \
        --auth services/knowledge/corpus/models-authorizations.json \
        --import-report E:/LEMO-eval-data/knowledge/import-report.json \
        --retrieval docs/audit/experiments/p3-formal-index-2026-12/retrieval-validation.json \
        --frozen-db E:/LEMO-eval-data/knowledge/knowledge.db \
        --frozen-sha256 76CD... \
        --out docs/audit/experiments/p3-formal-index-2026-12/manifest.json
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sqlite3
import sys
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

SERVICE_DIR = Path(__file__).resolve().parents[1]
REPO = SERVICE_DIR.parents[1]
sys.path.insert(0, str(SERVICE_DIR))

from knowledge import frozen  # noqa: E402


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--db", type=Path, required=True)
    parser.add_argument("--auth", type=Path, required=True)
    parser.add_argument("--import-report", type=Path, required=True)
    parser.add_argument("--retrieval", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--frozen-db", type=Path, default=None)
    parser.add_argument("--frozen-sha256", default=None)
    args = parser.parse_args()

    auth_payload = json.loads(args.auth.read_text(encoding="utf-8"))
    records = auth_payload["records"]
    if len(records) != 175:
        raise SystemExit(f"授权记录应为 175，实际 {len(records)}")
    mismatched = []
    for row in records:
        path = REPO / str(row["source_id"])
        if not path.is_file() or sha256_file(path) != row["content_sha256"]:
            mismatched.append(row["source_id"])
    if mismatched:
        raise SystemExit(f"授权哈希不匹配：{mismatched[:5]}")

    conn = sqlite3.connect(args.db)
    conn.row_factory = sqlite3.Row
    try:
        meta = {str(row["key"]): str(row["value"]) for row in conn.execute("SELECT key, value FROM meta")}
        docs = int(conn.execute("SELECT COUNT(*) FROM docs").fetchone()[0])
        chunks = int(conn.execute("SELECT COUNT(*) FROM chunks").fetchone()[0])
        vectors = int(conn.execute("SELECT COUNT(*) FROM chunk_vectors").fetchone()[0])
        vector_models = [
            str(row["model_revision"])
            for row in conn.execute("SELECT DISTINCT model_revision FROM chunk_vectors")
        ]
    finally:
        conn.close()

    import_report = json.loads(args.import_report.read_text(encoding="utf-8"))
    retrieval = json.loads(args.retrieval.read_text(encoding="utf-8"))
    profiles_manifest = json.loads(
        (REPO / "docs/models/profiles/.manifest.json").read_text(encoding="utf-8")
    )

    license_counts = Counter(str(row["license"]) for row in records)
    kind_counts = Counter(
        "profile" if str(row["source_id"]).startswith("docs/models/profiles/") else "guide"
        for row in records
    )
    expected_counts = {"docs": 175, "chunks": 245, "vectors": 245}
    actual_counts = {"docs": docs, "chunks": chunks, "vectors": vectors}
    if actual_counts != expected_counts:
        raise SystemExit(f"索引计数与预期不一致：{actual_counts} != {expected_counts}")
    if vectors != chunks:
        raise SystemExit(f"向量数与切片数不一致：{vectors} != {chunks}")
    if vector_models != [str(frozen.DEFAULT_MODEL["revision"])]:
        raise SystemExit(f"向量模型 revision 异常：{vector_models}")
    if import_report["totals"]["failed"] or import_report["errors"]:
        raise SystemExit(f"导入报告不是全成功：{import_report['totals']} {import_report['errors']}")

    frozen_info = None
    if args.frozen_db is not None:
        if not args.frozen_db.is_file():
            raise SystemExit(f"冻结库不存在：{args.frozen_db}")
        actual_frozen = sha256_file(args.frozen_db)
        if args.frozen_sha256 and actual_frozen.lower() != args.frozen_sha256.lower():
            raise SystemExit(
                f"P2 冻结索引被改动：{actual_frozen} != {args.frozen_sha256}"
            )
        frozen_info = {
            "path": str(args.frozen_db),
            "sizeBytes": args.frozen_db.stat().st_size,
            "sha256": actual_frozen,
            "untouched": True,
            "checkedAgainst": args.frozen_sha256,
        }

    manifest = {
        "builtAt": datetime.now(timezone.utc).replace(microsecond=0).isoformat(),
        "environment": (
            "Linux container (python:3.12-slim, lemo-knowledge:p2f), ONNX "
            "bge-small-zh-v1.5, Windows host bind mount"
        ),
        "image": "lemo-knowledge:p2f",
        "namespace": "docs/models",
        "index": {
            "db": str(args.db),
            "sizeBytes": args.db.stat().st_size,
            "sha256": sha256_file(args.db),
            "index_version": meta.get("index_version"),
            "counts": actual_counts,
            "meta": {
                "format": meta.get("format"),
                "model": meta.get("model"),
                "preprocess": meta.get("preprocess"),
                "preprocess_json": meta.get("preprocess_json"),
                "mode": meta.get("mode"),
                "namespace": meta.get("namespace"),
                "auth_health": meta.get("auth_health"),
                "auth_manifest_sha256": meta.get("auth_manifest_sha256"),
                "auth_checked_at": meta.get("auth_checked_at"),
                "auth_reason": meta.get("auth_reason"),
                "fts_digest": meta.get("fts_digest"),
            },
        },
        "model": {
            "name": frozen.DEFAULT_MODEL["name"],
            "revision": frozen.DEFAULT_MODEL["revision"],
            "sourceCommit": frozen.DEFAULT_MODEL["commit"],
            "dim": frozen.DEFAULT_MODEL["dim"],
            "license": frozen.DEFAULT_MODEL["license"],
            "files": frozen.DEFAULT_MODEL["files_sha256"],
        },
        "corpus": {
            "total": len(records),
            "kinds": dict(sorted(kind_counts.items())),
            "series_counts": profiles_manifest["series_counts"],
            "license_counts": dict(sorted(license_counts.items())),
            "source_batches": profiles_manifest["source_batches"],
            "authorization_manifest": {
                "path": str(args.auth),
                "sha256": sha256_file(args.auth),
                "records": len(records),
                "approver": auth_payload["approval"]["approver"],
                "approved_at": auth_payload["approval"]["approved_at"],
                "scope": "public-model-knowledge",
                "not_diagnostic_fixture": auth_payload["approval"]["not_diagnostic_fixture"],
            },
            "verification": {
                "checked": len(records),
                "mismatch": len(mismatched),
                "method": "逐文件 SHA-256 与授权记录比较（工作树原始字节）",
            },
            "profile_manifest": {
                "path": "docs/models/profiles/.manifest.json",
                "sha256": sha256_file(REPO / "docs/models/profiles/.manifest.json"),
                "product_count": profiles_manifest["product_count"],
            },
        },
        "import": {
            "report": str(args.import_report),
            "report_sha256": sha256_file(args.import_report),
            "totals": import_report["totals"],
            "warnings": import_report["warnings"],
            "errors": import_report["errors"],
        },
        "retrievalValidation": {
            "path": str(args.retrieval),
            "sha256": sha256_file(args.retrieval),
            "index_version": retrieval["index"]["index_version"],
            "summary": retrieval["summary"],
            "warmup_ms": retrieval["warmup_ms"],
        },
        "frozenP2Index": frozen_info,
        "builder": (
            "docker run --rm --user root -e KNOWLEDGE_NAMESPACE=docs/models "
            "-e KNOWLEDGE_CORPUS_ROOT=/app/docs/models lemo-knowledge:p2f "
            "python cli.py --db /data/knowledge-models.db --mode formal --namespace docs/models "
            "--embedder onnx --model-dir /models/bge-small-zh-v1.5 import "
            "--auth /app/corpus/models-authorizations.json"
        ),
        "notes": [
            "docs/help 的根目录、前缀、命名空间、授权清单与冻结阈值均未改动；新库与 P2 库分离。",
            "245 切片 = 105 篇 profile（各 1 切片）+ 70 篇 guide（各 2 切片）。",
            "根目录下 README/products-audit/verification-batch*.md 未授权，只产生 4 条 warning，不导入。",
        ],
    }
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"out": str(args.out), "index_version": meta.get("index_version"), "counts": actual_counts}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
