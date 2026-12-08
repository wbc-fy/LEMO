"""知识服务命令行：导入、对账下线、统计、重建 FTS、评测。

正式模式（默认）固定语料根为仓库 `docs/help`、前缀 `docs/help/`，不接受自定义路径；
夹具/草案诊断必须显式 `--mode fixture`，并使用独立数据库，避免污染正式索引。

用法（在 services/knowledge 下）：
    python cli.py --db data/knowledge.db import --auth corpus/authorizations.json --dry-run
    python cli.py --db data/knowledge.db import --auth corpus/authorizations.json
    python cli.py --db data/knowledge.db stats
    python cli.py --db data/knowledge.db rebuild-fts
    python cli.py --db data/knowledge.db remove --source-id docs/help/build.md
    python cli.py --db /tmp/fixture.db --mode fixture --root ../fixtures/corpus --auth /tmp/auth.json import
    python cli.py --db data/knowledge.db eval --questions ../../tests/knowledge/eval/questions.jsonl --top-k 5
服务：
    uvicorn --factory knowledge.api:create_app --host 127.0.0.1 --port 8091
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
from pathlib import Path

from knowledge import text as text_utils
from knowledge.config import (
    DEFAULT_DB_PATH,
    DEFAULT_TOP_K,
    FORMAL_NAMESPACE,
    FORMAL_SOURCE_PREFIX,
)
from knowledge.importer import (
    AuthorizationError,
    import_authorized,
    load_authorizations,
    remove_by_source_id,
)
from knowledge.lexical import retrieve
from knowledge.store import Store

REPO_ROOT = Path(__file__).resolve().parents[2]
FORMAL_ROOT = REPO_ROOT / "docs" / "help"
FORMAL_AUTH = Path(__file__).resolve().parent / "corpus" / "authorizations.json"


class CliError(RuntimeError):
    pass


def _read_jsonl(path: Path) -> list[dict]:
    items = []
    for line_no, line in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
        stripped = line.strip()
        if not stripped:
            continue
        try:
            items.append(json.loads(stripped))
        except json.JSONDecodeError as exc:
            raise CliError(f"{path}:{line_no} 不是合法 JSON：{exc}") from exc
    return items


def _chunk_text(store: Store, chunk_id: str) -> str:
    row = store.conn.execute("SELECT text FROM chunks WHERE chunk_id = ?", (chunk_id,)).fetchone()
    return "" if row is None else str(row["text"])


def _section_matches(hit_section: str, expected: str) -> bool:
    """严格段落匹配：section_path 归一后必须与证据 section 完全一致。"""
    return text_utils.normalize(hit_section) == text_utils.normalize(expected)


def namespace_for(mode: str, root: Path) -> str:
    """formal 用固定命名空间；fixture/diagnostic 用根目录真实路径的短哈希。"""
    if mode == "formal":
        return FORMAL_NAMESPACE
    # 不提前 resolve：链接在 assert_corpus_root 里按原始路径校验，避免把链接解析没。
    digest = hashlib.sha256(os.path.abspath(str(root)).encode("utf-8")).hexdigest()[:12]
    return f"{mode}:{digest}"


def _corpus_root_for(args: argparse.Namespace) -> Path:
    if args.mode == "formal":
        return FORMAL_ROOT
    if not args.root:
        raise CliError(f"{args.mode} 模式必须显式 --root")
    return Path(args.root)


def _mark_auth_degraded(args: argparse.Namespace, reason: str) -> None:
    """清单缺失/损坏时把已有索引标记为 degraded，让检索失败关闭（T1）。"""
    path = Path(args.db)
    if not path.exists():
        return
    try:
        store = _open_store(args)
        try:
            store.set_auth_health("degraded", "", reason=reason)
        finally:
            store.close()
    except Exception as exc:  # 模式不匹配/库损坏：无法安全标记，交给启动校验拒绝
        print(
            json.dumps({"ok": False, "warning": f"无法标记授权降级：{exc}"}, ensure_ascii=False),
            file=sys.stderr,
        )


def _open_store(args: argparse.Namespace, *, dry_run: bool = False) -> Store:
    """按声明模式打开库；mode/namespace 会与库内 meta 校验，不一致直接拒绝。"""
    root = _corpus_root_for(args)
    namespace = namespace_for(args.mode, root)
    if dry_run:
        # dry-run 不碰磁盘：内存空库预演，不创建/迁移任何文件，也不预测已有库差异。
        return Store(":memory:", mode=args.mode, namespace=namespace)
    return Store(Path(args.db), mode=args.mode, namespace=namespace)


def _resolve_import_paths(args: argparse.Namespace) -> tuple[Path, str, Path]:
    if args.mode == "formal":
        if args.root or args.prefix:
            raise CliError("正式模式固定根目录 docs/help，不接受 --root/--prefix；夹具请用 --mode fixture")
        return FORMAL_ROOT, FORMAL_SOURCE_PREFIX, Path(args.auth or FORMAL_AUTH)
    if not args.root:
        raise CliError(f"{args.mode} 模式必须显式 --root")
    # 保留原始路径（不 resolve）：先做链接/类型校验，再用于导入（T3）。
    root = Path(args.root)
    try:
        from knowledge.paths import assert_corpus_root

        assert_corpus_root(root)
    except Exception as exc:  # UnsafePathError / OSError
        raise CliError(f"语料根目录不可用：{exc}") from exc
    default_db = Path.cwd() / DEFAULT_DB_PATH
    if Path(args.db).resolve() == default_db.resolve():
        raise CliError(f"{args.mode} 模式禁止使用正式数据库路径，请显式 --db 指向独立文件")
    prefix = args.prefix or ""
    return root, prefix, Path(args.auth)


def cmd_import(args: argparse.Namespace) -> int:
    root, prefix, auth_path = _resolve_import_paths(args)
    if not auth_path.is_file():
        _mark_auth_degraded(args, "授权清单缺失")
        raise CliError(f"授权清单不存在：{auth_path}")
    manifest_sha256 = hashlib.sha256(auth_path.read_bytes()).hexdigest()
    try:
        authorizations, schema_errors = load_authorizations(auth_path)
    except AuthorizationError as exc:
        _mark_auth_degraded(args, f"授权清单无法解析：{exc}")
        raise CliError(str(exc)) from exc
    store = _open_store(args, dry_run=args.dry_run)
    try:
        report = import_authorized(
            store,
            root=root,
            authorizations=authorizations,
            prefix=prefix,
            dry_run=args.dry_run,
            schema_errors=schema_errors,
            manifest_sha256=manifest_sha256,
        )
        payload = report.to_dict(dry_run=args.dry_run)
        payload["mode"] = args.mode
        payload["namespace"] = namespace_for(args.mode, root)
        payload["root"] = str(root)
        payload["prefix"] = prefix
        if args.dry_run:
            # 明确语义：空库导入预演，不代表"已有数据库的全部差异"。
            payload["preview"] = "empty-db"
    finally:
        store.close()
    if args.report:
        Path(args.report).write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(payload, ensure_ascii=False, indent=2))
    return 1 if payload["totals"]["failed"] > 0 or payload["errors"] else 0


def cmd_remove(args: argparse.Namespace) -> int:
    store = _open_store(args)
    try:
        removed = remove_by_source_id(store, args.source_id)
        version = store.index_version()
    finally:
        store.close()
    print(json.dumps({"removed": removed, "source_id": args.source_id, "index_version": version}, ensure_ascii=False))
    return 0 if removed else 1


def cmd_stats(args: argparse.Namespace) -> int:
    store = _open_store(args)
    try:
        payload = {
            "index_version": store.index_version(),
            **store.stats(),
            "fts": store.fts_available,
            "format": store.get_meta("format"),
            "model": store.get_meta("model"),
            "preprocess": store.get_meta("preprocess"),
            "mode": store.get_meta("mode"),
            "namespace": store.get_meta("namespace"),
        }
    finally:
        store.close()
    print(json.dumps(payload, ensure_ascii=False, indent=2))
    return 0


def cmd_rebuild_fts(args: argparse.Namespace) -> int:
    store = _open_store(args)
    try:
        count = store.rebuild_fts()
        payload = {"rebuilt": count, "fts": store.fts_available, "index_version": store.index_version()}
    finally:
        store.close()
    print(json.dumps(payload, ensure_ascii=False, indent=2))
    return 0


def cmd_eval(args: argparse.Namespace) -> int:
    store = _open_store(args)
    try:
        items = [
            item
            for item in _read_jsonl(Path(args.questions))
            if item.get("enabled") and item.get("retrieval_evaluated")
        ]
        if args.split:
            items = [item for item in items if item.get("split") == args.split]
        details = []
        candidate_hits = 0
        evidence_hits = 0
        full_evidence = 0

        for item in items:
            result = retrieve(store, str(item["question"]), args.top_k)
            evidence = item.get("retrieval_evidence") or []
            matched_candidate: list[str] = []
            matched_evidence: list[str] = []

            for ev in evidence:
                for hit in result.hits:
                    if hit.source_id != ev["doc"]:
                        continue
                    if not _section_matches(hit.section, str(ev["section"])):
                        continue
                    anchor = text_utils.normalize(str(ev["anchor"]))
                    # 候选召回：返回的切片（chunk）里含锚点。
                    candidate_ok = anchor in text_utils.normalize(_chunk_text(store, hit.chunk_id))
                    # 证据召回：模型实际可见的 excerpt 里含锚点（不得用完整切片冒充）。
                    evidence_ok = anchor in text_utils.normalize(hit.excerpt)
                    if candidate_ok and ev["evidence_id"] not in matched_candidate:
                        matched_candidate.append(str(ev["evidence_id"]))
                    if evidence_ok and ev["evidence_id"] not in matched_evidence:
                        matched_evidence.append(str(ev["evidence_id"]))

            candidate_any = len(matched_candidate) > 0
            evidence_any = len(matched_evidence) > 0
            full_hit = evidence_any and len(matched_evidence) == len(evidence)
            candidate_hits += 1 if candidate_any else 0
            evidence_hits += 1 if evidence_any else 0
            full_evidence += 1 if full_hit else 0
            details.append(
                {
                    "id": item["id"],
                    "question": item["question"],
                    "candidate_hit": candidate_any,
                    "evidence_hit": evidence_any,
                    "full_evidence": full_hit,
                    "matched_candidate": matched_candidate,
                    "matched_evidence": matched_evidence,
                    "evidence_status": result.evidence_status,
                    "top_score": result.hits[0].score if result.hits else 0.0,
                    "top_section": result.hits[0].section if result.hits else None,
                }
            )

        total = len(items)
        k = args.top_k
        summary = {
            "questions": total,
            f"candidate_recall@{k}": round(candidate_hits / total, 4) if total else None,
            f"evidence_recall@{k}": round(evidence_hits / total, 4) if total else None,
            f"full_evidence@{k}": round(full_evidence / total, 4) if total else None,
            "numerator": {"candidate": candidate_hits, "evidence": evidence_hits, "full": full_evidence},
            "denominator": total,
            "index_version": store.index_version(),
            "split": args.split or "all",
            "top_k": k,
        }
        payload = {"summary": summary, "details": details}
    finally:
        store.close()
    if args.report:
        Path(args.report).write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(payload, ensure_ascii=False, indent=2))
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="lemo-knowledge", description="LEMO 知识引擎 P1-A 工具")
    parser.add_argument("--db", default=str(DEFAULT_DB_PATH), help="SQLite 路径")
    parser.add_argument("--mode", choices=["formal", "fixture", "diagnostic"], default="formal")
    parser.add_argument("--root", help="fixture 模式语料根目录")
    parser.add_argument("--prefix", default="", help="fixture 模式 source_id 前缀（默认空）")
    sub = parser.add_subparsers(dest="command", required=True)

    p_import = sub.add_parser("import", help="按权威授权清单导入/更新/对账下线")
    p_import.add_argument("--auth", default=None, help="授权清单（formal 默认 corpus/authorizations.json）")
    p_import.add_argument("--dry-run", action="store_true")
    p_import.add_argument("--report")
    p_import.set_defaults(func=cmd_import)

    p_remove = sub.add_parser("remove", help="按 source_id 删除文档与切片")
    p_remove.add_argument("--source-id", required=True)
    p_remove.set_defaults(func=cmd_remove)

    p_stats = sub.add_parser("stats", help="打印索引版本、计数与格式信息")
    p_stats.set_defaults(func=cmd_stats)

    p_rebuild = sub.add_parser("rebuild-fts", help="从 chunks 全量重建 FTS")
    p_rebuild.set_defaults(func=cmd_rebuild_fts)

    p_eval = sub.add_parser("eval", help="段落级候选/证据 Recall@k")
    p_eval.add_argument("--questions", required=True)
    p_eval.add_argument("--split", choices=["core", "regression"], default=None)
    p_eval.add_argument("--top-k", type=int, default=DEFAULT_TOP_K)
    p_eval.add_argument("--report")
    p_eval.set_defaults(func=cmd_eval)

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        if args.mode == "formal" and (args.root or args.prefix):
            raise CliError("正式模式固定根目录 docs/help，不接受 --root/--prefix；夹具请用 --mode fixture")
        if args.mode in ("fixture", "diagnostic"):
            if not args.root:
                raise CliError(f"{args.mode} 模式必须显式 --root")
            default_db = (Path.cwd() / DEFAULT_DB_PATH).resolve()
            if Path(args.db).resolve() == default_db:
                raise CliError(f"{args.mode} 模式禁止使用正式数据库路径，请显式 --db 指向独立文件")
        return int(args.func(args))
    except CliError as exc:
        print(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False), file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
