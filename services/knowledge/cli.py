"""知识服务命令行：导入、撤销、统计、关键词评测。

用法（在 services/knowledge 下）：
    python cli.py import --root ../../docs/help --auth corpus/authorizations.json --db data/knowledge.db
    python cli.py import ... --dry-run --report /tmp/import-report.json
    python cli.py remove --source-id docs/help/build.md
    python cli.py stats
    python cli.py eval --questions ../../tests/knowledge/eval/questions.jsonl --db data/knowledge.db
服务：
    uvicorn knowledge.api:app --host 127.0.0.1 --port 8091
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from knowledge import text as text_utils
from knowledge.config import DEFAULT_DB_PATH, MAX_TOP_K_HITS
from knowledge.importer import (
    import_authorized,
    load_authorizations,
    remove_by_source_id,
)
from knowledge.lexical import retrieve
from knowledge.store import Store


def _read_jsonl(path: Path) -> list[dict]:
    items = []
    for line_no, line in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
        stripped = line.strip()
        if not stripped:
            continue
        try:
            items.append(json.loads(stripped))
        except json.JSONDecodeError as exc:
            raise SystemExit(f"{path}:{line_no} 不是合法 JSON：{exc}") from exc
    return items


def _chunk_text(store: Store, chunk_id: str) -> str:
    row = store.conn.execute("SELECT text FROM chunks WHERE chunk_id = ?", (chunk_id,)).fetchone()
    return "" if row is None else str(row["text"])


def _section_matches(hit_section: str, expected: str) -> bool:
    parts = [part.strip() for part in hit_section.split(">")]
    return expected.strip() in parts or hit_section.strip() == expected.strip()


def cmd_import(args: argparse.Namespace) -> int:
    store = Store(args.db)
    authorizations = load_authorizations(Path(args.auth))
    report = import_authorized(
        store,
        root=Path(args.root),
        authorizations=authorizations,
        prefix=args.prefix,
        dry_run=args.dry_run,
    )
    payload = report.to_dict(dry_run=args.dry_run)
    if args.report:
        Path(args.report).write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(payload, ensure_ascii=False, indent=2))
    store.close()
    return 0


def cmd_remove(args: argparse.Namespace) -> int:
    store = Store(args.db)
    removed = remove_by_source_id(store, args.source_id)
    print(json.dumps({"removed": removed, "source_id": args.source_id}, ensure_ascii=False))
    store.close()
    return 0


def cmd_stats(args: argparse.Namespace) -> int:
    store = Store(args.db)
    payload = {"index_version": store.index_version(), **store.stats(), "fts": store.fts_available}
    print(json.dumps(payload, ensure_ascii=False, indent=2))
    store.close()
    return 0


def cmd_eval(args: argparse.Namespace) -> int:
    store = Store(args.db)
    items = [
        item
        for item in _read_jsonl(Path(args.questions))
        if item.get("enabled") and item.get("retrieval_evaluated")
    ]
    if args.split:
        items = [item for item in items if item.get("split") == args.split]
    details = []
    hits_count = 0
    full_count = 0

    for item in items:
        result = retrieve(store, str(item["question"]), args.top_k)
        evidence = item.get("retrieval_evidence") or []
        matched_ids: list[str] = []
        for ev in evidence:
            for hit in result.hits:
                if not _section_matches(hit.section, str(ev["section"])):
                    continue
                if text_utils.normalize(str(ev["anchor"])) in text_utils.normalize(
                    _chunk_text(store, hit.chunk_id)
                ):
                    matched_ids.append(str(ev["evidence_id"]))
                    break
        any_hit = len(matched_ids) > 0
        full_hit = any_hit and len(matched_ids) == len(evidence)
        hits_count += 1 if any_hit else 0
        full_count += 1 if full_hit else 0
        details.append(
            {
                "id": item["id"],
                "question": item["question"],
                "recall_hit": any_hit,
                "full_evidence": full_hit,
                "matched_evidence": matched_ids,
                "evidence_status": result.evidence_status,
                "top_score": result.hits[0].score if result.hits else 0.0,
                "top_section": result.hits[0].section if result.hits else None,
            }
        )

    total = len(items)
    summary = {
        "questions": total,
        "recall_at_5": round(hits_count / total, 4) if total else None,
        "full_evidence_at_5": round(full_count / total, 4) if total else None,
        "index_version": store.index_version(),
        "split": args.split or "all",
        "top_k": args.top_k,
    }
    payload = {"summary": summary, "details": details}
    if args.report:
        Path(args.report).write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(payload, ensure_ascii=False, indent=2))
    store.close()
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="lemo-knowledge", description="LEMO 知识引擎 P1-A 工具")
    parser.add_argument("--db", default=str(DEFAULT_DB_PATH), help="SQLite 路径")
    sub = parser.add_subparsers(dest="command", required=True)

    p_import = sub.add_parser("import", help="按授权清单导入/更新/撤销")
    p_import.add_argument("--root", default="../../docs/help")
    p_import.add_argument("--auth", default="corpus/authorizations.json")
    p_import.add_argument("--prefix", default="docs/help/")
    p_import.add_argument("--dry-run", action="store_true")
    p_import.add_argument("--report")
    p_import.set_defaults(func=cmd_import)

    p_remove = sub.add_parser("remove", help="按 source_id 删除文档与切片")
    p_remove.add_argument("--source-id", required=True)
    p_remove.set_defaults(func=cmd_remove)

    p_stats = sub.add_parser("stats", help="打印索引版本与计数")
    p_stats.set_defaults(func=cmd_stats)

    p_eval = sub.add_parser("eval", help="纯关键词段落级 Recall@5")
    p_eval.add_argument("--questions", required=True)
    p_eval.add_argument("--split", choices=["core", "heldout"], default=None)
    p_eval.add_argument("--top-k", type=int, default=MAX_TOP_K_HITS)
    p_eval.add_argument("--report")
    p_eval.set_defaults(func=cmd_eval)

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    return int(args.func(args))


if __name__ == "__main__":
    sys.exit(main())
