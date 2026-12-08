"""R1：冻结配置的运行时校验。

- `formal` 模式：**实际**运行的模型 revision / engine / 参数必须与冻结表逐项一致，
  否则拒绝启动（不是只在测试里比对）。
- `diagnostic` / `fixture`：允许实验参数，但 `healthz` 必须报告**实际**配置指纹，
  并用 `retrieval_config_frozen=false` 标明"这不是正式冻结指纹"。
"""

from __future__ import annotations

from . import config, frozen


class ConfigDriftError(RuntimeError):
    """正式模式启动时检测到实际配置与冻结配置不一致。"""


def actual_params() -> dict[str, object]:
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


def actual_fingerprint(*, model_revision: str, engine: str) -> dict[str, object]:
    """按**实际**参数（含有效 engine 与模型 revision）计算指纹，口径与冻结值同一函数。"""
    params = actual_params()
    return {
        "retrieval_config_sha256": frozen.fingerprint_of(
            model_revision=model_revision, engine=engine, params=params
        ),
        "retrieval_config_version": frozen.RETRIEVAL_CONFIG_VERSION,
        "model_revision": model_revision,
        "engine": engine,
        "params": params,
    }


def assert_formal_runtime(*, model_revision: str, engine: str) -> dict[str, object]:
    """formal 启动校验：模型 revision、有效 engine、全部参数、指纹四项都要对上。"""
    problems: list[str] = []
    if model_revision != frozen.DEFAULT_MODEL["revision"]:
        problems.append(f"model_revision={model_revision} ≠ 冻结 {frozen.DEFAULT_MODEL['revision']}")
    if engine != frozen.FROZEN_PARAMS["engine_default"]:
        problems.append(f"engine={engine} ≠ 冻结 {frozen.FROZEN_PARAMS['engine_default']}")
    drift = {
        key: (frozen.FROZEN_PARAMS[key], value)
        for key, value in actual_params().items()
        if key in frozen.FROZEN_PARAMS and value != frozen.FROZEN_PARAMS[key]
    }
    if drift:
        problems.append(f"参数漂移：{drift}")
    actual = actual_fingerprint(model_revision=model_revision, engine=engine)
    expected = frozen.config_fingerprint()
    if actual["retrieval_config_sha256"] != expected["retrieval_config_sha256"]:
        problems.append(
            f"配置指纹不一致：actual={actual['retrieval_config_sha256']} "
            f"frozen={expected['retrieval_config_sha256']}"
        )
    if problems:
        raise ConfigDriftError("正式模式配置与冻结不一致：" + "；".join(problems))
    return actual
