"""G13 独立验收执行器（一次性跑题，只收集原始证据，不判分、不整改）。

复用说明：G13（第一轮）与 G13-b（第二轮）共用本执行器；轮次差异通过环境变量覆盖：
- LEMO_G13_QUESTIONS  题集路径
- LEMO_G13_SHA        题集 SHA-256
- LEMO_G13_COUNT      题数
- LEMO_G13_HEAD       冻结 HEAD
- LEMO_G13_OUT        输出目录
- LEMO_G13_PORT       formal API 端口
- LEMO_G13_LABEL      轮次标签（写入 summary）

约束（脚本刻意不做的事）：不修改题干、不重排、不挑选、不生成参考答案、不修改检索逻辑；
每题只发一次请求；失败/超时/低分一律保留；不由脚本判分。
"""

from __future__ import annotations

import hashlib
import json
import os
import pathlib
import subprocess
import sys
import time
import urllib.error
import urllib.request

SVC = pathlib.Path(__file__).resolve().parents[1]
REPO = SVC.parents[1]
MODELS = pathlib.Path(os.getenv("LEMO_MODELS_ROOT", r"E:\LEMO-models"))
MODEL = MODELS / "bge-small-zh-v1.5"
FORMAL_DB = pathlib.Path(
    os.getenv("LEMO_FORMAL_DB", str(pathlib.Path(os.getenv("TEMP", "/tmp")) / "lemo-formal" / "formal.db"))
)

LABEL = os.getenv("LEMO_G13_LABEL", "G13-b")
QUESTIONS = pathlib.Path(os.getenv("LEMO_G13_QUESTIONS", r"E:\Donland\LEMO_G13b_unseen_questions.jsonl"))
OUT = pathlib.Path(
    os.getenv(
        "LEMO_G13_OUT",
        str(REPO / "docs/audit/experiments/p1b-g13b-unseen-2026-12-09"),
    )
)
PORT = int(os.getenv("LEMO_G13_PORT", "18096"))
BASE = f"http://127.0.0.1:{PORT}"

EXPECTED = {
    "head": os.getenv("LEMO_G13_HEAD", "bf068157d0b4a832f0217f8207302b9082024f39"),
    "docs": 20,
    "chunks": 59,
    "vectors": 59,
    "corpus_fingerprint": "16da05000a9a070faebe6a74dc382eaef51a76b72941e4b6a66de6bad68557e1",
    "model_revision": "bge-small-zh-v1.5-torch2.6.0-opset17-fp32-97089b2e0cca",
    "config_version": "v4",
    "config_fingerprint": os.getenv(
        "LEMO_G13_CONFIG_SHA", "fbcaa872c8350b23b87d30248967da2844c5f6c7cb53ea942b04df460d43f601"
    ),
    "index_version": "idx2.bge-small-zh-v1.5-torch2.6.0-opset17-fp32-97089b2e0cca.38461df4.27fa725384142536",
    "questions_sha256": os.getenv(
        "LEMO_G13_SHA", "c3ce1e851cb37cd9fd51b8407fd0360ab41e1a4614f31cd098131257122e48d4"
    ),
    "questions_count": int(os.getenv("LEMO_G13_COUNT", "24")),
    "permission_rule": "perm-v2",
    "compatibility_rule": "compat-v1",
}

ENV = {
    "KNOWLEDGE_DB": str(FORMAL_DB),
    "KNOWLEDGE_MODE": "formal",
    "KNOWLEDGE_NAMESPACE": "docs/help",
    "KNOWLEDGE_EMBEDDER": "onnx",
    "KNOWLEDGE_MODEL_DIR": str(MODEL),
    "KNOWLEDGE_ENGINE": "hybrid",
    "PYTHONIOENCODING": "utf-8",
    "PYTHONPATH": str(SVC),
}


def sha256(path: pathlib.Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def corpus_fingerprint() -> str:
    lines = []
    for path in sorted((REPO / "docs/help").glob("*.md")):
        lines.append(f"{path.name}\t{sha256(path)}")
    return hashlib.sha256("\n".join(lines).encode("utf-8")).hexdigest()


def git_head() -> str:
    return subprocess.run(
        ["git", "rev-parse", "HEAD"], cwd=REPO, capture_output=True, text=True
    ).stdout.strip()


def freeze_check() -> dict:
    """逐项核对冻结值；任何不一致返回 problems（调用方据此 BLOCKED）。"""
    problems: list[str] = []
    head = git_head()
    if head != EXPECTED["head"]:
        problems.append(f"HEAD {head} ≠ {EXPECTED['head']}")

    corpus_fp = corpus_fingerprint()
    if corpus_fp != EXPECTED["corpus_fingerprint"]:
        problems.append(f"语料指纹 {corpus_fp} ≠ {EXPECTED['corpus_fingerprint']}")

    questions_hash = sha256(QUESTIONS)
    if questions_hash != EXPECTED["questions_sha256"]:
        problems.append(f"题集哈希 {questions_hash} ≠ {EXPECTED['questions_sha256']}")

    rows = [json.loads(line) for line in QUESTIONS.read_text(encoding="utf-8").splitlines() if line.strip()]
    if len(rows) != EXPECTED["questions_count"]:
        problems.append(f"题数 {len(rows)} ≠ {EXPECTED['questions_count']}")

    sys.path.insert(0, str(SVC))
    from knowledge import frozen
    from knowledge.embedding import OnnxEmbedder
    from knowledge.intent import PERMISSION_RULE_VERSION
    from knowledge.store import Store

    if frozen.RETRIEVAL_CONFIG_VERSION != EXPECTED["config_version"]:
        problems.append(f"配置版本 {frozen.RETRIEVAL_CONFIG_VERSION} ≠ {EXPECTED['config_version']}")
    fingerprint = frozen.config_fingerprint()["retrieval_config_sha256"]
    if fingerprint != EXPECTED["config_fingerprint"]:
        problems.append(f"配置指纹 {fingerprint} ≠ {EXPECTED['config_fingerprint']}")
    if PERMISSION_RULE_VERSION != EXPECTED["permission_rule"]:
        problems.append(f"权限规则 {PERMISSION_RULE_VERSION} ≠ {EXPECTED['permission_rule']}")

    embedder = OnnxEmbedder(MODEL)
    if embedder.revision != EXPECTED["model_revision"]:
        problems.append(f"模型 revision {embedder.revision} ≠ {EXPECTED['model_revision']}")
    store = Store(FORMAL_DB, mode="formal", namespace="docs/help", model_revision=embedder.revision)
    try:
        stats = store.stats()
        auth = store.auth_status()
        index_version = store.index_version()
        docs = stats["docs"]
        chunks = stats["chunks"]
        vectors = store.vector_stats(embedder.revision)
    finally:
        store.close()
    if docs != EXPECTED["docs"]:
        problems.append(f"docs {docs} ≠ {EXPECTED['docs']}")
    if chunks != EXPECTED["chunks"]:
        problems.append(f"chunks {chunks} ≠ {EXPECTED['chunks']}")
    if vectors["vectors"] != EXPECTED["vectors"]:
        problems.append(f"vectors {vectors['vectors']} ≠ {EXPECTED['vectors']}")
    if index_version != EXPECTED["index_version"]:
        problems.append(f"index_version {index_version} ≠ {EXPECTED['index_version']}")
    if auth["health"] != "ok":
        problems.append(f"授权健康 {auth['health']}")

    return {
        "suite": LABEL,
        "checked_at": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "problems": problems,
        "observed": {
            "head": head,
            "corpus_fingerprint": corpus_fp,
            "documents": docs,
            "chunks": chunks,
            "vectors": vectors,
            "model_revision": embedder.revision,
            "config_version": frozen.RETRIEVAL_CONFIG_VERSION,
            "config_fingerprint": fingerprint,
            "permission_rule": PERMISSION_RULE_VERSION,
            "index_version": index_version,
            "auth_health": auth,
            "questions_sha256": questions_hash,
            "questions_count": len(rows),
            "formal_db": str(FORMAL_DB),
        },
    }


def get_json(path: str) -> dict:
    with urllib.request.urlopen(BASE + path, timeout=30) as response:
        return json.loads(response.read())


def post_query(query: str) -> dict:
    body = json.dumps({"query": query, "top_k": 5}, ensure_ascii=False).encode("utf-8")
    request = urllib.request.Request(
        BASE + "/v1/retrieve", data=body, headers={"Content-Type": "application/json"}
    )
    started = time.perf_counter()
    record: dict[str, object] = {}
    try:
        with urllib.request.urlopen(request, timeout=120) as response:
            raw = response.read()
            record["http_status"] = response.status
            record["response_json"] = json.loads(raw)
    except urllib.error.HTTPError as exc:
        raw = exc.read()
        record["http_status"] = exc.code
        try:
            record["response_json"] = json.loads(raw)
        except Exception:  # noqa: BLE001
            record["response_raw"] = raw.decode("utf-8", "replace")[:2000]
    except Exception as exc:  # noqa: BLE001
        record["http_status"] = None
        record["exception"] = f"{type(exc).__name__}: {exc}"
    record["elapsed_ms"] = round((time.perf_counter() - started) * 1000, 2)
    return record


def start_api() -> subprocess.Popen[str]:
    env = {**os.environ, **ENV}
    return subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "--factory", "knowledge.api:create_app",
         "--host", "127.0.0.1", "--port", str(PORT), "--log-level", "warning"],
        cwd=str(SVC), env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
    )


def wait_health(timeout: float = 180) -> dict:
    deadline = time.time() + timeout
    last: str = ""
    while time.time() < deadline:
        try:
            return get_json("/healthz")
        except Exception as exc:  # noqa: BLE001
            last = f"{type(exc).__name__}: {exc}"
            time.sleep(1)
    raise RuntimeError(f"API 未就绪：{last}")


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    check = freeze_check()
    (OUT / "frozen-check.json").write_text(
        json.dumps(check, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    if check["problems"]:
        (OUT / "unseen-run-summary.json").write_text(
            json.dumps(
                {"suite": LABEL, "status": "BLOCKED", "problems": check["problems"],
                 "observed": check["observed"]},
                ensure_ascii=False, indent=2,
            ),
            encoding="utf-8",
        )
        print("BLOCKED", json.dumps(check["problems"], ensure_ascii=False, indent=2))
        return 2

    rows = [json.loads(line) for line in QUESTIONS.read_text(encoding="utf-8").splitlines() if line.strip()]
    api = start_api()
    results: list[dict] = []
    before: dict = {}
    after: dict = {}
    try:
        before = wait_health()
        (OUT / "unseen-health-before.json").write_text(
            json.dumps(before, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        for index, row in enumerate(rows, start=1):
            outcome = post_query(str(row["query"]))
            payload = outcome.get("response_json") or {}
            hits = payload.get("hits") or []
            results.append(
                {
                    "seq": index,
                    "id": row["id"],
                    "query": row["query"],
                    "http_status": outcome.get("http_status"),
                    "elapsed_ms": outcome.get("elapsed_ms"),
                    "index_version": payload.get("index_version"),
                    "status": payload.get("status"),
                    "evidence_status": payload.get("evidence_status"),
                    "message": payload.get("message"),
                    "clarify_prompt": payload.get("clarify_prompt"),
                    "boundary_note": payload.get("boundary_note"),
                    "hit_count": len(hits),
                    "hits": [
                        {
                            "chunk_id": hit.get("chunk_id"),
                            "doc_id": hit.get("doc_id"),
                            "source_id": hit.get("source_id"),
                            "section": hit.get("section"),
                            "excerpt": hit.get("excerpt"),
                            "score": hit.get("score"),
                            "keyword_score": hit.get("keyword_score"),
                            "vector_score": hit.get("vector_score"),
                            "rank_keyword": hit.get("rank_keyword"),
                            "rank_vector": hit.get("rank_vector"),
                            "matched_terms": hit.get("matched_terms"),
                        }
                        for hit in hits
                    ],
                    "exception": outcome.get("exception"),
                    "response_json": outcome.get("response_json"),
                    "response_raw": outcome.get("response_raw"),
                }
            )
            time.sleep(0.2)
        after = get_json("/healthz")
        (OUT / "unseen-health-after.json").write_text(
            json.dumps(after, ensure_ascii=False, indent=2), encoding="utf-8"
        )
    finally:
        api.terminate()
        try:
            api.wait(timeout=30)
        except subprocess.TimeoutExpired:
            api.kill()

    with (OUT / "unseen-results.jsonl").open("w", encoding="utf-8") as handle:
        for item in results:
            handle.write(json.dumps(item, ensure_ascii=False) + "\n")

    ok = [item for item in results if item.get("http_status") == 200]
    elapsed = sorted(item["elapsed_ms"] for item in results if item.get("elapsed_ms") is not None)
    status_counts: dict[str, int] = {}
    for item in results:
        key = str(item.get("evidence_status"))
        status_counts[key] = status_counts.get(key, 0) + 1

    def pct(values: list[float], q: float) -> float | None:
        if not values:
            return None
        idx = max(0, min(len(values) - 1, int(len(values) * q) - 1))
        return round(values[idx], 2)

    summary = {
        "suite": f"{LABEL} unseen（独立审查方提供，{EXPECTED['questions_count']} 题，一次性执行）",
        "executed_at": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "endpoint": f"{BASE}/v1/retrieve",
        "top_k": 5,
        "requests_per_question": 1,
        "freeze": {
            "head": EXPECTED["head"],
            "corpus_fingerprint": EXPECTED["corpus_fingerprint"],
            "documents": EXPECTED["docs"],
            "chunks": EXPECTED["chunks"],
            "vectors": EXPECTED["vectors"],
            "model": "BAAI/bge-small-zh-v1.5",
            "model_revision": EXPECTED["model_revision"],
            "retrieval_config": f"Hybrid {EXPECTED['config_version']}",
            "config_fingerprint": EXPECTED["config_fingerprint"],
            "permission_rule": EXPECTED["permission_rule"],
            "compatibility_rule": EXPECTED["compatibility_rule"],
            "index_version": EXPECTED["index_version"],
            "questions_sha256": EXPECTED["questions_sha256"],
            "questions_count": EXPECTED["questions_count"],
            "verified": check["observed"],
            "problems": [],
        },
        "counts": {
            "total": len(results),
            "http_200": len(ok),
            "http_error": len(results) - len(ok),
            "exception": sum(1 for item in results if item.get("exception")),
        },
        "evidence_status_counts": status_counts,
        "clarify_prompt_present": sum(1 for item in results if item.get("clarify_prompt")),
        "boundary_note_present": sum(1 for item in results if item.get("boundary_note")),
        "latency_ms": {
            "p50": pct(elapsed, 0.50),
            "p95": pct(elapsed, 0.95),
            "max": round(max(elapsed), 2) if elapsed else None,
            "min": round(min(elapsed), 2) if elapsed else None,
        },
        "health_before": {
            "status": before.get("status"),
            "index_version": before.get("index_version"),
            "retrieval_engine": before.get("retrieval_engine"),
            "retrieval_config_version": before.get("retrieval_config_version"),
            "retrieval_config_sha256": before.get("retrieval_config_sha256"),
            "retrieval_config_frozen": before.get("retrieval_config_frozen"),
        },
        "health_after": {
            "status": after.get("status"),
            "index_version": after.get("index_version"),
            "retrieval_engine": after.get("retrieval_engine"),
            "retrieval_config_version": after.get("retrieval_config_version"),
            "retrieval_config_sha256": after.get("retrieval_config_sha256"),
            "retrieval_config_frozen": after.get("retrieval_config_frozen"),
        },
        "judging": "本文件不做判分；召回/正确性由独立审查方按原题集判定。",
        "not_done": [
            "未生成参考答案", "未修改题干或顺序", "未针对结果整改", "未重复使用题集",
            "未调用生成式模型 API", "未使用生产密钥", "未合并/部署/进入 P2",
        ],
    }
    (OUT / "unseen-run-summary.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    manifest = {
        "suite": LABEL,
        "files": {
            name: sha256(OUT / name)
            for name in (
                "unseen-results.jsonl",
                "unseen-health-before.json",
                "unseen-health-after.json",
                "unseen-run-summary.json",
                "frozen-check.json",
            )
        },
        "questions_source": {
            "path": str(QUESTIONS),
            "sha256": EXPECTED["questions_sha256"],
            "count": EXPECTED["questions_count"],
            "note": "题集由独立审查方提供；本目录只保存原始响应与清单，不做判分。",
        },
    }
    (OUT / "unseen-manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(json.dumps({k: summary[k] for k in ("suite", "counts", "evidence_status_counts",
                                              "boundary_note_present", "latency_ms")},
                     ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
