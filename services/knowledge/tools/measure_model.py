"""测量加载真实模型并执行检索后的常驻内存与峰值（本机 + 容器共用逻辑）。"""

from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import psutil  # noqa: E402

from knowledge.embedding import OnnxEmbedder  # noqa: E402

model_dir = Path(sys.argv[1])
process = psutil.Process(os.getpid())
baseline = process.memory_info().rss
started = time.perf_counter()
embedder = OnnxEmbedder(model_dir)
load_ms = (time.perf_counter() - started) * 1000
after_load = process.memory_info().rss
texts = ["发布笔记最多几张图", "预拼装进度保存在账号下", "RG-19 与 rg19 是同一款"]
encode_started = time.perf_counter()
embedder.embed_query(texts[0])
first_ms = (time.perf_counter() - started) * 1000 - load_ms
batch_started = time.perf_counter()
vectors = embedder.embed_documents(texts * 20)
batch_ms = (time.perf_counter() - batch_started) * 1000
peak = max(process.memory_info().rss, after_load)
revision = embedder.revision
payload = {
    "model": model_dir.name,
    "revision": revision,
    "dim": embedder.dim,
    "license": embedder.license,
    "load_ms": round(load_ms, 1),
    "first_query_ms": round(first_ms, 1),
    "batch60_ms": round(batch_ms, 1),
    "rss_baseline_mb": round(baseline / 1e6, 1),
    "rss_after_load_mb": round(after_load / 1e6, 1),
    "rss_peak_mb": round(peak / 1e6, 1),
    "model_bytes": sum(p.stat().st_size for p in model_dir.iterdir() if p.is_file()),
    "vectors": [round(float(v), 5) for v in vectors[0][:5]],
}
print(json.dumps(payload, ensure_ascii=False))
