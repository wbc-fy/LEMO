"""Embedding 接口与实现（P1-B）。

- `OnnxEmbedder`：本地 ONNX CPU 推理（优先 bge-small-zh-v1.5，BGE-M3 仅作对照）。
  权重必须随仓库外部提供并带 MANIFEST.json（revision / license / dim / files sha256）；
  运行时**不下载**任何模型。
- `HashEmbedder`：确定性测试/降级嵌入（无模型），只用于测试与开发对照，不参与正式评测。
- 所有向量统一 L2 归一化；NaN/Inf/零向量在写入与查询两侧都拒绝。
"""

from __future__ import annotations

import hashlib
import json
import math
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol

import numpy as np

from . import text as text_utils


class EmbeddingError(RuntimeError):
    """模型缺失、哈希不符、维度异常或向量非法。"""


class Embedder(Protocol):
    revision: str
    dim: int
    license: str

    def embed(self, texts: list[str]) -> np.ndarray:
        """返回 (n, dim) 的 L2 归一化 float32 矩阵。"""


def _l2_normalize(matrix: np.ndarray) -> np.ndarray:
    array = np.asarray(matrix, dtype=np.float32)
    if array.ndim != 2:
        raise EmbeddingError(f"期望二维向量，实际 {array.shape}")
    if not np.all(np.isfinite(array)):
        raise EmbeddingError("向量包含 NaN/Inf")
    norms = np.linalg.norm(array, axis=1, keepdims=True)
    if np.any(norms <= 1e-12):
        raise EmbeddingError("存在零向量，无法归一化")
    return array / norms


def validate_vector(vector: np.ndarray, dim: int) -> np.ndarray:
    array = np.asarray(vector, dtype=np.float32).reshape(-1)
    if array.shape[0] != dim:
        raise EmbeddingError(f"向量维度不符：期望 {dim}，实际 {array.shape[0]}")
    if not np.all(np.isfinite(array)):
        raise EmbeddingError("向量包含 NaN/Inf")
    norm = float(np.linalg.norm(array))
    if norm <= 1e-12:
        raise EmbeddingError("零向量不可入库")
    if abs(norm - 1.0) > 1e-3:
        array = array / norm
    return array.astype(np.float32)


class HashEmbedder:
    """确定性 hashing 嵌入：只用于测试/开发对照，不是语义模型。"""

    license = "test-only"

    def __init__(self, dim: int = 512):
        if dim < 32:
            raise EmbeddingError("dim 太小")
        self.dim = int(dim)
        self.revision = f"hash{dim}-v1"

    def count_tokens(self, text: str) -> int:
        return text_utils.count_tokens(text)

    def embed(self, texts: list[str]) -> np.ndarray:
        matrix = np.zeros((len(texts), self.dim), dtype=np.float32)
        for row, value in enumerate(texts):
            for token in text_utils.tokenize(value):
                digest = hashlib.sha256(token.encode("utf-8")).digest()
                index = int.from_bytes(digest[:4], "big") % self.dim
                sign = 1.0 if digest[4] % 2 == 0 else -1.0
                matrix[row, index] += sign
        return _l2_normalize(matrix)


@dataclass(frozen=True)
class ModelManifest:
    name: str
    revision: str
    dim: int
    license: str
    files: dict[str, str]

    @classmethod
    def load(cls, model_dir: Path) -> "ModelManifest":
        manifest_path = model_dir / "MANIFEST.json"
        if not manifest_path.is_file():
            raise EmbeddingError(f"缺少 MANIFEST.json：{model_dir}")
        try:
            payload = json.loads(manifest_path.read_text(encoding="utf-8"))
        except json.JSONDecodeError as exc:
            raise EmbeddingError(f"MANIFEST.json 无法解析：{exc}") from exc
        required = {"name", "revision", "dim", "license", "files"}
        missing = required - set(payload)
        if missing:
            raise EmbeddingError(f"MANIFEST.json 缺字段：{sorted(missing)}")
        files = payload["files"]
        if not isinstance(files, dict) or not files:
            raise EmbeddingError("MANIFEST.files 必须是非空对象")
        dim = int(payload["dim"])
        if dim <= 0:
            raise EmbeddingError("MANIFEST.dim 必须是正数")
        return cls(
            name=str(payload["name"]),
            revision=str(payload["revision"]),
            dim=dim,
            license=str(payload["license"]),
            files={str(k): str(v).lower() for k, v in files.items()},
        )

    def verify(self, model_dir: Path) -> None:
        for name, expected in self.files.items():
            path = model_dir / name
            if not path.is_file():
                raise EmbeddingError(f"模型文件缺失：{name}")
            actual = hashlib.sha256(path.read_bytes()).hexdigest()
            if actual != expected:
                raise EmbeddingError(f"模型文件哈希不符：{name}")


class OnnxEmbedder:
    """ONNX Runtime CPU 推理；权重与 tokenizer 都由 MANIFEST 固定 revision 与 SHA-256。"""

    def __init__(self, model_dir: Path):
        self.model_dir = Path(model_dir)
        self.manifest = ModelManifest.load(self.model_dir)
        self.revision = self.manifest.revision
        self.dim = self.manifest.dim
        self.license = self.manifest.license
        self.manifest.verify(self.model_dir)

        try:
            import onnxruntime as ort  # type: ignore
            from tokenizers import Tokenizer  # type: ignore
        except ImportError as exc:  # pragma: no cover - 依赖未装时给出明确错误
            raise EmbeddingError("缺少 onnxruntime/tokenizers 依赖") from exc

        model_file = self._file("model.onnx")
        tokenizer_file = self._file("tokenizer.json")
        self._session = ort.InferenceSession(str(model_file), providers=["CPUExecutionProvider"])
        self._tokenizer = Tokenizer.from_file(str(tokenizer_file))
        self._tokenizer.enable_truncation(max_length=512)
        self._tokenizer.enable_padding(pad_id=0, pad_token="[PAD]")
        self._input_names = {item.name for item in self._session.get_inputs()}

    def _file(self, name: str) -> Path:
        if name not in self.manifest.files:
            raise EmbeddingError(f"MANIFEST 未登记 {name}")
        return self.model_dir / name

    def count_tokens(self, text: str) -> int:
        return len(self._tokenizer.encode(text).ids)

    def embed(self, texts: list[str]) -> np.ndarray:
        encodings = self._tokenizer.encode_batch(texts)
        ids = np.asarray([enc.ids for enc in encodings], dtype=np.int64)
        mask = np.asarray([enc.attention_mask for enc in encodings], dtype=np.int64)
        feeds: dict[str, np.ndarray] = {}
        if "input_ids" in self._input_names:
            feeds["input_ids"] = ids
        if "attention_mask" in self._input_names:
            feeds["attention_mask"] = mask
        if "token_type_ids" in self._input_names:
            feeds["token_type_ids"] = np.zeros_like(ids)
        if "input_ids" not in feeds:
            raise EmbeddingError("模型缺少 input_ids 输入")
        outputs = self._session.run(None, feeds)
        hidden = np.asarray(outputs[0], dtype=np.float32)
        weights = mask[..., None].astype(np.float32)
        summed = (hidden * weights).sum(axis=1)
        counts = np.clip(weights.sum(axis=1), 1e-6, None)
        pooled = summed / counts
        return _l2_normalize(pooled)


def load_embedder(kind: str, model_dir: Path | None = None) -> Embedder | None:
    """kind: none / hash / onnx。onnx 需要 model_dir（含 MANIFEST.json 与权重）。"""
    normalized = (kind or "none").strip().lower()
    if normalized in {"", "none", "off"}:
        return None
    if normalized == "hash":
        return HashEmbedder()
    if normalized == "onnx":
        if model_dir is None:
            raise EmbeddingError("onnx 模式必须提供 --model-dir")
        return OnnxEmbedder(Path(model_dir))
    raise EmbeddingError(f"未知 embedder：{kind}")


def cosine_scores(matrix: np.ndarray, query: np.ndarray) -> np.ndarray:
    """归一化向量的点积即余弦相似度；输入非法直接拒绝。"""
    if matrix.ndim != 2 or query.ndim != 1:
        raise EmbeddingError("余弦计算的维度不合法")
    if matrix.shape[1] != query.shape[0]:
        raise EmbeddingError(f"维度不一致：矩阵 {matrix.shape[1]} vs 查询 {query.shape[0]}")
    if not np.all(np.isfinite(matrix)) or not np.all(np.isfinite(query)):
        raise EmbeddingError("余弦输入包含 NaN/Inf")
    scores = matrix @ query
    if not np.all(np.isfinite(scores)):
        raise EmbeddingError("余弦结果包含 NaN/Inf")
    return scores


def approx_bytes(dim: int, count: int) -> int:
    return int(dim) * int(count) * 4


def ensure_sane_norm(vector: np.ndarray) -> float:
    norm = float(np.linalg.norm(vector))
    if not math.isfinite(norm) or norm <= 1e-12:
        raise EmbeddingError("向量范数非法")
    return norm
