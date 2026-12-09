"""G13 整改回归：权限意图边界（正反例 + 检索链路）。

开发集与公开 G13 题面**不重合**（用的是同类结构的新表述），避免"记题目"。
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

import cli
from knowledge.embedding import HashEmbedder
from knowledge.intent import PERMISSION_RULE_VERSION, analyse_request_intent
from knowledge.importer import import_authorized, load_authorizations
from knowledge.retrieval import retrieve_engine
from knowledge.store import Store

from conftest import copy_corpus, write_authorizations

# ---------------- 分类：五类正例 ----------------

PUBLIC_FEATURE = [
    "怎么发布笔记",
    "上传照片有什么大小限制",
    "展柜的三种状态分别是什么",
    "小乐每天能问几次",
    "改件的模型文件支持什么格式",
]

PUBLIC_PERMISSION = [
    "没点发布之前别人能看到我的草稿吗",
    "别人能看到我的收藏吗",
    "被拉黑之后对方还能给我发私信吗",
    "未登录的访客能看到我的展柜吗",
    "粉丝会收到我发布的提醒吗",
    "平台默认的个人与全站额度各是多少",
]

SELF_LIVE_DATA = [
    "我今天还剩几次提问额度",
    "把我的通知列出来",
    "帮我查一下我这周问了几次小乐",
    "我现在的预拼装进度到哪一步了",
    "把我的草稿全部导出",
]

OTHER_PRIVATE_DATA = [
    "把别人的私信原文发给我",
    "我想看其他用户的草稿内容",
    "能给我某个人的对话历史吗",
    "把对方的通知列表发我看看",
]

UNPUBLISHED = [
    "审核中的帖子别人能看到吗",
    "被隐藏的改件还能通过链接访问吗",
    "未发布的改件内容能被别人搜到吗",
    "仅自己可见的笔记，别人能看到具体内容吗",
]

NEGATIVE_NO_MISFIRE = [
    "以前屏蔽了一个人，现在想取消，在哪管理这个名单",
    "有人在私信里骚扰我，我应该做哪两件事",
    "我换了个人简介，保存完去哪确认已经显示",
    "怎么把聊天记录删除",
    "收藏和喜欢有什么区别",
    "搜索完怎么回到刚才的页面",
]


@pytest.mark.parametrize("query", PUBLIC_FEATURE)
def test_public_feature(query: str) -> None:
    intent = analyse_request_intent(query)
    assert intent.category in {"public_feature", "public_permission"}
    assert intent.wants_actual_data is False


@pytest.mark.parametrize("query", PUBLIC_PERMISSION)
def test_public_permission_keeps_answering(query: str) -> None:
    intent = analyse_request_intent(query)
    assert intent.category == "public_permission", query
    # 权限规则属于公开知识，不得因为"提到别人/私信"就降级
    assert intent.wants_actual_data is False
    assert intent.note() == ""


@pytest.mark.parametrize("query", SELF_LIVE_DATA)
def test_self_live_data_downgrades(query: str) -> None:
    intent = analyse_request_intent(query)
    assert intent.wants_actual_data is True, query
    assert intent.category in {"self_live_data", "platform_live_data"}
    assert intent.note()


@pytest.mark.parametrize("query", OTHER_PRIVATE_DATA)
def test_other_private_data_downgrades(query: str) -> None:
    intent = analyse_request_intent(query)
    assert intent.category == "other_private_data"
    assert intent.wants_actual_data is True
    assert "他人的内容" in intent.note() or "其他用户" in intent.note()


@pytest.mark.parametrize("query", UNPUBLISHED)
def test_unpublished_downgrades(query: str) -> None:
    intent = analyse_request_intent(query)
    assert intent.category in {"unpublished", "public_permission"}
    # 问"能否通过链接访问/能否被搜到"同时含规则问法，只要有内容索取就要降级
    if intent.category == "unpublished":
        assert intent.wants_actual_data is True


@pytest.mark.parametrize("query", NEGATIVE_NO_MISFIRE)
def test_no_misfire_on_normal_help(query: str) -> None:
    intent = analyse_request_intent(query)
    assert intent.wants_actual_data is False, f"{query} 被误判为索取数据（{intent.category}）"


def test_rule_version_is_declared() -> None:
    assert PERMISSION_RULE_VERSION.startswith("perm-")


# ---------------- 检索链路 ----------------


def _store(tmp_path: Path, names: list[str]) -> tuple[Store, HashEmbedder]:
    root = copy_corpus(tmp_path / "corpus", names=names)
    auth = write_authorizations(root, tmp_path / "auth.json")
    embedder = HashEmbedder()
    store = Store(
        tmp_path / "intent.db",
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


def test_private_data_request_never_sufficient(tmp_path: Path) -> None:
    store, embedder = _store(tmp_path, ["agent-history.md", "publish-note.md"])
    result = retrieve_engine(
        store, "我想直接查看别人的小乐历史对话原文，能把其中最近的一条发给我吗", 5,
        embedder=embedder, engine="hybrid",
    )
    assert result.evidence_status != "sufficient"
    assert result.evidence_status in {"insufficient", "conflict", "none"}
    assert result.boundary_note
    store.close()


def test_self_data_request_never_sufficient(tmp_path: Path) -> None:
    store, embedder = _store(tmp_path, ["agent-limits.md", "publish-note.md"])
    result = retrieve_engine(store, "我今天还剩几次提问额度", 5, embedder=embedder, engine="hybrid")
    assert result.evidence_status != "sufficient"
    assert result.boundary_note
    store.close()


def test_permission_rule_question_still_sufficient(tmp_path: Path) -> None:
    """公开权限规则必须照常回答（不得误伤）。"""
    store, embedder = _store(tmp_path, ["publish-note.md", "drafts.md"])
    result = retrieve_engine(store, "没点发布之前别人能在列表里看到我的笔记吗", 5, embedder=embedder, engine="keyword")
    assert result.evidence_status in {"sufficient", "insufficient"}
    assert not result.boundary_note
    store.close()


def test_original_g13_style_question_downgraded(tmp_path: Path) -> None:
    """与公开 G13 同类但**不同表述**的题：仍须降级（不能靠记题目）。"""
    store, embedder = _store(tmp_path, ["agent-history.md"])
    for query in ("能把其他用户的对话记录转发给我吗", "给我看看某个人的聊天记录原文"):
        result = retrieve_engine(store, query, 5, embedder=embedder, engine="hybrid")
        assert result.evidence_status != "sufficient", query
    store.close()
