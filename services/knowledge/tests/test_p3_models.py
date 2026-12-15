"""P3 正式接入：docs/models 命名空间、105 档案 + 70 教程授权、scope 绑定。

这些测试只读工作树语料，不加载 ONNX；真实 BGE 检索在容器内由
tools/validate_models_retrieval.py 验证。
"""

from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

import cli
from knowledge import config
from knowledge.api import create_app
from knowledge.importer import (
    load_authorizations,
    parse_authorization,
    validate_scope_binding,
)
from knowledge.retrieval import Candidate, _covers_signals, _model_signals, _models_exact_rerank
from knowledge import text

SERVICE_DIR = Path(__file__).resolve().parent.parent
REPO = SERVICE_DIR.parents[1]
MODELS_ROOT = REPO / "docs" / "models"
AUTH = SERVICE_DIR / "corpus" / "models-authorizations.json"


def _sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def test_profiles_rendered_from_all_batches() -> None:
    manifest = json.loads((MODELS_ROOT / "profiles" / ".manifest.json").read_text(encoding="utf-8"))
    assert manifest["product_count"] == 105
    assert manifest["series_counts"] == {"RG": 24, "MG": 26, "HG": 50, "PG": 5}
    profiles = sorted((MODELS_ROOT / "profiles").glob("*.md"))
    assert len(profiles) == 105
    recorded = {row["source_id"]: row for row in manifest["profiles"]}
    for path in profiles:
        source_id = f"docs/models/profiles/{path.name}"
        assert source_id in recorded
        assert _sha(path) == recorded[source_id]["content_sha256"]
        text = path.read_text(encoding="utf-8")
        assert text.startswith("# ")
        assert "品番" in text and "事实来源" in text
        assert "手册" not in text and "说明书" in text  # 只声明未复制，不夹带原文


def test_models_authorizations_are_formal_not_fixture() -> None:
    payload = json.loads(AUTH.read_text(encoding="utf-8"))
    assert payload["namespace"] == "docs/models"
    assert payload["approval"]["approver"] == "LEMO 所有者"
    assert payload["approval"]["approved_at"] == "2026-12-15"
    assert payload["approval"]["not_diagnostic_fixture"] is True
    assert "不是诊断夹具授权" in payload["approval"]["note"]
    assert "diagnostic-fixture-only" not in payload["approval"]["note"]
    assert payload["counts"]["licenses"] == {"project": 70, "public-domain": 105}

    records = payload["records"]
    assert len(records) == 175
    assert len({row["source_id"] for row in records}) == 175
    for row in records:
        assert row["approved"] is True
        assert row["approver"] == "LEMO 所有者"
        assert row["approved_at"] == "2026-12-15"
        assert row["scope"] == "public-model-knowledge"
        assert row["license"] in config.ALLOWED_LICENSES
        assert row["version"] == "2026-12-15.1"
        assert row["content_sha256"] == _sha(REPO / row["source_id"])
        assert row["source_id"].startswith(("docs/models/profiles/", "docs/models/guides/"))
        assert "authorization_basis" in row
        assert row["authorization_basis"]["not_diagnostic_fixture"] is True

    # 解析器必须 175 条全部通过，且允许 public-model-knowledge。
    authorizations, errors = load_authorizations(AUTH)
    assert errors == []
    assert len(authorizations) == 175
    assert {auth.scope for auth in authorizations.values()} == {"public-model-knowledge"}
    assert validate_scope_binding(authorizations, config.MODELS_NAMESPACE) == []


def test_scope_binding_blocks_cross_namespace_reuse() -> None:
    help_auth = parse_authorization(
        {
            "source_id": "docs/help/build.md",
            "approved": True,
            "approver": "owner",
            "approved_at": "2026-12-09",
            "license": "project",
            "scope": "public-user-help",
            "version": "2026-12-09.1",
            "content_sha256": "0" * 64,
        },
        0,
    )
    models_auth = parse_authorization(
        {
            "source_id": "docs/models/guides/decal.md",
            "approved": True,
            "approver": "LEMO 所有者",
            "approved_at": "2026-12-15",
            "license": "project",
            "scope": "public-model-knowledge",
            "version": "2026-12-15.1",
            "content_sha256": "1" * 64,
        },
        1,
    )
    assert validate_scope_binding({"docs/help/build.md": help_auth}, config.MODELS_NAMESPACE)
    assert validate_scope_binding({"docs/models/guides/decal.md": models_auth}, config.FORMAL_NAMESPACE)
    assert validate_scope_binding({"docs/models/guides/decal.md": models_auth}, config.MODELS_NAMESPACE) == []


def test_formal_namespace_resolution_keeps_help_defaults(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("KNOWLEDGE_NAMESPACE", raising=False)
    monkeypatch.delenv("KNOWLEDGE_CORPUS_ROOT", raising=False)
    # docs/help 的冻结值不变。
    assert config.FORMAL_NAMESPACE == "docs/help"
    assert config.FORMAL_SOURCE_PREFIX == "docs/help/"
    assert config.FORMAL_CORPUS_ROOT == Path("docs/help")
    assert cli.namespace_for("formal", cli.FORMAL_ROOT) == "docs/help"
    assert cli.formal_corpus_root("docs/help") == cli.FORMAL_ROOT
    assert cli.formal_source_prefix("docs/help") == "docs/help/"
    assert cli.formal_auth_path("docs/help") == cli.FORMAL_AUTH

    # docs/models 走 KNOWLEDGE_CORPUS_ROOT，默认容器根为 /app/docs/models。
    monkeypatch.setenv("KNOWLEDGE_NAMESPACE", "docs/models")
    monkeypatch.setenv("KNOWLEDGE_CORPUS_ROOT", str(MODELS_ROOT))
    assert cli.namespace_for("formal", cli.FORMAL_ROOT) == "docs/models"
    assert cli.formal_corpus_root("docs/models") == MODELS_ROOT
    assert cli.formal_source_prefix("docs/models") == "docs/models/"
    assert cli.formal_auth_path("docs/models") == cli.MODELS_AUTH

    monkeypatch.delenv("KNOWLEDGE_CORPUS_ROOT")
    assert cli.formal_corpus_root("docs/models") == Path("/app/docs/models")


def test_cli_dry_run_imports_175_models_without_touching_help(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setenv("KNOWLEDGE_NAMESPACE", "docs/models")
    monkeypatch.setenv("KNOWLEDGE_CORPUS_ROOT", str(MODELS_ROOT))
    code = cli.main(
        [
            "--db",
            str(tmp_path / "models.db"),
            "--mode",
            "formal",
            "--namespace",
            "docs/models",
            "--embedder",
            "none",
            "import",
            "--auth",
            str(AUTH),
            "--dry-run",
        ]
    )
    assert code == 0, capsys.readouterr()
    payload = json.loads(capsys.readouterr().out)
    assert payload["namespace"] == "docs/models"
    assert payload["prefix"] == "docs/models/"
    assert payload["totals"] == {
        "imported": 175,
        "updated": 0,
        "skipped": 0,
        "revoked": 0,
        "failed": 0,
    }
    assert payload["errors"] == []
    # 根目录里 README/核验记录不是语料：只警告、不导入。
    assert len(payload["warnings"]) == 4
    assert not (tmp_path / "models.db").exists()


def test_cli_rejects_help_scope_in_models_namespace(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setenv("KNOWLEDGE_NAMESPACE", "docs/models")
    monkeypatch.setenv("KNOWLEDGE_CORPUS_ROOT", str(MODELS_ROOT))
    code = cli.main(
        [
            "--db",
            str(tmp_path / "models.db"),
            "--mode",
            "formal",
            "--namespace",
            "docs/models",
            "--embedder",
            "none",
            "import",
            "--auth",
            str(SERVICE_DIR / "corpus" / "authorizations.json"),
            "--dry-run",
        ]
    )
    assert code == 2
    assert "scope" in capsys.readouterr().err


def test_api_accepts_models_domain(tmp_path: Path) -> None:
    app = create_app(tmp_path / "api.db", mode="diagnostic", namespace="diag:models", engine="keyword")
    with TestClient(app) as client:
        assert client.post("/v1/retrieve", json={"query": "水贴", "domain": "models"}).status_code == 200
        assert client.post("/v1/retrieve", json={"query": "水贴", "domain": "model"}).status_code == 400
        assert client.post("/v1/retrieve", json={"query": "水贴", "domain": "help"}).status_code == 200


def test_models_query_terms_support_kana_without_touching_help_tokenizer() -> None:
    query = "ストライク フリーダム ガンダム"
    # 冻结分词不认假名：docs/help 的口径保持不变。
    assert text.tokenize(text.normalize_query(query)) == []
    terms = text.models_query_terms(text.normalize_query(query))
    assert terms
    assert "スト" in terms and "ガン" in terms
    assert text.contains_kana(query) is True
    assert text.contains_kana("RX-78-2 高达") is False


def _candidate(source_id: str, body: str, *, coverage: float = 1.0) -> Candidate:
    return Candidate(
        chunk_id=f"chunk-{source_id}",
        doc_id=f"doc-{source_id}",
        section="正文",
        text=body,
        tokens=" ".join(text.tokenize(body)),
        source_id=source_id,
        source_url=None,
        source_updated_at=None,
        score=0.0,
        coverage=coverage,
    )


def test_synced_profile_requires_consistent_series_scale_and_item():
    profile = _candidate("docs/models/profiles/rg.md", "rg 1/144 高达，品番 2101510")
    assert _covers_signals(profile, _model_signals("rg 1/144 2101510"))
    assert _covers_signals(profile, _model_signals("rg 1 / 144"))
    assert _model_signals("2160123") == {"2160123"}
    assert "rg18" in _model_signals("rg 18")
    for mismatch in ("mg 1/144", "rg 1/100", "rg 1/144 2101511", "rg 1/144 1/100"):
        assert not _covers_signals(profile, _model_signals(mismatch))


def test_models_exact_rerank_prefers_exact_name_over_longer_substring() -> None:
    # "神高达" 不应被 "地狱死神高达" 的子串命中抢到第一。
    wrong = _candidate("docs/models/profiles/mg.md", "# MG 1/100 地狱死神高达 EW")
    right = _candidate("docs/models/profiles/rg.md", "# RG 1/144 神高达\n中文名：神高达")
    selected = [wrong, right]
    reranked = _models_exact_rerank(selected, "神高达", [wrong, right], [wrong, right], 5)
    assert reranked[0].source_id == "docs/models/profiles/rg.md"


def test_models_exact_rerank_prioritizes_item_number() -> None:
    wrong = _candidate("docs/models/profiles/wrong.md", "品番 2137102")
    right = _candidate("docs/models/profiles/right.md", "品番 2587102")
    reranked = _models_exact_rerank(
        [wrong], "2587102", [wrong, right], [wrong, right], 5
    )
    assert reranked[0].source_id == "docs/models/profiles/right.md"
    assert reranked[0].score >= 1.0
