"""检索：中文关键词、全半角/标点/型号归一化、公开性过滤、四态证据。"""

from __future__ import annotations

from pathlib import Path

from knowledge.importer import import_authorized, load_authorizations
from knowledge.lexical import retrieve
from knowledge.store import Store

from conftest import copy_corpus, write_authorizations


def _store(tmp_path: Path) -> Store:
    root = copy_corpus(tmp_path / "corpus")
    auth = write_authorizations(root, tmp_path / "auth.json")
    store = Store(tmp_path / "index.db")
    report = import_authorized(store, root=root, authorizations=load_authorizations(auth)[0], prefix="")
    assert report.totals["failed"] == 0
    return store


def test_chinese_keyword_hit(tmp_path: Path) -> None:
    store = _store(tmp_path)
    result = retrieve(store, "发布笔记最多几张图", 5)
    assert result.status == "ok"
    assert result.evidence_status == "sufficient"
    assert result.hits[0].section.endswith("图片数量")
    assert result.hits[0].score >= 0.6
    store.close()


def test_full_width_and_punctuation(tmp_path: Path) -> None:
    store = _store(tmp_path)
    result = retrieve(store, "发布笔记，最多几张图？", 5)
    assert result.evidence_status == "sufficient"
    assert result.hits
    store.close()


def test_model_normalization(tmp_path: Path) -> None:
    store = _store(tmp_path)
    for query in ["rg19", "RG-19", "ＲＧ－１９"]:
        result = retrieve(store, query, 5)
        assert result.hits, query
        assert any("型号写法" in hit.section for hit in result.hits), (query, [h.section for h in result.hits])
    store.close()


def test_insufficient_evidence(tmp_path: Path) -> None:
    store = _store(tmp_path)
    result = retrieve(store, "RG 独角兽说明书第几页讲水口", 5)
    assert result.status == "ok"
    assert result.evidence_status == "insufficient"
    store.close()


def test_conflict_detection(tmp_path: Path) -> None:
    store = _store(tmp_path)
    result = retrieve(store, "HG 独角兽和 RG 独角兽的改件能通用吗", 5)
    assert result.status == "ok"
    assert result.evidence_status == "conflict"
    store.close()


def test_no_hit_returns_none(tmp_path: Path) -> None:
    store = _store(tmp_path)
    result = retrieve(store, "推荐一部科幻电影", 5)
    assert result.status == "empty"
    assert result.evidence_status == "none"
    store.close()


def test_private_document_not_searchable(tmp_path: Path) -> None:
    store = _store(tmp_path)
    store.conn.execute("UPDATE docs SET visibility = 'private' WHERE source_id = 'publish-note.md'")
    store.recompute_version()
    result = retrieve(store, "发布笔记最多几张图", 5)
    assert all(hit.source_id != "publish-note.md" for hit in result.hits)
    store.close()


def test_top_k_respected(tmp_path: Path) -> None:
    store = _store(tmp_path)
    result = retrieve(store, "模型 拼装 图纸 说明 进度 账号", 2)
    assert len(result.hits) <= 2
    store.close()
