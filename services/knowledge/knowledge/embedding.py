"""Embedding 接口与实现（P1-B / PR #134 R2）。

契约（BGE 官方参考实现）：
- **CLS pooling**：取 `last_hidden_state[:, 0]` 后 L2 归一化（BGE 系列默认；M3 同）；
  `pooling="mean"` 仅作为显式回退，需在 MANIFEST 写明。
- **查询指令**：BGE-zh 官方推荐查询前缀「为这个句子生成表示以用于检索相关文章：」；
  **文档不加指令**。`embed_query` / `embed_documents` 必须分开，禁止把指令加到文档。
- **ONNX 输出**：优先用 MANIFEST 指定的输出名（`last_hidden_state` 或 `sentence_embedding`）；
  取不到时退回第一个输出；二维输出视为已池化。
- **指纹**：name + export_version + pooling + output + query_instruction + document_prefix +
  max_length + normalize + dim + 每个权重/tokenizer 文件 SHA-256；任一变化都会换 revision。
- 权重路径必须在模型目录内（拒绝绝对路径、`..`、符号链接）；运行时零下载。
"""

from __future__ import annotations

import hashlib
import json
import math
import os
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol

import numpy as np

from . import text as text_utils


class EmbeddingError(RuntimeError):
    """模型缺失、哈希不符、路径越界、维度异常或向量非法。"""


class Embedder(Protocol):
    revision: str
    dim: int
    license: str
    query_instruction: str

    def embed_query(self, query: str) -> np.ndarray:
        """单条查询向量（应用查询指令）。"""

    def embed_documents(self, texts: list[str]) -> np.ndarray:
        """文档向量（不加查询指令）。"""

    def count_tokens(self, text: str) -> int:
        """证据预算用的 tokenizer 计数。"""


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
    """确定性 hashing 嵌入：仅测试/开发对照，**正式模式禁止使用**（R2）。"""

    license = "test-only"
    query_instruction = ""

    def __init__(self, dim: int = 512):
        if dim < 32:
            raise EmbeddingError("dim 太小")
        self.dim = int(dim)
        self.revision = f"hash{dim}-v1"

    def count_tokens(self, text: str) -> int:
        return text_utils.count_tokens(text)

    def embed_query(self, query: str) -> np.ndarray:
        return self.embed_documents([query])[0]

    def embed_documents(self, texts: list[str]) -> np.ndarray:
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
    revision_label: str
    dim: int
    license: str
    files: dict[str, str]
    pooling: str
    output: str
    query_instruction: str
    document_prefix: str
    max_length: int
    normalize: bool
    export_version: str

    @classmethod
    def load(cls, model_dir: Path) -> "ModelManifest":
        manifest_path = model_dir / "MANIFEST.json"
        if not manifest_path.is_file():
            raise EmbeddingError(f"缺少 MANIFEST.json：{model_dir}")
        try:
            payload = json.loads(manifest_path.read_text(encoding="utf-8"))
        except json.JSONDecodeError as exc:
            raise EmbeddingError(f"MANIFEST.json 无法解析：{exc}") from exc
        for field in ("name", "dim", "license", "files"):
            if field not in payload:
                raise EmbeddingError(f"MANIFEST.json 缺字段：{field}")
        files = payload["files"]
        if not isinstance(files, dict) or not files:
            raise EmbeddingError("MANIFEST.files 必须是非空对象")
        dim = int(payload["dim"])
        if dim <= 0:
            raise EmbeddingError("MANIFEST.dim 必须是正数")
        pooling = str(payload.get("pooling", "cls")).lower()
        if pooling not in {"cls", "mean"}:
            raise EmbeddingError(f"MANIFEST.pooling 非法：{pooling}")
        return cls(
            name=str(payload["name"]),
            revision_label=str(payload.get("revision", "unpinned")),
            dim=dim,
            license=str(payload["license"]),
            files={str(k): str(v).lower() for k, v in files.items()},
            pooling=pooling,
            output=str(payload.get("output", "last_hidden_state")),
            query_instruction=str(payload.get("query_instruction", "")),
            document_prefix=str(payload.get("document_prefix", "")),
            max_length=int(payload.get("max_length", 512)),
            normalize=bool(payload.get("normalize", True)),
            export_version=str(payload.get("export_version", "unknown")),
        )

    def _safe_file(self, model_dir: Path, name: str) -> Path:
        candidate = Path(name)
        if candidate.is_absolute() or any(part in ("", ".", "..") for part in candidate.parts):
            raise EmbeddingError(f"模型文件路径非法：{name}")
        path = model_dir / candidate
        if path.is_symlink():
            raise EmbeddingError(f"模型文件不允许符号链接：{name}")
        resolved = path.resolve()
        try:
            resolved.relative_to(model_dir.resolve())
        except ValueError as exc:
            raise EmbeddingError(f"模型文件越界：{name}") from exc
        if not resolved.is_file():
            raise EmbeddingError(f"模型文件缺失：{name}")
        return resolved

    def verify(self, model_dir: Path) -> None:
        for name, expected in self.files.items():
            path = self._safe_file(model_dir, name)
            actual = hashlib.sha256(path.read_bytes()).hexdigest()
            if actual != expected:
                raise EmbeddingError(f"模型文件哈希不符：{name}")

    def fingerprint(self) -> str:
        payload = {
            "name": self.name,
            "dim": self.dim,
            "license": self.license,
            "files": dict(sorted(self.files.items())),
            "pooling": self.pooling,
            "output": self.output,
            "query_instruction": self.query_instruction,
            "document_prefix": self.document_prefix,
            "max_length": self.max_length,
            "normalize": self.normalize,
            "export_version": self.export_version,
        }
        encoded = json.dumps(payload, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
        return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


class OnnxEmbedder:
    """ONNX Runtime CPU；BGE 参考契约：CLS pooling + 查询指令 + 文档无指令。

    `session`/`tokenizer` 只用于测试注入（真实环境从 MANIFEST 校验后的文件加载）。
    """

    def __init__(self, model_dir: Path, *, session=None, tokenizer=None, verify: bool = True):
        self.model_dir = Path(model_dir)
        self.manifest = ModelManifest.load(self.model_dir)
        if verify:
            self.manifest.verify(self.model_dir)
        self.dim = self.manifest.dim
        self.license = self.manifest.license
        self.query_instruction = self.manifest.query_instruction
        self.revision = (
            f"{self.manifest.name}-{self.manifest.export_version}-{self.manifest.fingerprint()[:12]}"
        )

        if session is None or tokenizer is None:
            try:
                import onnxruntime as ort  # type: ignore
                from tokenizers import Tokenizer  # type: ignore
            except ImportError as exc:  # pragma: no cover
                raise EmbeddingError("缺少 onnxruntime/tokenizers 依赖") from exc
            model_file = self.manifest._safe_file(self.model_dir, "model.onnx")
            tokenizer_file = self.manifest._safe_file(self.model_dir, "tokenizer.json")
            if session is None:
                # 受限 CPU（容器 --cpus 1）下，默认线程池会互相抢占导致单查 ~800ms；
                # 固定 1 线程实测更快、更可预测（可用 KNOWLEDGE_ONNX_THREADS 覆盖）。
                options = ort.SessionOptions()
                threads = int(os.getenv("KNOWLEDGE_ONNX_THREADS", "1"))
                options.intra_op_num_threads = max(1, threads)
                options.inter_op_num_threads = 1
                session = ort.InferenceSession(
                    str(model_file), sess_options=options, providers=["CPUExecutionProvider"]
                )
            if tokenizer is None:
                tokenizer = Tokenizer.from_file(str(tokenizer_file))

        self._session = session
        self._tokenizer = tokenizer
        if hasattr(self._tokenizer, "enable_truncation"):
            self._tokenizer.enable_truncation(max_length=self.manifest.max_length)
            self._tokenizer.enable_padding(pad_id=0, pad_token="[PAD]")
        self._input_names = {item.name for item in self._session.get_inputs()}
        self._output_names = [item.name for item in self._session.get_outputs()]

    def count_tokens(self, text: str) -> int:
        return len(self._tokenizer.encode(text).ids)

    def embed_query(self, query: str) -> np.ndarray:
        text = f"{self.manifest.query_instruction}{query}" if self.manifest.query_instruction else query
        return self._embed([text])[0]

    def embed_documents(self, texts: list[str]) -> np.ndarray:
        prefixed = [f"{self.manifest.document_prefix}{text}" for text in texts]
        return self._embed(prefixed)

    def _embed(self, texts: list[str]) -> np.ndarray:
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

        if self.manifest.output in self._output_names:
            outputs = self._session.run([self.manifest.output], feeds)
            hidden = np.asarray(outputs[0], dtype=np.float32)
        else:
            outputs = self._session.run(None, feeds)
            hidden = np.asarray(outputs[0], dtype=np.float32)

        if hidden.ndim == 2:  # 已池化（sentence_embedding）
            pooled = hidden
        elif hidden.ndim == 3:
            if self.manifest.pooling == "cls":
                pooled = hidden[:, 0, :]
            else:
                weights = mask[..., None].astype(np.float32)
                pooled = (hidden * weights).sum(axis=1) / np.clip(weights.sum(axis=1), 1e-6, None)
        else:
            raise EmbeddingError(f"模型输出维度不支持：{hidden.shape}")
        if pooled.shape[1] != self.dim:
            raise EmbeddingError(f"模型输出维度 {pooled.shape[1]} 与 MANIFEST.dim {self.dim} 不一致")
        return _l2_normalize(pooled) if self.manifest.normalize else pooled.astype(np.float32)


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
