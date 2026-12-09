"""G13 独立验收：一次性跑 24 道 unseen 题，只收集原始证据，不做任何整改。

约束（本脚本刻意不做的事）：
- 不修改题干、不重排、不挑选、不生成参考答案；
- 不修改模型/参数/切片/语料/授权/兼容性规则/检索代码；
- 每题只发一次请求；失败/超时/低分一律保留；
- 不由本脚本判分。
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
FORMAL_DB = pathlib.Path(os.getenv("LEMO_FORMAL_DB", str(pathlib.Path(os.getenv("TEMP", "/tmp")) / "lemo-formal" / "formal.db")))
QUESTIONS = pathlib.Path(os.getenv("LEMO_G13_QUESTIONS", r"E:\Donland\LEMO_G13_unseen_questions.jsonl"))
OUT = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else REPO / "docs/audit/experiments/p1b-g13-unseen-2026-12-09"
PORT = 18095
BASE = f"http://127.0.0.1:{PORT}"

EXPECTED = {
    "head": "4efe93be077024d32733b8ff3646d9177ac593ff",
    "docs": 20,
    "chunks": 59,
    "vectors": 59,
    "corpus_fingerprint": "16da05000a9a070faebe6a74dc382eaef51a76b72941e4b6a66de6bad68557e1",
    "model_revision": "bge-small-zh-v1.5-torch2.6.0-opset17-fp32-97089b2e0cca",
    "config_fingerprint": "c0e54c67a6026a52b57a528996f77c2ef3c9b45035c4a777aff0d6e282563c34",
    "index_version": "idx2.bge-small-zh-v1.5-torch2.6.0-opset17-fp32-97089b2e0cca.38461df4.27fa725384142536",
    "questions_sha256": "07f08a8f040ec154648411c102d5f5ea8f76f38b034933fb9752ec8b4c814c8d",
    "questions_count": 24,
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

    # 库内事实
    sys.path.insert(0, str(SVC))
    from knowledge.embedding import OnnxEmbedder
    from knowledge.store import Store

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
        "problems": problems,
        "observed": {
            "head": head,
            "corpus_fingerprint": corpus_fp,
            "questions_sha256": questions_hash,
            "questions_count": len(rows),
            "model_revision": embedder.revision,
            "docs": docs,
            "chunks": chunks,
            "vectors": vectors,
            "index_version": index_version,
            "auth_health": auth,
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
    if check["problems"]:
        (OUT / "unseen-run-summary.json").write_text(
            json.dumps(
                {"status": "BLOCKED", "problems": check["problems"], "observed": check["observed"]},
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
        "suite": "G13 unseen（独立审查方提供，24 题，一次性执行）",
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
            "retrieval_config": "Hybrid v2",
            "config_fingerprint": EXPECTED["config_fingerprint"],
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
        "latency_ms": {
            "p50": pct(elapsed, 0.50),
            "p95": pct(elapsed, 0.95),
            "max": round(max(elapsed), 2) if elapsed else None,
            "min": round(min(elapsed), 2) if elapsed else None,
        },
        "health_before": {"status": before.get("status"), "index_version": before.get("index_version"),
                          "retrieval_engine": before.get("retrieval_engine"),
                          "retrieval_config_sha256": before.get("retrieval_config_sha256"),
                          "retrieval_config_frozen": before.get("retrieval_config_frozen")},
        "health_after": {"status": after.get("status"), "index_version": after.get("index_version"),
                         "retrieval_engine": after.get("retrieval_engine"),
                         "retrieval_config_sha256": after.get("retrieval_config_sha256"),
                         "retrieval_config_frozen": after.get("retrieval_config_frozen")},
        "judging": "本文件不做判分；召回/正确性由独立审查方按原题集判定。",
        "not_done": [
            "未生成参考答案", "未修改题干或顺序", "未针对结果整改", "未重复使用 unseen 集",
            "未调用生成式模型 API", "未使用生产密钥", "未合并/部署/进入 P2",
        ],
    }
    (OUT / "unseen-run-summary.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    manifest = {
        "suite": "G13 unseen",
        "files": {
            name: sha256(OUT / name)
            for name in (
                "unseen-results.jsonl",
                "unseen-health-before.json",
                "unseen-health-after.json",
                "unseen-run-summary.json",
            )
        },
        "questions_source": {
            "path": str(QUESTIONS),
            "sha256": EXPECTED["questions_sha256"],
            "count": EXPECTED["questions_count"],
            "note": "题集由独立审查方提供；本仓库不复制题干原文以外的内容。",
        },
    }
    (OUT / "unseen-manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(json.dumps(summary, ensure_ascii=False, indent=2)[:2500])
    return 0


if __name__ == "__main__":
    sys.exit(main())
