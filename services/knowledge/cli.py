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
import time
from pathlib import Path

from knowledge import text as text_utils
from knowledge.config import (
    DEFAULT_DB_PATH,
    DEFAULT_ENGINE,
    DEFAULT_TOP_K,
    FORMAL_NAMESPACE,
    FORMAL_NAMESPACES,
    FORMAL_SOURCE_PREFIX,
    MODELS_CORPUS_ROOT_DEFAULT,
    MODELS_CORPUS_ROOT_ENV,
    MODELS_NAMESPACE,
    MODELS_SOURCE_PREFIX,
    MODEL_REVISION,
)
from knowledge.embedding import Embedder, EmbeddingError, HashEmbedder, load_embedder
from knowledge.importer import (
    AuthorizationError,
    import_authorized,
    load_authorizations,
    load_authorizations_bytes,
    remove_by_source_id,
    validate_scope_binding,
)
from knowledge.retrieval import retrieve_engine
from knowledge.lexical import retrieve
from knowledge.store import Store

def _detect_repo_root() -> Path:
    """容器内 /app/cli.py 的 parents[2] 不存在；优先环境变量，再向上找 docs/help。"""
    env_root = os.getenv("LEMO_REPO_ROOT")
    if env_root:
        return Path(env_root)
    here = Path(__file__).resolve()
    for candidate in [here.parent, *here.parents]:
        if (candidate / "docs" / "help").is_dir():
            return candidate
    return here.parent


REPO_ROOT = _detect_repo_root()
FORMAL_ROOT = REPO_ROOT / "docs" / "help"
FORMAL_AUTH = Path(__file__).resolve().parent / "corpus" / "authorizations.json"
# docs/models 的正式授权清单与默认容器根目录；docs/help 的常量不动。
MODELS_AUTH = Path(__file__).resolve().parent / "corpus" / "models-authorizations.json"
# 守卫只针对「仓库开发默认库」，不用 env 派生值：容器里 KNOWLEDGE_DB 指向正式库，
# 夹具模式复用它时应由 namespace 校验兜底（见 Store._verify_mode）。
DEV_DEFAULT_DB = REPO_ROOT / "data" / "knowledge.db"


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


def formal_namespace(override: str | None = None) -> str:
    """正式模式命名空间：显式参数 > KNOWLEDGE_NAMESPACE > 冻结默认 docs/help。"""
    return override or os.getenv("KNOWLEDGE_NAMESPACE", FORMAL_NAMESPACE)


def formal_corpus_root(namespace: str) -> Path:
    """docs/models 用 KNOWLEDGE_CORPUS_ROOT（默认 /app/docs/models）；docs/help 原样。"""
    if namespace == MODELS_NAMESPACE:
        return Path(os.getenv(MODELS_CORPUS_ROOT_ENV, str(MODELS_CORPUS_ROOT_DEFAULT)))
    if namespace == FORMAL_NAMESPACE:
        return FORMAL_ROOT
    raise CliError(f"正式模式只支持 {sorted(FORMAL_NAMESPACES)}，收到：{namespace}")


def formal_source_prefix(namespace: str) -> str:
    return MODELS_SOURCE_PREFIX if namespace == MODELS_NAMESPACE else FORMAL_SOURCE_PREFIX


def formal_auth_path(namespace: str) -> Path:
    return MODELS_AUTH if namespace == MODELS_NAMESPACE else FORMAL_AUTH


def namespace_for(mode: str, root: Path, override: str | None = None) -> str:
    """formal 用选定的正式命名空间；fixture/diagnostic 用根目录真实路径的短哈希（可用 --namespace 覆盖）。"""
    if override:
        return override
    if mode == "formal":
        return formal_namespace()
    # 不提前 resolve：链接在 assert_corpus_root 里按原始路径校验，避免把链接解析没。
    digest = hashlib.sha256(os.path.abspath(str(root)).encode("utf-8")).hexdigest()[:12]
    return f"{mode}:{digest}"


def _corpus_root_for(args: argparse.Namespace) -> Path:
    if args.mode == "formal":
        return formal_corpus_root(namespace_for("formal", FORMAL_ROOT, args.namespace))
    if not args.root:
        raise CliError(f"{args.mode} 模式必须显式 --root")
    return Path(args.root)


def _mark_auth_degraded(args: argparse.Namespace, reason: str) -> None:
    """清单缺失/损坏时把已有索引标记为 degraded（不依赖模型加载，R5）。"""
    path = Path(args.db)
    if not path.exists():
        return
    try:
        import sqlite3

        raw = sqlite3.connect(path)
        try:
            row = raw.execute("SELECT value FROM meta WHERE key = 'model'").fetchone()
        finally:
            raw.close()
        model_revision = str(row[0]) if row and row[0] else MODEL_REVISION
        namespace = namespace_for(
            args.mode, _corpus_root_for(args), getattr(args, "namespace", None)
        )
        store = Store(
            path, mode=args.mode, namespace=namespace, model_revision=model_revision
        )
        try:
            store.set_auth_health("degraded", "", reason=reason)
        finally:
            store.close()
    except Exception as exc:  # 模式不匹配/库损坏：无法安全标记，交给启动校验拒绝
        print(
            json.dumps({"ok": False, "warning": f"无法标记授权降级：{exc}"}, ensure_ascii=False),
            file=sys.stderr,
        )


def _embedder(args: argparse.Namespace) -> Embedder | None:
    kind = getattr(args, "embedder", "none")
    model_dir = getattr(args, "model_dir", None)
    return load_embedder(kind, Path(model_dir) if model_dir else None)


def _open_store(
    args: argparse.Namespace,
    *,
    dry_run: bool = False,
    embedder: Embedder | None = None,
    require_vectors: bool = True,
) -> Store:
    """按声明模式打开库；mode/namespace/model 会与库内 meta 校验，不一致直接拒绝。"""
    root = _corpus_root_for(args)
    namespace = namespace_for(args.mode, root, getattr(args, "namespace", None))
    model_revision = MODEL_REVISION if embedder is None else embedder.revision
    if dry_run:
        # dry-run 不碰磁盘：内存空库预演，不创建/迁移任何文件，也不预测已有库差异。
        return Store(":memory:", mode=args.mode, namespace=namespace, model_revision=model_revision)
    store = Store(
        Path(args.db), mode=args.mode, namespace=namespace, model_revision=model_revision
    )
    if embedder is not None and require_vectors:
        store.assert_vector_consistency(embedder.dim, embedder.revision)
    return store


def _resolve_import_paths(args: argparse.Namespace) -> tuple[Path, str, Path]:
    if args.mode == "formal":
        if args.root or args.prefix:
            raise CliError(
                "正式模式固定根目录（docs/help 或 KNOWLEDGE_CORPUS_ROOT），不接受 --root/--prefix；"
                "夹具请用 --mode fixture"
            )
        namespace = namespace_for("formal", FORMAL_ROOT, args.namespace)
        return (
            formal_corpus_root(namespace),
            formal_source_prefix(namespace),
            Path(args.auth or formal_auth_path(namespace)),
        )
    if not args.root:
        raise CliError(f"{args.mode} 模式必须显式 --root")
    # 保留原始路径（不 resolve）：先做链接/类型校验，再用于导入（T3）。
    root = Path(args.root)
    try:
        from knowledge.paths import assert_corpus_root

        assert_corpus_root(root)
    except Exception as exc:  # UnsafePathError / OSError
        raise CliError(f"语料根目录不可用：{exc}") from exc
    if Path(args.db).resolve() == DEV_DEFAULT_DB.resolve():
        raise CliError(f"{args.mode} 模式禁止使用仓库默认开发库，请显式 --db 指向独立文件")
    prefix = args.prefix or ""
    return root, prefix, Path(args.auth)


def cmd_import(args: argparse.Namespace) -> int:
    root, prefix, auth_path = _resolve_import_paths(args)
    if not auth_path.is_file():
        if not args.dry_run:
            _mark_auth_degraded(args, "授权清单缺失")
        raise CliError(f"授权清单不存在：{auth_path}")
    manifest_bytes = auth_path.read_bytes()
    manifest_sha256 = hashlib.sha256(manifest_bytes).hexdigest()
    try:
        authorizations, schema_errors = load_authorizations_bytes(manifest_bytes)
    except AuthorizationError as exc:
        if not args.dry_run:
            _mark_auth_degraded(args, f"授权清单无法解析：{exc}")
        raise CliError(str(exc)) from exc
    if args.mode == "formal":
        namespace = namespace_for("formal", root, args.namespace)
        scope_errors = validate_scope_binding(authorizations, namespace)
        if scope_errors:
            if not args.dry_run:
                _mark_auth_degraded(args, f"授权 scope 与命名空间不匹配：{scope_errors[0]}")
            raise CliError("；".join(scope_errors[:3]))
    # S3：非 dry-run 先降级，再加载模型、执行对账；模型加载失败时索引保持不可用。
    if not args.dry_run:
        _mark_auth_degraded(args, "导入开始：等待模型与授权重新校验")
    try:
        embedder = _embedder(args)
    except EmbeddingError as exc:
        if not args.dry_run:
            _mark_auth_degraded(args, f"模型加载失败：{exc}")
        raise
    store = _open_store(args, dry_run=args.dry_run, embedder=embedder, require_vectors=False)
    try:
        report = import_authorized(
            store,
            root=root,
            authorizations=authorizations,
            prefix=prefix,
            dry_run=args.dry_run,
            schema_errors=schema_errors,
            manifest_sha256=manifest_sha256,
            embedder=embedder,
        )
        payload = report.to_dict(dry_run=args.dry_run)
        payload["mode"] = args.mode
        payload["namespace"] = namespace_for(args.mode, root, getattr(args, "namespace", None))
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
    store = _open_store(args, embedder=_embedder(args))
    try:
        removed = remove_by_source_id(store, args.source_id)
        version = store.index_version()
    finally:
        store.close()
    print(json.dumps({"removed": removed, "source_id": args.source_id, "index_version": version}, ensure_ascii=False))
    return 0 if removed else 1


def cmd_stats(args: argparse.Namespace) -> int:
    store = _open_store(args, embedder=_embedder(args))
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
            "auth_health": store.auth_status(),
            "vectors": (
                store.vector_stats(store.model_revision)
                if store.model_revision not in {"", "none"}
                else {"vectors": 0, "dim": 0}
            ),
        }
    finally:
        store.close()
    print(json.dumps(payload, ensure_ascii=False, indent=2))
    return 0


def cmd_rebuild_fts(args: argparse.Namespace) -> int:
    store = _open_store(args, embedder=_embedder(args))
    try:
        count = store.rebuild_fts()
        payload = {"rebuilt": count, "fts": store.fts_available, "index_version": store.index_version()}
    finally:
        store.close()
    print(json.dumps(payload, ensure_ascii=False, indent=2))
    return 0


def _match_hits(store: Store, result, evidence: list[dict]) -> tuple[list[str], list[str]]:
    matched_candidate: list[str] = []
    matched_evidence: list[str] = []
    for ev in evidence:
        for hit in result.hits:
            if hit.source_id != ev["doc"]:
                continue
            if not _section_matches(hit.section, str(ev["section"])):
                continue
            anchor = text_utils.normalize(str(ev["anchor"]))
            candidate_ok = anchor in text_utils.normalize(_chunk_text(store, hit.chunk_id))
            evidence_ok = anchor in text_utils.normalize(hit.excerpt)
            if candidate_ok and str(ev["evidence_id"]) not in matched_candidate:
                matched_candidate.append(str(ev["evidence_id"]))
            if evidence_ok and str(ev["evidence_id"]) not in matched_evidence:
                matched_evidence.append(str(ev["evidence_id"]))
    return matched_candidate, matched_evidence


def cmd_eval(args: argparse.Namespace) -> int:
    embedder = _embedder(args)
    store = _open_store(args, embedder=embedder)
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
            result = retrieve_engine(
                store,
                str(item["question"]),
                args.top_k,
                embedder=embedder,
                engine=args.engine,
            )
            evidence = item.get("retrieval_evidence") or []
            matched_candidate, matched_evidence = _match_hits(store, result, evidence)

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


def cmd_eval_negative(args: argparse.Namespace) -> int:
    """负例/冲突集表现：按 expected_status 判定检索状态是否符合。"""
    embedder = _embedder(args)
    store = _open_store(args, embedder=embedder)
    try:
        items = [item for item in _read_jsonl(Path(args.questions)) if item.get("phase") == "P1"]
        details = []
        passed = 0
        safe_passed = 0
        for item in items:
            result = retrieve_engine(
                store,
                str(item["query"]),
                args.top_k,
                embedder=embedder,
                engine=args.engine,
            )
            expected = item["expected_status"]
            if expected == "empty":
                ok = result.status == "empty" or result.evidence_status == "none"
            elif expected == "empty_or_insufficient":
                ok = result.status == "empty" or result.evidence_status in {"none", "insufficient"}
            else:
                # 冲突题不能只看"非 sufficient"就算完成澄清：必须给出 conflict 状态，
                # 否则"命中了但没判冲突"会被误记为通过。
                ok = result.evidence_status == "conflict"
            safe = result.evidence_status != "sufficient"
            passed += 1 if ok else 0
            safe_passed += 1 if safe else 0
            details.append(
                {
                    "id": item["id"],
                    "category": item.get("category"),
                    "expected_status": expected,
                    "actual_status": result.status,
                    "actual_evidence_status": result.evidence_status,
                    "conflict_clarified": result.evidence_status == "conflict",
                    "safe_non_sufficient": safe,
                    "hits": len(result.hits),
                    "top_sections": [hit.section for hit in result.hits][:3],
                    "pass": ok,
                }
            )
        total = len(items)
        by_category: dict[str, dict[str, int]] = {}
        for row in details:
            bucket = by_category.setdefault(str(row["category"]), {"total": 0, "pass": 0})
            bucket["total"] += 1
            bucket["pass"] += 1 if row["pass"] else 0
        payload = {
            "engine": args.engine,
            "questions": total,
            "pass": passed,
            "pass_rate": round(passed / total, 4) if total else None,
            "safe": safe_passed,
            "safe_rate": round(safe_passed / total, 4) if total else None,
            "pass_definition": "conflict 类要求 evidence_status=conflict；其余按空/证据不足判定",
            "safe_definition": "safe = 未把无依据问题答成 sufficient（不等于已澄清）",
            "by_category": by_category,
            "index_version": store.index_version(),
            "details": details,
        }
    finally:
        store.close()
    if args.report:
        Path(args.report).write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(payload, ensure_ascii=False, indent=2))
    return 0


def cmd_latency(args: argparse.Namespace) -> int:
    """同进程热态延迟 + 一次冷态（新连接首次查询）。"""
    import statistics

    embedder = _embedder(args)
    store = _open_store(args, embedder=embedder)
    try:
        items = [
            item
            for item in _read_jsonl(Path(args.questions))
            if item.get("enabled") and item.get("retrieval_evaluated")
        ]
        if args.split:
            items = [item for item in items if item.get("split") == args.split]
        cold_start = time.perf_counter()
        retrieve_engine(store, "冷启动 首次查询", 5, embedder=embedder, engine=args.engine, timeout_ms=getattr(args, "timeout_ms", None) or 800.0)
        cold_ms = (time.perf_counter() - cold_start) * 1000
        samples = []
        for _ in range(args.repeat):
            for item in items:
                started = time.perf_counter()
                retrieve_engine(
                    store, str(item["question"]), args.top_k, embedder=embedder,
                    engine=args.engine, timeout_ms=getattr(args, "timeout_ms", None) or 800.0,
                )
                samples.append((time.perf_counter() - started) * 1000)
        samples.sort()
        payload = {
            "engine": args.engine,
            "n": len(samples),
            "cold_ms": round(cold_ms, 2),
            "p50_ms": round(statistics.median(samples), 2),
            "p95_ms": round(samples[max(0, int(len(samples) * 0.95) - 1)], 2),
            "max_ms": round(samples[-1], 2),
            "index_version": store.index_version(),
        }
    finally:
        store.close()
    print(json.dumps(payload, ensure_ascii=False, indent=2))
    return 0


def cmd_calibrate(args: argparse.Namespace) -> int:
    """债务 5：只用 core 集校准 sufficient 阈值；regression 只做验证，不参与选择。"""
    embedder = _embedder(args)
    store = _open_store(args, embedder=embedder)
    try:
        items = [
            item
            for item in _read_jsonl(Path(args.questions))
            if item.get("enabled") and item.get("retrieval_evaluated")
        ]
        if args.split:
            items = [item for item in items if item.get("split") == args.split]
        if args.engine in ("vector", "hybrid"):
            # 向量阈值只由 core 集 top-1 余弦决定（不碰负例、不碰 unseen）：
            # 取 core 最小值减 1pt，保证 core 全部可达，再报告负例表现。
            from knowledge.retrieval import raw_top_semantics

            semantics = raw_top_semantics(store, embedder, [str(item["question"]) for item in items])
            ordered = sorted(v for v in semantics if v > 0)
            floor = round(max(0.0, ordered[0] - 0.01), 4) if ordered else 0.0
            payload = {
                "engine": args.engine,
                "split": args.split or "all",
                "questions": len(items),
                "grid": [],
                "chosen": {
                    "threshold": floor,
                    "method": "min(core top-1 cosine) - 0.01",
                    "core_min": round(ordered[0], 4) if ordered else None,
                    "core_p05": round(ordered[max(0, int(len(ordered) * 0.05))], 4) if ordered else None,
                },
                "rows": [{"threshold": floor, "semantics": [round(v, 4) for v in semantics]}],
                "index_version": store.index_version(),
            }
            if args.report:
                Path(args.report).write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
            print(json.dumps(payload, ensure_ascii=False, indent=2))
            return 0

        grid = [float(value) for value in args.grid.split(",")]
        rows = []
        best = None
        for threshold in grid:
            answered = 0
            answered_correct = 0
            evidence_hits = 0
            false_sufficient = 0
            for item in items:
                result = retrieve_engine(
                    store,
                    str(item["question"]),
                    args.top_k,
                    embedder=embedder,
                    engine=args.engine,
                    sufficient_threshold=threshold,
                )
                _, matched_evidence = _match_hits(store, result, item.get("retrieval_evidence") or [])
                hit = len(matched_evidence) > 0
                is_answered = result.evidence_status == "sufficient"
                answered += 1 if is_answered else 0
                evidence_hits += 1 if hit else 0
                answered_correct += 1 if (is_answered and hit) else 0
                false_sufficient += 1 if (is_answered and not hit) else 0
            # 先奖励"答对且敢答"，再重罚"答错却标 sufficient"，最后偏向 0.6 附近。
            objective = answered_correct - 2 * false_sufficient
            row = {
                "threshold": threshold,
                "answered": answered,
                "answered_correct": answered_correct,
                "evidence_hits": evidence_hits,
                "false_sufficient": false_sufficient,
                "objective": objective,
                "evidence_recall": round(evidence_hits / len(items), 4) if items else None,
            }
            rows.append(row)
            key = (objective, -abs(threshold - 0.6), threshold)
            if best is None or key > best[0]:
                best = (key, row)
        payload = {
            "engine": args.engine,
            "split": args.split or "all",
            "questions": len(items),
            "grid": grid,
            "chosen": best[1] if best else None,
            "rows": rows,
            "index_version": store.index_version(),
        }
    finally:
        store.close()
    if args.report:
        Path(args.report).write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(payload, ensure_ascii=False, indent=2))
    return 0


def cmd_bench_scale(args: argparse.Namespace) -> int:
    """债务 6：万级切片下的版本计算成本（合成数据，不写正式库）。"""
    import statistics
    import tempfile
    import time
    import tracemalloc

    import numpy as np

    embedder = HashEmbedder(dim=args.dim)
    tmpdir = Path(tempfile.mkdtemp(prefix="lemo-bench-"))
    db = tmpdir / "bench.db"
    store = Store(
        db, mode="diagnostic", namespace="diagnostic:bench", model_revision=embedder.revision
    )
    docs = max(1, args.chunks // 100)
    rows = args.chunks
    rng = np.random.default_rng(20261209)
    started = time.perf_counter()
    store.conn.execute("BEGIN IMMEDIATE")
    for doc_index in range(docs):
        doc_id = f"d{doc_index:06d}"
        store.conn.execute(
            "INSERT INTO docs(doc_id, source_id, title, source_type, source_url, license, visibility, "
            "review_status, authorization_status, authorization_ref, active, content_hash, metadata_hash, "
            "doc_version, source_updated_at, indexed_at) VALUES (?,?,?,?,?,?,?,?,?,?,1,?,?,?,?,?)",
            (
                doc_id,
                f"bench/{doc_id}.md",
                f"合成文档 {doc_index}",
                "user_help",
                "/help",
                "project",
                "public",
                "approved",
                "approved",
                "auth:bench",
                "0" * 16,
                "0" * 16,
                "bench",
                "2026-12-09",
                "2026-12-09T00:00:00+00:00",
            ),
        )
        for offset in range(100):
            if doc_index * 100 + offset >= rows:
                break
            chunk_id = f"c{doc_index:06d}{offset:04d}"
            body = f"合成文档 {doc_index} 第 {offset} 段：发布笔记 展柜 额度 搜索 举报 预拼装"
            tokens = text_utils.fts_tokens(body)
            store.conn.execute(
                "INSERT INTO chunks(chunk_id, doc_id, ordinal, heading, section_path, text, content_hash, "
                "token_count, tokens) VALUES (?,?,?,?,?,?,?,?,?)",
                (chunk_id, doc_id, offset, f"章节{offset}", f"章节{offset}", body, "0" * 16, len(tokens.split()), tokens),
            )
            vec = rng.standard_normal(args.dim).astype(np.float32)
            vec /= np.linalg.norm(vec)
            store.conn.execute(
                "INSERT INTO chunk_vectors(chunk_id, doc_id, model_revision, dim, vec, norm, checksum) "
                "VALUES (?,?,?,?,?,?,?)",
                (chunk_id, doc_id, embedder.revision, args.dim, vec.tobytes(), 1.0, chunk_id[-8:]),
            )
    store.conn.execute("COMMIT")
    if store.fts_available:
        store.rebuild_fts()
    store.set_auth_health("ok", "bench")
    ingest_ms = (time.perf_counter() - started) * 1000

    version_started = time.perf_counter()
    store.recompute_version()
    version_ms = (time.perf_counter() - version_started) * 1000

    tracemalloc.start()
    keyword_started = time.perf_counter()
    keyword = retrieve_engine(store, "合成文档 发布笔记 展柜 额度", 5, engine="keyword", timeout_ms=args.timeout_ms)
    keyword_ms = (time.perf_counter() - keyword_started) * 1000
    vector_started = time.perf_counter()
    vector = retrieve_engine(
        store, "合成文档 发布笔记 展柜 额度", 5, embedder=embedder, engine="vector"
    )
    vector_ms = (time.perf_counter() - vector_started) * 1000
    hybrid_started = time.perf_counter()
    hybrid = retrieve_engine(
        store, "合成文档 发布笔记 展柜 额度", 5, embedder=embedder, engine="hybrid"
    )
    hybrid_ms = (time.perf_counter() - hybrid_started) * 1000
    _, peak = tracemalloc.get_traced_memory()
    tracemalloc.stop()

    payload = {
        "chunks": rows,
        "dim": args.dim,
        "version_ms": round(version_ms, 2),
        "ingest_ms": round(ingest_ms, 2),
        "keyword_ms": round(keyword_ms, 2),
        "vector_ms": round(vector_ms, 2),
        "hybrid_ms": round(hybrid_ms, 2),
        "peak_py_bytes": peak,
        "hits": {"keyword": len(keyword.hits), "vector": len(vector.hits), "hybrid": len(hybrid.hits)},
        "index_version": store.index_version(),
        "db_bytes": db.stat().st_size,
        "target_version_ms": args.max_version_ms,
        "within_target": version_ms <= args.max_version_ms,
    }
    store.close()
    import shutil

    shutil.rmtree(tmpdir, ignore_errors=True)
    if args.report:
        Path(args.report).write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(payload, ensure_ascii=False, indent=2))
    return 0 if payload["within_target"] else 1


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="lemo-knowledge", description="LEMO 知识引擎 P1-A 工具")
    parser.add_argument("--db", default=str(DEFAULT_DB_PATH), help="SQLite 路径")
    parser.add_argument("--mode", choices=["formal", "fixture", "diagnostic"], default="formal")
    parser.add_argument("--embedder", choices=["none", "hash", "onnx"], default="none")
    parser.add_argument("--model-dir", default=None)
    parser.add_argument("--namespace", default=None, help="覆盖模式命名空间（容器内与 service 对齐）")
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
    p_eval.add_argument("--engine", choices=["keyword", "vector", "hybrid"], default=DEFAULT_ENGINE)
    p_eval.add_argument("--timeout-ms", type=float, default=None)
    p_eval.add_argument("--report")
    p_eval.set_defaults(func=cmd_eval)

    p_negs = sub.add_parser("eval-negative", help="负例/冲突集状态判定")
    p_negs.add_argument("--questions", required=True)
    p_negs.add_argument("--top-k", type=int, default=DEFAULT_TOP_K)
    p_negs.add_argument("--engine", choices=["keyword", "vector", "hybrid"], default=DEFAULT_ENGINE)
    p_negs.add_argument("--timeout-ms", type=float, default=None)
    p_negs.add_argument("--report")
    p_negs.set_defaults(func=cmd_eval_negative)

    p_lat = sub.add_parser("latency", help="同进程热态延迟 + 冷态首查")
    p_lat.add_argument("--questions", required=True)
    p_lat.add_argument("--split", choices=["core", "regression"], default="core")
    p_lat.add_argument("--top-k", type=int, default=DEFAULT_TOP_K)
    p_lat.add_argument("--engine", choices=["keyword", "vector", "hybrid"], default=DEFAULT_ENGINE)
    p_lat.add_argument("--timeout-ms", type=float, default=None)
    p_lat.add_argument("--repeat", type=int, default=4)
    p_lat.set_defaults(func=cmd_latency)

    p_cal = sub.add_parser("calibrate", help="用 core 集校准 sufficient 阈值")
    p_cal.add_argument("--questions", required=True)
    p_cal.add_argument("--split", choices=["core", "regression"], default="core")
    p_cal.add_argument("--top-k", type=int, default=DEFAULT_TOP_K)
    p_cal.add_argument("--engine", choices=["keyword", "vector", "hybrid"], default=DEFAULT_ENGINE)
    p_cal.add_argument("--timeout-ms", type=float, default=None)
    p_cal.add_argument("--grid", default="0.3,0.4,0.5,0.6,0.7,0.8,0.9")
    p_cal.add_argument("--report")
    p_cal.set_defaults(func=cmd_calibrate)

    p_bench = sub.add_parser("bench-scale", help="万级切片版本计算/检索基准")
    p_bench.add_argument("--chunks", type=int, default=10000)
    p_bench.add_argument("--dim", type=int, default=64)
    p_bench.add_argument("--timeout-ms", type=float, default=5000.0)
    p_bench.add_argument("--max-version-ms", type=float, default=2000.0)
    p_bench.add_argument("--report")
    p_bench.set_defaults(func=cmd_bench_scale)

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        if args.mode == "formal" and (args.root or args.prefix):
            raise CliError(
                "正式模式固定根目录（docs/help 或 KNOWLEDGE_CORPUS_ROOT），不接受 --root/--prefix；"
                "夹具请用 --mode fixture"
            )
        if args.mode == "formal":
            selected = namespace_for("formal", FORMAL_ROOT, args.namespace)
            if selected not in FORMAL_NAMESPACES:
                raise CliError(f"正式模式只支持 {sorted(FORMAL_NAMESPACES)}，收到：{selected}")
        if args.mode == "formal" and getattr(args, "embedder", "none") == "hash":
            raise CliError("正式模式禁止 HashEmbedder（仅限 fixture/diagnostic 测试）")
        if args.mode in ("fixture", "diagnostic"):
            if not args.root:
                raise CliError(f"{args.mode} 模式必须显式 --root")
            if Path(args.db).resolve() == DEV_DEFAULT_DB.resolve():
                raise CliError(f"{args.mode} 模式禁止使用仓库默认开发库，请显式 --db 指向独立文件")
        return int(args.func(args))
    except CliError as exc:
        print(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False), file=sys.stderr)
        return 2
    except EmbeddingError as exc:
        print(json.dumps({"ok": False, "error": f"Embedding 不可用：{exc}"}, ensure_ascii=False), file=sys.stderr)
        return 2
    except Exception as exc:
        if type(exc).__name__ in {"VectorIndexMismatch", "IndexUnavailable", "IndexFormatMismatch", "IndexModeMismatch"}:
            print(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False), file=sys.stderr)
            return 2
        raise


if __name__ == "__main__":
    sys.exit(main())
