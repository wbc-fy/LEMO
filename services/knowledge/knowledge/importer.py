"""导入管线：严格授权校验 → 路径安全 → 单次读取 → 清洗切片 → 幂等 upsert / 失效下线。

复审 R1/R2/R3 要点：
- 授权清单是**权威来源**：不在清单、记录被移除、approved=false、文件缺失、许可非法、
  哈希不匹配，都会把旧索引下线（删除文档/切片/FTS 行），而不是继续服务旧内容。
- 授权字段严格校验（类型/枚举/格式），不做 bool("false") 之类的隐式转换。
- 文件字节只读一次，同一份 bytes 既算授权哈希又做清洗解析。
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path

from .chunker import chunk_document, sha16
from .clean import UnsafeDocumentError, clean_markdown
from .config import (
    ALLOWED_LICENSES,
    ALLOWED_SCOPES,
    ALLOWED_SOURCE_URLS,
    DATE_RE,
    NAMESPACE_SCOPES,
    SHA256_RE,
    VERSION_RE,
)
from .paths import (
    UnsafePathError,
    normalize_source_id,
    read_corpus_bytes,
)
from .store import DocRecord, Store, StoredChunk
from .version import metadata_fingerprint
from .embedding import Embedder, validate_vector


class AuthorizationError(ValueError):
    """授权记录缺失/未通过/与文件内容不一致。"""


@dataclass
class Authorization:
    source_id: str
    approved: bool
    approver: str
    approved_at: str
    license: str
    scope: str
    version: str
    content_sha256: str
    source_url: str | None = None
    source_updated_at: str | None = None
    title: str | None = None

    @property
    def status(self) -> str:
        return "approved" if self.approved else "revoked"

    @property
    def ref(self) -> str:
        return f"auth:{self.approver}@{self.approved_at}:{self.version}"


@dataclass
class ImportItem:
    source_id: str
    action: str
    reason: str = ""
    chunks: int = 0
    content_hash: str = ""
    detail: dict[str, object] = field(default_factory=dict)


@dataclass
class ImportReport:
    index_version: str
    items: list[ImportItem]
    warnings: list[str]
    errors: list[str] = field(default_factory=list)

    @property
    def totals(self) -> dict[str, int]:
        totals = {"imported": 0, "updated": 0, "skipped": 0, "revoked": 0, "failed": 0}
        for item in self.items:
            totals[item.action] = totals.get(item.action, 0) + 1
        return totals

    def to_dict(self, *, dry_run: bool) -> dict[str, object]:
        return {
            "generated_at": datetime.now(timezone.utc).replace(microsecond=0).isoformat(),
            "dry_run": dry_run,
            "index_version": self.index_version,
            "totals": self.totals,
            "warnings": self.warnings,
            "errors": self.errors,
            "items": [
                {
                    "source_id": item.source_id,
                    "action": item.action,
                    "reason": item.reason,
                    "chunks": item.chunks,
                    "content_hash": item.content_hash,
                    **({"detail": item.detail} if item.detail else {}),
                }
                for item in self.items
            ],
        }


def _require(condition: bool, message: str) -> None:
    if not condition:
        raise AuthorizationError(message)


def parse_authorization(raw: object, index: int) -> Authorization:
    """严格解析一条授权记录：类型不对就是错误，绝不做隐式转换。"""
    where = f"records[{index}]"
    _require(isinstance(raw, dict), f"{where} 不是对象")
    record: dict[str, object] = raw  # type: ignore[assignment]

    source_raw = record.get("source_id")
    _require(isinstance(source_raw, str) and source_raw.strip() != "", f"{where}.source_id 必须是非空字符串")
    source_id = normalize_source_id(str(source_raw))

    approved = record.get("approved")
    _require(type(approved) is bool, f"{where}.approved 必须是布尔值（不接受字符串/数字）")

    approver = record.get("approver")
    _require(isinstance(approver, str) and approver.strip() != "", f"{where}.approver 必须是非空字符串")

    approved_at = record.get("approved_at")
    _require(
        isinstance(approved_at, str) and bool(DATE_RE.match(approved_at)),
        f"{where}.approved_at 必须是 YYYY-MM-DD",
    )

    license_name = record.get("license")
    _require(
        isinstance(license_name, str) and license_name in ALLOWED_LICENSES,
        f"{where}.license 不在白名单：{license_name!r}",
    )

    scope = record.get("scope")
    _require(
        isinstance(scope, str) and scope in ALLOWED_SCOPES,
        f"{where}.scope 不在白名单：{scope!r}",
    )

    version = record.get("version")
    _require(
        isinstance(version, str) and bool(VERSION_RE.match(version)),
        f"{where}.version 必须匹配 {VERSION_RE.pattern}",
    )

    content_sha256 = record.get("content_sha256")
    _require(
        isinstance(content_sha256, str) and bool(SHA256_RE.match(content_sha256)),
        f"{where}.content_sha256 必须是 64 位小写十六进制",
    )

    source_url = record.get("source_url")
    if source_url is not None:
        _require(
            isinstance(source_url, str) and source_url in ALLOWED_SOURCE_URLS,
            f"{where}.source_url 不在站内白名单：{source_url!r}",
        )

    source_updated_at = record.get("source_updated_at")
    if source_updated_at is not None:
        _require(
            isinstance(source_updated_at, str) and bool(DATE_RE.match(source_updated_at)),
            f"{where}.source_updated_at 必须是 YYYY-MM-DD",
        )

    title = record.get("title")
    if title is not None:
        _require(isinstance(title, str) and title.strip() != "", f"{where}.title 必须是非空字符串")

    return Authorization(
        source_id=source_id,
        approved=bool(approved),
        approver=approver.strip(),
        approved_at=approved_at,
        license=license_name,
        scope=scope,
        version=version,
        content_sha256=content_sha256,
        source_url=source_url,
        source_updated_at=source_updated_at,
        title=title,
    )


def load_authorizations(path: Path) -> tuple[dict[str, Authorization], list[str]]:
    """从文件读取并解析；CLI 应改用 bytes 版本，保证哈希与解析是同一份字节。"""
    return load_authorizations_bytes(path.read_bytes())


def load_authorizations_bytes(data: bytes) -> tuple[dict[str, Authorization], list[str]]:
    """返回（有效记录, 错误列表）。整份清单结构错误直接抛；单条记录错误进 errors。

    S1/T2：重复 source_id 不接受"先到先得"——按**原始 source_id** 先做重复扫描，
    即使其中一条字段校验失败，也要把同名记录全部作废，防止"合法批准 + 非法撤销"并存时仍保留授权。
    """
    try:
        payload = json.loads(data.decode("utf-8"))
    except (json.JSONDecodeError, UnicodeDecodeError) as exc:
        raise AuthorizationError(f"授权清单不是合法 JSON：{exc}") from exc
    records = payload.get("records") if isinstance(payload, dict) else None
    if not isinstance(records, list):
        raise AuthorizationError("授权清单缺少 records 数组")

    raw_ids: list[str | None] = []
    counts: dict[str, int] = {}
    for raw in records:
        source_id: str | None = None
        if isinstance(raw, dict):
            candidate = raw.get("source_id")
            if isinstance(candidate, str) and candidate.strip():
                try:
                    source_id = normalize_source_id(candidate)
                except UnsafePathError:
                    source_id = None
        raw_ids.append(source_id)
        if source_id is not None:
            counts[source_id] = counts.get(source_id, 0) + 1

    parsed: list[Authorization] = []
    errors: list[str] = []
    duplicates: set[str] = {key for key, count in counts.items() if count > 1}
    for index, raw in enumerate(records):
        source_id = raw_ids[index]
        if source_id is not None and source_id in duplicates:
            errors.append(
                f"授权清单 source_id 重复：{source_id}（{counts[source_id]} 条，全部判定无效并下线旧索引）"
            )
            continue
        try:
            parsed.append(parse_authorization(raw, index))
        except (AuthorizationError, UnsafePathError) as exc:
            errors.append(str(exc))

    result: dict[str, Authorization] = {}
    for auth in parsed:
        result[auth.source_id] = auth
    return result, errors


def validate_authorization(auth: Authorization, file_sha256: str) -> str | None:
    """字段已在解析时校验；这里只核对文件字节哈希。"""
    if auth.content_sha256 != file_sha256:
        return "内容哈希与授权记录不一致（文件被改动或未重新审核）"
    return None


def validate_scope_binding(
    authorizations: dict[str, Authorization], namespace: str
) -> list[str]:
    """正式命名空间只接受自己的 scope，防止把 docs/help 授权复用到 docs/models。

    `ALLOWED_SCOPES` 是全局白名单；这里再做一次"命名空间 → 唯一 scope"绑定。
    非正式命名空间（fixture/diagnostic）不调用本函数。
    """
    allowed = NAMESPACE_SCOPES.get(namespace)
    if allowed is None:
        return [f"未知的正式命名空间：{namespace}"]
    return [
        f"{source_id} 的 scope={auth.scope!r} 与命名空间 {namespace} 要求的 "
        f"{sorted(allowed)} 不一致，拒绝导入"
        for source_id, auth in sorted(authorizations.items())
        if auth.scope not in allowed
    ]


def _to_root_relative(source_id: str, prefix: str) -> str:
    if prefix:
        if not source_id.startswith(prefix):
            raise UnsafePathError(f"source_id 必须以 {prefix} 开头：{source_id}")
        return source_id[len(prefix) :]
    return source_id


def _title_of(cleaned: str, auth: Authorization) -> str:
    if auth.title:
        return auth.title
    for line in cleaned.split("\n"):
        if line.startswith("# "):
            return line[2:].strip()[:80]
    return Path(auth.source_id).stem


def _offline(store: Store, source_id: str) -> bool:
    """下线旧索引；没有就返回 False。"""
    return store.delete_document(source_id)


def import_authorized(
    store: Store,
    *,
    root: Path,
    authorizations: dict[str, Authorization],
    prefix: str = "",
    dry_run: bool = False,
    schema_errors: list[str] | None = None,
    manifest_sha256: str = "",
    embedder: Embedder | None = None,
) -> ImportReport:
    items: list[ImportItem] = []
    warnings: list[str] = []
    errors = list(schema_errors or [])
    approved_valid: set[str] = set()
    if not dry_run:
        # 导入/对账未完成时禁止检索：先降级，完整成功后再恢复 ok。
        store.set_auth_health("degraded", manifest_sha256 or "", reason="导入与对账进行中")

    for source_id in sorted(authorizations):
        auth = authorizations[source_id]
        if not auth.approved:
            if _offline(store, source_id):
                items.append(ImportItem(source_id, "revoked", "授权已撤销，旧索引已删除"))
            else:
                items.append(ImportItem(source_id, "skipped", "授权为撤销状态"))
            continue

        try:
            rel = _to_root_relative(source_id, prefix)
            corpus_file = read_corpus_bytes(root, rel)
        except (UnsafePathError, OSError) as exc:
            _offline(store, source_id)
            items.append(ImportItem(source_id, "failed", f"路径/读取失败，已下线旧索引：{exc}"))
            continue

        file_sha = hashlib.sha256(corpus_file.data).hexdigest()
        failure = validate_authorization(auth, file_sha)
        if failure:
            _offline(store, source_id)
            items.append(ImportItem(source_id, "failed", f"{failure}；已下线旧索引"))
            continue

        try:
            raw_text = corpus_file.data.decode("utf-8")
            cleaned = clean_markdown(raw_text)
        except (UnsafeDocumentError, UnicodeDecodeError) as exc:
            _offline(store, source_id)
            items.append(ImportItem(source_id, "failed", f"读取/清洗失败，已下线旧索引：{exc}"))
            continue

        if not cleaned.text:
            _offline(store, source_id)
            items.append(ImportItem(source_id, "failed", "清洗后为空，已下线旧索引"))
            continue

        doc_id = sha16(f"doc:{source_id}")
        chunks = chunk_document(doc_id, cleaned.text)
        if not chunks:
            _offline(store, source_id)
            items.append(ImportItem(source_id, "failed", "切片后为空，已下线旧索引"))
            continue

        approved_valid.add(source_id)
        title = _title_of(cleaned.text, auth)
        metadata_hash = metadata_fingerprint(
            title=title,
            license=auth.license,
            review_status="approved",
            visibility="public",
            authorization_status=auth.status,
            authorization_ref=auth.ref,
            source_url=auth.source_url,
            source_updated_at=auth.source_updated_at or auth.approved_at,
            doc_version=auth.version,
            active=1,
        )
        doc = DocRecord(
            doc_id=doc_id,
            source_id=source_id,
            title=title,
            source_type="user_help",
            source_url=auth.source_url,
            license=auth.license,
            visibility="public",
            review_status="approved",
            authorization_status=auth.status,
            authorization_ref=auth.ref,
            content_hash=sha16(cleaned.text),
            metadata_hash=metadata_hash,
            doc_version=auth.version,
            source_updated_at=auth.source_updated_at or auth.approved_at,
        )
        stored = [
            StoredChunk(
                chunk_id=chunk.chunk_id,
                ordinal=chunk.ordinal,
                heading=chunk.heading,
                section_path=chunk.section_path,
                text=chunk.text,
                content_hash=chunk.content_hash,
                token_count=chunk.token_count,
                tokens=chunk.tokens,
            )
            for chunk in chunks
        ]

        existing = store.get_document(source_id)
        unchanged = (
            existing is not None
            and str(existing["content_hash"]) == doc.content_hash
            and str(existing["metadata_hash"]) == doc.metadata_hash
            and str(existing["authorization_status"]) == "approved"
            and store.chunk_hashes(doc_id) == [chunk.content_hash for chunk in stored]
            and (
                embedder is None
                or store.doc_vector_count(doc_id, embedder.revision) == len(stored)
            )
        )
        if unchanged:
            items.append(
                ImportItem(
                    source_id,
                    "skipped",
                    "内容与授权均未变化",
                    chunks=len(stored),
                    content_hash=doc.content_hash,
                )
            )
            continue

        vectors: list[tuple[str, bytes, float, str]] | None = None
        if embedder is not None:
            # 同一文档局部更新时，以正文和模型版本复用向量，切片编号允许变化。
            cached = store.cached_vectors(doc_id, embedder.revision, embedder.dim)
            missing = list(dict.fromkeys(chunk.text for chunk in stored if chunk.text not in cached))
            matrix = embedder.embed_documents(missing) if missing else []
            if len(matrix) != len(missing):
                _offline(store, source_id)
                items.append(ImportItem(source_id, "failed", "向量数量与切片不一致，已下线旧索引"))
                continue
            for text, raw_vector in zip(missing, matrix):
                vector = validate_vector(raw_vector, embedder.dim)
                checksum = hashlib.sha256(
                    vector.tobytes() + embedder.revision.encode("utf-8")
                ).hexdigest()[:16]
                norm = float((vector.astype("float64") ** 2).sum() ** 0.5)
                cached[text] = (vector.tobytes(), norm, checksum)
            vectors = [(chunk.chunk_id, *cached[chunk.text]) for chunk in stored]

        if dry_run:
            items.append(
                ImportItem(
                    source_id,
                    "imported" if existing is None else "updated",
                    "dry-run 未写库",
                    chunks=len(stored),
                    content_hash=doc.content_hash,
                    detail={
                        "hidden_removed": cleaned.hidden_removed,
                        "vectors": 0 if vectors is None else len(vectors),
                    },
                )
            )
            continue

        if vectors is not None:
            store.register_model(
                embedder.revision, type(embedder).__name__, embedder.license, embedder.dim, "local"
            )
        action = store.upsert_document(
            doc,
            stored,
            replace=True,
            vectors=vectors,
            model_revision=None if embedder is None else embedder.revision,
        )
        items.append(
            ImportItem(
                source_id,
                "imported" if action == "inserted" else "updated",
                "",
                chunks=len(stored),
                content_hash=doc.content_hash,
                detail={"hidden_removed": cleaned.hidden_removed, "embedded": len(missing) if embedder else 0},
            )
        )

    # 对账：库里已索引、但不在"当前有效授权集合"里的文档，全部下线。
    if not dry_run:
        for stale in sorted(store.list_indexed_source_ids() - approved_valid):
            if stale in authorizations:
                continue  # 本轮已按失败/撤销处理
            if _offline(store, stale):
                items.append(ImportItem(stale, "revoked", "授权清单已移除该记录，旧索引已下线"))

    # 目录里有文件但没授权：只警告，绝不导入。
    try:
        from .paths import list_markdown_files

        for rel in list_markdown_files(root):
            source_id = f"{prefix}{rel}" if prefix else rel
            if source_id not in authorizations:
                warnings.append(f"未授权，已跳过：{source_id}")
    except (UnsafePathError, OSError) as exc:
        warnings.append(f"列出语料文件失败：{exc}")

    report = ImportReport(
        index_version=store.index_version(),
        items=items,
        warnings=warnings,
        errors=errors,
    )
    if not dry_run:
        complete = not errors and report.totals["failed"] == 0
        if complete:
            store.set_auth_health("ok", manifest_sha256 or "")
        else:
            reason = "; ".join(errors[:3]) if errors else "存在导入失败项，索引保持降级"
            store.set_auth_health("degraded", manifest_sha256 or "", reason=reason)
    return report


def remove_by_source_id(store: Store, source_id: str) -> bool:
    normalized = normalize_source_id(source_id)
    return store.delete_document(normalized)
