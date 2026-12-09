"""正式 API 一致性核对：同一 formal 库，HTTP /v1/retrieve vs CLI eval。

核对字段：evidence_status、命中 chunk_id 序列、index_version、hits 数量。
不一致即失败（不允许"只信 Python 函数成绩"）。
"""

from __future__ import annotations

import json
import os
import pathlib
import sys

SVC = pathlib.Path(__file__).resolve().parents[1]
REPO = SVC.parents[1]
sys.path.insert(0, str(SVC))

from fastapi.testclient import TestClient  # noqa: E402

from knowledge import frozen  # noqa: E402
from knowledge.api import create_app  # noqa: E402
from knowledge.embedding import OnnxEmbedder  # noqa: E402
from knowledge.retrieval import retrieve_engine  # noqa: E402
from knowledge.store import Store  # noqa: E402

FORMAL_DIR = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else pathlib.Path(os.getenv("TEMP", "/tmp")) / "lemo-formal"
DB = FORMAL_DIR / "formal.db"
MODEL = pathlib.Path(os.getenv("LEMO_MODEL_DIR", r"E:\LEMO-models\bge-small-zh-v1.5"))


def load_questions() -> list[tuple[str, str]]:
    rows: list[tuple[str, str]] = []
    for name, field in (("questions.jsonl", "question"), ("regression.jsonl", "question"), ("negative.jsonl", "query")):
        path = REPO / "tests/knowledge/eval" / name
        for line in path.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            item = json.loads(line)
            if name != "negative.jsonl" and not (item.get("enabled") and item.get("retrieval_evaluated")):
                continue
            rows.append((item["id"], item[field]))
    return rows


def main() -> int:
    embedder = OnnxEmbedder(MODEL)
    app = create_app(DB, mode="formal", namespace="docs/help", embedder=embedder)
    mismatches: list[dict] = []
    checked = 0
    health: dict = {}

    with TestClient(app) as client:
        health = client.get("/healthz").json()
        store = Store(DB, mode="formal", namespace="docs/help", model_revision=embedder.revision)
        for question_id, question in load_questions():
            api = client.post("/v1/retrieve", json={"query": question, "top_k": 5})
            if api.status_code != 200:
                mismatches.append({"id": question_id, "reason": f"HTTP {api.status_code}", "body": api.text[:200]})
                continue
            body = api.json()
            direct = retrieve_engine(
                store, question, 5, embedder=embedder, engine=frozen.FROZEN_PARAMS["engine_default"]
            )
            api_ids = [hit["chunk_id"] for hit in body["hits"]]
            cli_ids = [hit.chunk_id for hit in direct.hits]
            checked += 1
            if (
                body["evidence_status"] != direct.evidence_status
                or api_ids != cli_ids
                or body["index_version"] != direct.index_version
            ):
                mismatches.append(
                    {
                        "id": question_id,
                        "api_status": body["evidence_status"],
                        "cli_status": direct.evidence_status,
                        "api_ids": api_ids,
                        "cli_ids": cli_ids,
                        "api_version": body["index_version"],
                        "cli_version": direct.index_version,
                    }
                )
        store.close()

    result = {
        "checked": checked,
        "mismatches": mismatches,
        "health": {
            "status": health.get("status"),
            "retrieval_engine": health.get("retrieval_engine"),
            "retrieval_config_version": health.get("retrieval_config_version"),
            "retrieval_config_sha256": health.get("retrieval_config_sha256"),
            "retrieval_config_frozen": health.get("retrieval_config_frozen"),
            "index_version": health.get("index_version"),
            "vectors": health.get("vectors"),
            "model_dim": health.get("model_dim"),
            "model_revision": health.get("model_revision"),
            "auth_health": health.get("auth_health"),
        },
        "frozen_expectation": frozen.config_fingerprint()["retrieval_config_sha256"],
    }
    (FORMAL_DIR / "api-consistency.json").write_text(
        json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if not mismatches else 1


if __name__ == "__main__":
    sys.exit(main())
