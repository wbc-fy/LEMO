"""生成 docs/models 正式发布授权清单（175 条，不是诊断夹具授权）。

内容：
- 105 篇 profiles/*.md：BANDAI 商品事实摘要，license=public-domain；
- 70 篇 guides/*.md：乐模编辑部原创教程，license=project；
- scope 统一 public-model-knowledge，命名空间 docs/models。

所有者 2026-12-15 令：P3 专业模型知识库正式接入。审批人、日期、来源与内容哈希
全部落盘；任何文件改动都会使对应记录哈希失配并导致导入失败/旧索引下线。

用法（仓库根目录）：
    python services/knowledge/tools/write_models_authorizations.py
"""

from __future__ import annotations

import hashlib
import json
import sys
from collections import Counter
from pathlib import Path

SERVICE_DIR = Path(__file__).resolve().parents[1]
REPO = SERVICE_DIR.parents[1]
sys.path.insert(0, str(SERVICE_DIR))

from pilot_models import Product  # noqa: E402

MODELS_ROOT = REPO / "docs" / "models"
PROFILES_DIR = MODELS_ROOT / "profiles"
GUIDES_DIR = MODELS_ROOT / "guides"
OUT = SERVICE_DIR / "corpus" / "models-authorizations.json"

APPROVER = "LEMO 所有者"
APPROVED_AT = "2026-12-15"
VERSION = "2026-12-15.1"
LICENSE_PROFILE = "public-domain"
LICENSE_GUIDE = "project"
SCOPE = "public-model-knowledge"
BASIS = {
    "order": "所有者 2026-12-15 令：P3 专业模型知识库正式接入",
    "approved_by": "owner",
    "approved_at": APPROVED_AT,
    "scope": "docs/models 正式语料：105 篇型号事实摘要 + 70 篇编辑部原创教程",
    "report": "docs/audit/2026-12-15-p3-formal-integration.md",
    "not_diagnostic_fixture": True,
}
EXPECTED_PROFILES = 105
EXPECTED_GUIDES = 70


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def load_products() -> list[Product]:
    products: list[Product] = []
    for index in range(1, 5):
        path = MODELS_ROOT / f"batch-{index}.json"
        for obj in json.loads(path.read_text(encoding="utf-8-sig")):
            products.append(Product.model_validate(obj))
    if len(products) != EXPECTED_PROFILES:
        raise SystemExit(f"商品数量应为 {EXPECTED_PROFILES}，实际 {len(products)}")
    return products


def profile_records() -> list[dict[str, object]]:
    records = []
    for product in load_products():
        source_id = f"docs/models/profiles/{product.canonicalId}.md"
        path = REPO / source_id
        if not path.is_file():
            raise SystemExit(f"缺少已渲染档案：{source_id}")
        data = path.read_bytes()
        # 档案必须与批次 JSON 的更新日期一致，防止渲染后又被手工改动。
        if f"档案更新：{product.updatedAt.isoformat()}" not in data.decode("utf-8"):
            raise SystemExit(f"档案更新日期与批次 JSON 不一致：{source_id}")
        records.append(
            {
                "source_id": source_id,
                "approved": True,
                "approver": APPROVER,
                "approved_at": APPROVED_AT,
                "license": LICENSE_PROFILE,
                "license_basis": (
                    "仅登记万代官方商品信息页可核对的品牌、系列、比例、品番、名称、"
                    "版本标记与发售日等事实；事实不受版权保护，未复制官方图文。"
                ),
                "scope": SCOPE,
                "version": VERSION,
                "content_sha256": sha256_bytes(data),
                "source_updated_at": product.updatedAt.isoformat(),
                "title": f"{product.series} {product.scale} {product.nameZh}",
                "authorization_basis": BASIS,
            }
        )
    return records


def guide_records() -> list[dict[str, object]]:
    pilot = json.loads((MODELS_ROOT / "pilot.json").read_text(encoding="utf-8"))
    registered = {
        row["path"]: row
        for row in pilot["files"]
        if row["path"].startswith("guides/")
    }
    if len(registered) != EXPECTED_GUIDES:
        raise SystemExit(f"pilot.json 登记的教程应为 {EXPECTED_GUIDES}，实际 {len(registered)}")
    records = []
    for path in sorted(GUIDES_DIR.glob("*.md")):
        rel = f"guides/{path.name}"
        row = registered.get(rel)
        if row is None:
            raise SystemExit(f"pilot.json 未登记教程：{rel}")
        data = path.read_bytes()
        actual = sha256_bytes(data)
        if actual != row["sha256"]:
            raise SystemExit(f"教程内容与 pilot.json 登记哈希不一致：{rel}")
        lines = data.decode("utf-8").splitlines()
        if len(lines) < 2 or not lines[1].startswith("# "):
            raise SystemExit(f"教程缺少标题：{rel}")
        records.append(
            {
                "source_id": f"docs/models/{rel}",
                "approved": True,
                "approver": APPROVER,
                "approved_at": APPROVED_AT,
                "license": LICENSE_GUIDE,
                "license_basis": "乐模编辑部原创整理，项目方拥有发布权。",
                "scope": SCOPE,
                "version": VERSION,
                "content_sha256": actual,
                "source_updated_at": row["updatedAt"],
                "title": lines[1][2:].strip(),
                "authorization_basis": BASIS,
            }
        )
    if len(records) != EXPECTED_GUIDES:
        raise SystemExit(f"教程数量应为 {EXPECTED_GUIDES}，实际 {len(records)}")
    return records


def main() -> int:
    records = profile_records() + guide_records()
    if len(records) != EXPECTED_PROFILES + EXPECTED_GUIDES:
        raise SystemExit(f"授权记录应为 175，实际 {len(records)}")
    duplicate = [key for key, count in Counter(r["source_id"] for r in records).items() if count > 1]
    if duplicate:
        raise SystemExit(f"source_id 重复：{duplicate}")
    licenses = Counter(str(r["license"]) for r in records)
    payload = {
        "version": 2,
        "namespace": "docs/models",
        "approval": {
            "approver": APPROVER,
            "approved_at": APPROVED_AT,
            "basis": BASIS["order"],
            "not_diagnostic_fixture": True,
            "note": (
                "本清单是正式发布审批，不是诊断夹具授权。approved=true 表示允许进入 "
                "docs/models 正式索引；审批人、日期、来源与逐文件 SHA-256 均可复核。"
            ),
        },
        "counts": {
            "total": len(records),
            "profiles": EXPECTED_PROFILES,
            "guides": EXPECTED_GUIDES,
            "licenses": dict(sorted(licenses.items())),
        },
        "records": records,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(
        json.dumps(
            {
                "out": str(OUT),
                "records": len(records),
                "licenses": dict(sorted(licenses.items())),
                "scopes": dict(Counter(str(r["scope"]) for r in records)),
                "sha256": sha256_bytes(OUT.read_bytes()),
            },
            ensure_ascii=False,
        )
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
