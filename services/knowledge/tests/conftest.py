"""测试夹具：临时语料、授权清单与存储。"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

FIXTURE_CORPUS = Path(__file__).resolve().parent.parent / "fixtures" / "corpus"


def copy_corpus(target: Path, names: list[str] | None = None) -> Path:
    target.mkdir(parents=True, exist_ok=True)
    for path in sorted(FIXTURE_CORPUS.glob("*.md")):
        if names is not None and path.name not in names:
            continue
        (target / path.name).write_text(path.read_text(encoding="utf-8"), encoding="utf-8")
    return target


def sha256_of(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def write_authorizations(
    root: Path,
    path: Path,
    *,
    files: list[str] | None = None,
    license: str = "project",
    source_url: str | None = "/help",
) -> Path:
    records = []
    for name in files if files is not None else sorted(p.name for p in root.glob("*.md")):
        file_path = root / name
        records.append(
            {
                "source_id": name,
                "approved": True,
                "approver": "owner",
                "approved_at": "2026-12-09",
                "license": license,
                "scope": "public-user-help",
                "version": "2026-12-09.1",
                "content_sha256": sha256_of(file_path),
                "source_url": source_url,
                "title": name.removesuffix(".md"),
            }
        )
    payload = {"version": 1, "records": records}
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return path
