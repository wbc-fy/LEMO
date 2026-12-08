"""把实验产物整理成可提交的复现材料（不含权重/密钥/私人信息）。

用法（任意工作树）：python tools/collect_artifacts.py [artifacts_dir] [out_dir]
"""

from __future__ import annotations

import hashlib
import json
import os
import pathlib
import platform
import subprocess
import sys

SVC = pathlib.Path(__file__).resolve().parents[1]
REPO = SVC.parents[1]
MODELS = pathlib.Path(os.getenv("LEMO_MODELS_ROOT", r"E:\LEMO-models"))


def sha256(path: pathlib.Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def load(name: str | pathlib.Path, default):
    path = pathlib.Path(name)
    if not path.is_absolute():
        path = MODELS / name
    return json.loads(path.read_text(encoding="utf-8")) if path.is_file() else default


def version_of(module: str) -> str | None:
    try:
        return __import__(module).__version__
    except Exception:  # noqa: BLE001
        return None


def environment() -> dict:
    import psutil

    cpu = platform.processor() or "unknown"
    try:
        with open("/proc/cpuinfo", encoding="utf-8") as handle:
            for line in handle:
                if line.lower().startswith("model name"):
                    cpu = line.split(":", 1)[1].strip()
                    break
    except OSError:
        pass
    mem = psutil.virtual_memory()
    return {
        "os": platform.platform(),
        "python": platform.python_version(),
        "cpu": cpu,
        "cpu_count": os.cpu_count(),
        "memory_total_gb": round(mem.total / 1e9, 1),
        "dependencies": {
            "onnxruntime": version_of("onnxruntime"),
            "tokenizers": version_of("tokenizers"),
            "numpy": version_of("numpy"),
            "psutil": version_of("psutil"),
        },
        "docker": subprocess.run(
            ["docker", "version", "--format", "client={{.Client.Version}} server={{.Server.Version}}"],
            capture_output=True, encoding="utf-8", errors="replace",
        ).stdout.strip(),
        "note": "本地开发机；非生产环境。容器资源另见 container.json / container-soak-rounds.json。",
    }


def per_question(payload: dict) -> dict:
    out = {}
    for engine, block in payload.get("engines", {}).items():
        entry = {}
        for split in ("core", "regression"):
            details = block.get(f"{split}_details") or []
            entry[split] = [
                {
                    "id": row["id"],
                    "candidate_hit": row["candidate_hit"],
                    "evidence_hit": row["evidence_hit"],
                    "full_evidence": row["full_evidence"],
                    "matched_evidence": row.get("matched_evidence", []),
                    "evidence_status": row.get("evidence_status"),
                    "top_section": row.get("top_section"),
                    "top_score": row.get("top_score"),
                }
                for row in details
            ]
        negative = block.get("negative") or {}
        entry["negative"] = [
            {
                "id": row["id"],
                "expected": row["expected_status"],
                "actual_status": row.get("actual_status"),
                "actual_evidence_status": row.get("actual_evidence_status"),
                "hits": row.get("hits"),
                "conflict_clarified": row.get("conflict_clarified"),
                "safe_non_sufficient": row.get("safe_non_sufficient"),
                "pass": row["pass"],
            }
            for row in negative.get("details", [])
        ]
        entry["summary"] = {
            "core": block.get("core"),
            "regression": block.get("regression"),
            "negative": {
                "pass": negative.get("pass"),
                "total": negative.get("total"),
                "safe": negative.get("safe"),
                "by_category": negative.get("by_category"),
                "pass_definition": negative.get("pass_definition"),
                "safe_definition": negative.get("safe_definition"),
            },
            "latency": block.get("latency"),
            "latency_wide": block.get("latency_wide"),
            "latency_800ms": block.get("latency_800ms"),
        }
        out[engine] = entry
    return out


def main() -> int:
    artifacts = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else MODELS
    out_dir = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else REPO / "docs/audit/experiments/p1b-2026-12-09"
    out_dir.mkdir(parents=True, exist_ok=True)
    fresh_small = artifacts / "small.json"

    consistency = load("CONSISTENCY.json", {})
    container = load("container_models.json", [])
    soak_rounds = []
    for path in sorted(MODELS.glob("container_soak.round*.json")):
        payload = json.loads(path.read_text(encoding="utf-8"))
        payload["_file"] = path.name
        soak_rounds.append(payload)
    legacy_soak = load("container_soak.json", {})

    models_info = {}
    for name in ("bge-small-zh-v1.5", "bge-m3"):
        manifest_path = MODELS / name / "MANIFEST.json"
        if manifest_path.is_file():
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            files = manifest.get("files", {})
            models_info[name] = {
                "revision": manifest.get("revision"),
                "dim": manifest.get("dim"),
                "license": manifest.get("license"),
                "export_version": manifest.get("export_version"),
                "pooling": manifest.get("pooling"),
                "output": manifest.get("output"),
                "query_instruction": manifest.get("query_instruction"),
                "document_prefix": manifest.get("document_prefix"),
                "max_length": manifest.get("max_length"),
                "normalize": manifest.get("normalize"),
                "files_count": len(files),
                "total_bytes": manifest.get("total_bytes"),
                "model_onnx_sha256": files.get("model.onnx"),
                "tokenizer_sha256": files.get("tokenizer.json"),
                "files": files if len(files) <= 8 else "见 MANIFEST（分片较多，逐个 SHA-256 见本地 MANIFEST.json）",
            }

    files: dict[str, str] = {}
    outputs = [
        ("per-question-small.json", per_question(load(fresh_small, {}))),
        ("per-question-m3-historical.json", per_question(load("cal-m3.json", {}))),
        ("consistency.json", consistency),
        ("container.json", container),
        ("container-soak-rounds.json", {"rounds": soak_rounds, "note": "每轮独立文件，不合并平均；区分 200 与 503 延迟。"}),
        ("container-soak-legacy.json", legacy_soak),
        ("models.json", models_info),
        ("environment.json", environment()),
    ]
    for name, payload in outputs:
        (out_dir / name).write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        files[name] = sha256(out_dir / name)

    manifest = {
        "date": "2026-12-09",
        "scope": "P1-B diagnostic 语料（20 篇草案，修订后）真实模型实验",
        "primary_model": "bge-small-zh-v1.5",
        "models": ["bge-small-zh-v1.5", "bge-m3"],
        "corpus": {"docs": 20, "chunks": 59, "note": "草案语料，未获正式授权；正式基线 N/A"},
        "negative_usage": "负例从未参与任何阈值或参数选择；阈值只用 core 集 min(top-1 cosine)-0.01",
        "pass_vs_safe": "pass 要求 conflict 题判出 conflict；safe 仅表示未答成 sufficient，二者不合并",
        "not_included": ["模型权重", "生产密钥", "真实用户数据", "私有展柜/私信内容"],
        "note_m3": "M3 逐题数据早于本轮 6 篇文档修订，仅作历史对照，不用于 V1 验收",
        "files": files,
    }
    (out_dir / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"files": files, "soak_rounds": len(soak_rounds)}, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
