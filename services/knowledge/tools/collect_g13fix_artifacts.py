"""把 G13 整改的证据整理进仓库：docs/audit/experiments/p1b-g13-fix-2026-12-09/。"""

from __future__ import annotations

import hashlib
import json
import os
import pathlib
import shutil

REPO = pathlib.Path("E:/LEMO-knowledge-p1b")
SRC = pathlib.Path(os.getenv("TEMP", "/tmp")) / "lemo-g13fix"
FORMAL = pathlib.Path(os.getenv("TEMP", "/tmp")) / "lemo-formal"
OUT = REPO / "docs/audit/experiments/p1b-g13-fix-2026-12-09"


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
    files["report"] = copy("g13fix-report.json", SRC / "g13fix-report.json")
    files["g13_public"] = copy("g13-public-regression.json", SRC / "g13-public-regression.json")
    files["api_consistency"] = copy("api-consistency.json", FORMAL / "api-consistency.json")
    for engine in ("keyword", "vector", "hybrid"):
        for split in ("core", "regression", "negative"):
            files[f"{engine}_{split}"] = copy(f"eval-{engine}-{split}.json", SRC / f"eval-{engine}-{split}.json")

    manifest = {
        "date": "2026-12-09",
        "scope": "G13 整改（权限意图边界 perm-v1；检索参数与模型未变）",
        "config_version": "v3",
        "not_included": ["模型权重", "生产密钥", "真实用户数据", "unseen 新题集"],
        "note": "G13-public 由原独立题集转公开回归集，不用于独立验收，也不用于调参。",
        "files": files,
    }
    (OUT / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(manifest, ensure_ascii=False, indent=2)[:1500])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
