"""SQLite 存储：文档、切片、FTS5 索引、事务与版本。

设计要点：
- doc_id 由 source_id 稳定派生，编辑不换身份；旧切片按 doc_id 整批替换。
- 只有 approved + public + 允许许可的文档会落切片与 FTS 行（导入阶段就拒绝），
  查询阶段再按同一组条件过滤一次（双保险）。
- index_version 每次写操作后重算并落 meta 表；healthz/retrieve 读同一个值。
"""

from __future__ import annotations

import functools
import sqlite3
import threading
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

from .config import ALLOWED_LICENSES, FORMAT_VERSION, MODEL_REVISION
from .version import compute_index_version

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

DOC_FILTER = """
  d.active = 1
  AND d.review_status = 'approved'
  AND d.visibility = 'public'
  AND d.license IN ({licenses})
"""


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


def utc_now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def _locked(method):  # type: ignore[no-untyped-def]
    """同步端点会在线程池里跑：连接开 check_same_thread=False，读写用同一把锁串行化。"""

    @functools.wraps(method)
    def wrapper(self, *args, **kwargs):  # type: ignore[no-untyped-def]
        with self._lock:
            return method(self, *args, **kwargs)

    return wrapper


class Store:
    def __init__(self, db_path: Path | str):
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self.conn = sqlite3.connect(self.db_path, isolation_level=None, check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        self.conn.execute("PRAGMA foreign_keys = ON")
        self.conn.executescript(SCHEMA)
        self.fts_available = self._init_fts()
        self._set_meta("format", FORMAT_VERSION)
        self._set_meta("model", MODEL_REVISION)
        if self.get_meta("index_version") is None:
            self._refresh_version()

    # ---------- 基础 ----------
    @_locked
    def close(self) -> None:
        self.conn.close()

    def _init_fts(self) -> bool:
        try:
            self.conn.executescript(FTS_SCHEMA)
            return True
        except sqlite3.OperationalError:
            return False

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

    # ---------- 读取 ----------
    @_locked
    def get_document(self, source_id: str) -> sqlite3.Row | None:
        return self.conn.execute("SELECT * FROM docs WHERE source_id = ?", (source_id,)).fetchone()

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

    # ---------- 写入 ----------
    @_locked
    def upsert_document(self, doc: DocRecord, chunks: list[StoredChunk], replace: bool = True) -> str:
        """写入文档与切片；replace=False 时仅在不存在时插入。返回 action。"""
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
                  content_hash, doc_version, source_updated_at, indexed_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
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
            self.conn.execute("COMMIT")
        except Exception:
            self.conn.execute("ROLLBACK")
            raise

        self._refresh_version()
        return action

    @_locked
    def delete_document(self, source_id: str) -> bool:
        existing = self.get_document(source_id)
        if existing is None:
            return False
        doc_id = str(existing["doc_id"])
        self.conn.execute("BEGIN IMMEDIATE")
        try:
            self._delete_chunks(doc_id)
            self.conn.execute("DELETE FROM docs WHERE doc_id = ?", (doc_id,))
            self.conn.execute("COMMIT")
        except Exception:
            self.conn.execute("ROLLBACK")
            raise
        self._refresh_version()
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
    def search(self, tokens: list[str], top_k: int) -> list[SearchRow]:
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
                # FTS 查询语法/引擎异常：退回全表扫描，绝不让异常穿透到 API。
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
