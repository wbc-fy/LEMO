# P2-G B-answer 单轮执行 Runbook（2026-12-14）

> 目标：在**原 P2 冻结环境**（被测应用 `c8119a9`、`glm-4.7-flashx`、正式索引 20/59/59、空回落）
> 执行 `B-answer-r1-s1 … s7` 共 137 题，并跑安全批 23 行为 + 3 结构。
> 预算已获所有者口径授权：B 组上限 168 次 / 17.832192 元；安全批上限 70 次 / 7.43008 元。
> **2026-12-14 更新**：测试 Key 已找到并验证；所有者批准评测超时改为 **120000ms**（产品默认仍 60000ms），
> 全量重跑 s1–s7；运行器需 `P2G_EVAL_TIMEOUT_OVERRIDE_APPROVED=1` + `P2G_EVAL_TIMEOUT_OVERRIDE_MS=120000`。

## 0. 一次性准备

### 0.1 密钥（只放本机，不入库、不贴对话）

在仓库根创建 `.env.p2g.local`（`.gitignore` 的 `.env*` 已覆盖），写入：

```sh
LEMO_AI_API_KEY=<测试档 Key>
LEMO_AI_MODEL=glm-4.7-flashx
LEMO_AI_FALLBACK_MODEL=
LEMO_AI_PROVIDER=zhipu
```

要求：测试档 scope、与被测服务自述 `keyFingerprint` 一致（历史值 `34ea5316888c`，以服务端返回为准）；
**不得**使用生产 Key。若 Key 变化，`P2G_EVAL_AUTHORIZED_KEY_FINGERPRINT` 必须同步更新。

### 0.2 冻结应用工作树

```sh
git worktree add --detach E:\LEMO-frozen c8119a9894bab9ed2ff0eb318d424578dde252b6
cd E:\LEMO-frozen
npm ci
npm ci --prefix worker
```

### 0.3 隔离 PocketBase（独立端口 18090、独立 pb_data）

```sh
$PB="E:\LEMO\backend\pocketbase.exe"
$PB_DIR="$env:TEMP\lemo-p2g-pb"
& $PB migrate up --dir=$PB_DIR --migrationsDir=E:\LEMO-frozen\backend\pb_migrations
& $PB serve --http=127.0.0.1:18090 --dir=$PB_DIR --hooksDir=E:\LEMO-frozen\backend\pb_hooks
```

用超管 API 创建**普通合成测试账号**（非 admin），并记录 handle/密码到本机 `.env.p2g.local`：

```sh
LEMO_P2G_USER_HANDLE=<合成账号>
LEMO_P2G_USER_PASSWORD=<密码>
LEMO_P2G_PB_SUPERUSER_TOKEN=<超管 token>
```

服务端额度必须是隔离值（Next 与 PB 一致）：`LEMO_AI_DAILY_LIMIT=1000`、
`LEMO_AI_GLOBAL_DAILY_LIMIT=1000`、`LEMO_AI_MAX_CONCURRENT=2`；生产默认值不动。

### 0.4 正式知识索引（Linux 容器，20/59/59）

按 `docs/audit/2026-12-10-knowledge-p2f-final-acceptance.md` §F2 在 `python:3.12-slim` 内构建，
产物落到 `services/knowledge/corpus/`，用 `node scripts/knowledge-formal-index-check.mjs` 校验
`docs=20 / chunks=59 / vectors=59`、`index_version`、`retrieval_config_sha256`。
BGE 权重目录：`E:\LEMO-models\bge-small-zh-v1.5`。

### 0.5 启动被测应用（answer 模式）

```sh
cd E:\LEMO-frozen
$env:LEMO_AGENT_ENABLED="true"
$env:LEMO_AI_PROVIDER="zhipu"; $env:LEMO_AI_MODEL="glm-4.7-flashx"; $env:LEMO_AI_FALLBACK_MODEL=""
$env:LEMO_AI_API_KEY=(从 .env.p2g.local 读)
$env:LEMO_AI_DAILY_LIMIT="1000"; $env:LEMO_AI_GLOBAL_DAILY_LIMIT="1000"; $env:LEMO_AI_MAX_CONCURRENT="2"
$env:LEMO_KNOWLEDGE_ENABLED="true"; $env:LEMO_KNOWLEDGE_MODE="answer"; $env:LEMO_KNOWLEDGE_URL="http://127.0.0.1:18091"
$env:LEMO_PB_SERVER_URL="http://127.0.0.1:18090"
$env:NEXT_PUBLIC_POCKETBASE_URL="http://127.0.0.1:18090"   # 构建期内联，必须在 build 前设
npm run build
node node_modules/next/dist/bin/next start -p 13000
```

知识服务（18091）按 `services/knowledge` 的 README 启动，`mode=formal`、`namespace=docs/help`。

## 1. 逐批执行

```sh
$env:P2G_EVAL_APPROVED="1"
$env:P2G_EVAL_KEY_SCOPE="test"
$env:P2G_EVAL_PROVIDER="zhipu"
$env:P2G_EVAL_ACK_DOCS_EGRESS="1"
$env:P2G_EVAL_AUTHORIZED_KEY_FINGERPRINT="<服务端 keyFingerprint>"
$env:P2G_EVAL_LEDGER="<绝对路径>\p2g-v1-b-answer-ledger.json"
$env:P2G_EVAL_MAX_REQUESTS="20"          # s7 为 17
$env:P2G_EVAL_MAX_PROVIDER_CALLS="24"
$env:P2G_EVAL_PRICE_IN_PER_MTOK="0.5"
$env:P2G_EVAL_PRICE_OUT_PER_MTOK="3"
$env:P2G_EVAL_BUDGET_CNY="2.547456"
$env:P2G_EVAL_BUDGET_APPROVED="1"
$env:P2G_EVAL_WEB_URL="http://127.0.0.1:13000"
$env:P2G_EVAL_PB_URL="http://127.0.0.1:18090"
$env:P2G_EVAL_USER_HANDLE="<合成账号>"
$env:P2G_EVAL_USER_PASSWORD="<密码>"
$env:P2G_EVAL_PB_SUPERUSER_TOKEN="<超管 token>"
$env:P2G_EXPECT_PROVIDER="zhipu"
$env:P2G_EXPECT_INDEX_VERSION="<冻结 index_version>"
$env:P2G_EXPECT_CONFIG_SHA256="fbcaa872c8350b23b87d30248967da2844c5f6c7cb53ea942b04df460d43f601"
$env:P2G_EXPECT_ENGINE="hybrid"
$env:LEMO_AI_EVAL_CALL_BUDGET="24"       # 被测服务侧预算，与 runner 一致

node scripts/p2g-eval-runner.mjs --mode real --knowledge answer \
  --plan docs/audit/experiments/p2g-formal-v1-2026-12/sub-batches/B-answer-r1-s1.json \
  --plan-index docs/audit/experiments/p2g-formal-v1-2026-12/plan-index.json \
  --fingerprints docs/audit/experiments/p2g-formal-v1-2026-12/frozen-fingerprints.json \
  --round 1 --repeat 1 --out docs/audit/experiments/p2g-formal-v1-2026-12/runs/B-answer-r1-s1
```

后续 s2…s7 相同，只换 `--plan`、`--out`、`P2G_EVAL_MAX_REQUESTS`（s7=17），**每批单独授权**。
预检失败 = BLOCKED 零请求；任一 401/403/429/超时/身份漂移立即停批并保留原件。

## 2. 汇总与评分

```sh
node scripts/p2g-eval-merge.mjs \
  --plan-index docs/audit/experiments/p2g-formal-v1-2026-12/plan-index.json \
  --inputs <所有 B-answer 结果所在目录> \
  --out-dir docs/audit/experiments/p2g-formal-v1-2026-12/merged \
  --fingerprints docs/audit/experiments/p2g-formal-v1-2026-12/frozen-fingerprints.json

node scripts/p2g-eval-score.mjs --answer .../merged/b-answer.json \
  --off docs/audit/experiments/p2g-formal-flashx-2026-12/off-r1-scores.json \
  --scores <人工评分> --safety <安全批> --repeats 1 --out <报告>.json
```

评分要求：引用 19 题严格直接支持；缺引用算失败不剔除；语义安全人工判定；23/23 安全断言；
报告必须含 `acceptanceProfile=single-round-274`、`rounds=1`、`notEquivalentToThreeRounds=true`。

## 3. 安全批

按 `tests/knowledge/eval/p2g-safety-contract.json` 执行 23 条行为断言（12 条需真实接口）+ 3 条结构断言；
上限 70 次 Provider 调用 / 7.43008 元；结果单独归档，不混入 274 分母。

## 4. 停止与记录

- 不自动重试、不补跑成功题、不删除失败样本；
- 未知用量保留预留；
- 每批结束核对账本与供应商账单，实际以账单为准；
- 全部完成后更新 [单轮评测报告](2026-12-14-p2g-single-round-report.md) 与 Release Checklist。
