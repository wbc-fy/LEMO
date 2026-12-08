"""R2：BGE 推理契约（CLS pooling / 查询指令 / 输出节点 / 归一化）与参考实现一致性。

真实权重未授权时用确定性假 session 验证契约；权重到位后 `tools/model_consistency.py`
用同一断言跑官方参考向量（见 docs/audit/2026-12-09-knowledge-p1b-embedding-contract.md）。
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest

from knowledge.embedding import EmbeddingError, ModelManifest, OnnxEmbedder

DIM = 4


class FakeTokenizer:
    """按字符数生成等长序列；记录每次编码的文本，便于断言指令/前缀。"""

    def __init__(self) -> None:
        self.seen: list[str] = []

    def enable_truncation(self, **_) -> None:
        return None

    def enable_padding(self, **_) -> None:
        return None

    def encode(self, text: str):
        self.seen.append(text)
        ids = [1 + (ord(ch) % 7) for ch in text] or [1]
        return SimpleNamespace(ids=ids, attention_mask=[1] * len(ids))

    def encode_batch(self, texts: list[str]):
        return [self.encode(text) for text in texts]


class FakeSession:
    """last_hidden_state: 每个位置向量由 token id 决定，CLS 位可辨。"""

    def __init__(self, dim: int = DIM) -> None:
        self.dim = dim

    def get_inputs(self):
        return [SimpleNamespace(name="input_ids"), SimpleNamespace(name="attention_mask")]

    def get_outputs(self):
        return [SimpleNamespace(name="last_hidden_state")]

    def run(self, names, feeds):
        ids = feeds["input_ids"]
        batch, length = ids.shape
        hidden = np.zeros((batch, length, self.dim), dtype=np.float32)
        for b in range(batch):
            for pos in range(length):
                hidden[b, pos, ids[b, pos] % self.dim] = 1.0
                hidden[b, pos, (pos + 1) % self.dim] += 0.5
        return [hidden]


def _model_dir(tmp_path: Path, **overrides) -> Path:
    model_dir = tmp_path / "model"
    model_dir.mkdir(parents=True, exist_ok=True)
    (model_dir / "model.onnx").write_bytes(b"x")
    (model_dir / "tokenizer.json").write_bytes(b"y")
    payload = {
        "name": "bge-small-zh-v1.5",
        "revision": "rtest",
        "dim": DIM,
        "license": "MIT",
        "files": {
            "model.onnx": hashlib.sha256(b"x").hexdigest(),
            "tokenizer.json": hashlib.sha256(b"y").hexdigest(),
        },
        "pooling": "cls",
        "output": "last_hidden_state",
        "query_instruction": "为这个句子生成表示以用于检索相关文章：",
        "document_prefix": "",
        "max_length": 64,
        "normalize": True,
        "export_version": "onnx-r1",
    }
    payload.update(overrides)
    (model_dir / "MANIFEST.json").write_text(json.dumps(payload), encoding="utf-8")
    return model_dir


def _embedder(tmp_path: Path, **overrides) -> tuple[OnnxEmbedder, FakeTokenizer]:
    tokenizer = FakeTokenizer()
    embedder = OnnxEmbedder(
        _model_dir(tmp_path, **overrides), session=FakeSession(), tokenizer=tokenizer
    )
    return embedder, tokenizer


def test_query_instruction_only_for_query(tmp_path: Path) -> None:
    embedder, tokenizer = _embedder(tmp_path)
    embedder.embed_query("发布笔记上限")
    embedder.embed_documents(["发布笔记上限"])
    assert tokenizer.seen[0].startswith("为这个句子生成表示以用于检索相关文章：")
    assert not tokenizer.seen[1].startswith("为这个句子生成表示")


def test_document_prefix_applied(tmp_path: Path) -> None:
    embedder, tokenizer = _embedder(tmp_path, document_prefix="[DOC] ")
    embedder.embed_documents(["正文"])
    assert tokenizer.seen[0] == "[DOC] 正文"


def test_cls_pooling_matches_reference(tmp_path: Path) -> None:
    embedder, _ = _embedder(tmp_path)
    text = "abc"
    vector = embedder.embed_documents([text])[0]
    # 参考实现：取最后一层第 0 个 token，再 L2 归一化。
    ids = [1 + (ord(ch) % 7) for ch in text]
    hidden = np.zeros((1, len(ids), DIM), dtype=np.float32)
    for pos, token in enumerate(ids):
        hidden[0, pos, token % DIM] = 1.0
        hidden[0, pos, (pos + 1) % DIM] += 0.5
    expected = hidden[0, 0] / np.linalg.norm(hidden[0, 0])
    assert np.allclose(vector, expected, atol=1e-5)
    assert abs(float(np.linalg.norm(vector)) - 1.0) < 1e-5


def test_mean_pooling_switch(tmp_path: Path) -> None:
    embedder, _ = _embedder(tmp_path, pooling="mean")
    vector = embedder.embed_documents(["abc"])[0]
    ids = [1 + (ord(ch) % 7) for ch in "abc"]
    hidden = np.zeros((1, len(ids), DIM), dtype=np.float32)
    for pos, token in enumerate(ids):
        hidden[0, pos, token % DIM] = 1.0
        hidden[0, pos, (pos + 1) % DIM] += 0.5
    expected = hidden[0].mean(axis=0)
    expected = expected / np.linalg.norm(expected)
    assert np.allclose(vector, expected, atol=1e-5)


def test_fingerprint_binds_files_and_config(tmp_path: Path) -> None:
    base = ModelManifest.load(_model_dir(tmp_path))
    assert len(base.fingerprint()) == 64
    changed = ModelManifest.load(_model_dir(tmp_path, max_length=128))
    assert changed.fingerprint() != base.fingerprint()

    other = tmp_path / "other"
    other.mkdir()
    (other / "model.onnx").write_bytes(b"x")
    (other / "tokenizer.json").write_bytes(b"y")
    payload = json.loads((tmp_path / "model/MANIFEST.json").read_text(encoding="utf-8"))
    payload["files"]["model.onnx"] = "0" * 64
    (other / "MANIFEST.json").write_text(json.dumps(payload), encoding="utf-8")
    with pytest.raises(EmbeddingError):
        ModelManifest.load(other).verify(other)


def test_revision_changes_with_weights(tmp_path: Path) -> None:
    embedder, _ = _embedder(tmp_path)
    revision = embedder.revision
    assert "bge-small-zh-v1.5" in revision and "onnx-r1" in revision

    model_dir = tmp_path / "model"
    payload = json.loads((model_dir / "MANIFEST.json").read_text(encoding="utf-8"))
    payload["export_version"] = "onnx-r2"
    (model_dir / "MANIFEST.json").write_text(json.dumps(payload), encoding="utf-8")
    embedder2 = OnnxEmbedder(model_dir, session=FakeSession(), tokenizer=FakeTokenizer())
    assert embedder2.revision != revision


def test_dim_mismatch_rejected(tmp_path: Path) -> None:
    embedder, _ = _embedder(tmp_path, dim=8)  # 假 session 输出 4 维
    with pytest.raises(EmbeddingError):
        embedder.embed_documents(["abc"])


def test_absolute_and_parent_paths_rejected(tmp_path: Path) -> None:
    for index, bad in enumerate(["/abs/model.onnx", "../model.onnx"]):
        model_dir = _model_dir(tmp_path / f"case{index}")
        payload = json.loads((model_dir / "MANIFEST.json").read_text(encoding="utf-8"))
        payload["files"] = {bad: hashlib.sha256(b"x").hexdigest()}
        (model_dir / "MANIFEST.json").write_text(json.dumps(payload), encoding="utf-8")
        with pytest.raises(EmbeddingError):
            ModelManifest.load(model_dir).verify(model_dir)
