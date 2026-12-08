"""P1-A 常量与阈值（单一来源；改任何一项都会改变预处理指纹）。"""

from __future__ import annotations

import os
from pathlib import Path

# 索引格式版本：chunk 表结构、ID 规则。改动必须 +1。
FORMAT_VERSION = "1"

# P1-A 不引入任何模型；P1-B 在这里换成模型短哈希。
MODEL_REVISION = "none"

# 预处理指纹的输入（ADR D5.3）。改归一化/切片/分词 = 改索引内容 = 必须换版本。
PREPROCESS = {
    "normalize": "nfkc-lower-v1",
    "tokenizer": "cjk-bigram-v1",
    "chunk_max_chars": 500,
    "chunk_overlap_chars": 80,
    "version": "p1a-1",
}

# 只有这三类许可可进公开索引；授权记录必须声明其一。
ALLOWED_LICENSES = frozenset({"project", "licensed", "public-domain"})
# P1-A 只索引公开内容；私有/内部资料一律拒绝。
ALLOWED_VISIBILITY = frozenset({"public"})
# 只有审核通过才可索引。
ALLOWED_REVIEW_STATUS = frozenset({"approved"})

# 引用 URL 白名单：只允许站内真实存在的路由，缺一个就返回 None，
# 绝不拼 /help/<slug> 这种尚未上线的假链接。
ALLOWED_SOURCE_URLS = frozenset({"/help", "/tools", "/agent"})

MAX_QUERY_CHARS = 500
MAX_TOP_K = 10
DEFAULT_TOP_K = 5
MAX_DOC_BYTES = 1024 * 1024
MAX_TOP_K_HITS = 10


def _env_float(name: str, default: float) -> float:
    raw = os.getenv(name)
    if raw is None or raw.strip() == "":
        return default
    try:
        return float(raw)
    except ValueError:
        return default


# 判定"证据足够"的覆盖率阈值：查询词元（bigram/单词）在切片中的占比。
# P1-A 固定 0.6，P1-B 用 core 集校准后再冻结；阈值变化不影响 index_version
# （它是查询期参数，不是预处理）。
SUFFICIENT_COVERAGE = _env_float("KNOWLEDGE_SUFFICIENT_COVERAGE", 0.6)
# 冲突判定：查询里出现 >=2 个不同机体/比例信号，且没有任何切片同时覆盖它们。
CONFLICT_MIN_SIGNALS = 2
SIGNAL_FAMILIES = frozenset({"hg", "rg", "mg", "pg", "mgex"})
SIGNAL_SCALES = frozenset({"1144", "1100", "160", "148", "172"})

DEFAULT_DB_PATH = Path(os.getenv("KNOWLEDGE_DB", "data/knowledge.db"))
DEFAULT_CORPUS_ROOT = Path(os.getenv("KNOWLEDGE_CORPUS_ROOT", "docs/help"))
