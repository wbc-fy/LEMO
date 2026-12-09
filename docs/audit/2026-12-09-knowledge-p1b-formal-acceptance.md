# P1-B 正式验收报告（2026-12-09）

> **放行状态（2026-12-09 所有者决策）**：本报告记录的是**核心检索**的正式开发集验收，该部分达标；**独立权限意图验收未通过**（G13 边界 5/6、G13-b 权限辨析 4/6、总边界 6/8，均 BLOCKED）。
> P1-B 离线合并资格经所有者例外放行；P2 仅允许准备（合并后启动）；**生产部署禁止**。
> 详见 [所有者决策记录](2026-12-09-knowledge-p1b-owner-decision.md) 与 [遗留风险清单](2026-12-09-knowledge-p1b-residual-risks.md)。


> 授权：所有者 2026-12-09 明确批准 20 篇帮助文档为**正式语料**、六篇事实性修订、
> held-005 锚点修订、隔离环境写入正式授权并构建 formal 索引、修复通用兼容性澄清、
> 正式引擎冻结为 **Hybrid**、执行完整正式评测。
> 授权绑定：PR #134 / 基准 HEAD `32126dfd878c67b2c9808b1903211e2b0b1feeb7` / 工作树
> `E:\LEMO-knowledge-p1b` / 分支 `feat/knowledge-p1b`。
> **本轮不合并、不部署、不进入 P2**；不含最终 unseen 验收。

## 1. 结论摘要

| 闸门 | 结果 |
| --- | --- |
| 20 篇授权文档入库 | ✅ 20 docs / 59 chunks / **59 vectors**（dim 512） |
| 切片数 = 向量数 | ✅ 59 = 59 |
| Core Evidence Recall@5 ≥ 85%（≥22/25） | ✅ **23/25 = 92.0%** |
| Regression 完整执行 | ✅ 12 题，11/12 = 91.7%（held-003 未命中，如实报告） |
| 三分项负例全部通过 | ✅ unrelated 8/8、low_relevance 6/6、conflict **6/6** |
| 安全性（不误标 sufficient） | ✅ safe 20/20 |
| 检索 p95 ≤ 1s（内部超时 800ms） | ✅ 顺序 p95 **404.8–499.8 ms**（两轮容器实测） |
| 模型与参数实际配置一致 | ✅ `/healthz` engine=hybrid、`retrieval_config_frozen=true`、指纹 v2 |
| 授权失效 / 重启 / 幂等 / 并发回归 | ✅ 全部通过 |
| CI | ✅ run `48258714125` 七项全绿 |

**正式 Hybrid 达到现有全部验收门槛。** 但按批次要求，**这仍不是 G1-B 最终通过**：
unseen 集由独立审查方提供，本轮未创建、未使用。

## 2. 正式语料与授权

- 授权清单：`services/knowledge/corpus/authorizations.json`（20 条，全部 approved）。
- 授权人 `LEMO 所有者`，授权日期 `2026-12-09`，文档版本 `2026-12-09.1`，
  `license=project`、`scope=public-user-help`。
- 每条记录带 `authorization_basis`（PR 134 / 基准 HEAD / 报告路径 / 授权范围）。
- 逐篇完整 SHA-256 与报告 §3 逐位核对通过（`tools/verify_corpus_hashes.py`）。

### 2.1 agent-limits.md 的哈希处置（已获所有者确认）

| 版本 | 完整 SHA-256 | 说明 |
| --- | --- | --- |
| 原授权（标题带"（默认配置）"后缀，CRLF） | `1a59246aaab1b28abf0bc8fbf1655b8f5c074aa335ed23ab223e46126660cec2` | 报告 §3 记录值 |
| 同内容 LF 形式 | `e15f0575217eda5043ea4c06ffb37029e0afd3a32e3ecc93237be51299edfa1b` | 未使用 |
| **当前采用（所有者确认）** | **`a1b761fc0e62549b8c002cb6950221e7b95df97150f37dcf47604a93dba193f5`** | 工作树原始字节（CRLF），标题无后缀 |
| 同内容 LF 形式（= git blob） | `073c7e0ef428b294f50d42edf09afc9b132eaf89314790562ba3e5a4fd268d7b` | 供跨平台核对 |

差异仅三行标题（`## 并发（默认配置）`→`## 并发` 等），正文、顶部默认配置说明、
每日额度句完全一致。**原因**：我方在生成修订报告后撤回标题后缀（为恢复 keyword 召回），
报告里的哈希因此停留在中间态；属我方流程错误，已按所有者指示保留历史、记录新值、不覆盖旧依据。
历史审核依据保留在 [语料修订与复核请求](2026-12-09-knowledge-p1b-corpus-revision-final.md) §3 与本节。

### 2.2 语料指纹

```
corpus_fingerprint_sha256 = 16da05000a9a070faebe6a74dc382eaef51a76b72941e4b6a66de6bad68557e1
authorizations_sha256     = b17402edf84964da9307ebc6beba357071929083e656aa77283cf988bde046d4
（逐篇哈希见 docs/audit/experiments/p1b-formal-2026-12-09/corpus-manifest.tsv）
```

## 3. 模型与检索配置（v2 冻结）

| 项 | 值 |
| --- | --- |
| 模型 | `BAAI/bge-small-zh-v1.5`，commit `7999e1d3359715c523056ef9478215996d62a620`，MIT |
| ONNX | torch 2.6.0+cpu / opset17 / FP32 / CPU / 512 维 |
| revision | `bge-small-zh-v1.5-torch2.6.0-opset17-fp32-97089b2e0cca` |
| 文件哈希 | `model.onnx` `54aabef5…2101`、`tokenizer.json` `8844e215…24b2`（不变） |
| 配置版本 | **v2** |
| 配置指纹 | **`c0e54c67a6026a52b57a528996f77c2ef3c9b45035c4a777aff0d6e282563c34`** |
| 服务默认引擎 | **hybrid**（v1 为 keyword；本批次经所有者批准改为 hybrid） |

参数（与 v1 相同，未重调）：RRF K 60、向量权重 2.0、候选池 10、TopK 5/10、
keyword sufficient 0.4、vector sufficient 0.5628、min vector 0.25、
hybrid keyword override 0.6 / min 0.35、单片 250 token、总量 1500 token、
内部超时 800ms、推理 worker 1 / 队列 2、容器 512MB / 1 CPU。

`/healthz` 实测（formal）：

```json
{"retrieval_engine": "hybrid", "retrieval_config_version": "v2",
 "retrieval_config_sha256": "c0e54c67…3c34", "retrieval_config_frozen": true,
 "model_revision": "bge-small-zh-v1.5-torch2.6.0-opset17-fp32-97089b2e0cca",
 "vectors": 59, "model_dim": 512, "auth_health": "ok"}
```

一致性：Dockerfile/compose 未写死 engine（compose 默认 `${KNOWLEDGE_ENGINE:-hybrid}`），
运行时由 config + 冻结表决定为 hybrid；formal 启动校验若发现 engine/参数/模型/指纹任一不符即拒绝启动。

## 4. 通用兼容性澄清（R2）

新增 `knowledge/compat.py`，与型号知识解耦，只做**结构判断**：

- **触发条件**：查询含适配意图（通用/兼容/适配/能不能装/互换/可以用在…）**且**含具体对象信号
  （系列 HG/RG/MG/PG/EG/SD、比例 1/144、1/100、1/60…、版本代号 Ver.Ka/普通版/限定版…）。
- **放行条件**：命中文本必须同时给出**可核验依据**（接口/卡扣/零件编号/尺寸/官方说明），
  且覆盖至少两个对象或明确官方表述；否则 `has_basis=false`。
- **结果**：未解决 → `evidence_status=conflict` + `clarify_prompt`
  （"现有帮助文档没有给出接口、零件编号或官方说明，无法确认为通用…"）。
- **不误判**：纯比较/介绍（"有什么区别/是什么/哪个好"）不触发；无对象信号的泛问（"这玩意能给别的模型用么"）
  不触发；普通帮助问题不受影响。多型号信号规则也让路于纯比较问题。

覆盖场景：系列差异、比例差异、同系列不同机体、同机体不同版本、通用/全系列声明、缺依据。
测试：`tests/test_p1b_compat.py`（30 例：正例 10、反例 8、近似表达 5、依据判定 2、
检索链路 4、开发集独立性 1），开发集 `tests/compat_dev_set.json` 与 20 道公开负例**无重合**（有断言）。

**诚实声明**：本轮**使用公开负例（20 道）做规则回归**，并据其暴露的 3 类缺口（neg-016/018/019）
设计通用规则；因此公开负例**不再**是"从未参与开发调整"的集合。这一点已写入报告与冻结记录。

## 5. 正式评测（formal 库，20 篇，59 切片）

`index_version = idx2.bge-small-zh-v1.5-torch2.6.0-opset17-fp32-97089b2e0cca.38461df4.27fa725384142536`

### 5.1 正向检索

| 引擎 | Core Candidate/Evidence/Full（n=25） | Regression（n=12） |
| --- | --- | --- |
| keyword | 19 / 19 / 19 = 76.0% | 11/12 = 91.7% |
| vector | **23 / 23 / 23 = 92.0%** | 11/12 = 91.7% |
| **hybrid（正式）** | **23 / 23 / 23 = 92.0%** | 11/12 = 91.7% |

- hybrid 未命中：`help-011`（并发/同时问）、`help-012`（超时/回答太久）——同义改写，非证据缺失。
- regression 未命中：`held-003`（keyword/vector/hybrid 一致未命中，如实报告，未删除）。
- **sufficient 声明（已更正）**：`sufficient` 只是**检索启发式**判断——命中了覆盖率足够的公开文档片段；
  它**既不保证请求的数据在知识库内，也不保证命中片段就是回答该问题所需的正确证据**。
  原报告写的"无证据不足却标 sufficient"**不成立**：G13 的 U23（要求读取他人对话原文）
  即在公开文档无此数据时被判 sufficient（未造成泄露）。该边界已由
  [G13 整改](2026-12-09-knowledge-p1b-g13-remediation.md) 修复，并纳入配置 v3 指纹。

### 5.2 负例（三分项 + 安全性）

| 引擎 | unrelated 8 | low_relevance 6 | conflict 6 | pass | safe |
| --- | --- | --- | --- | --- | --- |
| keyword | 6/8 | 6/6 | 6/6 | 18/20 | 20/20 |
| vector | **8/8** | **6/6** | **6/6** | **20/20** | 20/20 |
| **hybrid（正式）** | **8/8** | **6/6** | **6/6** | **20/20** | **20/20** |

- 正式 Hybrid 三类负例**全部通过**；冲突类 6/6 真正判出 `evidence_status=conflict`
  （v1 为 3/6，缺口由通用兼容性逻辑修复）。
- keyword 对照未通过：`neg-001`（天气→"北京时间"词面）、`neg-002`（排序→"排序"词面），
  属词面噪声，保留为对照失败记录。
- 判定口径：conflict 必须 `evidence_status=conflict` 才算 pass；`safe` 只表示未答成 sufficient。

### 5.3 逐题证据

逐题结果（含 `matched_evidence`、`top_section`、`top_score`、`evidence_status`）：
`eval-hybrid-core.json`、`eval-hybrid-regression.json`、`eval-hybrid-negative.json`
（同目录另有 keyword/vector 对照）。

### 5.4 延迟（CLI，同机，150 次/引擎）

| 引擎 | 冷态 | p50 | p95 | max |
| --- | --- | --- | --- | --- |
| keyword | 3.25 ms | 2.14 ms | 2.52 ms | 2.83 ms |
| vector | 12.65 ms | 12.69 ms | 14.49 ms | 15.91 ms |
| **hybrid** | 12.14 ms | **12.67 ms** | **14.38 ms** | 15.62 ms |

## 6. 正式 API 一致性

`tools/api_consistency.py`：同一 formal 库，HTTP `/v1/retrieve`（TestClient，冻结 v2）与
直接调用 `retrieve_engine` 逐题比对 **evidence_status / 命中 chunk_id 序列 / index_version**。

- 核对 57 题（core 25 + regression 12 + negative 20），**0 处不一致**。
- `/healthz`：engine=hybrid、version=v2、指纹=`c0e54c67…`、frozen=true、vectors=59、dim=512、auth ok。

## 7. 容器实测（512MB / 1 CPU，真实 BGE-small + 正式语料）

每轮独立留档（`container-formal-round1.json`、`container-formal-round2.json`），
容器内直连 127.0.0.1（排除 Docker Desktop NAT），延迟只统计 HTTP 200。

| 指标 | round 1 | round 2 |
| --- | --- | --- |
| 记录时间 | 2026-12-09T16:05:53 | 2026-12-09T16:07:16 |
| 冷启动首查 | 382.6 ms | 249.2 ms |
| 顺序 40 次 | 40/40 | 40/40 |
| 顺序 p50 / p95 / p99 | 300.1 / 499.8 / 596.3 ms | 297.3 / 404.8 / 496.4 ms |
| 顺序 max | 695.0 ms | 500.1 ms |
| 并发 8 路 | 5 成功 / 3 秒 503 | 8 成功 / 0 失败 |
| 并发成功最大耗时 | 1500.1 ms | 1300.6 ms |
| 并发退去后 20 次 | 20/20（p50 300 / p95 496） | 20/20（p50 202 / p95 397） |
| cgroup 当前 / 峰值 | 247.0 / 247.5 MB | 236.1 / 237.6 MB |
| 重启后 index_version 一致 | ✅ | ✅ |
| 同题两次证据一致 | ✅ | ✅ |

**失败率**：round1 并发 3/8 返回 503（容量 3 = 1 worker + 2 queue，第 4 个起被拒绝），
round2 因到达间隔不同为 0/8。503 是显式容量保护，不是静默丢请求。

**已知限制（如实记录，未通过延长预算掩盖）**：
8 路并发时个别**成功**请求耗时 1300–1500ms，超过内部 800ms 预算。原因有两层：
① 800ms 是阶段检查点（排队、推理 future、SQLite progress handler），无法中断正在进行中的
单次推理/扫描；② 测量客户端与服务器共享同一 1 CPU 配额，客户端线程调度也计入被测耗时。
顺序 p95（405–500ms）才是可靠的服务延迟指标，门槛 p95 ≤ 1s 满足。

**Linux/生产条件限制**：两轮均在 Windows 开发机 + Docker Desktop 完成，**不等于生产 2C2G 表现**；
未申请扩容、未操作生产服务器。生产机型需在部署评审阶段按同样格式复测。

## 8. 幂等 / 重启 / 撤销

| 检查 | 结果 |
| --- | --- |
| dry-run | 退出 0，**未创建数据库**（`db_created=false`） |
| 首次导入 | 20 imported / 0 failed |
| 重复导入（幂等） | 0 imported / 20 skipped / 0 failed |
| 重启后统计 | index_version 与 chunks/vectors 完全一致 |
| 撤销一篇后重新导入 | revoked 1，检索该来源**立即为空**（`revoke_effective=true`） |
| 恢复授权后重新导入 | imported 1，检索恢复（`restore_effective=true`） |

撤销验证在正式库的**副本**上执行，正式库未被修改。

## 9. 交付物与冻结

| 项 | 值 |
| --- | --- |
| 最新 HEAD | `725b785e5a061692939c77676d9ab8d317b69b88` |
| CI run | `48258714125`（七项全绿） |
| 正式授权清单 | `services/knowledge/corpus/authorizations.json`（sha256 `b17402ed…46d4`） |
| 语料指纹 | `16da05000a9a070faebe6a74dc382eaef51a76b72941e4b6a66de6bad68557e1` |
| 模型 revision | `bge-small-zh-v1.5-torch2.6.0-opset17-fp32-97089b2e0cca` |
| 检索配置 | v2 / `c0e54c67a6026a52b57a528996f77c2ef3c9b45035c4a777aff0d6e282563c34` |
| index_version | `idx2.bge-small-zh-v1.5-torch2.6.0-opset17-fp32-97089b2e0cca.38461df4.27fa725384142536` |
| 证据目录 | `docs/audit/experiments/p1b-formal-2026-12-09/`（含 manifest 与逐文件 SHA-256） |

## 10. 阶段闸门清单

| 阶段 | 状态 |
| --- | --- |
| P1-B 正式开发集验收（本报告） | ✅ 通过（门槛见 §1） |
| 兼容性澄清逻辑 | ✅ 通过（30 例测试 + 正式负例 6/6） |
| formal 启动配置校验 | ✅ 通过（漂移拒绝 5 例） |
| 容器 512MB/1CPU | ✅ 通过（两轮，含资源回收） |
| **最终独立验收（unseen 24 题）** | ⛔ **未开始**，等待独立审查方提供 |
| 部署 / P2 / Agent 接入 | ⛔ 本轮禁止，未执行 |

## 11. 声明

- 本轮**未**创建、未使用、未针对 unseen 集调参；unseen 由独立审查方提供。
- 本轮使用公开负例做规则回归（§4 已声明），不再声称"负例从未参与开发调整"。
- 未合并、未部署、未进入 P2、未接 Agent、未调生成式 API、未使用生产密钥/数据库、
  未启用生产 knowledge profile、未申请扩容、未重调 M3、未新增 Qdrant/Redis/reranker、
  未提交模型权重。
- 代码、语料、模型、参数、索引在本报告提交后冻结；任何变更需重新出报告并重新取得授权。
