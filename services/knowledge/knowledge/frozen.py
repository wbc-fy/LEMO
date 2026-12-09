"""R2：冻结的检索配置与指纹（单一来源）。

任何一项变更都必须同步更新 `RETRIEVAL_CONFIG_VERSION`，并由 `config_fingerprint()` 反映；
验收报告必须引用同一指纹，避免"报告参数 ≠ 运行时参数"。
"""

from __future__ import annotations

import hashlib
import json

from . import config

# 冻结版本：改动下面任一项即 bump。
# v1: 2026-12-09 最终验收批次（engine_default=keyword）
# v2: 2026-12-09 正式验收批次（engine_default=hybrid，所有者批准）
# v3: 2026-12-09 G13 整改（新增权限意图边界行为规则 perm-v1；检索参数与模型未变）
# v4: 2026-12-09 G13-a 收尾（perm-v2：提问类型优先于对象词；检索参数与模型未变）
RETRIEVAL_CONFIG_VERSION = "v4"

# V1 默认候选模型（冻结）：BAAI/bge-small-zh-v1.5，MIT，固定 commit。
DEFAULT_MODEL = {
    "name": "bge-small-zh-v1.5",
    "repo": "BAAI/bge-small-zh-v1.5",
    "commit": "7999e1d3359715c523056ef9478215996d62a620",
    "license": "MIT",
    "dim": 512,
    "pooling": "cls",
    "output": "last_hidden_state",
    "query_instruction": "为这个句子生成表示以用于检索相关文章：",
    "document_prefix": "",
    "max_length": 512,
    "normalize": True,
    "export_version": "torch2.6.0-opset17-fp32",
    "revision": "bge-small-zh-v1.5-torch2.6.0-opset17-fp32-97089b2e0cca",
    "files_sha256": {
        "model.onnx": "54aabef568089a9ec6aa3256ae9a284c24b449df906d5fb3e3a6bdfd07ba2101",
        "tokenizer.json": "8844e2158f1473ec45388fd3187068c04dad2c3735c6eee28056a55f9aab24b2",
    },
    "model_bytes": 95430954,
}

# 冻结的检索参数：与 config.py 当前值必须一致（下面有断言）。
FROZEN_PARAMS = {
    # v2：正式检索引擎冻结为 hybrid（所有者 2026-12-09 批准）。
    "engine_default": "hybrid",
    "rrf_k": 60,
    "rrf_vector_weight": 2.0,
    "recall_pool": 10,
    "top_k_default": 5,
    "top_k_max": 10,
    "keyword_sufficient": 0.4,
    "hybrid_keyword_override": 0.6,
    "hybrid_keyword_min": 0.35,
    "vector_sufficient_bge_small": 0.5628,
    "min_vector_score": 0.25,
    "excerpt_tokens": 250,
    "evidence_tokens_total": 1500,
    "retrieval_timeout_ms": 800,
    "embed_workers": 1,
    "embed_queue": 2,
}


def current_params() -> dict[str, object]:
    # 执行器容量定义在 retrieval（模块级常量），其余在 config。
    from . import retrieval

    return {
        "engine_default": config.DEFAULT_ENGINE,
        "rrf_k": config.RRF_K,
        "rrf_vector_weight": config.RRF_VECTOR_WEIGHT,
        "recall_pool": config.RECALL_POOL,
        "top_k_default": config.DEFAULT_TOP_K,
        "top_k_max": config.MAX_TOP_K,
        "keyword_sufficient": config.KEYWORD_SUFFICIENT,
        "hybrid_keyword_override": config.HYBRID_KEYWORD_OVERRIDE,
        "hybrid_keyword_min": config.HYBRID_KEYWORD_MIN,
        "vector_sufficient_bge_small": config.VECTOR_SUFFICIENT,
        "min_vector_score": config.MIN_VECTOR_SCORE,
        "excerpt_tokens": config.MAX_EXCERPT_TOKENS,
        "evidence_tokens_total": config.MAX_TOTAL_EVIDENCE_TOKENS,
        "retrieval_timeout_ms": config.RETRIEVAL_TIMEOUT_MS,
        "embed_workers": retrieval.EMBED_MAX_WORKERS,
        "embed_queue": retrieval.EMBED_MAX_QUEUE,
    }


def assert_frozen_params_match() -> None:
    """运行时参数与冻结表不一致时直接报错（防止悄悄调参）。"""
    actual = current_params()
    drift = {key: (FROZEN_PARAMS[key], actual.get(key)) for key in FROZEN_PARAMS if actual.get(key) != FROZEN_PARAMS[key]}
    if drift:
        raise RuntimeError(f"检索参数与冻结配置不一致（v{RETRIEVAL_CONFIG_VERSION}）：{drift}")


def fingerprint_of(
    *,
    model_revision: str,
    engine: str,
    params: dict[str, object],
) -> str:
    """指纹计算口径（实际运行与冻结值必须用同一个函数，才能逐位比较）。

    v3 起把**行为规则版本**纳入指纹：权限意图边界、兼容性澄清等判定口径变化时，
    即使模型与检索参数不变，指纹也必须变化，避免"参数没动就等于行为没动"。
    """
    from .intent import PERMISSION_RULE_VERSION

    payload = {
        "config_version": RETRIEVAL_CONFIG_VERSION,
        "model_revision": model_revision,
        "engine": engine,
        "params": params,
        "index_format": config.FORMAT_VERSION,
        "behavior_rules": {
            "permission_intent": PERMISSION_RULE_VERSION,
            "compatibility": "compat-v1",
        },
    }
    encoded = json.dumps(payload, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


def config_fingerprint() -> dict[str, object]:
    """正式冻结指纹：冻结模型 + 冻结 engine + 冻结参数。"""
    return {
        "config_version": RETRIEVAL_CONFIG_VERSION,
        "retrieval_config_sha256": fingerprint_of(
            model_revision=str(DEFAULT_MODEL["revision"]),
            engine=str(FROZEN_PARAMS["engine_default"]),
            params=dict(FROZEN_PARAMS),
        ),
        "model_revision": DEFAULT_MODEL["revision"],
        "engine": FROZEN_PARAMS["engine_default"],
        "index_format": config.FORMAT_VERSION,
        "params": FROZEN_PARAMS,
    }
