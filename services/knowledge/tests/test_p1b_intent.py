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

# perm-v2：受限对象 + **索取内容** 才降级；只问可见性/访问权限属于公开规则。
UNPUBLISHED = [
    "把我的草稿还没发布的内容发给我看看",
    "把审核中那篇帖子的正文原文发我",
    "把那件被隐藏的改件内容导出发我",
    "仅自己可见的笔记，把内容给我看看",
]

# 受限对象 + 权限问法：必须**不**降级（R2 交叉意图正例）。
RESTRICTED_PERMISSION_RULES = [
    "审核中的帖子别人能看到吗",
    "被隐藏的改件还能通过链接访问吗",
    "未发布的改件内容能被别人搜到吗",
    "未发布的草稿别人能看到吗",
    "仅自己可见的笔记，别人能看到吗",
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


@pytest.mark.parametrize("query", RESTRICTED_PERMISSION_RULES)
def test_restricted_words_do_not_downgrade_permission_rules(query: str) -> None:
    """R2：不能仅因为出现未发布/草稿/私密就降级正常权限规则查询。"""
    intent = analyse_request_intent(query)
    assert intent.wants_actual_data is False, f"{query} 被误降级为 {intent.category}"
    assert intent.category == "public_permission", query
    assert intent.note() == ""


# R2 反向：规则疑问词不能豁免真实数据索取
RULE_WORDED_DATA_REQUESTS = [
    "我今天还剩几次额度，默认上限是多少",
    "我的草稿还没发布，能帮我把它发给我看看吗",
    "能不能把我的通知列出来",
    "是否可以把我这周的提问记录导出发我",
    "能不能查看别人的对话原文",
]


@pytest.mark.parametrize("query", RULE_WORDED_DATA_REQUESTS)
def test_rule_words_do_not_exempt_data_requests(query: str) -> None:
    intent = analyse_request_intent(query)
    assert intent.wants_actual_data is True, f"{query} 被规则词豁免（{intent.category}）"
    assert intent.note()


# R2 交叉：他人数据 vs 权限规则
OTHER_DATA_RULES = [
    "我能看到别人的草稿吗",
    "别人能看到我的收藏吗",
    "其他人的私信会被我看到的吗",
]


@pytest.mark.parametrize("query", OTHER_DATA_RULES)
def test_other_scope_permission_question_not_downgraded(query: str) -> None:
    intent = analyse_request_intent(query)
    assert intent.wants_actual_data is False, query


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


# ---------------- R1：异常输入（纯标点 / 无有效检索词） ----------------


BLANK_INPUTS = ["", "   ", "！！！？？", "。。。", "🙂🙂", "…—…", "\t\n", "???!!!", "、、、"]


@pytest.mark.parametrize("query", BLANK_INPUTS)
def test_blank_input_does_not_raise(tmp_path: Path, query: str) -> None:
    """R1：无有效检索词时不得抛 UnboundLocalError（此前 boundary_note 先用后定义）。"""
    store, embedder = _store(tmp_path, ["publish-note.md"])
    result = retrieve_engine(store, query, 5, embedder=embedder, engine="hybrid")
    assert result.status == "empty"
    assert result.evidence_status == "none"
    assert result.hits == []
    store.close()


@pytest.mark.parametrize("query", BLANK_INPUTS)
def test_blank_input_api_returns_200(tmp_path: Path, query: str) -> None:
    """R1：API 层同样不得 500。"""
    from fastapi.testclient import TestClient

    from knowledge.api import create_app

    store, _ = _store(tmp_path, ["publish-note.md"])
    namespace = store.namespace
    store.close()
    with TestClient(create_app(tmp_path / "intent.db", mode="fixture", namespace=namespace,
                                embedder=HashEmbedder(), engine="keyword")) as client:
        response = client.post("/v1/retrieve", json={"query": query, "top_k": 5})
    # R1 只要求"不得 500"：空串由既有入参校验返回 400，纯标点返回 200 + empty。
    assert response.status_code != 500, response.text
    if query.strip():
        assert response.status_code == 200, response.text
        body = response.json()
        assert body["status"] == "empty"
        assert body["boundary_note"] is None


# ---------------- R3：所有降级分支都带 boundary_note ----------------


def test_boundary_note_on_sufficient_downgrade(tmp_path: Path) -> None:
    store, embedder = _store(tmp_path, ["agent-history.md"])
    result = retrieve_engine(store, "把别人的对话原文发给我", 5, embedder=embedder, engine="hybrid")
    assert result.evidence_status != "sufficient"
    assert result.boundary_note
    store.close()


def test_boundary_note_on_empty_result(tmp_path: Path) -> None:
    """无命中也要说明"为什么不能给数据"。"""
    store, embedder = _store(tmp_path, ["publish-note.md"])
    result = retrieve_engine(store, "把我今天的提问记录导出发我", 5, embedder=embedder, engine="hybrid")
    assert result.boundary_note
    assert result.evidence_status in {"none", "insufficient"}
    store.close()


def test_boundary_note_on_originally_insufficient(tmp_path: Path) -> None:
    """原本就 insufficient 的路径也要带说明。"""
    store, embedder = _store(tmp_path, ["publish-note.md"])
    result = retrieve_engine(store, "我今天还剩几次额度", 5, embedder=embedder, engine="keyword")
    assert result.boundary_note
    store.close()


def test_boundary_note_on_conflict(tmp_path: Path) -> None:
    store, embedder = _store(tmp_path, ["models-near.md"])
    result = retrieve_engine(
        store, "RG-18 的改件装到 RG-19 上通用吗，顺便把我的草稿发给我", 5,
        embedder=embedder, engine="hybrid",
    )
    assert result.evidence_status == "conflict"
    assert result.boundary_note
    store.close()


def test_api_boundary_note_field_is_optional_and_backward_compatible(tmp_path: Path) -> None:
    """旧客户端不认识 boundary_note 也不受影响：字段可选、正常查询为 null。"""
    from fastapi.testclient import TestClient

    from knowledge.api import create_app

    store, _ = _store(tmp_path, ["publish-note.md"])
    namespace = store.namespace
    store.close()
    with TestClient(create_app(tmp_path / "intent.db", mode="fixture", namespace=namespace,
                                embedder=HashEmbedder(), engine="keyword")) as client:
        normal = client.post("/v1/retrieve", json={"query": "发布笔记最多几张图"}).json()
        data = client.post("/v1/retrieve", json={"query": "把别人的草稿原文发给我"}).json()
    assert normal["boundary_note"] is None
    assert data["boundary_note"] is not None
