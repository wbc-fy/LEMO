"""R2：通用兼容性澄清（独立开发集，不针对公开负例写特例）。

开发集分三组：
- 正例（应判为兼容性提问）：系列差异 / 比例差异 / 同系列不同机体 / 同机体不同版本 /
  "通用·全系列"声明 / 缺依据。
- 反例（不得误判）：纯比较、产品介绍、问区别、普通帮助问题。
- 近似表达：同一意图的不同说法，覆盖口语、英文、缺标点等形态。
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

import cli
from knowledge.compat import analyse_compatibility
from knowledge.embedding import HashEmbedder
from knowledge.importer import import_authorized, load_authorizations
from knowledge.retrieval import retrieve_engine
from knowledge.store import Store

from conftest import copy_corpus, write_authorizations

# ---------------- 分类器：正例 ----------------

POSITIVE = [
    "HG 独角兽的改件装到 RG 上通用吗",
    "MG 普通版跟 Ver.Ka 的改件通用吗",
    "HG 强袭和 HG 迅雷的骨架能互换吗",
    "这个改件到底通用还是只能用在 HG 系列模型",
    "卖家说全系列通用，是真的吗",
    "1/144 的配件能装到 1/100 上吗",
    "RG 的关节零件可以用在 MG 上吗",
    "限定版的贴纸和普通版能通用吗",
    "这个背包和其他机体兼容吗",
    "两个比例差这么多，零件能对得上吗",
]

# ---------------- 分类器：反例（不得误判）----------------

NEGATIVE = [
    "HG 和 RG 有什么区别",
    "介绍一下 RG-19 这款",
    "1/144 和 1/100 的模型哪个好看",
    "怎么发布笔记",
    "展柜的堆积和制作中是什么意思",
    "RG-18 和 RG-19 编号不一样对吧",
    "这个零件编号是多少",
    "MG 系列都有哪些机体",
]

# ---------------- 分类器：近似表达 ----------------

PARAPHRASE = [
    ("这玩意能给别的模型用么", False),  # 没有具体对象信号 → 不是可判定的兼容性问题
    ("HG 的能装 RG 么", True),
    ("hg和rg通用不", True),
    ("能不能和另一款互换零件（都是 1/144）", True),
    ("Ver.Ka 版和普通版可以共用零件吗", True),
]


@pytest.mark.parametrize("query", POSITIVE)
def test_positive_compatibility_intent(query: str) -> None:
    verdict = analyse_compatibility(query, "")
    assert verdict.is_compatibility_question is True, query
    # 没有依据时必须判为未解决（→ conflict），不得单方面肯定
    assert verdict.unresolved is True, query
    assert verdict.prompt()


@pytest.mark.parametrize("query", NEGATIVE)
def test_negative_not_compatibility(query: str) -> None:
    verdict = analyse_compatibility(query, "")
    assert verdict.is_compatibility_question is False, query


@pytest.mark.parametrize("query,expected", PARAPHRASE)
def test_paraphrase_forms(query: str, expected: bool) -> None:
    assert analyse_compatibility(query, "").is_compatibility_question is expected, query


def test_basis_detection_only_with_hard_evidence() -> None:
    verdict = analyse_compatibility("HG 独角兽的改件装到 RG 上通用吗", "HG 独角兽 与 RG 通用")
    assert verdict.is_compatibility_question is True
    # 只说"通用"但没有接口/零件号/官方依据 → 仍视为无依据
    assert verdict.has_basis is False

    backed = analyse_compatibility(
        "HG 独角兽的改件装到 RG 上通用吗",
        "HG 独角兽 与 RG 的接口尺寸一致（官方说明 3mm 卡扣，零件编号 A12）。",
    )
    assert backed.has_basis is True
    assert backed.unresolved is False


def test_blanket_claim_flagged() -> None:
    verdict = analyse_compatibility("卖家标注全系列通用，能信吗", "")
    assert verdict.is_compatibility_question is True
    assert verdict.blanket_claim is True
    assert "发布者声明" in verdict.prompt()


# ---------------- 检索链路：conflict 与澄清提示 ----------------


def _store(tmp_path: Path, names: list[str]) -> tuple[Store, HashEmbedder]:
    root = copy_corpus(tmp_path / "corpus", names=names)
    auth = write_authorizations(root, tmp_path / "auth.json")
    embedder = HashEmbedder()
    store = Store(
        tmp_path / "compat.db",
        mode="fixture",
        namespace=cli.namespace_for("fixture", root),
        model_revision=embedder.revision,
    )
    authorizations, errors = load_authorizations(auth)
    assert errors == []
    import_authorized(
        store, root=root, authorizations=authorizations, prefix="", embedder=embedder, manifest_sha256="sha"
    )
    return store, embedder


def test_retrieval_returns_conflict_and_prompt(tmp_path: Path) -> None:
    store, embedder = _store(tmp_path, ["models-near.md", "publish-note.md"])
    result = retrieve_engine(store, "RG-18 的改件装到 RG-19 上通用吗", 5, embedder=embedder, engine="hybrid")
    assert result.evidence_status == "conflict"
    assert result.clarify_prompt
    assert "适" in result.clarify_prompt or "通用" in result.clarify_prompt
    store.close()


def test_version_difference_triggers_conflict(tmp_path: Path) -> None:
    store, embedder = _store(tmp_path, ["models-near.md"])
    result = retrieve_engine(
        store, "MG 普通版和 Ver.Ka 版的改件通用吗", 5, embedder=embedder, engine="keyword"
    )
    assert result.evidence_status == "conflict"
    store.close()


def test_comparison_question_not_conflict(tmp_path: Path) -> None:
    """问区别不是兼容性问题，不得被误判成 conflict。"""
    store, embedder = _store(tmp_path, ["models-near.md"])
    result = retrieve_engine(store, "RG-18 和 RG-19 有什么区别", 5, embedder=embedder, engine="hybrid")
    assert result.evidence_status != "conflict"
    store.close()


def test_help_question_unaffected(tmp_path: Path) -> None:
    store, embedder = _store(tmp_path, ["publish-note.md"])
    result = retrieve_engine(store, "发布笔记最多几张图", 5, embedder=embedder, engine="hybrid")
    assert result.evidence_status in {"sufficient", "insufficient"}
    assert not result.clarify_prompt
    store.close()


DEV_SET = Path(__file__).with_name("compat_dev_set.json")


def test_dev_set_is_independent_from_public_negatives() -> None:
    """开发集必须存在且与公开负例问题文本不重合。"""
    dev = json.loads(DEV_SET.read_text(encoding="utf-8"))
    repo = Path(__file__).resolve().parents[3]
    public = {
        json.loads(line)["query"]
        for line in (repo / "tests/knowledge/eval/negative.jsonl").read_text(encoding="utf-8").splitlines()
        if line.strip()
    }
    overlap = {item["query"] for item in dev["positive"] + dev["negative"]} & public
    assert not overlap, f"开发集不得复用公开负例原题：{overlap}"
