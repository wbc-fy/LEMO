"""未接入生产的选品导入、歧义和隔离契约。"""

import json
import os
from pathlib import Path
from shutil import copytree

import pytest

from knowledge.config_guard import assert_formal_runtime
from knowledge.embedding import HashEmbedder, OnnxEmbedder
from knowledge.store import IndexUnavailable
from pilot_models import (
    ROOT, Product, guide_hits, load_drafts, preview, product_hit, reconcile, resolve,
)


def test_product_identity_and_name_variants():
    products, docs, _ = load_drafts()
    assert [sum(p.batch == n for p in products) for n in (1, 2)] == [20, 30]
    assert len(docs) - len(products) == 10
    assert len({p.source for p in products}) == len({p.itemNo for p in products}) == 50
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
    assert len(resolve(products, "RX-78-2")) == 3
    assert len(resolve(products, "RG RX-178")) == 2
    assert len(resolve(products, "RG 飞翼零式")) == 2


def test_isolated_idempotent_import_and_authorization():
    with preview(HashEmbedder()) as (products, store, first, refresh):
        assert store.mode == "diagnostic" and store.namespace == "p3-preview"
        assert first.totals["imported"] == 60
        assert store.stats()["chunks"] == store.vector_stats(store.model_revision)["vectors"]
        second = refresh()
        assert second.totals["skipped"] == 60 and first.index_version == second.index_version
        for p in products:
            hit = product_hit(store, products, p.itemNo)
            assert hit and hit.source_id == f"docs/models/profiles/{p.canonicalId}.md"
            assert p.itemNo in hit.excerpt and hit.source_url is None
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
        assert store.vector_stats(model.revision) == {"vectors": 70, "dim": 512}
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
