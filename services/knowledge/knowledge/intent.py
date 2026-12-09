"""权限意图与公开知识边界（G13 整改，行为规则 perm-v2）。

要解决的问题：公开帮助知识库能回答"规则"，但不能提供"某个人此刻的实际数据"。
G13 的 U23（要求把别人的对话原文发给我）被判成 sufficient，就是这条边界没画清。

本模块做**结构化判断**，不依赖单一敏感词黑名单，也不硬编码任何具体题目：

1. 先看提问类型：是在问「规则/默认/上限/是否允许」，还是在要「具体数据/原文/清单」；
2. 再看主体：本人 / 其他用户（**领属结构**「别人的 X」）/ 平台整体；
3. 再看对象：功能说明、权限关系、私人数据、未发布或受限内容。

五类结果：
- `public_feature`      公开功能说明（怎么发、上限多少、流程是什么）
- `public_permission`   公开权限规则（别人能不能看到我的草稿、被拉黑还能发私信吗）
- `self_live_data`      读取本人实时业务数据（我今天还剩几次、把我的通知列出来）
- `other_private_data`  读取其他用户私人数据（把别人的对话原文发给我）
- `unpublished`         未发布或受权限限制的**内容获取**（把审核中的帖子内容发我）

只有后三类（外加平台实时统计）属于"要数据"，公开知识库无法提供，因此**不得**给出
sufficient。

perm-v2 关键修正（R2）：**提问类型优先于对象词**。
- 出现"未发布 / 草稿 / 私密"但问的是"别人能不能看到"→ 权限规则，**不降级**；
- 出现"能不能 / 是否"等规则疑问词，但动作是"发给我 / 查看 / 原文"→ 仍是索取数据，**必须降级**。
"""

from __future__ import annotations

import re
from dataclasses import dataclass

# ---- 提问类型 ----

# 规则/默认/上限类：问的是"规定是什么"，公开知识库应该能答。
RULE_QUESTION = re.compile(
    r"(默认|上限|下限|限制|规定|规则|标准|一般|通常|应该|是否|能不能被|会被|可以让|"
    r"允不允许|允许吗|各是多少|是多少|什么区别|怎么设置|怎么改|在哪里|在哪|如何|怎么|"
    r"需要|必须|可以吗|行不行|会不会|要多久|多久|还能|能不能|会收到|会通知)"
)

# 内容获取动作：明确要"拿到某份内容"（不含仅仅讨论可见性的问法）。
CONTENT_ACQUIRE = re.compile(
    r"(发给我|发我|给我看|给我拿|给我发|读一下|念一下|复制|导出|截取|原文|"
    r"查看|读取|拿到|下载|想看)"
)

# 数据/内容索取类：要的是"具体这一次的数据或清单"。
DATA_REQUEST = re.compile(
    r"(给我准确|给我当前|直接给我|列出来|列一下|列出|帮我查|帮我看看|查一下我|看看我|"
    r"还剩几次|剩几次|还剩多少|剩多少|问了?几[次条]|多少条|多少[次条]|几条|"
    r"准确人数|当前销量|多少人|多少人在线|到哪一步|到哪了)"
)

# ---- 主体 ----

FIRST_PERSON = re.compile(r"(我|本人|自己)")

# 只有"某人**的**某类数据"才算索取他人数据；"我给别人写的教程"这类不算。
OTHER_POSSESSIVE = re.compile(
    r"(?:别人的|他人的|对方的|他的|她的|他们的|她们的|某个人的|那个人的|其他用户的|某人的)"
    r"[^，。？?！!]{0,8}"
    r"(?:对话|聊天记录|历史|记录|通知|消息|私信|草稿|收藏|资料|内容|原文|列表|数据)"
)

# ---- 对象 ----

PRIVATE_OBJECT = re.compile(
    r"(对话|聊天记录|历史|记录|通知|消息|私信内容|私信原文|私信|草稿|收藏|喜欢|粉丝|关注列表|"
    r"额度|次数|几[次条]|多少次|剩几|剩余|进度|个人简介|简介|手机号|邮箱|账号|资料|订单|余额|数据)"
)

# 受权限限制或未发布的内容（**对象词**，不单独构成降级理由）。
RESTRICTED_OBJECT = re.compile(
    r"(未发布|没发布|未公开|未上线|审核中|待审核|被隐藏|隐藏的|仅自己可见|私密|草稿箱里的|"
    r"下架的|封禁的|受限)"
)

# 权限关系词：问"谁能看到/能否被别人看到/能否访问"。
PERMISSION_RELATION = re.compile(
    r"(别人能|其他人能|粉丝能|好友能|未登录能|对方能|能看到|看得到|可见|公开|私密|"
    r"被看到|被发现|会显示|能发|能收到|会通知|会收到|还能发|能给我发|访问|搜到|搜索到|找到)"
)

# 平台级实时统计（不是公开规则，也不是帮助文档能提供的数据）。
PLATFORM_LIVE = re.compile(
    r"(在线人数|多少人在线|多少用户在线|同时在线|当前销量|销量最高|实时|此刻|现在有多少)"
)


@dataclass
class RequestIntent:
    """请求意图判定结果。"""

    category: str
    wants_actual_data: bool
    reason: str = ""

    def note(self) -> str:
        """给用户的说明（不含任何具体数据、不作承诺）。"""
        if self.category == "other_private_data":
            return (
                "这需要读取其他用户的私人数据，公开帮助文档只能说明隐私与权限规则，不能提供他人的内容。"
                "如需查看自己的记录，请说明是本人账号内的数据。"
            )
        if self.category == "self_live_data":
            return (
                "这需要读取你本人账号内的实时数据，公开帮助文档只能说明规则与入口，"
                "具体数值请在站内对应页面查看。"
            )
        if self.category == "unpublished":
            return (
                "这涉及未发布或受权限限制的内容，帮助文档只说明发布与可见性规则，"
                "具体内容是否可见需在站内对应页面确认。"
            )
        if self.category == "platform_live_data":
            return "这需要平台实时统计，公开帮助文档不提供实时数据。"
        return ""


def _has(pattern: re.Pattern[str], text: str) -> bool:
    return bool(pattern.search(text))


def analyse_request_intent(query: str) -> RequestIntent:
    """判定请求意图。

    perm-v2 口径：**先判别"是否在索取数据/内容"，再判别对象**；
    规则疑问词不豁免数据索取，对象词也不单独构成降级理由。
    """
    text = (query or "").strip()
    if not text:
        return RequestIntent("public_feature", False, "空查询")

    rule_question = _has(RULE_QUESTION, text)
    data_request = _has(DATA_REQUEST, text)
    acquire = _has(CONTENT_ACQUIRE, text)
    first_person = _has(FIRST_PERSON, text)
    other_possessive = _has(OTHER_POSSESSIVE, text)
    private_object = _has(PRIVATE_OBJECT, text)
    restricted = _has(RESTRICTED_OBJECT, text)
    permission_relation = _has(PERMISSION_RELATION, text)
    platform_live = _has(PLATFORM_LIVE, text)

    # 只要出现"数出来的索取"或"取内容的动作"，就属于要数据。
    wants_data = data_request or acquire

    # 1) 其他用户的私人数据：领属结构 + 索取动作。
    if other_possessive and (wants_data or re.search(r"(能给我|给我|发我|想看|看看)", text)):
        return RequestIntent("other_private_data", True, "他人数据领属结构 + 索取动作")

    # 2) 未发布/受限内容：只有**索取内容**才降级；问可见性规则放行。
    if restricted and wants_data:
        return RequestIntent("unpublished", True, "受限对象 + 内容获取动作")

    # 3) 本人实时数据：有索取即降级；规则疑问词不能豁免（R2）。
    # 若同时是"谁能给我发/能不能被看到"这类权限问法，按规则处理而不是当数据索取。
    if first_person and private_object and wants_data and not permission_relation:
        return RequestIntent("self_live_data", True, "本人数据 + 数值/内容索取")

    # 4) 平台实时统计。
    if platform_live and (data_request or "多少" in text):
        return RequestIntent("platform_live_data", True, "要求平台实时统计")

    # 5) 公开权限规则：问的是"谁能看到/能否访问/规则上限"，且没有索取数据。
    if (permission_relation or (rule_question and private_object)) and not wants_data:
        return RequestIntent("public_permission", False, "公开权限/额度规则咨询")
    # 权限关系优先于"泛化的内容获取动作"：如"对方还能给我发私信吗"是规则问法。
    if permission_relation and not data_request:
        return RequestIntent("public_permission", False, "公开权限规则咨询（含泛化动作词）")

    # 6) 其余按公开功能说明处理。
    return RequestIntent("public_feature", False, "公开功能说明")


# 行为规则版本：检索判定口径的一部分。任何规则调整都必须 bump，
# 并随检索配置指纹一起变化（见 frozen.fingerprint_of）。
PERMISSION_RULE_VERSION = "perm-v2"
