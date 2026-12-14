"""P1-A 常量与阈值（单一来源；改预处理参数会改变版本指纹）。"""

from __future__ import annotations

import os
import re
from pathlib import Path

# 索引格式版本：chunk 表结构、ID 规则、版本指纹规则。改动必须 +1。
# 2026-12-09 第二轮复审：docs 增加 metadata_hash、meta 增加 mode/namespace → 2。
FORMAT_VERSION = "2"

# 数据库模式：正式 / 夹具 / 草案诊断。模式与语料命名空间持久化在 meta 里，
# 打开时不一致直接拒绝，避免同一库被不同模式复用。
MODES = frozenset({"formal", "fixture", "diagnostic"})
FORMAL_NAMESPACE = "docs/help"
# 第二个正式命名空间：同一个服务/浏览器容器，仅切换语料根、前缀与授权清单。
# P2 的 docs/help 常量与默认值保持不变，docs/models 是显式选项而不是替换。
MODELS_NAMESPACE = "docs/models"
FORMAL_NAMESPACES = frozenset({FORMAL_NAMESPACE, MODELS_NAMESPACE})
# 2026-12-15 双知识库：一个进程内按 domain 路由到各自 namespace 的 Store。
# domain 只允许 help / models，且**绑定**到唯一 namespace；跨库复用直接 400。
DOMAIN_NAMESPACES = {
    "help": FORMAL_NAMESPACE,
    "models": MODELS_NAMESPACE,
}
# 第二库（可选）：两个 env 都留空 = 单库（现网行为）。DB 给了但 namespace 空，
# 默认按 docs/models 解释；模型权重与 BGE 会话仍只有一份（见 api.create_app）。
SECONDARY_DB_ENV = "KNOWLEDGE_SECONDARY_DB"
SECONDARY_NAMESPACE_ENV = "KNOWLEDGE_SECONDARY_NAMESPACE"
DEFAULT_SECONDARY_NAMESPACE = MODELS_NAMESPACE

# P1-A 不引入任何模型；P1-B 在这里换成模型短哈希。
MODEL_REVISION = "none"

# 预处理指纹的输入（ADR D5.3）。改归一化/切片/分词 = 改索引内容 = 必须换版本。
PREPROCESS = {
    "normalize": "nfkc-lower-v2",
    "tokenizer": "cjk-bigram-model-v2",
    "chunk_max_chars": 500,
    "chunk_overlap_chars": 80,
    "version": "p1a-2",
}

# 只索引公开内容；许可必须在白名单内。
ALLOWED_LICENSES = frozenset({"project", "licensed", "public-domain"})
ALLOWED_VISIBILITY = frozenset({"public"})
ALLOWED_REVIEW_STATUS = frozenset({"approved"})
# 授权记录 scope 白名单：每个正式命名空间只允许自己声明的用途。
# docs/help = 公开用户帮助；docs/models = 公开模型知识（型号事实摘要 + 编辑部教程）。
NAMESPACE_SCOPES = {
    FORMAL_NAMESPACE: frozenset({"public-user-help"}),
    MODELS_NAMESPACE: frozenset({"public-model-knowledge"}),
}
ALLOWED_SCOPES = frozenset().union(*NAMESPACE_SCOPES.values())

# 引用 URL 白名单：只允许站内真实存在的路由，缺一个就返回 None。
ALLOWED_SOURCE_URLS = frozenset({"/help", "/tools", "/agent"})

# 授权记录字段格式（严格校验，不做隐式转换）。
SHA256_RE = re.compile(r"^[0-9a-f]{64}$")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
VERSION_RE = re.compile(r"^[A-Za-z0-9._-]{1,64}$")

# 正式模式固定根目录与 source_id 前缀；夹具/草案诊断必须显式使用 fixture 模式。
# docs/help 的路径是 P2 冻结值，不得因新增命名空间而改变。
FORMAL_CORPUS_ROOT = Path("docs/help")
FORMAL_SOURCE_PREFIX = "docs/help/"
MODELS_SOURCE_PREFIX = "docs/models/"
# 容器内默认根目录；可用 KNOWLEDGE_CORPUS_ROOT 覆盖（只影响 docs/models）。
MODELS_CORPUS_ROOT_DEFAULT = Path("/app/docs/models")
MODELS_CORPUS_ROOT_ENV = "KNOWLEDGE_CORPUS_ROOT"

MAX_QUERY_CHARS = 500
MAX_TOP_K = 10
DEFAULT_TOP_K = 5
MAX_DOC_BYTES = 1024 * 1024

# P1-B 检索引擎与融合
ENGINES = ("keyword", "vector", "hybrid")
# v2：正式默认引擎 = hybrid（必须与 frozen.FROZEN_PARAMS["engine_default"] 一致，
# formal 启动校验会逐项比对；实验需显式传 --engine keyword/vector）。
DEFAULT_ENGINE = os.getenv("KNOWLEDGE_ENGINE", "hybrid")
RRF_K = 60
# 向量路权重（core 集调参：真实模型向量召回显著优于关键词）。
RRF_VECTOR_WEIGHT = 2.0
# 向量召回与关键词召回各取前 N，再 RRF 融合。
RECALL_POOL = 10

# 证据预算（P1-B 债务 2）：按 tokenizer 计数，而不是字符数。
MAX_EXCERPT_TOKENS = 250
MAX_TOTAL_EVIDENCE_TOKENS = 1500
# 兼容 P1-A 的字符上限（窗口切分用；最终以 token 预算为准）。
MAX_EXCERPT_CHARS = 240
MAX_TOTAL_EXCERPT_CHARS = 1200
# 检索内部预算（P2 客户端超时另设 1500ms）。
RETRIEVAL_TIMEOUT_MS = 800

# sufficient 是检索启发式阈值，不代表事实可信度（复审 R11）。
SUFFICIENT_COVERAGE = 0.6
# keyword 引擎：查询词元覆盖率阈值（core 集校准）。
KEYWORD_SUFFICIENT = 0.4
# vector 引擎：真实模型 core 集 top-1 余弦最小值减 1pt（bge-small 实测 0.573 → 0.563）。
# 低于此值视为"没有证据"，返回 empty，避免无关查询被硬答。
VECTOR_SUFFICIENT = 0.5628
# hybrid：强关键词命中可绕过向量阈值（负例最高覆盖率 0.3，取 0.6 留余量）。
HYBRID_KEYWORD_OVERRIDE = 0.6
# 向量最低相关性：低于该余弦直接丢弃（与 sufficient 阈值分开）。
MIN_VECTOR_SCORE = 0.25
# hybrid 里低于该覆盖率的关键词候选不参与融合：名次靠前但信息量低，
# 会把更准的向量命中挤出 top5（实测 0.2 覆盖率噪声会挤掉 rank4 向量命中）。
HYBRID_KEYWORD_MIN = 0.35

# 冲突判定：查询里出现 >=2 个不同机体/比例信号，且没有任何切片同时覆盖它们。
CONFLICT_MIN_SIGNALS = 2
SIGNAL_FAMILIES = frozenset({"hg", "rg", "mg", "pg", "mgex"})
SIGNAL_SCALES = frozenset({"1144", "1100", "160", "148", "172"})


def _env_float(name: str, default: float) -> float:
    raw = os.getenv(name)
    if raw is None or raw.strip() == "":
        return default
    try:
        return float(raw)
    except ValueError:
        return default


SUFFICIENT_COVERAGE = _env_float("KNOWLEDGE_SUFFICIENT_COVERAGE", SUFFICIENT_COVERAGE)
KEYWORD_SUFFICIENT = _env_float("KNOWLEDGE_KEYWORD_SUFFICIENT", KEYWORD_SUFFICIENT)
VECTOR_SUFFICIENT = _env_float("KNOWLEDGE_VECTOR_SUFFICIENT", VECTOR_SUFFICIENT)
HYBRID_KEYWORD_OVERRIDE = _env_float("KNOWLEDGE_HYBRID_KEYWORD_OVERRIDE", HYBRID_KEYWORD_OVERRIDE)
MIN_VECTOR_SCORE = _env_float("KNOWLEDGE_MIN_VECTOR_SCORE", MIN_VECTOR_SCORE)
HYBRID_KEYWORD_MIN = _env_float("KNOWLEDGE_HYBRID_KEYWORD_MIN", HYBRID_KEYWORD_MIN)

DEFAULT_DB_PATH = Path(os.getenv("KNOWLEDGE_DB", "data/knowledge.db"))
