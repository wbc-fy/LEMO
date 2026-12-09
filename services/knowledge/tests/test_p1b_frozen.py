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


def _formal_app(tmp_path: Path):
    """构造一个符合冻结配置的 formal 应用（模型 revision 与 engine 都是冻结值）。"""
    from knowledge.api import create_app
    from knowledge.embedding import OnnxEmbedder

    class _FrozenOnnx(OnnxEmbedder):  # 不真的加载权重，只提供冻结 revision/dim
        def __init__(self) -> None:  # noqa: D401
            self.revision = frozen.DEFAULT_MODEL["revision"]
            self.dim = frozen.DEFAULT_MODEL["dim"]
            self.license = frozen.DEFAULT_MODEL["license"]
            self.query_instruction = frozen.DEFAULT_MODEL["query_instruction"]

        def embed_query(self, query: str):  # pragma: no cover - 未用于该用例
            raise AssertionError("该用例不执行检索")

        def embed_documents(self, texts):  # pragma: no cover
            raise AssertionError("该用例不执行检索")

        def count_tokens(self, text: str) -> int:
            return len(text)

    return create_app(
        tmp_path / "h.db",
        mode="formal",
        namespace="docs/help",
        embedder=_FrozenOnnx(),
        engine=frozen.FROZEN_PARAMS["engine_default"],
    )


def test_healthz_reports_frozen_config(tmp_path: Path) -> None:
    from fastapi.testclient import TestClient

    with TestClient(_formal_app(tmp_path)) as client:
        body = client.get("/healthz").json()
    assert body["retrieval_config_sha256"] == frozen.config_fingerprint()["retrieval_config_sha256"]
    assert body["retrieval_config_version"] == frozen.RETRIEVAL_CONFIG_VERSION
    assert body["retrieval_config_frozen"] is True
    assert body["retrieval_engine"] == frozen.FROZEN_PARAMS["engine_default"]


def test_formal_rejects_drifted_engine(tmp_path: Path) -> None:
    from knowledge.api import create_app
    from knowledge.config_guard import ConfigDriftError

    class _FrozenOnnx:
        revision = frozen.DEFAULT_MODEL["revision"]
        dim = frozen.DEFAULT_MODEL["dim"]
        license = "MIT"
        query_instruction = ""

        def count_tokens(self, text: str) -> int:
            return len(text)

    with pytest.raises(ConfigDriftError):
        create_app(
            tmp_path / "drift.db",
            mode="formal",
            namespace="docs/help",
            embedder=_FrozenOnnx(),
            engine="keyword",  # 冻结默认是 hybrid（v2）
        )


def test_formal_rejects_drifted_model(tmp_path: Path) -> None:
    from knowledge.api import create_app
    from knowledge.config_guard import ConfigDriftError

    class _OtherOnnx:
        revision = "bge-m3-torch2.6.0-opset17-fp32-7e7ff383c7f3"
        dim = 1024
        license = "MIT"
        query_instruction = ""

        def count_tokens(self, text: str) -> int:
            return len(text)

    with pytest.raises(ConfigDriftError):
        create_app(
            tmp_path / "drift2.db",
            mode="formal",
            namespace="docs/help",
            embedder=_OtherOnnx(),
            engine="hybrid",
        )


def test_formal_rejects_drifted_params(tmp_path: Path, monkeypatch) -> None:
    from knowledge.api import create_app
    from knowledge.config_guard import ConfigDriftError
    from knowledge import config

    monkeypatch.setattr(config, "RRF_VECTOR_WEIGHT", 3.0)

    class _FrozenOnnx:
        revision = frozen.DEFAULT_MODEL["revision"]
        dim = frozen.DEFAULT_MODEL["dim"]
        license = "MIT"
        query_instruction = ""

        def count_tokens(self, text: str) -> int:
            return len(text)

    with pytest.raises(ConfigDriftError):
        create_app(
            tmp_path / "drift3.db",
            mode="formal",
            namespace="docs/help",
            embedder=_FrozenOnnx(),
            engine="hybrid",
        )


def test_diagnostic_reports_actual_fingerprint_not_frozen(tmp_path: Path, monkeypatch) -> None:
    """diagnostic 允许实验参数，但 healthz 必须报告实际指纹且标明非冻结。"""
    from fastapi.testclient import TestClient

    from knowledge import config
    from knowledge.api import create_app
    from knowledge.embedding import HashEmbedder

    monkeypatch.setattr(config, "RRF_VECTOR_WEIGHT", 3.0)
    with TestClient(
        create_app(tmp_path / "d.db", mode="diagnostic", namespace="diag:x", embedder=HashEmbedder(), engine="hybrid")
    ) as client:
        body = client.get("/healthz").json()
    assert body["retrieval_config_frozen"] is False
    assert body["retrieval_config_sha256"] != frozen.config_fingerprint()["retrieval_config_sha256"]
    assert body["retrieval_engine"] == "hybrid"
