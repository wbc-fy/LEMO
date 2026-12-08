"""R2：冻结配置的机器闸门 + 语料审核材料一致性。"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from knowledge import frozen

SERVICE_DIR = Path(__file__).resolve().parent.parent
REPO = SERVICE_DIR.parents[1]


def test_frozen_params_match_runtime() -> None:
    frozen.assert_frozen_params_match()


def test_default_model_is_bge_small() -> None:
    assert frozen.DEFAULT_MODEL["name"] == "bge-small-zh-v1.5"
    assert frozen.DEFAULT_MODEL["commit"] == "7999e1d3359715c523056ef9478215996d62a620"
    assert frozen.DEFAULT_MODEL["license"] == "MIT"
    assert frozen.DEFAULT_MODEL["dim"] == 512
    assert frozen.DEFAULT_MODEL["query_instruction"].startswith("为这个句子生成表示")
    assert "torch2.6.0-opset17-fp32" in frozen.DEFAULT_MODEL["revision"]


def test_config_fingerprint_is_stable_and_complete() -> None:
    first = frozen.config_fingerprint()
    second = frozen.config_fingerprint()
    assert first == second
    assert len(first["retrieval_config_sha256"]) == 64
    params = first["params"]
    for key in (
        "rrf_k",
        "rrf_vector_weight",
        "recall_pool",
        "top_k_default",
        "vector_sufficient_bge_small",
        "min_vector_score",
        "excerpt_tokens",
        "evidence_tokens_total",
        "retrieval_timeout_ms",
    ):
        assert key in params, key
    assert params["top_k_default"] == 5
    assert params["rrf_vector_weight"] == 2.0
    assert params["vector_sufficient_bge_small"] == 0.5628


def test_fingerprint_changes_when_param_changes(monkeypatch) -> None:
    baseline = frozen.config_fingerprint()["retrieval_config_sha256"]
    monkeypatch.setattr(frozen, "FROZEN_PARAMS", {**frozen.FROZEN_PARAMS, "rrf_k": 61})
    changed = frozen.config_fingerprint()["retrieval_config_sha256"]
    assert changed != baseline


def test_healthz_reports_frozen_config(tmp_path: Path) -> None:
    from fastapi.testclient import TestClient

    from knowledge.api import create_app

    db = tmp_path / "h.db"
    with TestClient(create_app(db, mode="formal", namespace="docs/help")) as client:
        body = client.get("/healthz").json()
    assert body["retrieval_config_sha256"] == frozen.config_fingerprint()["retrieval_config_sha256"]
    assert body["retrieval_config_version"] == frozen.RETRIEVAL_CONFIG_VERSION
