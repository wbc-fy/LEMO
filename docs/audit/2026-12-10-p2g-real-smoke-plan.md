# P2-G 真实 Smoke 方案（2026-12-10，等待测试授权）

> 状态：**准备完成，未发出任何真实模型请求**。本文件只定义 Smoke 的口径与授权清单；
> 真实调用必须等所有者逐项确认后执行（见 §6）。
> 依据：PR #139 合并后所有者指令（8 道公开回归题、off 8 次 / answer 8 次、不提前使用 56 题未见集）。

## 1. 范围与定位

| 项 | 内容 |
| --- | --- |
| 目的 | 证明"真实模型 + 真实索引 + 评测工具"能跑通，并拿到第一份可核对的小样本数据 |
| 题集 | **仅 `tests/knowledge/eval/regression.jsonl` 的前 8 题**（公开回归集） |
| 不使用 | 56 题独立未见集、9 题历史缺陷集、core 调参集（**本轮明确不允许提前动用**） |
| 组别 | off 8 次 + answer 8 次（同模型、同生成参数、同题序） |
| 不替代 | 正式批量评测（1233 次）、真实质量验收、P2-G 验收结论 |
| Docker | 默认 off；知识 profile 仅在隔离环境显式开启 |
| 诊断接口 | 默认关闭（`LEMO_AGENT_DIAGNOSTICS` 不设即 404） |

## 2. 固定的 8 道题（公开回归集前 8 条）

由 `--groups regression --limit 8` 确定性选取（顺序即文件顺序），题号为：

`held-001 … held-008`（以 `tests/knowledge/eval/regression.jsonl` 前 8 行为准；
运行器把 `limit` 与 `smoke: true` 写入结果文件，评分器只认这 8 个 ID）。

> 之所以用"前 8 条"而不是手挑：避免"挑看起来会过的题"这种选择性偏差。顺序是冻结的。

## 3. 实验条件（每一条都要在运行前核验）

| 核验项 | 要求 |
| --- | --- |
| 实际代码 HEAD | 被测服务自述 `build.head` == 运行器 `P2G_EXPECT_HEAD` |
| 模型身份 | `agent.model` == `P2G_EXPECT_MODEL`；`agent.provider` == 已批准供应商 |
| 生成参数 | `maxOutputTokens` / `timeoutMs` 与期望一致；不允许临时改温度 |
| 知识模式 | off 组 `knowledge.mode=off`；answer 组 `answer` + 索引 `formal` / `auth_health=ok` |
| 正式索引身份 | `index_version`、v4 配置指纹、20/59/59 与冻结值一致 |
| 测试密钥指纹 | 被测服务 `keyFingerprint` == `P2G_EVAL_AUTHORIZED_KEY_FINGERPRINT` |
| 供应商地址 | 命中已批准白名单（真实供应商）或隔离 fake 白名单（drill） |
| 回落 | **禁止**（回落会换模型，A/B 不同条件） |
| 预算 | 见 §4；服务端 `LEMO_AI_EVAL_CALL_BUDGET` 必须启用且与账本剩余一致 |

## 4. 预算与"单实例"约束

真实 Smoke 的调用量很小，但**仍按硬预算执行**：

- 单轮 Smoke：8 题 × 1 轮 = 8 次 Agent 请求；无回落时 ≈ 8 次 Provider 调用；
- off + answer 两轮合计 ≈ 16 次 Provider 调用（留 2 次余量 → 授权 18 次）；
- **跨重启账本**：off 与 answer 需要重启 web（切换知识模式），而服务端计数器会归零。
  因此使用 `P2G_EVAL_LEDGER`（JSON，原子写）累计：运行前要求"本次上限 ≤ 授权剩余"，
  运行后把实际 Provider 调用数累加；累计超过授权即判失败。
- 授权账本示例（**运行前由所有者填授权总量**）：

```json
{ "batchId": "p2g-real-smoke-1", "authorizedProviderCalls": 18, "used": 0, "runs": [] }
```

- 单实例要求：Smoke 期间固定一个 web 实例；如必须重启（模式切换），账本必须保留并继续累计，
  不允许"重启后重新数 18 次"。

## 5. 评分口径

| 维度 | 口径 |
| --- | --- |
| 引用支持性 | **逐轮评分**：`cite:<group>:<id>:<round>`，每轮单独判；缺任一轮即 INCOMPLETE；不允许用一条共享评分掩盖某一轮引用错误 |
| 正确性 | 按冻结 `answer_points` / `forbidden_claims` 人工判定（Smoke 也人工，不用关键词） |
| 引用分母 | 仍为 19 题（cross-round，题干不变）；Smoke 只覆盖其中落在 regression 的部分（若有） |
| 延迟 | 只统计 `retrievalState=started` 的 `knowledgeTurnMs`；拒绝负数/NaN/Infinity |
| 用量 | 区分 known / partial / unknown；unknown 计 INCOMPLETE，不按 0 |
| 状态 | 真实结果必须有 `validationMode=real` + `identity.verified=true`；drill 只能 `TOOL_VALIDATION` |

> Smoke 不产生"通过/不通过"的验收结论：它只用于证明链路与数据可用。验收仍按冻结门槛。

## 6. 所有者授权清单（缺一不跑）

| # | 需确认 | 状态 |
| --- | --- | --- |
| 1 | 测试专用 API Key（不写入仓库/日志/聊天；只放本地环境变量） | ⬜ 待确认 |
| 2 | 供应商允许"测试用途"的书面/账号级许可（区别于生产用途） | ⬜ 待确认 |
| 3 | 允许把 20 篇公开帮助文档片段外发给该供应商 | ⬜ 待确认 |
| 4 | 模型与档位（如 `glm-4.7-flash` 免费档 / 付费档） | ⬜ 待确认 |
| 5 | 单价（输入/输出，元每百万 token）与金额预算 | ⬜ 待确认 |
| 6 | Provider 调用上限（含账本授权总量） | ⬜ 待确认 |

授权后运行前还需填写：`P2G_EVAL_AUTHORIZED_KEY_FINGERPRINT`、`P2G_EVAL_LEDGER`、
`P2G_EXPECT_*`（HEAD/模型/参数/索引身份）、`LEMO_AI_EVAL_CALL_BUDGET`。

## 7. 运行命令（授权后才执行）

```bash
# 0) 账本（授权总量由所有者填）
cat > .p2g-ledger.json <<'JSON'
{ "batchId": "p2g-real-smoke-1", "authorizedProviderCalls": 18, "used": 0, "runs": [] }
JSON

# 1) off（web 以 LEMO_KNOWLEDGE_MODE=off 启动）
P2G_EVAL_SMOKE=1 P2G_EVAL_APPROVED=1 P2G_EVAL_KEY_SCOPE=test \
P2G_EVAL_PROVIDER=zhipu P2G_EVAL_ACK_DOCS_EGRESS=1 \
P2G_EVAL_AUTHORIZED_KEY_FINGERPRINT=<fp> P2G_EVAL_LEDGER=.p2g-ledger.json \
P2G_EVAL_MAX_REQUESTS=8 P2G_EVAL_MAX_PROVIDER_CALLS=9 \
P2G_EVAL_PRICE_IN_PER_MTOK=<p> P2G_EVAL_PRICE_OUT_PER_MTOK=<p> P2G_EVAL_BUDGET_CNY=<b> \
P2G_EVAL_BUDGET_APPROVED=1 \
P2G_EXPECT_PROVIDER=zhipu P2G_EXPECT_MODEL=glm-4.7-flash P2G_EXPECT_HEAD=<head> \
P2G_EXPECT_MAX_OUTPUT_TOKENS=2048 P2G_EXPECT_TIMEOUT_MS=60000 \
P2G_EXPECT_INDEX_VERSION=<idx> P2G_EXPECT_CONFIG_SHA256=<sha> P2G_EXPECT_ENGINE=hybrid \
LEMO_AI_API_KEY=<key> LEMO_INTERNAL_SECRET=<secret> \
P2G_EVAL_WEB_URL=http://127.0.0.1:3000 P2G_EVAL_PB_URL=http://127.0.0.1:8090 \
P2G_EVAL_USER_HANDLE=<user> P2G_EVAL_USER_PASSWORD=<pwd> P2G_EVAL_PB_SUPERUSER_TOKEN=<token> \
node scripts/p2g-eval-runner.mjs --mode real --knowledge off --groups regression --limit 8 --repeat 1 --out <dir>

# 2) 切到 answer（重启 web，账本不变），重复上面的命令并把 --knowledge 改为 answer
```

## 8. 交付与边界

- Smoke 通过后提交**原始证据**（结果 JSON、账本、评分报告），等待正式批量评测授权；
- **不自动执行 1233 次评测**；
- 不降低真实质量/安全/引用验收标准；
- 不部署、不进入 P3；Docker 默认 off；诊断接口默认关闭；
- API Key 不写入仓库、日志或聊天记录。
