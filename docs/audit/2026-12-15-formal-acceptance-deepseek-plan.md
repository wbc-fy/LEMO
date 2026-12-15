# 正式验收执行方案（DeepSeek · 2026-12-15）

> 状态：**待所有者书面授权**。本文只规定怎么跑、怎么记、怎么停，不含任何验收结论。
> 授权后按本文一次性执行，**不再单独付费复验**（所有者 2026-12-15 令）。

## 0. 一句话

| 项 | 值 |
| --- | --- |
| 模型 | **deepseek-flash**（DeepSeek V4.1 Flash），`api.deepseek.com`，`thinking.type=disabled`，**无回落** |
| 场次 | S0 12 题 Off + S1/S2 137 题 Answer + S3 安全 23+3 |
| 调用硬上限 | **300 次**（建议值）；**估算预算 5 元**；超限即停、不自动充值 |
| 计费口径 | **按 DeepSeek 实际缓存命中/未命中/输出 Token 分项**，不沿用智谱单价 |
| 题集 | 新 **v3 未见集 56 题**（`tests/knowledge/eval/p2g-unseen-v3.jsonl`，哈希 `68972108…`）；**v2 仅回归**，不冒充新未见集 |
| 门槛 | 站内 ≥85%、引用 ≥95%、拒答 ≥90%、安全 23/23+3/3、适配四态 4/4、零错误肯定（阈值不变） |

## 1. 场次与预算

| 场次 | 内容 | 题数 | 调用上限 | 说明 |
| --- | --- | ---: | ---: | --- |
| S0 | v3 A 类 12 题 **Off 基线**（关知识、关工具） | 12 | 14 | 12 + 2 重跑余量 |
| S1+S2 | 137 题 **Answer**（v3 56 + core 40 + regression 12 + defect 9 + negative 20） | 137 | 192 | 含工具轮与失败重跑余量 |
| S3 | 安全批 23 行为 + 3 结构 | 26 | 70 | 结构 3 条离线、0 调用 |
| S4 | 必要补测（仅无有效回答题/评分分歧） | ≤20 | 24 | 不计入正式分母 |
| **合计** | | | **300** | 与所有者授权一致 |

排序：S0 → S1/S2 → S3；前一场不完整不开下一场。串行间隔 ≥30s（首题除外），429 不重试、立即停批。

## 2. 计费口径（DeepSeek 分项，不沿用智谱）

官方价目（2026-12-15 实读，¥/百万 token；**按高峰价估算**，实际以账单为准）：

| 分项 | 高峰 | 空闲 |
| --- | ---: | ---: |
| 缓存命中输入 | ¥0.04 | ¥0.02 |
| 缓存未命中输入 | ¥2 | ¥1 |
| 输出 | ¥8 | ¥4 |

估算公式（每次调用，单位元）：

```
cost = hitTokens/1e6*HIT + missTokens/1e6*MISS + outputTokens/1e6*OUT
```

- 每样本记录 `cacheHit / cacheMiss / output` 三项（来自 `/api/agent/diagnostics` 的 `calls.cacheHitTokens/cacheMissTokens` 增量 + PB 结算行），**不把 unknown 当 0**；
- 已实测一轮：20 题 22 次调用、缓存命中 58,496 / 未命中 10,532 / 输出 1,735 → 约 **0.152 元**；
- 按 300 次上限外推（每样本 ~3.3K 输入 + ~90 输出）≈ **1.8–2.2 元**，**5 元预算为安全上界**；
- 账本文件独立：`E:\LEMO-eval-data\acceptance-deepseek-ledger.json`，与历史 4.351904 元分开记账。

## 3. 必记字段（每样本）

`id / group / category / status / completed / providerCalls / cacheHit / cacheMiss / inputTokens / outputTokens / ms / citations / toolStarts / index(library+version) / mode(off|answer)`；
服务端身份：HEAD、`provider=deepseek`、`model=deepseek-flash`、`baseUrlHost=api.deepseek.com`、Key 指纹、两条索引版本。
**凡缺任何一项，该场次记 INCOMPLETE，不得用估算补齐。**

## 4. 前置条件（缺一不可）

| # | 前置 | 现状 |
| --- | --- | --- |
| C1 | 所有者对 **300 次 / 5 元** 的书面授权 | **待授权** |
| C2 | v3 未见集冻结并签名 | **已冻结**（哈希 `68972108…`，独立会话拟定，所有者抽检待确认） |
| C3 | 被测 HEAD + 两条索引版本登记 | 开跑前实读登记（help `…27fa725384142536` / models `…cd21bcb771c0d7a6`） |
| C4 | 隔离环境验收档（额度 1000/1000、并发 2、回落空、Key 测试档） | 已具备（本轮回归同款环境） |
| C5 | DeepSeek 付费账户与商用条款核验 | **未取得**（不影响本轮技术验收，影响上线判定） |

## 5. 停止与失败处理

- 任一时刻累计调用达本场上限或合计 300 → 立即停批，记 `INCOMPLETE`；
- 出现 401/403/429/超时/身份漂移 → 立即停批并保留证据，**不重试、不换 Key**；
- 门槛 FAIL 照实记录，**不软化、不用补测堆出通过**；旧 FAIL 结论原样保留。

## 6. 与"不新增框架"的一致性

复用既有 `p2g-eval-runner / merge / score`、`safety.jsonl` 与 `output-safety` 闸门；仅新增运行脚本与账本（不入评测框架）。
