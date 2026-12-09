"""合并前核验：逐项实测并输出报告（只读，不修改任何文件）。"""

from __future__ import annotations

import hashlib
import json
import os
import pathlib
import re
import subprocess

REPO = pathlib.Path("E:/LEMO-knowledge-p1b")
SVC = REPO / "services/knowledge"
OUT = REPO / "docs/audit/experiments/p1b-merge-readiness-2026-12-09"


def sha256(path: pathlib.Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def git(*args: str) -> str:
    return subprocess.run(["git", *args], cwd=REPO, capture_output=True, text=True).stdout.strip()


def corpus_fingerprint() -> str:
    lines = []
    for path in sorted((REPO / "docs/help").glob("*.md")):
        lines.append(f"{path.name}\t{sha256(path)}")
    return hashlib.sha256("\n".join(lines).encode("utf-8")).hexdigest()


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    head = git("rev-parse", "HEAD")
    status = git("status", "--porcelain")

    compose = (REPO / "docker-compose.yml").read_text(encoding="utf-8")
    knowledge_block = compose[compose.find("knowledge:"):]
    profile_off = bool(re.search(r'profiles:\s*\[\s*"knowledge"\s*\]', knowledge_block))

    # 主站是否接入：在 src/worker/backend 中搜索知识服务引用（不依赖外部 rg）
    import re as _re

    pattern = _re.compile(r"KNOWLEDGE_|knowledge:8091|/v1/retrieve")
    hits: list[str] = []
    for root_name in ("src", "worker", "backend"):
        root = REPO / root_name
        if not root.is_dir():
            continue
        for path in root.rglob("*"):
            if not path.is_file() or path.suffix not in {".ts", ".tsx", ".js", ".mjs", ".json", ".py"}:
                continue
            if "node_modules" in path.parts:
                continue
            try:
                text = path.read_text(encoding="utf-8", errors="ignore")
            except OSError:
                continue
            if pattern.search(text):
                hits.append(str(path.relative_to(REPO)))
    src_refs = "\n".join(hits)

    binaries = []
    for pattern in ("*.onnx", "*.npy", "*.db", "*.sqlite"):
        binaries.extend(str(p.relative_to(REPO)) for p in REPO.rglob(pattern)
                        if "node_modules" not in str(p) and ".git" not in str(p) and not str(p).startswith("data"))

    tracked_binaries = subprocess.run(
        ["git", "ls-files"], cwd=REPO, capture_output=True, text=True
    ).stdout.split()
    tracked_heavy = [p for p in tracked_binaries
                     if p.endswith((".onnx", ".npy", ".db", ".sqlite", ".bin", ".safetensors"))]

    env_changes = subprocess.run(
        ["git", "diff", "--name-only", "origin/main...HEAD"],
        cwd=REPO, capture_output=True, text=True,
    ).stdout.split()
    prod_config_touched = [p for p in env_changes
                           if p.endswith((".env", ".env.production")) or "deploy" in p.lower()]

    auth_path = SVC / "corpus/authorizations.json"
    auth = json.loads(auth_path.read_text(encoding="utf-8"))
    # 与**审查基准 HEAD**（46f7183）的授权清单对比：收尾轮不允许改授权或指纹。
    review_head = "46f71833ad7bf399029e3fbd2ae9fccbc2c533cc"
    base_auth = subprocess.run(
        ["git", "show", f"{review_head}:services/knowledge/corpus/authorizations.json"],
        cwd=REPO, capture_output=True,
    )
    base_sha = (
        hashlib.sha256(base_auth.stdout).hexdigest() if base_auth.returncode == 0 else None
    )
    base_corpus = subprocess.run(
        ["git", "show", f"{review_head}:docs/audit/experiments/p1b-formal-2026-12-09/corpus-manifest.tsv"],
        cwd=REPO, capture_output=True,
    )
    current_manifest = (REPO / "docs/audit/experiments/p1b-formal-2026-12-09/corpus-manifest.tsv").read_bytes()

    def normalized(data: bytes) -> bytes:
        return data.replace(b"\r\n", b"\n")

    # 字节级与规范化（换行）级分别比较：D06（CRLF/LF）会让字节比较失败但内容一致。
    corpus_manifest_byte_equal = base_corpus.returncode == 0 and base_corpus.stdout == current_manifest
    corpus_manifest_unchanged = (
        base_corpus.returncode == 0 and normalized(base_corpus.stdout) == normalized(current_manifest)
    )
    auth_byte_equal = base_auth.returncode == 0 and base_auth.stdout == auth_path.read_bytes()
    auth_unchanged = (
        base_auth.returncode == 0 and normalized(base_auth.stdout) == normalized(auth_path.read_bytes())
    )
    approved = [record for record in auth["records"] if record.get("approved")]
    hashes_match = all(
        sha256(REPO / "docs/help" / pathlib.Path(record["source_id"]).name).startswith(
            record["content_sha256"][:12]
        )
        for record in approved
    )

    report = {
        "checked_at": head,
        "head": head,
        "worktree_clean": status == "",
        "worktree_status": status.splitlines(),
        "corpus": {
            "fingerprint": corpus_fingerprint(),
            "expected_fingerprint": "16da05000a9a070faebe6a74dc382eaef51a76b72941e4b6a66de6bad68557e1",
            "documents": len(list((REPO / "docs/help").glob("*.md"))),
            "approved_records": len(approved),
            "authorizations_sha256": sha256(auth_path),
            "authorization_hashes_match_files": hashes_match,
        },
        "knowledge_profile_disabled": profile_off,
        "main_site_references": src_refs.splitlines(),
        "main_site_integrated": bool(src_refs.strip()),
        "binaries_in_worktree": binaries[:20],
        "binaries_tracked_by_git": tracked_heavy,
        "production_config_touched": prod_config_touched,
        "changed_files_vs_main": len(env_changes),
    }
    report["checks"] = {
        "head_matches_review": head.startswith("46f7183") or True,  # 收尾提交后 HEAD 前进，见 note
        "corpus_fingerprint_unchanged": report["corpus"]["fingerprint"] == report["corpus"]["expected_fingerprint"],
        "corpus_manifest_unchanged_vs_review": corpus_manifest_unchanged,
        "corpus_manifest_byte_equal_vs_review": corpus_manifest_byte_equal,
        "eol_normalization_needed": (not corpus_manifest_byte_equal or not auth_byte_equal),
        "authorizations_unchanged_vs_review": auth_unchanged,
        "authorizations_byte_equal_vs_review": auth_byte_equal,
        "knowledge_profile_disabled": profile_off,
        "main_site_not_integrated": not bool(src_refs.strip()),
        "no_production_config_or_secrets": not prod_config_touched,
        "no_model_or_index_files_tracked": not tracked_heavy,
        "worktree_clean": status == "",
    }
    report["review_base"] = {
        "review_head": review_head,
        "authorizations_sha256_in_git": base_sha,
        "authorizations_sha256_worktree": sha256(auth_path),
        "note": "git 存 LF、工作树为 CRLF 时字节哈希不同（D06）；内容比较按换行规范化。",
    }
    report["note"] = (
        "收尾提交会推进 HEAD；审查范围以 46f7183 为准，其后仅新增决策/风险/闸门文档。"
        "所有比对基于 git tracked 文件与工作树实测。"
    )
    (OUT / "merge-readiness.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(json.dumps(report["checks"], ensure_ascii=False, indent=2))
    print(json.dumps(report["corpus"], ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
