"""P3 离线预览：只读选品及公开快照，只写临时 SQLite 诊断库，不连真实 PB，不构成发布审批。"""

from __future__ import annotations

import argparse
from contextlib import contextmanager
from dataclasses import asdict
from datetime import date
from hashlib import sha256
import json
from pathlib import Path
import re
from tempfile import TemporaryDirectory
from functools import cached_property
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from knowledge.embedding import Embedder, OnnxEmbedder
from knowledge.config_guard import assert_formal_runtime
from knowledge.compat import COMPATIBILITY_INTENT
from knowledge.lexical import Hit
from knowledge.text import normalize
from knowledge.importer import import_authorized, parse_authorization
from knowledge.paths import read_corpus_bytes
from knowledge.retrieval import retrieve_engine
from knowledge.store import Store

ROOT = Path(__file__).resolve().parents[2] / "docs" / "models"
PREFIX = "docs/models/"
# 系列与比例的单一映射：canonicalId 生成与校验都走这里，避免两处各写一份字面量。
SERIES_SCALE = {"RG": "1/144", "MG": "1/100", "HG": "1/144", "PG": "1/60"}
# 原创教程的统一声明行；必须是文件第一行（标题紧随其后）。
GUIDE_NOTICE = "> 原创整理 · 许可：project · 审核：pending · 来源：乐模编辑部"


def key(value: str) -> str:
    """只折叠书写差异。保留小数点、加号与版本文本，禁止子串匹配。"""
    value = normalize(value).casefold()
    return re.sub(r"[\s\-‐‑–—_]+", "", value)


class Product(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, str_min_length=1)
    batch: int = Field(strict=True, ge=1)
    canonicalId: str
    brand: Literal["BANDAI"]
    series: Literal["RG", "MG", "HG", "PG"]
    scale: Literal["1/144", "1/100", "1/60"]
    itemNo: str = Field(pattern=r"^[0-9]{7}$")
    nameZh: str
    nameEn: str
    nameJa: str
    version: str
    aliases: list[str] = Field(min_length=1)
    releasedAt: date
    source: str = Field(pattern=r"^https://manual\.bandai-hobby\.net/menus/detail/[1-9][0-9]*$")
    checkedAt: date
    updatedAt: date
    rights: Literal["facts-only"]
    publication: Literal["pending"]

    @model_validator(mode="after")
    def verify(self):
        scale = SERIES_SCALE[self.series]
        expected = f"bandai-{self.series.lower()}-{scale.replace('/', '-')}-{self.itemNo}"
        if self.canonicalId != expected or self.scale != scale:
            raise ValueError("商品标识或系列比例不一致")
        if not self.releasedAt <= self.checkedAt <= self.updatedAt:
            raise ValueError("日期顺序无效")
        return self

    @property
    def title(self) -> str:
        return f"{self.series} {self.scale} {self.nameZh}"

    @cached_property
    def search_keys(self) -> set[str]:
        names = [self.nameZh, self.nameEn, self.nameJa, self.itemNo, *self.aliases]
        prefixes = ("", self.series, self.scale, self.series + self.scale)
        return {key(prefix + name) for prefix in prefixes for name in names} | {key(self.canonicalId)}

    def matches(self, value: str) -> bool:
        return key(value) in self.search_keys

    def kit_input(self) -> dict[str, str]:
        """现有 admin.saveKit 的 KitInput；保持 PB id 和 canonicalId 分离。"""
        return dict(name=self.title, grade=self.series, brand=self.brand, scale=self.scale,
                    intro=f"商品编号 {self.itemNo}，日本发售日 {self.releasedAt}。")

    def markdown(self) -> bytes:
        return (
            f"## {self.title}\n\n{self.brand} {self.title}。{self.kit_input()['intro']}"
            f"版本标记为 {self.version}。日文名 {self.nameJa}，英文检索名 {self.nameEn}。"
            f"检索别名包括{'、'.join(self.aliases)}。来源为万代商品信息，"
            f"核对日期 {self.checkedAt}。本条仅用于辨认商品，未核验改件适配。\n"
        ).encode()


def resolve(products: list[Product], query: str) -> list[Product]:
    """返回全部精确候选；零条或多条均不猜选。"""
    return [p for p in products if p.matches(query)]


def product_hit(store: Store, products: list[Product], query: str) -> Hit | None:
    """只取唯一精确商品的已授权切片，其他型号即使向量近邻排名更高也不能替代。

    `source_url` 写万代官方商品信息页（`Product.source`），供人工核对。
    引用层不信任响应里的 `source_url`（见 src/lib/knowledge/evidence.ts），
    因此它不会进入证据卡片，也不扩大授权；`source_type` 仍为 `user_help`，
    因为客户端契约把该字段限定为字面量 `user_help`（P3-B 再扩展）。
    """
    store.assert_retrieval_allowed()
    found = resolve(products, query)
    if len(found) != 1:
        return None
    product = found[0]
    sid = f"{PREFIX}profiles/{product.canonicalId}.md"
    snapshot = store.retrieve_snapshot([product.itemNo], 1)
    for row in snapshot.rows:
        if row.source_id == sid and product.itemNo in row.tokens.split():
            return Hit(chunk_id=row.chunk_id, doc_id=row.doc_id, section=row.section_path,
                       excerpt=row.text, source_type="user_help", source_id=sid,
                       source_url=product.source, source_updated_at=row.source_updated_at,
                       score=1.0, matched_terms=1)
    return None


def guide_hits(store: Store, embedder: Embedder, query: str) -> tuple[str, list[Hit]]:
    """本批无改件证据。不得拿教程、商品编号充当适配声明。"""
    store.assert_retrieval_allowed()
    if COMPATIBILITY_INTENT.search(normalize(query)):
        return "conflict", []
    result = retrieve_engine(store, query, 5, embedder=embedder, engine="hybrid")
    if result.evidence_status != "sufficient":
        return result.evidence_status, []
    if not result.hits or not result.hits[0].source_id.startswith(PREFIX + "guides/"):
        return "none", []
    return "sufficient", [h for h in result.hits if h.source_id == result.hits[0].source_id]


def reconcile(products: list[Product], snapshot: dict) -> dict:
    """仅出审核清单。明确的官方编号及名称、系列、比例、厂商全部一致才复用。"""
    kits, builds = snapshot["kits"], snapshot["build_models"]
    if not isinstance(kits, list) or not isinstance(builds, list):
        raise ValueError("请提供完整公开行数组")
    plan = {"reuse": {}, "review": {}, "proposed": {}}
    for product in products:
        rows = [r for r in kits if product.matches(r["name"]) or
                re.search(rf"(?<!\d){product.itemNo}(?!\d)", r.get("intro") or "")]
        models = [r["modelId"] for r in builds if product.matches(r["name"])]
        expected = product.kit_input()
        if not rows and not models:
            plan["proposed"][product.canonicalId] = expected
        elif len(rows) == 1 and not models and all(
            rows[0].get(k) == v for k, v in expected.items()
        ):
            plan["reuse"][product.canonicalId] = rows[0]["id"]
        else:
            plan["review"][product.canonicalId] = {
                "kitIds": [r["id"] for r in rows], "modelIds": models,
            }
    return plan


def load_drafts(root: Path = ROOT):
    """清单只许可隔离预览。目录中新增但未登记的草稿不会进入检索。"""
    raw = (root / "pilot.json").read_bytes().replace(b"\r\n", b"\n")
    manifest = json.loads(raw)
    if manifest["scope"] != "diagnostic-only" or manifest["publication"] != "pending":
        raise ValueError("只接受待审的隔离资料")
    products, documents = [], {}
    seen, sources = set(), set()
    for row in manifest["files"]:
        path = row["path"]
        batch = re.fullmatch(r"batch-([1-9][0-9]*)\.json", path)
        if batch and row["rights"] == "facts-only" and row["publisher"] == "BANDAI":
            data = (root / path).read_bytes()
        elif (re.fullmatch(r"guides/[a-z-]+\.md", path) and row["rights"] == "original"
              and row["publisher"] == "乐模编辑部"):
            data = read_corpus_bytes(root, path).data
        else:
            raise ValueError(f"未登记来源或权利类型：{path}")
        data = data.replace(b"\r\n", b"\n")
        if path in seen or sha256(data).hexdigest() != row["sha256"]:
            raise ValueError(f"文件重复或内容已变：{path}")
        seen.add(path)
        updated = date.fromisoformat(row["updatedAt"])
        if batch:
            for obj in json.loads(data):
                p = Product.model_validate(obj)
                rel = f"profiles/{p.canonicalId}.md"
                if (rel in documents or p.source in sources or p.batch != int(batch[1])
                        or p.updatedAt != updated or any(old.itemNo == p.itemNo for old in products)):
                    raise ValueError(f"重复商品、来源或批次错误：{p.itemNo}")
                products.append(p)
                sources.add(p.source)
                documents[rel] = (p.title, updated, p.markdown())
        else:
            lines = data.decode("utf-8").splitlines()
            if (len(lines) < 2 or lines[0] != GUIDE_NOTICE
                    or not lines[1].startswith("# ") or lines[1][2:] != row["title"]):
                raise ValueError(f"声明或标题不匹配：{path}")
            documents[path] = (row["title"], updated, data)
    if not products or len(products) == len(documents):
        raise ValueError("缺少商品或原创资料")
    return products, documents, sha256(raw).hexdigest()


@contextmanager
def preview(embedder: Embedder, root: Path = ROOT):
    """诊断夹具（diagnostic fixture）：只在临时 SQLite 中预览，不构成发布审批。

    语义边界：
    - 源数据全部是 `rights=facts-only`、`publication=pending`，清单 scope=diagnostic-only；
    - 本函数把许可降级为"仅供本次诊断"，写入 `TemporaryDirectory` 下的 `pilot.db`
      （Store mode=diagnostic、namespace=p3-preview），退出即清理；
    - 授权记录里的 `approved=True` 只表示**允许进入本次诊断夹具**，
      `approver=diagnostic-fixture-only` 是占位值，**不构成发布审批**，
      也不能据此生成可发布清单或写入正式索引；
    - 导入器目前固定写 `review_status=approved`、`visibility=public`，正式导入前
      必须先扩展这两个字段的契约（P3-B 阻断项），本模块刻意不改动 P2 正式路径。
    """
    products, docs, digest = load_drafts(root)
    with TemporaryDirectory(prefix="lemo-p3-") as tmp:
        corpus = Path(tmp) / "corpus"
        auth = {}
        for rel, (title, updated, data) in docs.items():
            target = corpus / rel
            target.parent.mkdir(exist_ok=True, parents=True)
            target.write_bytes(data)
            sid = PREFIX + rel
            auth[sid] = parse_authorization({
                "source_id": sid, "title": title, "approved": True,
                "approver": "diagnostic-fixture-only", "approved_at": str(updated),
                "source_updated_at": str(updated), "license": "project",
                "scope": "public-user-help", "version": "draft." + digest[:12],
                "content_sha256": sha256(data).hexdigest(),
            }, len(auth))
        store = Store(Path(tmp) / "pilot.db", mode="diagnostic", namespace="p3-preview",
                      model_revision=embedder.revision)
        try:
            def refresh():
                report = import_authorized(store, root=corpus, authorizations=auth, prefix=PREFIX,
                                           embedder=embedder, manifest_sha256=digest)
                if report.errors or report.warnings or report.totals["failed"]:
                    raise ValueError(report.to_dict(dry_run=False))
                store.assert_vector_consistency(embedder.dim, embedder.revision)
                return report
            yield products, store, refresh(), refresh
        finally:
            store.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model-dir", type=Path, required=True)
    parser.add_argument("--snapshot", type=Path, help="仅含公开 kits 和 build_models 的 JSON 快照")
    parser.add_argument("--product", help="完整型号、商品编号或别名")
    parser.add_argument("--guide", help="制作问题")
    args = parser.parse_args()
    embedder = OnnxEmbedder(args.model_dir)
    assert_formal_runtime(model_revision=embedder.revision, engine="hybrid")
    with preview(embedder) as (products, store, report, _):
        output = {"stats": store.stats(), "import": report.totals, "index": report.index_version}
        if args.snapshot:
            output["kits"] = reconcile(products, json.loads(args.snapshot.read_text("utf-8-sig")))
        if args.product:
            found = resolve(products, args.product)
            output["choices"] = [p.canonicalId for p in found]
            hit = product_hit(store, products, args.product)
            if hit:
                output["profile"] = asdict(hit)
                output["product"] = found[0].model_dump(mode="json")
        if args.guide:
            status, guides = guide_hits(store, embedder, args.guide)
            output.update(status=status, guides=[asdict(h) for h in guides])
        print(json.dumps(output, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
