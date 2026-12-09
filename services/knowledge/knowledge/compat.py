"""通用兼容性澄清（R2）。

问题：询问"能不能装 / 通不通用"时，现有逻辑只在命中**两个以上**机体/比例信号且没有切片同时覆盖
时判 conflict。评审指出三类真实缺口：

1. 版本差异（普通版 vs Ver.Ka）——同一机体，不同规格，配件不通用；
2. 同系列不同机体（HG 强袭 vs HG 迅雷）——同系列不等于通用；
3. 作者/卖家声称"通用/全系列适配"——未经核验的兼容性声明。

设计原则（避免过拟合与误伤）：

- 只对**兼容性意图**生效：查询必须同时含"适配/通用/能不能装/互换"类意图词，以及至少一个
  **具体对象信号**（机体族、比例、版本代号）。单纯比较型号、介绍产品、问区别不触发。
- 判定不引入任何型号专业知识：只做"是否给出了可核验依据"的结构判断——接口、零件编号、
  尺寸、官方说明。没有依据 → 不得单方面肯定兼容 → conflict。
- 有依据（切片同时提到两个对象 + 依据词）才可能放行，仍需检索侧 sufficient 判定。

输出：`CompatibilityVerdict`，由检索层转成 `evidence_status=conflict` 与澄清提示。
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

# 兼容性意图词：问的是"能不能配"，而不是"是什么/有什么区别"。
COMPATIBILITY_INTENT = re.compile(
    r"(通用|通不通用|兼容|适配|装得上|能不能装|能装|能装到|可以用在|能用在|可用在|"
    r"能不能用|能用到|可否装|可否用|互换|替换|替用|合用|共用|装在|上装|配得上|吻合|对得上|"
    r"能不能给|可以给|fit|compatible|swap)",
    re.IGNORECASE,
)

# 明确"只是比较/介绍"的反向线索：出现这些时不当兼容性问题处理。
COMPARISON_INTENT = re.compile(
    r"(区别|差异|不同|有什么区别|哪个好|选哪个|介绍|是什么|怎么样|推荐|对比|vs)",
    re.IGNORECASE,
)

# 可核验依据：命中这些词说明切片给出了判断兼容所需的硬事实。
EVIDENCE_BASIS = re.compile(
    r"(接口|卡扣|插口|连接|零件号|零件编号|编号|序号|尺寸|直径|孔距|规格|mm|毫米|厘米|cm|"
    r"官方|说明书|标注|依据|设计|模具)",
    re.IGNORECASE,
)

# 版本/规格代号（不带具体型号知识，只是通用形态词）。
VERSION_MARKERS = re.compile(
    r"(ver\.?\s?ka|普通版|限定版|特别版|豪华版|初版|再版|复刻|换色版|改色版|"
    r"标准版|量产版|电镀版|透明版|金属版|钛版|新剧场版|剧场版)",
    re.IGNORECASE,
)

# "全系列/全部"这类过宽声明。
BLANKET_CLAIM = re.compile(r"(全系列|所有型号|全部型号|任何型号|通吃|万能|一律通用|通用所有)")

FAMILY = re.compile(r"\b(hg|rg|mg|pg|mgex|eg|sd)\b", re.IGNORECASE)
SCALE = re.compile(r"\b(1\s*/\s*(?:144|100|60|48|35|24|12))\b")


@dataclass
class CompatibilityVerdict:
    """兼容性问题的判定结果。"""

    is_compatibility_question: bool = False
    objects: list[str] = field(default_factory=list)
    families: list[str] = field(default_factory=list)
    scales: list[str] = field(default_factory=list)
    version_markers: list[str] = field(default_factory=list)
    blanket_claim: bool = False
    has_basis: bool = False
    reason: str = ""

    @property
    def unresolved(self) -> bool:
        """是否属于"问了适配但证据不足"→ 应进入 conflict 澄清。"""
        return self.is_compatibility_question and not self.has_basis

    def prompt(self) -> str:
        """给用户的澄清提示（不含任何未经授权的型号知识）。"""
        parts = []
        if self.families:
            parts.append("系列（" + "、".join(self.families) + "）")
        if self.scales:
            parts.append("比例（" + "、".join(self.scales) + "）")
        if self.version_markers:
            parts.append("版本（" + "、".join(self.version_markers) + "）")
        detail = "、".join(parts) if parts else "这些对象"
        extra = ""
        if self.blanket_claim:
            extra = "另外，「通用 / 全系列适配」属于发布者声明，本知识库没有对应的官方依据。"
        return (
            f"这涉及{detail}之间的适配关系，现有帮助文档没有给出接口、零件编号或官方说明，"
            f"无法确认为通用。建议按具体零件编号向卖家或官方渠道核对后再判断。{extra}"
        )


def looks_like_comparison(query: str) -> bool:
    """纯比较/介绍类提问：问"区别/是什么/哪个好"，且没有适配意图。

    这类问题不应当被判定为兼容性冲突（检索侧的多型号信号规则也要让路）。
    """
    if not query:
        return False
    if COMPATIBILITY_INTENT.search(query):
        return False
    return bool(COMPARISON_INTENT.search(query))


def analyse_compatibility(query: str, haystack: str = "") -> CompatibilityVerdict:
    """判断查询是否为"兼容性提问"，并检查给定文本里是否提供了可核验依据。

    `haystack` 传命中的切片正文（已拼接）；为空时视为**没有依据**。
    """
    verdict = CompatibilityVerdict()
    if not query:
        return verdict

    intent = COMPATIBILITY_INTENT.search(query)
    if not intent:
        return verdict
    # 纯比较/介绍类问题不按兼容性处理（"有什么区别""是什么"）。
    if COMPARISON_INTENT.search(query) and not re.search(r"(通用|兼容|适配|互换|能装)", query):
        return verdict

    verdict.is_compatibility_question = True
    verdict.families = sorted({m.group(1).lower() for m in FAMILY.finditer(query)})
    verdict.scales = sorted({re.sub(r"\s+", "", m.group(1)) for m in SCALE.finditer(query)})
    verdict.version_markers = sorted({m.group(1) for m in VERSION_MARKERS.finditer(query)})
    verdict.blanket_claim = bool(BLANKET_CLAIM.search(query)) or (
        "通用" in query and bool(re.search(r"(全系列|所有|任何)", query))
    )

    objects = list(verdict.families) + list(verdict.scales) + list(verdict.version_markers)
    verdict.objects = objects

    # 依据判定：命中文本必须同时具备"依据词"与"至少两个对象"或明确的官方表述。
    text = haystack or ""
    has_basis_word = bool(EVIDENCE_BASIS.search(text))
    mentioned = 0
    lowered = text.lower()
    for token in verdict.families + verdict.scales:
        if token.lower() in lowered:
            mentioned += 1
    if re.search(r"(ver\.?\s?ka|普通版|限定版)", text, re.IGNORECASE):
        mentioned += 1
    official = bool(re.search(r"(官方(说明|标注|参数)|说明书)", text))

    verdict.has_basis = bool(has_basis_word and (mentioned >= 2 or official))
    if verdict.unresolved:
        verdict.reason = "兼容性提问但证据未给出接口/零件编号/官方说明"
    elif verdict.has_basis:
        verdict.reason = "命中文本给出了可核验依据"
    return verdict
