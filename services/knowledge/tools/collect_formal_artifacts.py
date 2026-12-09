"""把正式验收数据整理进仓库（不含权重）：docs/audit/experiments/p1b-formal-2026-12-09/。"""

from __future__ import annotations

import hashlib
import json
import os
import pathlib
import shutil

REPO = pathlib.Path("E:/LEMO-knowledge-p1b")
SVC = REPO / "services/knowledge"
FORMAL = pathlib.Path(os.getenv("TEMP", "/tmp")) / "lemo-formal"
MODELS = pathlib.Path(os.getenv("LEMO_MODELS_ROOT", r"E:\LEMO-models"))
OUT = REPO / "docs/audit/experiments/p1b-formal-2026-12-09"


def sha256(path: pathlib.Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def copy(name: str, source: pathlib.Path) -> dict[str, object]:
    if not source.is_file():
        return {"missing": str(source)}
    target = OUT / name
    shutil.copy2(source, target)
    return {"file": name, "sha256": sha256(target), "bytes": target.stat().st_size}


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    files: dict[str, object] = {}

    files["acceptance_run"] = copy("formal-acceptance-run.json", FORMAL / "formal-acceptance-run.json")
    files["api_consistency"] = copy("api-consistency.json", FORMAL / "api-consistency.json")
    files["revocation"] = copy("revocation-check.json", FORMAL / "revocation-check.json")
    for engine in ("keyword", "vector", "hybrid"):
        for split in ("core", "regression", "negative"):
            files[f"eval_{engine}_{split}"] = copy(
                f"eval-{engine}-{split}.json", FORMAL / f"eval-{engine}-{split}.json"
            )
        files[f"latency_{engine}"] = copy(f"latency-{engine}.json", FORMAL / f"latency-{engine}.json")

    for round_no in (1, 2):
        files[f"container_round{round_no}"] = copy(
            f"container-formal-round{round_no}.json",
            MODELS / f"container_formal.round{round_no}.json",
        )

    # 正式语料指纹与授权清单
    corpus_lines = []
    for path in sorted((REPO / "docs/help").glob("*.md")):
        corpus_lines.append(f"{path.name}\t{sha256(path)}")
    corpus_fingerprint = hashlib.sha256("\n".join(corpus_lines).encode("utf-8")).hexdigest()
    (OUT / "corpus-manifest.tsv").write_text("\n".join(corpus_lines) + "\n", encoding="utf-8")
    files["corpus_manifest"] = {"file": "corpus-manifest.tsv", "sha256": sha256(OUT / "corpus-manifest.tsv")}
    files["authorizations"] = copy("authorizations.json", SVC / "corpus/authorizations.json")

    manifest = {
        "date": "2026-12-09",
        "scope": "P1-B 正式验收（formal 模式、20 篇授权语料、BGE-small、Hybrid v2）",
        "corpus": {
            "documents": 20,
            "chunks": 59,
            "vectors": 59,
            "fingerprint_sha256": corpus_fingerprint,
            "authorizations_sha256": sha256(SVC / "corpus/authorizations.json"),
        },
        "model": {
            "name": "bge-small-zh-v1.5",
            "commit": "7999e1d3359715c523056ef9478215996d62a620",
            "license": "MIT",
            "dim": 512,
        },
        "retrieval_config_version": "v2",
        "not_included": ["模型权重", "生产密钥", "真实用户数据"],
        "files": files,
    }
    (OUT / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(manifest, ensure_ascii=False, indent=2)[:2000])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
