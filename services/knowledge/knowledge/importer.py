"""导入管线：授权校验 → 路径安全 → 清洗 → 切片 → 幂等 upsert / 撤销删除。"""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path

from . import text as text_utils
from .chunker import chunk_document, sha16
from .clean import UnsafeDocumentError, clean_markdown
from .config import (
    ALLOWED_LICENSES,
    ALLOWED_REVIEW_STATUS,
    ALLOWED_SOURCE_URLS,
    ALLOWED_VISIBILITY,
    MAX_DOC_BYTES,
)
from .paths import UnsafePathError, normalize_source_id, resolve_within
from .store import DocRecord, Store, StoredChunk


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


def file_sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def load_authorizations(path: Path) -> dict[str, Authorization]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    records = payload.get("records")
    if not isinstance(records, list):
        raise AuthorizationError("授权清单缺少 records 数组")
    result: dict[str, Authorization] = {}
    for index, raw in enumerate(records):
        if not isinstance(raw, dict):
            raise AuthorizationError(f"records[{index}] 不是对象")
        source_id = normalize_source_id(str(raw.get("source_id", "")))
        if source_id in result:
            raise AuthorizationError(f"授权清单 source_id 重复：{source_id}")
        result[source_id] = Authorization(
            source_id=source_id,
            approved=bool(raw.get("approved", False)),
            approver=str(raw.get("approver", "")),
            approved_at=str(raw.get("approved_at", "")),
            license=str(raw.get("license", "")),
            scope=str(raw.get("scope", "")),
            version=str(raw.get("version", "")),
            content_sha256=str(raw.get("content_sha256", "")).lower(),
            source_url=(str(raw["source_url"]) if raw.get("source_url") else None),
            source_updated_at=(str(raw["source_updated_at"]) if raw.get("source_updated_at") else None),
            title=(str(raw["title"]) if raw.get("title") else None),
        )
    return result


def validate_authorization(
    auth: Authorization, file_path: Path, *, require_approval: bool = True
) -> str | None:
    """返回失败原因；通过返回 None。"""
    if require_approval and not auth.approved:
        return "授权未通过"
    if auth.license not in ALLOWED_LICENSES:
        return f"许可不在白名单：{auth.license or '(空)'}"
    if not auth.approver or not auth.approved_at:
        return "授权记录缺少审批人或日期"
    if not auth.scope:
        return "授权记录缺少使用范围"
    if not auth.version:
        return "授权记录缺少版本号"
    if auth.source_url is not None and auth.source_url not in ALLOWED_SOURCE_URLS:
        return f"source_url 不在站内白名单：{auth.source_url}"
    actual = file_sha256(file_path)
    if auth.content_sha256 != actual:
        return "内容哈希与授权记录不一致（文件被改动或未重新审核）"
    return None


def _to_root_relative(source_id: str, prefix: str) -> str:
    if prefix:
        if not source_id.startswith(prefix):
            raise UnsafePathError(f"source_id 必须以 {prefix} 开头：{source_id}")
        return source_id[len(prefix) :]
    return source_id


def _read_doc(file_path: Path) -> str:
    if file_path.stat().st_size > MAX_DOC_BYTES:
        raise UnsafeDocumentError(f"文档超过 {MAX_DOC_BYTES} 字节上限")
    return file_path.read_text(encoding="utf-8", errors="strict")


def _title_of(cleaned: str, auth: Authorization) -> str:
    if auth.title:
        return auth.title
    for line in cleaned.split("\n"):
        if line.startswith("# "):
            return line[2:].strip()[:80]
    return Path(auth.source_id).stem


def import_authorized(
    store: Store,
    *,
    root: Path,
    authorizations: dict[str, Authorization],
    prefix: str = "",
    dry_run: bool = False,
) -> ImportReport:
    items: list[ImportItem] = []
    warnings: list[str] = []
    authorized_files: set[str] = set()

    for source_id in sorted(authorizations):
        auth = authorizations[source_id]
        if not auth.approved:
            if not dry_run and store.get_document(source_id) is not None:
                store.delete_document(source_id)
                items.append(ImportItem(source_id, "revoked", "授权已撤销，旧索引已删除"))
            else:
                items.append(ImportItem(source_id, "skipped", "授权为撤销状态"))
            continue

        authorized_files.add(source_id)
        try:
            rel = _to_root_relative(source_id, prefix)
            file_path = resolve_within(root, rel)
        except (UnsafePathError, OSError) as exc:
            items.append(ImportItem(source_id, "failed", f"路径校验失败：{exc}"))
            continue

        try:
            failure = validate_authorization(auth, file_path)
            if failure:
                items.append(ImportItem(source_id, "failed", failure))
                continue
            raw = _read_doc(file_path)
            cleaned = clean_markdown(raw)
        except (AuthorizationError, UnsafeDocumentError, OSError, UnicodeDecodeError) as exc:
            items.append(ImportItem(source_id, "failed", f"读取/清洗失败：{exc}"))
            continue

        if not cleaned.text:
            items.append(ImportItem(source_id, "failed", "清洗后为空"))
            continue

        doc_id = sha16(f"doc:{source_id}")
        chunks = chunk_document(doc_id, cleaned.text)
        if not chunks:
            items.append(ImportItem(source_id, "failed", "切片后为空"))
            continue

        doc = DocRecord(
            doc_id=doc_id,
            source_id=source_id,
            title=_title_of(cleaned.text, auth),
            source_type="user_help",
            source_url=auth.source_url,
            license=auth.license,
            visibility="public",
            review_status="approved",
            authorization_status=auth.status,
            authorization_ref=auth.ref,
            content_hash=sha16(cleaned.text),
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
            and str(existing["doc_version"]) == doc.doc_version
            and str(existing["authorization_ref"]) == doc.authorization_ref
            and store.chunk_hashes(doc_id) == [chunk.content_hash for chunk in stored]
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

        if dry_run:
            items.append(
                ImportItem(
                    source_id,
                    "imported" if existing is None else "updated",
                    "dry-run 未写库",
                    chunks=len(stored),
                    content_hash=doc.content_hash,
                    detail={"hidden_removed": cleaned.hidden_removed},
                )
            )
            continue

        action = store.upsert_document(doc, stored, replace=True)
        items.append(
            ImportItem(
                source_id,
                "imported" if action == "inserted" else "updated",
                "",
                chunks=len(stored),
                content_hash=doc.content_hash,
                detail={"hidden_removed": cleaned.hidden_removed},
            )
        )

    # 目录里有文件但没授权：只警告，绝不导入。
    try:
        from .paths import list_markdown_files

        for rel in list_markdown_files(root):
            source_id = f"{prefix}{rel}" if prefix else rel
            if source_id not in authorized_files and source_id not in authorizations:
                warnings.append(f"未授权，已跳过：{source_id}")
    except (UnsafePathError, OSError) as exc:
        warnings.append(f"列出语料文件失败：{exc}")

    return ImportReport(index_version=store.index_version(), items=items, warnings=warnings)


def remove_by_source_id(store: Store, source_id: str) -> bool:
    normalized = normalize_source_id(source_id)
    return store.delete_document(normalized)


def sha256_full(path: Path) -> str:
    return file_sha256(path)


def normalize_record_source_id(source_id: str) -> str:
    return normalize_source_id(source_id)


def allowed_visibility(values: tuple[str, ...] | None = None) -> frozenset[str]:
    return ALLOWED_VISIBILITY if values is None else frozenset(values)


def allowed_review() -> frozenset[str]:
    return ALLOWED_REVIEW_STATUS


def compact_query(text: str) -> str:
    return text_utils.compact(text)
