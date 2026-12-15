"""把 batch-1..4.json 渲染成可公开入库的型号事实摘要 profiles/*.md。

原则：
- 只写官方商品信息页可核对的事实（品牌/系列/比例/品番/名称/版本标记/发售日/来源）；
- 不复制官方图片、说明书或产品介绍，不推断模具、再版或改件适配；
- 输出确定（同一批次 JSON 得到同一字节），文件使用 LF 与 UTF-8，哈希可直接进授权清单。

用法（仓库根目录）：
    python services/knowledge/tools/render_model_profiles.py
"""

from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path

SERVICE_DIR = Path(__file__).resolve().parents[1]
REPO = SERVICE_DIR.parents[1]
sys.path.insert(0, str(SERVICE_DIR))

from pilot_models import Product  # noqa: E402

MODELS_ROOT = REPO / "docs" / "models"
PROFILES_DIR = MODELS_ROOT / "profiles"
BATCH_FILES = [MODELS_ROOT / f"batch-{index}.json" for index in range(1, 5)]
EXPECTED_COUNT = 105


def load_products() -> list[Product]:
    products: list[Product] = []
    seen_ids: set[str] = set()
    seen_items: set[str] = set()
    seen_sources: set[str] = set()
    for batch_file in BATCH_FILES:
        raw = json.loads(batch_file.read_text(encoding="utf-8-sig"))
        batch = int(batch_file.stem.split("-")[1])
        for obj in raw:
            product = Product.model_validate(obj)
            if product.batch != batch:
                raise SystemExit(f"{batch_file.name} 含 batch={product.batch} 的记录：{product.itemNo}")
            if product.canonicalId in seen_ids:
                raise SystemExit(f"canonicalId 重复：{product.canonicalId}")
            if product.itemNo in seen_items:
                raise SystemExit(f"品番重复：{product.itemNo}")
            if product.source in seen_sources:
                raise SystemExit(f"来源页重复：{product.source}")
            seen_ids.add(product.canonicalId)
            seen_items.add(product.itemNo)
            seen_sources.add(product.source)
            products.append(product)
    if len(products) != EXPECTED_COUNT:
        raise SystemExit(f"商品数量应为 {EXPECTED_COUNT}，实际 {len(products)}")
    return products


def render(product: Product) -> bytes:
    """单篇事实摘要；控制在 500 字以内，导入后通常就是一个切片。"""
    aliases = "、".join(product.aliases)
    body = (
        f"# {product.series} {product.scale} {product.nameZh}\n"
        "\n"
        f"BANDAI {product.series} {product.scale} {product.nameZh}，品番 {product.itemNo}，"
        f"版本标记 {product.version}，日本发售日 {product.releasedAt.isoformat()}。\n"
        "\n"
        f"- 品牌：{product.brand}\n"
        f"- 系列 / 比例：{product.series} / {product.scale}\n"
        f"- 品番：{product.itemNo}\n"
        f"- 中文名：{product.nameZh}\n"
        f"- 英文名：{product.nameEn}\n"
        f"- 日文名：{product.nameJa}\n"
        f"- 检索别名：{aliases}\n"
        f"- 事实来源：{product.source}\n"
        f"- 核对日期：{product.checkedAt.isoformat()}；档案更新：{product.updatedAt.isoformat()}\n"
        "\n"
        "本档案只登记万代官方商品信息页可核对的事实摘要，不复制官方图片、说明书或产品介绍。"
        "仅用于辨认商品，不推断模具、再版差异或改件适配；同名不同版本必须按品番、系列或比例区分。\n"
    )
    return body.encode("utf-8")


def main() -> int:
    products = load_products()
    PROFILES_DIR.mkdir(parents=True, exist_ok=True)
    written = 0
    for product in products:
        target = PROFILES_DIR / f"{product.canonicalId}.md"
        data = render(product)
        if target.exists() and target.read_bytes() == data:
            continue
        target.write_bytes(data)
        written += 1

    expected_names = {f"{product.canonicalId}.md" for product in products}
    removed = 0
    for path in sorted(PROFILES_DIR.glob("*.md")):
        if path.name not in expected_names:
            path.unlink()
            removed += 1

    manifest = {
        "generator": "services/knowledge/tools/render_model_profiles.py",
        "source_batches": [path.name for path in BATCH_FILES],
        "product_count": len(products),
        "series_counts": {
            series: sum(1 for product in products if product.series == series)
            for series in ("RG", "MG", "HG", "PG")
        },
        "profiles": [
            {
                "canonicalId": product.canonicalId,
                "source_id": f"docs/models/profiles/{product.canonicalId}.md",
                "itemNo": product.itemNo,
                "title": f"{product.series} {product.scale} {product.nameZh}",
                "content_sha256": hashlib.sha256(render(product)).hexdigest(),
            }
            for product in products
        ],
    }
    manifest_path = PROFILES_DIR / ".manifest.json"
    manifest_path.write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(
        json.dumps(
            {
                "profiles": len(products),
                "written": written,
                "removed": removed,
                "manifest": str(manifest_path),
            },
            ensure_ascii=False,
        )
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
