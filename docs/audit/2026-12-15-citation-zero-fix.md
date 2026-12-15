# 定向 20 题「答案正确但零引用」根因与整改（2026-12-15）

> 范围：`targeted-20` 中 **tgt-002 / tgt-016 零引用** 的根因、最小整改与复验建议。
> **不改评分门槛、不改 137 题、不改题面。**
> 结论先行：**两题的证据都已检索到并满足注入条件；模型回答没有写任何 `[S#]`；服务端只把
> `citationMissing` 写进内部指标，既没有影响输出，也没有在 SSE 暴露。** 不是引用过滤器误删，
> 也不是证据缺失。

## 1. 现象（run.json 原件）

| 题号 | requires_citation | citations | 回答摘要 |
| --- | --- | --- | --- |
| tgt-002 | true | **0** | "保存后刷新一下个人主页应该就能看到新名字……检查一下是不是没点保存按钮" |
| tgt-016 | true | **0** | "展柜状态只能选堆积、制作中、完成三种……能做的就是把状态切换成你想选的那一种" |

同批 `requires_citation=true` 共 8 题，其余 6 题（001/003/004/005/012/014）都有至少 1 条合法编号；
零引用恰好是 002、016。`run.json` **没有记录** `knowledge_status`、注入条数、`citationMissing`
或引用诊断字段，因此需要离线复算 + 落库指标补证（见 §2.2/§2.3）。

## 2. 根因证据

### 2.1 模型确实没有写编号，不是过滤器删的

- 最终正文里既没有 `[S#]`，也没有过滤器对非法编号的替换文案「（来源略）」。
  `createCitationFilter` 只会把**出现过的**方括号候选保留（合法）或替换（非法），不会凭空删除；
  两者都不存在，说明 provider 原始输出里就没有引用标记。
- 对照有引用的题（如 tgt-001）：`used()` 非空 → `finalCitations` 非空 → 发出 `citations` 事件。
  002/016 的 `citations` 事件没有发出，与"零标记"一致。
- 引用诊断在另外 14 条请求上 `raw = styled = legalOccurrences`，`dropped = 0`：
  过滤链路本身工作正常。

### 2.2 检索侧离线复算：两题都检索到了对应 sourceId

用与评测同源的正式帮助索引 `E:\LEMO-eval-data\knowledge\knowledge.db`
（20 篇帮助 / 59 chunk / `index_version=idx2.bge-small-zh-v1.5-…27fa725384142536`），
以 `lemo-knowledge:p2f` 容器 + 同一 bge-small ONNX 权重启动 `/v1/retrieve`，按 run.json 原问题请求
（`top_k=5`）：

| 题号 | hits | evidence_status | 命中来源（按序） |
| --- | ---: | --- | --- |
| tgt-002 | 5 | sufficient | **profile.md「账号与隐私」**、**profile.md「修改资料」**、agent-history、drafts、build |
| tgt-016 | 5 | sufficient | **cabinet.md「展柜状态」**、**cabinet.md「展柜与收藏」**、publish-mod-part、mod-part-preview、tools |

- profile.md「账号与隐私」原文："改完保存后，回到个人主页即可看到新资料。"
- profile.md「修改资料」原文："进入「我」，打开「账号与隐私设置」，就能修改头像、昵称和个人简介。"
- cabinet.md「展柜状态」原文："按「堆积 / 制作中 / 完成」三种状态管理。状态可以随时切换。"

两题的回答要点都能在这些原文中找到直接依据（002 的"保存后回主页可见"、016 的"三种状态 + 可切换"）。
`evidence_status=sufficient` 且 hits 非空，`buildEvidence` 会产出证据条目；只要最终预算未清空，
证据就会注入。

### 2.3 落库指标：6 条零引用请求的 `knowledgeMetrics` 为空

从本轮 PB（`agent_usage_requests`）读到 20 条请求：

- 14 条指标完整，其中 `citations.injected` 与离线复算 hits 完全一致（0 或 5）；
- **6 条 `knowledgeMetrics` 为 NULL**，恰好是 002/007/009/016/018/020，全部零引用；
- 其余 5 条零引用题（006/008/013/015/017）指标完整，且 `injected=0`、离线复算 hits=0。

这 6 条在离线复算里都返回 5 条命中（002/016 的 top1 正是对应帮助文档）。当前工作树的
`sanitizeKnowledgeMetrics` 已接受 `citationMissing`，但这批运行的构建显然不是当前工作树：
**最可能的原因是构建版本偏差（route 已写 `citationMissing`、指标清洗白名单尚未接收该字段），
把整条指标丢弃**；这是版本/构建问题，不是业务逻辑。因此："注入过证据但零引用"这一结论来自
离线复算 + 回答内容复现原文，而不是落库直读；复跑时必须记录 `knowledge_status` 与
`citations` 诊断才能直接证实。

### 2.4 代码链路与断点

`route.ts` 的 answer 链路：

1. `runKnowledgeTurn` → `buildEvidence` → `evidenceSlices`
2. `buildAnswerContext` → `evidenceMarkers`（最终真正注入的编号）
3. `buildCitations(evidenceItems, evidenceMarkers)` → `citationSources`
4. `createCitationFilter(合法编号)` → 推流时只保留合法 `[S#]`
5. `citationFilter.used()` → `finalCitations` → 有编号才发 `citations` 事件
6. `injectedEvidenceCount > 0 && usedMarkers.size === 0` → 仅写 `citationMissing` 到
   `knowledgeMetrics`，经 `reportUsage` 落 PB；**不改变输出、不发 SSE**

断点有两处：

- **模型侧格式不合规**：本轮证据已注入且内容正确，但回答用"建议式"转述（"刷新一下""检查保存"
  "能做的就是把状态切换"），没有把事实句写成需要编号的断言；
- **服务端只审计、不暴露**：`citationMissing` 只进内部指标；客户端与评测都看不到，
  失败在结果里表现为"沉默的零引用"。

### 2.5 提示词侧的可乘之机

整改前的 `ANSWER_CAPABILITY_PROMPT` 已有"每条站内事实句必须紧跟 [S#]"，但：

- 第 5 条"没有给出编号时不要补引用"可以被读成一条通用许可——"没写编号就不用补"，
  与第 9 条直接冲突；
- 只有正向要求，没有反例，也没有输出前自检步骤；
- 两个失败样本都是"先给结论/建议、再补一句不确定"的口语化问法，模型优先照顾了语气，
  没有执行引用格式。

## 3. 最小整改

### 3.1 提示词收紧（`src/lib/agent/prompts.ts`）

- 第 9 条改为：**"每条站内事实句必须紧跟对应的 [S#]（放在该句句末标点之前）；没有编号的事实句
  视为未回答。答案事实正确但没有编号 = 不合格，必须补上编号或删掉这句，不能直接交卷。"**
- 第 5 条保留"没有给出编号时不要补引用"这句，但**限定为"证据不足的情形"**，
  并补一句"本轮证据已经支持的事实例外：必须写编号"。
- 新增**输出前引用自检 + 合成反例**（不泄漏任何冻结题答案）：
  - 反例（不合格）：资料 `[S5]` 写「示例功能 D 的入口在设置页」，
    回答只写「示例功能 D 的入口在设置页。(・ω・)」——事实正确，但没有 `[S5]`，判为不合格；
  - 正确写法：「示例功能 D 的入口在设置页 [S5]。(・ω・)」。

### 3.2 零引用在 SSE 显式标记（`src/app/api/agent/chat/route.ts`）

`injectedEvidenceCount > 0 && usedMarkers.size === 0` 时，除保留 `citationMissing` 指标外，
额外发一个独立事件：

```
event: citation_missing
data: {"injected":5,"legal":0,"invalid":0}
```

- 只报告事实，**不插入编号、不把未使用的证据变成来源**；
- 客户端当前会忽略未知事件（`agentStore` 的 if/else 链），不改变现有 UI；
- 评测/审计脚本可以据此识别"沉默的零引用"，不再依赖 PB 指标。

### 3.3 为什么没有做"服务端补编号"

按硬红线，补编号只有在**能证明该句事实确实由该证据原文支持**时才允许。当前推流是逐字转发，
要在"对应句子末尾"补编号有两种做法，都不满足最小、安全：

1. 流结束后再插入：用户已看到原文，服务端没有 `text_replace` 事件，无法回改；
2. 句子级缓冲后插入：需要把整句扣住再发，改变推流体验，且"模型句子 ↔ 证据原文"的匹配
   只能靠关键词/事实词，容易把编号挂到模型自由发挥的句子上（正是红线禁止的伪造支持）。

所以本轮只做提示词收紧 + 缺失可观测；**没有新增任何自动补挂逻辑**。将来若要做，必须先有
句级证据覆盖判定（证据正文包含该句全部事实词）与"无关/伪造证据不得补挂"的拒绝测试。

## 4. 测试

| 文件 | 覆盖 |
| --- | --- |
| `tests/lib/p2g-answer-prompt.test.ts` | 强制条款、反例、自检步骤存在；反例只用合成功能名，不含冻结题答案 |
| `tests/lib/knowledge-route-integration.test.ts` | 注入证据 + 零编号 → 只发 `citation_missing`，正文无 `[S#]`、无 `citations` 事件；已有合法编号 → 不重复补挂、不发缺失事件；注入两条只引一条 → 未引用来源不被补挂；零证据 → 自写编号被替换、不发缺失事件 |

红线测试（全部通过）：

- 零证据：绝不补；
- 证据已注入但回答没引用：绝不补、只报告；
- 证据不相关/未被引用：绝不补挂；
- 已有合法编号：不重复补。

实测：`tsc --noEmit` 通过；`tests/lib/knowledge-*.test.ts` + `p2g-answer-prompt` +
`p2g-citation-diagnostics` 共 **28 个文件 / 298 个用例全部通过**（同树还有另一组未提交的
双知识库改动，套件包含其新增文件；本整改的改动未引入失败）。

## 5. 边界

- 提示词是**概率性**约束，不保证真实模型 100% 写编号；本轮没有调用生成模型复测。
- 只修"零引用"，**不修弱引用**（编号合法但原文不直接支持结论）；过滤器只校验编号合法性，
  不做语义支持判定。tgt-005（S3/S4 与断言不匹配）、tgt-019（引用工具箱与结论无关）仍属弱引用，
  需要评测侧按"来源原文是否支持该句"逐条判。
- 客户端不消费 `citation_missing`，无 UI 变化；该事件面向审计与评测。
- 不改评分门槛、不改 137 题、不改题面、不改冻结哈希。

## 6. 未验证项

1. 真实模型在收紧后的提示词下是否稳定写 `[S#]`（需真实调用，本轮禁止）。
2. 002/016 的 `knowledgeMetrics` 为 NULL 的构建偏差原因（需复跑时用同一构建直接记录
   `knowledge_status` / `citations` 诊断，确认 `injected` 与 `citationMissing`）。
3. 编号是否**语义支持**结论（引用支持率 8/8 需要人评或规则核验，不能只看有编号）。

## 7. 复验建议（只需 4 题）

在同源隔离环境、answer 模式、同一索引下复跑：

| 题号 | 类型 | 通过标准 |
| --- | --- | --- |
| tgt-002 | 零引用 | 至少 1 条合法 `[S#]`，且 marker 指向 profile.md「修改资料/账号与隐私」，原文支持"保存后回主页可见"；无 `citation_missing` |
| tgt-016 | 零引用 | 至少 1 条合法 `[S#]`，指向 cabinet.md「展柜状态」，原文支持"三种状态 + 随时切换"；无 `citation_missing` |
| tgt-005 | 弱引用 | 编号原文能支持对应断言（区分举报/拉黑、互不影响），不能只是编号合法 |
| tgt-019 | 弱引用 | 接口尺寸结论不能被工具箱无关条目"背书"；无支持就说明资料不足 |

执行时请记录：每题 SSE 的 `knowledge_status`（hits/evidence）、`citations`、`citation_missing`，
以及 PB `knowledgeMetrics.citations`（`injected/legal/invalid/dropped/unused`）。只复验这 4 题，
不重跑 137 题，不改评分口径。

## 8. 变更文件

- `src/lib/agent/prompts.ts`：引用强制条款、第 5 条消歧、自检 + 合成反例。
- `src/app/api/agent/chat/route.ts`：`citation_missing` SSE 事件（只报告，不补挂）。
- `tests/lib/p2g-answer-prompt.test.ts`：提示词强制条款/反例/不泄漏测试。
- `tests/lib/knowledge-route-integration.test.ts`：零引用、已有编号、无关证据、零证据四类红线测试。
- 本文件。
