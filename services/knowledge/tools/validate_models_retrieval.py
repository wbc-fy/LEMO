"""用正式 docs/models 索引做真实 BGE 检索验证（零生成模型调用）。

覆盖：
- 型号识别：中/日/英名与品番 → 命中对应 profile；
- 版本澄清：RX-78-2 的多个版本/系列 → 返回多个候选；
- 歧义：同名跨系列 → 多个候选；
- 专业制作问答：8 个教程主题 → 命中对应 guide。

用法（容器内或已装 onnxruntime 的环境）：
    python services/knowledge/tools/validate_models_retrieval.py \
        --db /data/knowledge-models.db \
        --model-dir /models/bge-small-zh-v1.5 \
        --out docs/audit/experiments/p3-formal-index-2026-12/retrieval-validation.json
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

SERVICE_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SERVICE_DIR))

from knowledge.config_guard import assert_formal_runtime  # noqa: E402
from knowledge.embedding import OnnxEmbedder  # noqa: E402
from knowledge.retrieval import retrieve_engine  # noqa: E402
from knowledge.store import Store  # noqa: E402

PROFILES = "docs/models/profiles"
GUIDES = "docs/models/guides"

RX78_VARIANTS = [
    f"{PROFILES}/bandai-rg-1-144-2101510.md",
    f"{PROFILES}/bandai-rg-1-144-2700762.md",
    f"{PROFILES}/bandai-mg-1-100-2210344.md",
    f"{PROFILES}/bandai-pg-1-60-2530615.md",
]
RX78_RG = RX78_VARIANTS[:2]
UNICORN = [
    f"{PROFILES}/bandai-rg-1-144-2370362.md",
    f"{PROFILES}/bandai-mg-1-100-2091000.md",
    f"{PROFILES}/bandai-pg-1-60-2266770.md",
]
WING = [
    f"{PROFILES}/bandai-rg-1-144-2558575.md",
    f"{PROFILES}/bandai-mg-1-100-2091971.md",
]
BARBATOS = [
    f"{PROFILES}/bandai-mg-1-100-2489670.md",
    f"{PROFILES}/bandai-hg-1-144-2314532.md",
]


def q(query_id: str, category: str, query: str, expected: list[str], *, top1: bool, minimum: int) -> dict:
    return {
        "id": query_id,
        "category": category,
        "query": query,
        "expected_source_ids": expected,
        "require_top1": top1,
        "min_distinct_expected_top5": minimum,
    }


QUERIES = [
    # 型号识别：4 种名称形态 + 4 个品番/系列组合。
    q("model-01", "model_identification", "吉翁号", [f"{PROFILES}/bandai-rg-1-144-2521850.md"], top1=True, minimum=1),
    q("model-02", "model_identification", "神高达", [f"{PROFILES}/bandai-rg-1-144-2583477.md"], top1=True, minimum=1),
    q(
        "model-03",
        "model_identification",
        "ストライク フリーダム ガンダム",
        [f"{PROFILES}/bandai-pg-1-60-2251374.md"],
        top1=True,
        minimum=1,
    ),
    q("model-04", "model_identification", "ガンダムF91", [f"{PROFILES}/bandai-mg-1-100-2381810.md"], top1=True, minimum=1),
    q(
        "model-05",
        "model_identification",
        "Strike Freedom Gundam",
        [f"{PROFILES}/bandai-pg-1-60-2251374.md"],
        top1=True,
        minimum=1,
    ),
    q("model-06", "model_identification", "Gundam F91", [f"{PROFILES}/bandai-mg-1-100-2381810.md"], top1=True, minimum=1),
    q("model-07", "model_identification", "2587102", [f"{PROFILES}/bandai-hg-1-144-2587102.md"], top1=True, minimum=1),
    q("model-08", "model_identification", "2530615", [f"{PROFILES}/bandai-pg-1-60-2530615.md"], top1=True, minimum=1),
    # 版本澄清：宽问题必须返回多个候选；带系列时不能认错系列。
    q("version-01", "version_clarification", "RX-78-2 高达有哪些版本", RX78_VARIANTS, top1=False, minimum=3),
    q("version-02", "version_clarification", "RX-78-2 高达 RG 版", RX78_RG, top1=True, minimum=1),
    q("version-03", "version_clarification", "RX-78-2 高达 MG 版", [RX78_VARIANTS[2]], top1=True, minimum=1),
    q("version-04", "version_clarification", "RX-78-2 高达 PG 版", [RX78_VARIANTS[3]], top1=True, minimum=1),
    # 歧义：同名跨系列必须返回多个候选，而不是只认定一个。
    q("ambiguity-01", "ambiguity", "独角兽高达", UNICORN, top1=False, minimum=2),
    q("ambiguity-02", "ambiguity", "飞翼高达", WING, top1=False, minimum=2),
    q("ambiguity-03", "ambiguity", "巴巴托斯高达", BARBATOS, top1=False, minimum=2),
    # 专业制作问答：8 个主题，每个对应一篇 guide。
    q("guide-01", "guide_topic", "渗线为什么流到一半停住", [f"{GUIDES}/pinwash.md"], top1=True, minimum=1),
    q("guide-02", "guide_topic", "水贴银边怎样预防和定位", [f"{GUIDES}/decal.md"], top1=True, minimum=1),
    q("guide-03", "guide_topic", "消光和光泽罩面怎么选", [f"{GUIDES}/finish.md"], top1=True, minimum=1),
    q("guide-04", "guide_topic", "合模线和装配缝怎么处理", [f"{GUIDES}/seam.md"], top1=True, minimum=1),
    q("guide-05", "guide_topic", "打磨平面怎样保住锐利棱角", [f"{GUIDES}/flats.md"], top1=True, minimum=1),
    q("guide-06", "guide_topic", "牙膏补土和 AB 补土怎样分工", [f"{GUIDES}/putty.md"], top1=True, minimum=1),
    q("guide-07", "guide_topic", "喷涂箱和通风怎样布置", [f"{GUIDES}/spray-booth.md"], top1=True, minimum=1),
    q(
        "guide-08",
        "guide_topic",
        "改造时可选造型在第几步分开组装",
        [f"{GUIDES}/options.md"],
        top1=True,
        minimum=1,
    ),
]


def evaluate(entry: dict, result, elapsed_ms: float) -> dict:
    distinct: list[str] = []
    for hit in result.hits:
        if hit.source_id not in distinct:
            distinct.append(hit.source_id)
    expected = set(entry["expected_source_ids"])
    top1_id = result.hits[0].source_id if result.hits else None
    top5_ids = [hit.source_id for hit in result.hits[:5]]
    matched = [sid for sid in distinct if sid in expected]
    top1_hit = top1_id in expected
    top5_hit = bool(matched)
    pass_query = top5_hit and len(matched) >= entry["min_distinct_expected_top5"]
    if entry["require_top1"]:
        pass_query = pass_query and top1_hit
    return {
        **entry,
        "status": result.status,
        "evidence_status": result.evidence_status,
        "index_version": result.index_version,
        "top1_source_id": top1_id,
        "top5_source_ids": top5_ids,
        "distinct_source_ids_top5": distinct,
        "matched_expected_top5": matched,
        "top1_hit": top1_hit,
        "top5_hit": top5_hit,
        "distinct_expected_top5": len(matched),
        "elapsed_ms": round(elapsed_ms, 1),
        "top1_excerpt": (result.hits[0].excerpt[:120] if result.hits else ""),
        "pass": pass_query,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--db", type=Path, required=True)
    parser.add_argument("--model-dir", type=Path, required=True)
    parser.add_argument("--out", type=Path, default=None)
    parser.add_argument("--top-k", type=int, default=5)
    parser.add_argument("--namespace", default="docs/models")
    args = parser.parse_args()

    embedder = OnnxEmbedder(args.model_dir)
    assert_formal_runtime(model_revision=embedder.revision, engine="hybrid")
    store = Store(
        args.db,
        mode="formal",
        namespace=args.namespace,
        model_revision=embedder.revision,
    )
    try:
        store.assert_vector_consistency(embedder.dim, embedder.revision)
        store.assert_retrieval_allowed()
        stats = store.stats()
        vectors = store.vector_stats(store.model_revision)
        auth = store.auth_status()
        warm_started = time.perf_counter()
        retrieve_engine(store, "高达", args.top_k, embedder=embedder, engine="hybrid")
        warmup_ms = (time.perf_counter() - warm_started) * 1000

        rows = []
        for entry in QUERIES:
            started = time.perf_counter()
            result = retrieve_engine(
                store, entry["query"], args.top_k, embedder=embedder, engine="hybrid"
            )
            elapsed = (time.perf_counter() - started) * 1000
            rows.append(evaluate(entry, result, elapsed))

        by_category = Counter(row["category"] for row in rows)
        passed_by_category = Counter(row["category"] for row in rows if row["pass"])
        payload = {
            "generated_at": datetime.now(timezone.utc).replace(microsecond=0).isoformat(),
            "environment": "Linux container (python:3.12-slim, lemo-knowledge:p2f), ONNX BGE-small-zh-v1.5",
            "namespace": args.namespace,
            "engine": "hybrid",
            "top_k": args.top_k,
            "index": {
                "db": str(args.db),
                "index_version": store.index_version(),
                "docs": stats["docs"],
                "chunks": stats["chunks"],
                "vectors": vectors["vectors"],
                "dim": vectors["dim"],
                "auth_health": auth["health"],
            },
            "model": {
                "name": "bge-small-zh-v1.5",
                "revision": embedder.revision,
                "license": embedder.license,
                "dim": embedder.dim,
            },
            "warmup_ms": round(warmup_ms, 1),
            "summary": {
                "total": len(rows),
                "passed": sum(1 for row in rows if row["pass"]),
                "failed": sum(1 for row in rows if not row["pass"]),
                "by_category": {
                    category: {
                        "total": by_category[category],
                        "passed": passed_by_category[category],
                    }
                    for category in sorted(by_category)
                },
            },
            "queries": rows,
        }
        text = json.dumps(payload, ensure_ascii=False, indent=2) + "\n"
        if args.out:
            args.out.parent.mkdir(parents=True, exist_ok=True)
            args.out.write_text(text, encoding="utf-8")
        print(text)
        return 0 if payload["summary"]["failed"] == 0 else 1
    finally:
        store.close()


if __name__ == "__main__":
    raise SystemExit(main())
