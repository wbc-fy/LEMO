"""未接入生产的选品导入、歧义和隔离契约（临时 SQLite，不连真实 PB）。"""

import json
import os
from collections import Counter
from hashlib import sha256
from pathlib import Path
from shutil import copytree

import pytest

from knowledge.config_guard import assert_formal_runtime
from knowledge.embedding import HashEmbedder, OnnxEmbedder
from knowledge.importer import import_authorized, parse_authorization
from knowledge.paths import read_corpus_bytes
from knowledge.store import IndexUnavailable, Store
from pilot_models import (
    GUIDE_NOTICE, ROOT, SERIES_SCALE, Product, guide_hits, load_drafts, preview, product_hit,
    reconcile, resolve,
)


def test_product_identity_and_name_variants():
    products, docs, _ = load_drafts()
    assert [sum(p.batch == n for p in products) for n in (1, 2, 3, 4)] == [20, 30, 50, 5]
    assert len(docs) - len(products) == 70
    assert len({p.source for p in products}) == len({p.itemNo for p in products}) == 105
    for p in products:
        for name in (p.nameZh, p.nameEn, p.nameJa):
            assert resolve(products, p.series + " " + name) == [p]
        for alias in p.aliases:
            assert p in resolve(products, alias)
        assert resolve(products, p.canonicalId) == [p]
    for query, number in [
        ("ｒｇ　海牛", "2555540"), ("MG 卡牛", "2167683"),
        ("RG 1/144 ニューガンダム", "2466963"), ("ＲＧ ＲＸ‐７８‐２ ２.０", "2700762"),
        ("RG 红扎", "2111406"), ("rg 黑兔", "2166337"), ("RG 白兔", "2174360"),
        ("ＭＧ Ｗｉｎｇ Ｇｕｎｄａｍ", "2091971"), ("MG 1/144 海牛", None),
        ("RG 元祖3.0", None), ("MG 1/100 自由高达 Ver.3.0", None),
    ]:
        assert [p.itemNo for p in resolve(products, query)] == ([number] if number else [])
    # 同一型番跨系列并列：RG 初版 / RG Ver.2.0 / MG Ver.3.0 / PG UNLEASHED，要求全部返回而不猜选。
    assert len(resolve(products, "RX-78-2")) == 4
    assert len(resolve(products, "RG RX-178")) == 2
    assert len(resolve(products, "RG 飞翼零式")) == 2


def test_catalog_totals_series_and_manifest():
    """105 款档案 / 70 篇原创；清单哈希按 LF 归一字节核对。"""
    products, docs, _ = load_drafts()
    assert len(products) == 105
    assert len([path for path in docs if path.startswith("guides/")]) == 70
    assert len(docs) == 175
    assert len({p.itemNo for p in products}) == 105
    assert len({p.source for p in products}) == 105
    assert len({p.canonicalId for p in products}) == 105
    counts = Counter(p.series for p in products)
    assert counts == {"HG": 50, "MG": 26, "RG": 24, "PG": 5}
    # 任务要求 HG/PG 至少各 1 条。PG 5 款来自 batch-4（2026-12-14 逐条打开来源页核对，
    # 见 docs/models/verification-batch4.md）；HG 来自 batch-3。
    assert counts["PG"] >= 5 and counts["HG"] >= 1
    assert {p.canonicalId for p in products if p.series == "PG"} == {
        f"bandai-pg-1-60-{n}" for n in ("2251374", "2266770", "2408772", "2440860", "2530615")
    }
    manifest = json.loads((ROOT / "pilot.json").read_bytes().replace(b"\r\n", b"\n"))
    assert manifest["scope"] == "diagnostic-only" and manifest["publication"] == "pending"
    assert len(manifest["files"]) == 74
    assert len({row["path"] for row in manifest["files"]}) == 74
    assert "batch-4.json" in {row["path"] for row in manifest["files"]}
    for row in manifest["files"]:
        data = (ROOT / row["path"]).read_bytes().replace(b"\r\n", b"\n")
        assert sha256(data).hexdigest() == row["sha256"], row["path"]
        if row["path"].startswith("guides/"):
            assert row["publisher"] == "乐模编辑部" and row["rights"] == "original"
            lines = data.decode("utf-8").splitlines()
            assert lines[0] == GUIDE_NOTICE
            assert lines[1] == f"# {row['title']}"
        else:
            assert row["publisher"] == "BANDAI" and row["rights"] == "facts-only"


def test_diagnostic_sqlite_import_idempotent_and_authorization():
    """临时诊断库内的重放与撤权；不声称 PocketBase 往返或线上写入。"""
    with preview(HashEmbedder()) as (products, store, first, refresh):
        assert store.mode == "diagnostic" and store.namespace == "p3-preview"
        assert first.totals["imported"] == 175
        assert store.stats()["chunks"] == store.vector_stats(store.model_revision)["vectors"]
        second = refresh()
        assert second.totals["skipped"] == 175 and first.index_version == second.index_version
        for p in products:
            hit = product_hit(store, products, p.itemNo)
            assert hit and hit.source_id == f"docs/models/profiles/{p.canonicalId}.md"
            assert p.itemNo in hit.excerpt and hit.source_url == p.source
        for query in ("元祖", "未知型号", "MG 2555540", "RG 海牛能装沙扎比改件吗"):
            assert product_hit(store, products, query) is None
        assert guide_hits(store, HashEmbedder(), "RG海牛能装MG沙扎比改件吗") == ("conflict", [])
        store.delete_document("docs/models/profiles/bandai-rg-1-144-2555540.md")
        assert product_hit(store, products, "RG 海牛") is None
        store.set_auth_health("degraded", "", reason="撤权")
        with pytest.raises(IndexUnavailable):
            product_hit(store, products, "卡沙")
    assert not store.db_path.exists()


def test_reconcile_never_guesses_business_ids():
    products, _, _ = load_drafts()
    models = [{"name": "预拼装样板", "modelId": "lm01"}]
    plan = reconcile(products, {"kits": [], "build_models": models})
    assert len(plan["proposed"]) == len(products)
    rows = [dict(id=str(i), **body) for i, body in enumerate(plan["proposed"].values())]
    replay = reconcile(products, {"kits": rows, "build_models": models})
    assert replay["reuse"] == {p.canonicalId: str(i) for i, p in enumerate(products)}
    assert not replay["proposed"] and not replay["review"]
    rows[0]["intro"] = ""
    rows.append(dict(rows[1], id="duplicate"))
    models.append({"name": products[2].title, "modelId": "candidate"})
    conflict = reconcile(products, {"kits": rows, "build_models": models})
    assert set(conflict["review"]) == {p.canonicalId for p in products[:3]}
    assert not conflict["proposed"]


@pytest.mark.parametrize("series,scale", [("HG", "1/144"), ("PG", "1/60")])
def test_hg_pg_canonical_id_and_scale(series, scale):
    """HG/PG 走同一张 SERIES_SCALE 映射；比例与系列不匹配必须拒绝。"""
    row = json.loads((ROOT / "batch-1.json").read_text("utf-8"))[0]
    canonical = f"bandai-{series.lower()}-{scale.replace('/', '-')}-{row['itemNo']}"
    product = Product.model_validate(
        {**row, "series": series, "scale": scale, "canonicalId": canonical}
    )
    assert product.canonicalId == canonical
    assert SERIES_SCALE[series] == scale and product.kit_input()["grade"] == series
    # 1/100 只属于 MG：HG/PG 写 1/100 一律拒绝。
    with pytest.raises(ValueError, match="商品标识或系列比例不一致"):
        Product.model_validate({**row, "series": series, "scale": "1/100", "canonicalId": canonical})
    # 比例正确但 canonicalId 仍按 RG 拼写，也要拒绝。
    with pytest.raises(ValueError, match="商品标识或系列比例不一致"):
        Product.model_validate(
            {**row, "series": series, "scale": scale, "canonicalId": f"bandai-rg-1-144-{row['itemNo']}"}
        )


def test_removed_authorization_offlines_old_index(tmp_path):
    """授权清单删除一条后重放：旧索引与向量必须下线（临时 SQLite，不连真实 PB）。"""
    corpus = tmp_path / "corpus"
    rel = "guides/mask.md"
    data = read_corpus_bytes(ROOT, rel).data.replace(b"\r\n", b"\n")
    target = corpus / rel
    target.parent.mkdir(parents=True)
    target.write_bytes(data)
    source_id = "docs/models/" + rel
    record = {
        "source_id": source_id, "approved": True, "approver": "diagnostic-fixture-only",
        "approved_at": "2026-12-13", "source_updated_at": "2026-12-13",
        "license": "project", "scope": "public-user-help", "version": "draft.000000000000",
        "content_sha256": sha256(data).hexdigest(),
    }
    embedder = HashEmbedder()
    store = Store(tmp_path / "pilot.db", mode="diagnostic", namespace="p3-preview",
                  model_revision=embedder.revision)
    try:
        first = import_authorized(
            store, root=corpus, authorizations={source_id: parse_authorization(record, 0)},
            prefix="docs/models/", embedder=embedder, manifest_sha256="test",
        )
        assert first.totals["imported"] == 1
        assert store.get_document(source_id) is not None
        assert store.stats()["docs"] == 1 and store.stats()["chunks"] > 0
        revoked = import_authorized(
            store, root=corpus, authorizations={}, prefix="docs/models/",
            embedder=embedder, manifest_sha256="test",
        )
        assert revoked.totals["revoked"] == 1
        assert store.get_document(source_id) is None
        assert source_id not in store.list_indexed_source_ids()
        assert store.stats()["chunks"] == 0
        assert store.vector_stats(embedder.revision)["vectors"] == 0
    finally:
        store.close()


@pytest.mark.parametrize("field,bad", [
    ("rights", "licensed"), ("publication", "approved"), ("scale", "1/100"),
    ("source", "https://manual.bandai-hobby.net.invalid/menus/detail/656"),
    ("itemNo", "0000000"), ("releasedAt", "2010-07-77"), ("aliases", []),
])
def test_invalid_records_are_rejected(field, bad):
    row = json.loads((ROOT / "batch-1.json").read_text("utf-8"))[0]
    with pytest.raises(ValueError):
        Product.model_validate({**row, field: bad})


def test_changed_or_unlisted_file(tmp_path):
    root = copytree(ROOT, tmp_path / "models")
    (root / "guides" / "private.md").write_text("不应入库", "utf-8")
    assert "guides/private.md" not in load_drafts(root)[1]
    (root / "guides" / "mask.md").write_text("已替换", "utf-8")
    with pytest.raises(ValueError, match="内容已变"):
        load_drafts(root)


@pytest.mark.skipif(not os.getenv("P3_BGE_DIR"), reason="本地提供经校验的 BGE 权重后执行")
def test_real_bge_guides():
    model = OnnxEmbedder(Path(os.environ["P3_BGE_DIR"]))
    assert_formal_runtime(model_revision=model.revision, engine="hybrid")
    with preview(model) as (_, store, first, refresh):
        stats = store.stats()
        assert store.vector_stats(model.revision) == {"vectors": stats["chunks"], "dim": 512}
        assert refresh().index_version == first.index_version
        for target, query in {
            "gate": "水口泛白怎么办", "abrasive": "打磨砂纸什么时候换更细的",
            "seam": "合模线与装配缝怎么区分", "clear": "透明件怎么试装",
            "mask": "曲面遮盖如何减少渗色", "paint": "手涂漆的稀释比例如何测试",
            "decal": "水贴起银边怎么处理", "joint": "关节涂装怎样避免蹭漆",
            "finish": "消光和光泽罩面效果怎么比较", "dryfit": "左右零件假组怎么分辨方向",
        }.items():
            status, hits = guide_hits(store, model, query)
            assert status == "sufficient" and hits
            assert hits[0].source_id == f"docs/models/guides/{target}.md"
            assert hits[0].rank_vector is not None
