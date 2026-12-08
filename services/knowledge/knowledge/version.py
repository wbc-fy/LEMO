"""索引版本指纹（ADR D5.3 / P1 计划 §5；PR #132 复审 R4）。

规则：
    index_version = "idx" + FORMAT + "." + MODEL + "." + preproc8 + "." + corpus16

- preproc8 = sha256(JSON(PREPROCESS, sort_keys))[:8]
- corpus16 = sha256(索引集合清单)[:16]，清单每行是
  chunk_id \t doc_id \t chunk_hash \t doc_hash \t review_status \t visibility
  \t license \t authorization_status \t authorization_ref \t doc_version \t active
  只有 authorization_status='approved' 的行才进入清单（与 DOC_FILTER 同源）；
  审核/可见性/授权状态、授权引用与文档版本全部进指纹。
- 至少 16 位十六进制；不用日期/自增号/切片数。
"""

from __future__ import annotations

import hashlib
import json
import sqlite3

from .config import ALLOWED_LICENSES, FORMAT_VERSION, MODEL_REVISION, PREPROCESS

_VERSION_SQL = """
SELECT c.chunk_id,
       c.doc_id,
       c.content_hash,
       d.content_hash,
       d.metadata_hash,
       d.active,
       COALESCE(v.checksum, '')
FROM chunks c
JOIN docs d ON d.doc_id = c.doc_id
LEFT JOIN chunk_vectors v ON v.chunk_id = c.chunk_id
WHERE d.active = 1
  AND d.authorization_status = 'approved'
  AND d.review_status = 'approved'
  AND d.visibility = 'public'
  AND d.license IN ({placeholders})
ORDER BY c.chunk_id
"""


def preprocess_fingerprint() -> str:
    payload = json.dumps(PREPROCESS, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:8]


def metadata_fingerprint(
    *,
    title: str,
    license: str,
    review_status: str,
    visibility: str,
    authorization_status: str,
    authorization_ref: str,
    source_url: str | None,
    source_updated_at: str | None,
    doc_version: str,
    active: int = 1,
) -> str:
    """文档元数据统一指纹（S3）：许可/审核/可见性/授权/active/URL/更新时间/版本/标题。

    幂等判断、实际更新与 index_version 都只认这一个值，避免三处口径漂移。
    """
    payload = {
        "title": title,
        "license": license,
        "review_status": review_status,
        "visibility": visibility,
        "authorization_status": authorization_status,
        "authorization_ref": authorization_ref,
        "source_url": source_url or "",
        "source_updated_at": source_updated_at or "",
        "doc_version": doc_version,
        "active": int(active),
    }
    if len(payload) != 10:  # pragma: no cover - 防御性
        raise AssertionError("元数据字段数变化必须同步更新指纹")
    encoded = json.dumps(payload, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()[:16]


def corpus_fingerprint(conn: sqlite3.Connection) -> str:
    licenses = sorted(ALLOWED_LICENSES)
    placeholders = ",".join("?" for _ in licenses)
    rows = conn.execute(_VERSION_SQL.format(placeholders=placeholders), licenses).fetchall()
    lines = []
    for row in rows:
        chunk_id, doc_id, chunk_hash, doc_hash, metadata_hash, active, vector_checksum = row
        lines.append(
            "\t".join(
                [
                    str(chunk_id),
                    str(doc_id),
                    str(chunk_hash),
                    str(doc_hash),
                    str(metadata_hash),
                    str(active),
                    str(vector_checksum),
                ]
            )
        )
    return hashlib.sha256("\n".join(lines).encode("utf-8")).hexdigest()[:16]


def compute_index_version(conn: sqlite3.Connection, model_revision: str = MODEL_REVISION) -> str:
    return f"idx{FORMAT_VERSION}.{model_revision}.{preprocess_fingerprint()}.{corpus_fingerprint(conn)}"
