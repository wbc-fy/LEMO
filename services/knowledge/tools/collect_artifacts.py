"""R4：把实验产物整理成可提交的复现材料（不含权重/密钥/私人信息）。

用法（任意工作树）：
    python tools/collect_artifacts.py <artifacts_dir> <out_dir>

输入（artifacts_dir，默认 E:\\LEMO-models 或 LEMO_MODELS_ROOT）：
    cal-small.json, cal-m3.json, CONSISTENCY.json, container_models.json
输出（out_dir，仓库内 docs/audit/experiments/<date>/）：
    per-question-small.json / per-question-m3.json   逐题检索结果
    consistency.json                                 参考向量一致性摘要
    environment.json                                 环境与依赖版本
    container.json                                   容器资源与 M3 OOM 证据
    manifest.json                                    文件清单 + 说明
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


def load(name: str, default):
    path = MODELS / name
    if not path.is_file():
        return default
    return json.loads(path.read_text(encoding="utf-8"))


def version_of(module: str) -> str | None:
    try:
        return __import__(module).__version__
    except Exception:  # noqa: BLE001
        return None


def environment() -> dict:
    import psutil

    flags = {}
    try:
        with open("/proc/cpuinfo", encoding="utf-8") as handle:
            for line in handle:
                if line.lower().startswith("model name"):
                    flags["cpu"] = line.split(":", 1)[1].strip()
                    break
    except OSError:
        flags["cpu"] = platform.processor() or "unknown"
    mem = psutil.virtual_memory()
    return {
        "os": platform.platform(),
        "python": platform.python_version(),
        "cpu": flags["cpu"],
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
        "note": "本地开发机；非生产环境。",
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
            {"id": row["id"], "expected": row["expected_status"], "pass": row["pass"]}
            for row in negative.get("details", [])
        ]
        entry["summary"] = {
            "core": block.get("core"),
            "regression": block.get("regression"),
            "negative": {k: negative.get(k) for k in ("pass", "total", "by_category")},
            "latency_wide": block.get("latency_wide"),
            "latency_800ms": block.get("latency_800ms"),
        }
        out[engine] = entry
    return out


def main() -> int:
    artifacts = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else MODELS
    out_dir = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else REPO / "docs/audit/experiments/p1b-2026-12-09"
    out_dir.mkdir(parents=True, exist_ok=True)

    small = load("cal-small.json", {})
    m3 = load("cal-m3.json", {})
    consistency = load("CONSISTENCY.json", {})
    container = load("container_models.json", [])
    soak = load("container_soak.json", {})
    measures = {}
    for name in ("bge-small-zh-v1.5", "bge-m3"):
        manifest_path = MODELS / name / "MANIFEST.json"
        if manifest_path.is_file():
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            measures[name] = {
                "revision": manifest.get("revision"),
                "dim": manifest.get("dim"),
                "license": manifest.get("license"),
                "export_version": manifest.get("export_version"),
                "files_count": len(manifest.get("files", {})),
                "total_bytes": manifest.get("total_bytes"),
                "model_onnx_sha256": manifest.get("files", {}).get("model.onnx"),
                "tokenizer_sha256": manifest.get("files", {}).get("tokenizer.json"),
            }

    files: dict[str, str] = {}
    for name, payload in (("per-question-small.json", per_question(small)), ("per-question-m3.json", per_question(m3))):
        (out_dir / name).write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        files[name] = sha256(out_dir / name)
    for name, payload in (
        ("consistency.json", consistency),
        ("container.json", container),
        ("container-soak.json", soak),
        ("models.json", measures),
        ("environment.json", environment()),
    ):
        (out_dir / name).write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        files[name] = sha256(out_dir / name)

    manifest = {
        "date": "2026-12-09",
        "scope": "P1-B diagnostic 语料（20 篇草案）真实模型实验",
        "models": ["bge-small-zh-v1.5", "bge-m3"],
        "corpus": {"docs": 20, "chunks": 59, "note": "草案语料，未获正式授权；正式基线 N/A"},
        "negative_usage": "负例从未参与任何阈值或参数选择；阈值只用 core 集 min(top-1 cosine)-0.01",
        "not_included": ["模型权重", "生产密钥", "真实用户数据", "私有展柜/私信内容"],
        "files": files,
    }
    (out_dir / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(manifest, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
