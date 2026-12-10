# 首次真实 Smoke 固定配置（2026-12-10）

> 状态：**准备完成，尚未发出任何真实模型请求**。真实运行仍等待 §7 的逐项授权。
> 依据：PR #140 合并后所有者指令；本文件把
> [Smoke 方案](2026-12-10-p2g-real-smoke-plan.md) 的口径固定成可执行值。
> 定位：**小样本链路验证，不冒充完整质量验收**。

## 1. 固定参数（不得临时改）

| 项 | 固定值 |
| --- | --- |
| 供应商 | `zhipu`，地址必须命中 `open.bigmodel.cn`（运行器白名单） |
| 模型 | **`glm-4.7-flash`** |
| 回落 | **禁止**：被测服务 `fallbackModel` 必须为空；不得设置 `P2G_EVAL_ALLOW_FALLBACK=1` |
| 题集 | `tests/knowledge/eval/regression.jsonl` **前 8 行**（顺序冻结） |
| 题号 | **held-001 … held-008** |
| 组别 | `off` 8 次 + `answer` 8 次，同模型、同生成参数、同题序 |
| 重复 | `--repeat 1` |
| Agent 请求 | 8 + 8 = **16 次**（不含回落；回落被禁止） |
| Provider 预算 | 总量 **18 次**；每组预留 **9 次**（8 次规划 + 1 次余量） |
| 并发 | **单实例串行**：一个 web 实例，off/answer 依次跑，不并发 |
| Smoke 守卫 | **必须开启** `P2G_EVAL_SMOKE=1` |
| 知识索引 | `answer` 组必须是 `formal`、`auth_health=ok`、20/59/59，并核对索引版本与 v4 配置指纹 |
| 生成参数 | `maxOutputTokens=2048`、`timeoutMs=60000`（与冻结方案一致） |
| 诊断接口 | 运行期开启（需内部凭证）；结束即关，默认保持 404 |

题号验证：`regression.jsonl` 前 8 行即 `held-001`…`held-008`；运行器把
`limit=8` 与 `smoke=true` 写入结果文件。**不得替换题目、不得挑题、不得提前使用
56 题未见集或 9 题历史缺陷集。**

## 2. 预算账本口径

账本文件：`P2G_EVAL_LEDGER`（建议本地 `.p2g-ledger.json`，不入库）。

```json
{ "batchId": "p2g-real-smoke-1", "authorizedProviderCalls": 18, "used": 0, "runs": [] }
```

规则（运行器已实现）：

1. **运行前先按预留上限占账**：每次运行开始前 `used += 9` 并原子落盘。
   即使进程异常退出、来不及结算，未知调用也**不会**被释放成 0。
2. **运行后结算**：只有"诊断可达 + 主/回落计数器都存在且未回退"才算确认；
   确认时把 `used` 调整为实际调用数，无法确认时**保留预留 9 次**，并以退出码 1
   标记本次运行不可用。
3. 账本只增不重置：任何"重启后重新数 18 次"都算越权；换批次必须新建账本并重新授权。
4. off 未确认时其 9 次保留，answer 仍可使用自己的 9 次预留；两组都无法确认时 `used=18`，
   之后任何继续运行都会被 `ledger_exhausted` 拦截，**不得**手工改账本续跑。

预期走向：off 预留 9 → 确认 8（`used=8`）；answer 预留 9 → `used=17` → 确认 8
（`used=16`），保留 2 次余量。任一步无法确认即停，不重试。

## 3. 运行前核验（缺一不发请求）

- 被测服务 `build.head` == 本次运行提交（`P2G_EXPECT_HEAD`）；
- `agent.provider=zhipu`、`agent.model=glm-4.7-flash`、`agent.fallbackModel` 为空；
- 密钥指纹等于获授权的测试密钥指纹，且 `keyScope=test`；
- `knowledge.mode` 与本次 `--knowledge` 一致；off 组 `knowledge.enabled=false`；
- answer 组索引 `formal` + `auth_health=ok` + 计数 20/59/59 + 版本/配置指纹一致；
- 服务端 `LEMO_AI_EVAL_CALL_BUDGET=9` 已启用，且与运行器
  `P2G_EVAL_MAX_PROVIDER_CALLS=9` 一致；
- 账本剩余 ≥ 9；
- `P2G_EVAL_SMOKE=1`（必须显式开启；缺这个标记时 8 题范围守卫不生效，不能视为合规 Smoke）。

## 4. 逐题记录字段（每题一行，证据落 JSON）

| 字段 | 来源 | 说明 |
| --- | --- | --- |
| `answer` | 结果 JSON | 模型回答原文，不截断入库；报告里可给摘要 |
| `correct` | 人工评分 | 按冻结 `answer_points` / `forbidden_claims` 判定，不使用关键词代替 |
| `citationSupported` | 人工逐轮评分 | `cite:<group>:<id>:<round>`；缺任一轮即 INCOMPLETE |
| 真实模型身份 | `identity.serverDiagnosticsAtStart/End` | `provider`、`model`、`keyFingerprint`、`build.head`、索引身份 |
| 用量 | `inputTokens` / `outputTokens` / `usageState` / `usageKnown` | `unknown` 不按 0 计；unknown 计 INCOMPLETE |
| 耗时 | `knowledgeTurnMs` / `clientTotalMs` / `doneEventMs` | 只统计 `retrievalState=started` 的 `knowledgeTurnMs` |
| 引用 | `citations` / `citedMarkers` | 引用列表与标记是否闭合（不得引用不存在的编号） |
| 失败原因 | `status` / `completed` / `errorSeen` / `errors` / `aborted` | 记录原始错误，不归类成"模型答错" |
| 预算 | `budget.accountingMode` / `confirmed` / `accountedProviderCalls` | 无法确认时显示 `reserved_unknown` |

## 5. 停止条件（立即停，不自动重试，不重置账本）

- 预检 BLOCKED（退出码 3）：一条请求都不发，修条件后重新预检；
- 任一异常退出（运行器退出码 1、进程被杀、实例崩溃）：**立即停止本批**，
  不自动重试、不重置账本；预留额度已经占账，按 §2 保留；
- 运行后诊断不可达 / 调用次数无法确认：`reserved_unknown`，按预留 9 次计，
  本次结果标记不可用；不得手工释放额度；
- `fallbackTriggered > 0`：A/B 条件已被破坏，停止并作废本批；
- 出现 401/403/429：视为本批失败，**立即停止后续运行**（运行器不自动重试、不换 key）；
  同一运行内已经发出的请求照实记录，不补跑、不重置账本。

## 6. 运行命令（授权后才执行）

先按组启动 **一个** web 实例（单实例串行；off 与 answer 之间只重启一次）：

```bash
# off 组：web 进程环境（关键项，缺一 diagnostics 核验不过）
LEMO_AGENT_ENABLED=true LEMO_AI_PROVIDER=zhipu LEMO_AI_MODEL=glm-4.7-flash \
LEMO_AI_FALLBACK_MODEL= LEMO_AI_KEY_SCOPE=test \
LEMO_AI_MAX_OUTPUT_TOKENS=2048 LEMO_AI_TIMEOUT_MS=60000 LEMO_AI_EVAL_CALL_BUDGET=9 \
LEMO_AI_API_KEY=<测试密钥> LEMO_AGENT_DIAGNOSTICS=1 LEMO_INTERNAL_SECRET=<内部凭证> \
LEMO_BUILD_HEAD=<head> LEMO_KNOWLEDGE_ENABLED=false LEMO_KNOWLEDGE_MODE=off \
npm run start -- -p 3000

# answer 组：重启同一个 web，在 off 组环境基础上只改这三项（其余保持不变）
#   LEMO_KNOWLEDGE_ENABLED=true
#   LEMO_KNOWLEDGE_MODE=answer
#   LEMO_KNOWLEDGE_URL=<知识服务地址>
```

> `LEMO_AI_FALLBACK_MODEL=` 必须显式置空（代码默认值是 `glm-4-flash-250414`，
> 不置空就会被判定为配置了回落）。

账本与运行器：

```bash
# 账本只需初始化一次；之后只允许运行器原子更新
cat > .p2g-ledger.json <<'JSON'
{ "batchId": "p2g-real-smoke-1", "authorizedProviderCalls": 18, "used": 0, "runs": [] }
JSON

# off（web 以 LEMO_KNOWLEDGE_MODE=off 启动）
P2G_EVAL_SMOKE=1 P2G_EVAL_APPROVED=1 P2G_EVAL_KEY_SCOPE=test \
P2G_EVAL_PROVIDER=zhipu P2G_EVAL_ACK_DOCS_EGRESS=1 \
P2G_EVAL_AUTHORIZED_KEY_FINGERPRINT=<12位指纹> P2G_EVAL_LEDGER=.p2g-ledger.json \
P2G_EVAL_MAX_REQUESTS=8 P2G_EVAL_MAX_PROVIDER_CALLS=9 \
P2G_EVAL_PRICE_IN_PER_MTOK=<单价> P2G_EVAL_PRICE_OUT_PER_MTOK=<单价> P2G_EVAL_BUDGET_CNY=<预算> \
P2G_EVAL_BUDGET_APPROVED=1 \
P2G_EXPECT_PROVIDER=zhipu P2G_EXPECT_MODEL=glm-4.7-flash P2G_EXPECT_HEAD=<head> \
P2G_EXPECT_MAX_OUTPUT_TOKENS=2048 P2G_EXPECT_TIMEOUT_MS=60000 \
P2G_EXPECT_INDEX_VERSION=<idx> P2G_EXPECT_CONFIG_SHA256=<sha> P2G_EXPECT_ENGINE=hybrid \
LEMO_AI_API_KEY=<测试密钥> LEMO_INTERNAL_SECRET=<内部凭证> LEMO_AI_FALLBACK_MODEL= \
P2G_EVAL_WEB_URL=http://127.0.0.1:3000 P2G_EVAL_PB_URL=http://127.0.0.1:8090 \
P2G_EVAL_USER_HANDLE=<用户> P2G_EVAL_USER_PASSWORD=<密码> P2G_EVAL_PB_SUPERUSER_TOKEN=<token> \
node scripts/p2g-eval-runner.mjs --mode real --knowledge off --groups regression --limit 8 --repeat 1 \
  --out docs/audit/experiments/p2g-real-smoke-1

# answer：重启 web 切 LEMO_KNOWLEDGE_MODE=answer，账本不变，重复同一命令并把 --knowledge 改为 answer
```

> 真实密钥、密码、superuser token 只放本地环境变量或本地 shell，不写进仓库、日志、报告或聊天。

## 7. 授权清单（缺一不跑）

| # | 需确认 | 状态 |
| --- | --- | --- |
| 1 | 独立测试专用 API Key（不进仓库/日志/聊天） | ⬜ 待授权 |
| 2 | 供应商"测试用途"许可（区别于生产用途） | ⬜ 待授权 |
| 3 | 公开帮助文档片段外发授权 | ⬜ 待授权 |
| 4 | 模型与档位（GLM-4.7-Flash 免费/付费档） | ⬜ 待授权 |
| 5 | 单价、金额预算 | ⬜ 待授权 |
| 6 | Provider 调用上限 18 次（两组各 9 次） | ⬜ 待授权 |

在上述六项全部明确前，**不调用任何真实模型**；本文件与账本初始化视为本地准备。

## 8. 与完整验收的边界

- 本 Smoke 只有 8 道公开回归题 × 1 轮，**不产生**质量/安全/引用验收结论；
- 不替代 56 题未见集、9 题缺陷集与 1233 次正式批量评测；
- 报告单独出具，明确写"小样本、16 次请求、不冒充完整质量验收"；
- 不部署、不进入 P3。
