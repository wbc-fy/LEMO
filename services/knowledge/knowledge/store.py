"""SQLite 存储：文档、切片、FTS5 索引、事务、版本与一致读快照。

设计要点（PR #132 复审 R1/R4/R14）：
- 只有 approved + public + 允许许可 + authorization_status='approved' 的文档会落切片与 FTS 行；
  导入阶段拒绝，查询阶段用同一组条件再过滤（双保险）。DOC_FILTER 与版本 SQL 同源。
- 文档/切片/FTS/index_version 在**同一个 IMMEDIATE 事务**里提交；任何一步失败整体回滚。
- 检索用 `retrieve_snapshot()`：版本与命中行在同一个读事务里取，避免"版本 A 的结果配版本 B"。
- 启动时校验 format/model/preprocess；不匹配直接拒绝启动，绝不复用旧索引。
- FTS 表与 chunks 行数不一致（例如曾经降级）时，启动自动从 chunks 完整重建。
"""

from __future__ import annotations

import functools
import sqlite3
import threading
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

from .config import (
    ALLOWED_LICENSES,
    FORMAT_VERSION,
    FORMAL_NAMESPACE,
    MODEL_REVISION,
    MODES,
    PREPROCESS,
)
from .version import compute_index_version, preprocess_fingerprint

SCHEMA = """
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS docs (
  doc_id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  source_type TEXT NOT NULL,
  source_url TEXT,
  license TEXT NOT NULL,
  visibility TEXT NOT NULL,
  review_status TEXT NOT NULL,
  authorization_status TEXT NOT NULL,
  authorization_ref TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  content_hash TEXT NOT NULL,
  metadata_hash TEXT NOT NULL,
  doc_version TEXT NOT NULL,
  source_updated_at TEXT,
  indexed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS chunks (
  chunk_id TEXT PRIMARY KEY,
  doc_id TEXT NOT NULL REFERENCES docs(doc_id) ON DELETE CASCADE,
  ordinal INTEGER NOT NULL,
  heading TEXT NOT NULL,
  section_path TEXT NOT NULL,
  text TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  token_count INTEGER NOT NULL,
  tokens TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chunks_doc ON chunks(doc_id);
"""

FTS_SCHEMA = """
CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(
  chunk_id UNINDEXED,
  tokens,
  tokenize = 'unicode61'
);
"""

# 所有可见性判断的单一来源：查询、版本、统计都引用这段。
DOC_FILTER = """
  d.active = 1
  AND d.authorization_status = 'approved'
  AND d.review_status = 'approved'
  AND d.visibility = 'public'
  AND d.license IN ({licenses})
"""


class IndexFormatMismatch(RuntimeError):
    """库里的索引格式/模型/预处理版本与当前代码不一致。"""


class IndexModeMismatch(RuntimeError):
    """库的 mode/namespace 与本次打开时声明的不一致（禁止跨模式复用）。"""


class IndexUnavailable(RuntimeError):
    """授权健康状态不允许对外提供检索（授权清单缺失/损坏后必须失败关闭）。"""


@dataclass
class DocRecord:
    doc_id: str
    source_id: str
    title: str
    source_type: str
    source_url: str | None
    license: str
    visibility: str
    review_status: str
    authorization_status: str
    authorization_ref: str
    content_hash: str
    metadata_hash: str
    doc_version: str
    source_updated_at: str | None


@dataclass
class StoredChunk:
    chunk_id: str
    ordinal: int
    heading: str
    section_path: str
    text: str
    content_hash: str
    token_count: int
    tokens: str


@dataclass
class SearchRow:
    chunk_id: str
    doc_id: str
    section_path: str
    text: str
    tokens: str
    source_id: str
    source_url: str | None
    source_updated_at: str | None
    license: str


@dataclass
class Snapshot:
    index_version: str
    rows: list[SearchRow]


def utc_now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def _locked(method):  # type: ignore[no-untyped-def]
    """同步端点在线程池里跑：连接开 check_same_thread=False，读写同一把 RLock 串行化。"""

    @functools.wraps(method)
    def wrapper(self, *args, **kwargs):  # type: ignore[no-untyped-def]
        with self._lock:
            return method(self, *args, **kwargs)

    return wrapper


class Store:
    def __init__(
        self,
        db_path: Path | str,
        *,
        mode: str = "formal",
        namespace: str = FORMAL_NAMESPACE,
    ):
        if mode not in MODES:
            raise ValueError(f"未知模式：{mode}")
        if not namespace or not isinstance(namespace, str):
            raise ValueError("namespace 必须是非空字符串")
        self.mode = mode
        self.namespace = namespace
        self.db_path = Path(db_path)
        if str(self.db_path) != ":memory:":
            self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self.conn = sqlite3.connect(self.db_path, isolation_level=None, check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        self.conn.execute("PRAGMA foreign_keys = ON")
        self.conn.executescript(SCHEMA)
        self._verify_format()
        self._verify_mode()
        self.fts_available = self._init_fts()
        if self.fts_available:
            self._ensure_fts_consistency()
        self._set_meta("format", FORMAT_VERSION)
        self._set_meta("model", MODEL_REVISION)
        self._set_meta("preprocess", preprocess_fingerprint())
        self._set_meta("preprocess_json", str(PREPROCESS))
        self._set_meta("mode", mode)
        self._set_meta("namespace", namespace)
        if self.get_meta("index_version") is None:
            self._refresh_version()

    # ---------- 生命周期 ----------
    @_locked
    def close(self) -> None:
        self.conn.close()

    def _verify_format(self) -> None:
        """启动即校验：不允许把旧格式/旧预处理索引当新索引用。"""
        stored_format = self.get_meta("format")
        stored_model = self.get_meta("model")
        stored_preprocess = self.get_meta("preprocess")
        has_data = self.conn.execute("SELECT COUNT(*) FROM chunks").fetchone()[0] > 0
        if not has_data and stored_format is None:
            return  # 全新空库
        expected = {
            "format": FORMAT_VERSION,
            "model": MODEL_REVISION,
            "preprocess": preprocess_fingerprint(),
        }
        actual = {
            "format": stored_format,
            "model": stored_model,
            "preprocess": stored_preprocess,
        }
        mismatched = [key for key, value in expected.items() if actual[key] != value]
        if mismatched:
            raise IndexFormatMismatch(
                "索引格式不匹配（" + ", ".join(mismatched) + "）：请删除旧索引后全量重建，"
                "禁止直接复用旧库"
            )

    @_locked
    def _verify_mode(self) -> None:
        """mode/namespace 持久化在 meta 里：不一致就拒绝，不靠 cwd 或默认路径猜。"""
        stored_mode = self.get_meta("mode")
        stored_namespace = self.get_meta("namespace")
        has_data = self.conn.execute("SELECT COUNT(*) FROM chunks").fetchone()[0] > 0
        if stored_mode is None:
            if has_data:
                raise IndexModeMismatch("旧索引缺少 mode/namespace 元数据，请全量重建")
            return
        if stored_mode != self.mode or stored_namespace != self.namespace:
            raise IndexModeMismatch(
                f"索引模式/命名空间不一致：库={stored_mode}/{stored_namespace}，"
                f"请求={self.mode}/{self.namespace}"
            )

    def _init_fts(self) -> bool:
        try:
            self.conn.executescript(FTS_SCHEMA)
            return True
        except sqlite3.OperationalError:
            return False

    def _ensure_fts_consistency(self) -> None:
        """FTS 与 chunks 行数不一致（降级期导入/重建失败）时，从 chunks 完整重建。"""
        chunk_count = int(self.conn.execute("SELECT COUNT(*) FROM chunks").fetchone()[0])
        fts_count = int(self.conn.execute("SELECT COUNT(*) FROM chunks_fts").fetchone()[0])
        if chunk_count != fts_count:
            self.rebuild_fts()
            chunk_count = int(self.conn.execute("SELECT COUNT(*) FROM chunks").fetchone()[0])
            fts_count = int(self.conn.execute("SELECT COUNT(*) FROM chunks_fts").fetchone()[0])
            if chunk_count != fts_count:
                raise RuntimeError(f"FTS 重建后行数仍不一致：chunks={chunk_count} fts={fts_count}")

    @_locked
    def rebuild_fts(self) -> int:
        """从 chunks 全量重建 FTS（同 rowid 关联，保证 chunk_id 不串）。"""
        if not self.fts_available:
            return 0
        self.conn.execute("BEGIN IMMEDIATE")
        try:
            self.conn.execute("DELETE FROM chunks_fts")
            self.conn.execute(
                "INSERT INTO chunks_fts(rowid, chunk_id, tokens) "
                "SELECT rowid, chunk_id, tokens FROM chunks ORDER BY rowid"
            )
            self.conn.execute("COMMIT")
        except Exception:
            self.conn.execute("ROLLBACK")
            raise
        return int(self.conn.execute("SELECT COUNT(*) FROM chunks_fts").fetchone()[0])

    # ---------- meta ----------
    def _set_meta(self, key: str, value: str) -> None:
        self.conn.execute(
            "INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            (key, value),
        )

    @_locked
    def get_meta(self, key: str) -> str | None:
        row = self.conn.execute("SELECT value FROM meta WHERE key = ?", (key,)).fetchone()
        return None if row is None else str(row["value"])

    def _refresh_version(self) -> str:
        version = compute_index_version(self.conn)
        self._set_meta("index_version", version)
        return version

    @_locked
    def index_version(self) -> str:
        stored = self.get_meta("index_version")
        if stored:
            return stored
        return self._refresh_version()

    @_locked
    def recompute_version(self) -> str:
        """重算并落库；用于状态位修改后的重放与测试。"""
        return self._refresh_version()

    # ---------- 授权健康状态（T1） ----------
    @_locked
    def set_auth_health(self, status: str, manifest_sha256: str, *, reason: str = "") -> None:
        if status not in {"ok", "degraded"}:
            raise ValueError(f"未知授权健康状态：{status}")
        self._set_meta("auth_health", status)
        self._set_meta("auth_manifest_sha256", manifest_sha256)
        self._set_meta("auth_checked_at", utc_now())
        self._set_meta("auth_reason", reason)

    @_locked
    def auth_status(self) -> dict[str, str]:
        return {
            "health": self.get_meta("auth_health") or "unknown",
            "manifest_sha256": self.get_meta("auth_manifest_sha256") or "",
            "checked_at": self.get_meta("auth_checked_at") or "",
            "reason": self.get_meta("auth_reason") or "",
        }

    @_locked
    def assert_retrieval_allowed(self) -> None:
        """有文档时，授权健康必须是 ok；否则失败关闭（T1）。"""
        if self.stats()["docs"] == 0:
            return
        status = self.auth_status()
        if status["health"] != "ok":
            reason = status["reason"] or "授权清单未成功校验"
            raise IndexUnavailable(f"知识索引授权状态不可用：{reason}")

    # ---------- 读取 ----------
    @_locked
    def get_document(self, source_id: str) -> sqlite3.Row | None:
        return self.conn.execute("SELECT * FROM docs WHERE source_id = ?", (source_id,)).fetchone()

    @_locked
    def list_indexed_source_ids(self) -> set[str]:
        licenses = sorted(ALLOWED_LICENSES)
        placeholders = ",".join("?" for _ in licenses)
        rows = self.conn.execute(
            f"SELECT d.source_id FROM docs d WHERE {DOC_FILTER.format(licenses=placeholders)}",
            licenses,
        ).fetchall()
        return {str(row["source_id"]) for row in rows}

    @_locked
    def chunk_hashes(self, doc_id: str) -> list[str]:
        rows = self.conn.execute(
            "SELECT content_hash FROM chunks WHERE doc_id = ? ORDER BY ordinal", (doc_id,)
        ).fetchall()
        return [str(row["content_hash"]) for row in rows]

    @_locked
    def stats(self) -> dict[str, int]:
        licenses = sorted(ALLOWED_LICENSES)
        placeholders = ",".join("?" for _ in licenses)
        doc_count = self.conn.execute(
            f"SELECT COUNT(*) FROM docs d WHERE {DOC_FILTER.format(licenses=placeholders)}", licenses
        ).fetchone()[0]
        chunk_count = self.conn.execute(
            "SELECT COUNT(*) FROM chunks c JOIN docs d ON d.doc_id = c.doc_id "
            f"WHERE {DOC_FILTER.format(licenses=placeholders)}",
            licenses,
        ).fetchone()[0]
        return {"docs": int(doc_count), "chunks": int(chunk_count)}

    # ---------- 写入（单事务） ----------
    @_locked
    def upsert_document(self, doc: DocRecord, chunks: list[StoredChunk], replace: bool = True) -> str:
        self.conn.execute("BEGIN IMMEDIATE")
        try:
            existing = self.get_document(doc.source_id)
            action = "inserted"
            if existing is not None:
                if not replace:
                    self.conn.execute("COMMIT")
                    return "skipped"
                action = "updated"
                self._delete_chunks(str(existing["doc_id"]))
                self.conn.execute("DELETE FROM docs WHERE doc_id = ?", (str(existing["doc_id"]),))

            self.conn.execute(
                """
                INSERT INTO docs (
                  doc_id, source_id, title, source_type, source_url, license, visibility,
                  review_status, authorization_status, authorization_ref, active,
                  content_hash, metadata_hash, doc_version, source_updated_at, indexed_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)
                """,
                (
                    doc.doc_id,
                    doc.source_id,
                    doc.title,
                    doc.source_type,
                    doc.source_url,
                    doc.license,
                    doc.visibility,
                    doc.review_status,
                    doc.authorization_status,
                    doc.authorization_ref,
                    doc.content_hash,
                    doc.metadata_hash,
                    doc.doc_version,
                    doc.source_updated_at,
                    utc_now(),
                ),
            )
            for chunk in chunks:
                cursor = self.conn.execute(
                    """
                    INSERT INTO chunks (
                      chunk_id, doc_id, ordinal, heading, section_path, text,
                      content_hash, token_count, tokens
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        chunk.chunk_id,
                        doc.doc_id,
                        chunk.ordinal,
                        chunk.heading,
                        chunk.section_path,
                        chunk.text,
                        chunk.content_hash,
                        chunk.token_count,
                        chunk.tokens,
                    ),
                )
                if self.fts_available:
                    self.conn.execute(
                        "INSERT INTO chunks_fts(rowid, chunk_id, tokens) VALUES (?, ?, ?)",
                        (int(cursor.lastrowid), chunk.chunk_id, chunk.tokens),
                    )
            # 版本与数据在同一个事务里提交：不存在"数据新、版本旧"的窗口。
            self._refresh_version()
            self.conn.execute("COMMIT")
        except Exception:
            self.conn.execute("ROLLBACK")
            raise
        return action

    @_locked
    def delete_document(self, source_id: str) -> bool:
        self.conn.execute("BEGIN IMMEDIATE")
        try:
            existing = self.get_document(source_id)
            if existing is None:
                self.conn.execute("COMMIT")
                return False
            doc_id = str(existing["doc_id"])
            self._delete_chunks(doc_id)
            self.conn.execute("DELETE FROM docs WHERE doc_id = ?", (doc_id,))
            self._refresh_version()
            self.conn.execute("COMMIT")
        except Exception:
            self.conn.execute("ROLLBACK")
            raise
        return True

    def _delete_chunks(self, doc_id: str) -> None:
        if self.fts_available:
            self.conn.execute(
                "DELETE FROM chunks_fts WHERE rowid IN (SELECT rowid FROM chunks WHERE doc_id = ?)",
                (doc_id,),
            )
        self.conn.execute("DELETE FROM chunks WHERE doc_id = ?", (doc_id,))

    # ---------- 检索 ----------
    @_locked
    def retrieve_snapshot(self, tokens: list[str], top_k: int) -> Snapshot:
        """一致读：版本与命中行在同一个读事务里取，拿不到就返回空快照。"""
        self.conn.execute("BEGIN")
        try:
            version = self.get_meta("index_version") or self._refresh_version()
            rows = self._search_rows(tokens, top_k)
            self.conn.execute("COMMIT")
            return Snapshot(index_version=version, rows=rows)
        except Exception:
            self.conn.execute("ROLLBACK")
            raise

    @_locked
    def search(self, tokens: list[str], top_k: int) -> list[SearchRow]:
        """兼容入口（测试/工具用）；生产检索走 retrieve_snapshot。"""
        return self._search_rows(tokens, top_k)

    def _search_rows(self, tokens: list[str], top_k: int) -> list[SearchRow]:
        if not tokens:
            return []
        licenses = sorted(ALLOWED_LICENSES)
        params: list[object] = [*licenses]
        placeholders = ",".join("?" for _ in licenses)

        if self.fts_available:
            match = " OR ".join('"' + token.replace('"', '""') + '"' for token in tokens)
            sql = f"""
                SELECT c.chunk_id, c.doc_id, c.section_path, c.text, c.tokens,
                       d.source_id, d.source_url, d.source_updated_at, d.license
                FROM chunks_fts
                JOIN chunks c ON c.rowid = chunks_fts.rowid
                JOIN docs d ON d.doc_id = c.doc_id
                WHERE chunks_fts MATCH ?
                  AND {DOC_FILTER.format(licenses=placeholders)}
                ORDER BY bm25(chunks_fts)
                LIMIT ?
            """
            try:
                rows = self.conn.execute(sql, [match, *params, max(top_k * 5, top_k)]).fetchall()
                return [self._to_search_row(row) for row in rows]
            except sqlite3.OperationalError:
                # FTS 语法/引擎异常：退回全表扫描，绝不让异常穿透到 API。
                pass

        scan_sql = f"""
            SELECT c.chunk_id, c.doc_id, c.section_path, c.text, c.tokens,
                   d.source_id, d.source_url, d.source_updated_at, d.license
            FROM chunks c
            JOIN docs d ON d.doc_id = c.doc_id
            WHERE {DOC_FILTER.format(licenses=placeholders)}
            ORDER BY c.doc_id, c.ordinal
        """
        rows = self.conn.execute(scan_sql, params).fetchall()
        return [self._to_search_row(row) for row in rows]

    @staticmethod
    def _to_search_row(row: sqlite3.Row) -> SearchRow:
        return SearchRow(
            chunk_id=str(row["chunk_id"]),
            doc_id=str(row["doc_id"]),
            section_path=str(row["section_path"]),
            text=str(row["text"]),
            tokens=str(row["tokens"]),
            source_id=str(row["source_id"]),
            source_url=None if row["source_url"] is None else str(row["source_url"]),
            source_updated_at=None if row["source_updated_at"] is None else str(row["source_updated_at"]),
            license=str(row["license"]),
        )
