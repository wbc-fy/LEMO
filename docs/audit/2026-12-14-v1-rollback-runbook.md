# LEMO V1.0 回滚 Runbook（开关 / 镜像 / 索引 · 10 分钟）

> **状态**：2026-12-14 生产整改交付的**预案**，本工作树未 push、未部署、未执行任何一条生产命令。
> **2026-12-15 更新**：L1 开关层已在本机隔离环境演练通过（关小乐 2.2s / 关知识 1.4s / 恢复 2.8s，含逐条验证命令），
> 见 §8「演练记录」；同日在 §8.6 补入「关闭 secondary（双知识库 → 单库 help）」的回滚步骤与预期观测，
> 该条**本工作树未执行**、待目标机演练。L2/L3 仍未演练（需生产），见 §8.7。
> **适用**：`release/v1.0-rc` → V1.0 灰度/上线后，小乐 Agent 或知识检索出现 P0/P1 事故。
> **目标**：从值班人决定回滚起，**10 分钟内**让用户侧恢复到已知可用状态；先止血，再定位。
> **前置**：服务器 `/opt/lemo` 为 compose 工程根；下文命令均在服务器上执行。所有 `docker compose`
> 都要带 `--no-build`（回滚绝不允许触发重新构建，否则 2C2G 上 10 分钟目标必然失守）。

## 0. 回滚层级与决策（先看这张表）

| 层级 | 动作 | 影响面 | 目标耗时 | 何时用 |
| --- | --- | --- | --- | --- |
| L1 开关 | `LEMO_AGENT_ENABLED=false` 和/或 `LEMO_KNOWLEDGE_MODE=off` → 重建 web | 小乐对话 / 知识注入 | ≤ 2 min | 首选止血；不需要换镜像 |
| L2 镜像 | 把 `lemo-web:latest` 指回上一个已验证 tag → 强制重建 web | web 全部功能 | ≤ 5 min | L1 无效 / 新镜像引入回归 |
| L3 索引 | 恢复上一版 `knowledge_data` 卷快照 + 回退预期 `index_version` | 检索与引用 | ≤ 3 min（通常在 L1 之后） | 引用错乱 / 索引版本不符 |

> **顺序**：先 L1（秒级止血），确认用户侧不再恶化；需要换镜像再 L2；索引问题在 L1 让知识链路
> 处于 off 之后再处理 L3。**不要**为了"回滚干净"先删卷或回滚迁移。
> **与生产清单的对应**：清单 R1（关知识）/ R2（关 Agent）都属于本文 L1 开关层；
> 清单 R3 对应 L2 镜像层；清单 R4 对应 L3 索引层。

## 1. 先取证（1 分钟，不改变任何状态）

```sh
cd /opt/lemo
date -Is
docker compose ps
docker compose images
docker inspect -f '{{.Name}} image={{.Image}} restarts={{.RestartCount}} oom={{.State.OOMKilled}}' $(docker compose ps -q)
# 关键开关的“容器内实际值”，不要只看 .env 文本
docker compose exec -T web printenv LEMO_AGENT_ENABLED LEMO_KNOWLEDGE_ENABLED LEMO_KNOWLEDGE_MODE LEMO_KNOWLEDGE_GRAY_PERCENT
docker compose exec -T web printenv LEMO_AI_FALLBACK_MODEL
# 最近一次发版前的镜像 ID（发版步骤里应已记录；没有就现场记）
docker image inspect -f '{{.Id}} {{.Created}}' lemo-web:latest
```

记录到值班记录：时间、当前镜像 ID、`LEMO_AGENT_ENABLED`、`LEMO_KNOWLEDGE_MODE`、
`LEMO_KNOWLEDGE_GRAY_PERCENT`、`LEMO_AI_FALLBACK_MODEL`（必须为空或已授权模型）。

## 2. L1 开关层（目标 ≤ 2 分钟）

### 2.1 关小乐（最常用）

```sh
cd /opt/lemo
# 用 nano 原地改，避免 CRLF 与 echo >> 追加（LESSONS §五.11/12）
nano .env      # LEMO_AGENT_ENABLED=false
docker compose up -d --no-build web
```

验证（三条都要过）：

```sh
docker compose exec -T web printenv LEMO_AGENT_ENABLED          # 期望 false
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://<你的域名>/api/agent/chat \
  -H 'Content-Type: application/json' -d '{"message":"rollback probe","requestId":"rollbackcheck01"}'
# 期望 503（路由在鉴权之前就按总开关拒绝）；再登录浏览器确认桌宠/工具箱仍可用
```

### 2.2 关知识注入（Agent 可保留）

```sh
cd /opt/lemo
nano .env      # LEMO_KNOWLEDGE_MODE=off（保守时同时 LEMO_KNOWLEDGE_ENABLED=false）
docker compose up -d --no-build web
```

验证：

```sh
docker compose exec -T web printenv LEMO_KNOWLEDGE_MODE          # 期望 off
# 若开了诊断端点（LEMO_AGENT_DIAGNOSTICS=1）：
curl -s -H "X-Lemo-Internal-Key: $LEMO_INTERNAL_SECRET" https://<你的域名>/api/agent/diagnostics \
  | jq '{mode:.knowledge.mode, enabled:.knowledge.enabled, gray:.knowledge.gray, index:.index}'
# 期望 mode=off、enabled=false；浏览器里回答不再出现 [S1] 引用与来源卡片
```

> L1 只重建 `web`，不动 `pocketbase` / `knowledge`；不要 `down` 全套。
> 如果改的是 `pocketbase` 容器 env，才需要 `docker compose up -d --no-build pocketbase`。

## 3. L2 镜像层（目标 ≤ 5 分钟）

### 3.1 发版前必须留下一个可回退 tag（发版清单步骤，非回滚时做）

```sh
cd /opt/lemo
TS=$(date +%Y%m%d%H%M)
docker tag lemo-web:latest lemo-web:prev-$TS
docker image inspect -f 'prev={{.Id}}' lemo-web:prev-$TS
```

> compose 的 web 服务没有写死 `image:`，镜像名由工程目录决定（服务器 `/opt/lemo` → `lemo-web`）。
> 若 `docker compose images` 显示的名字不是 `lemo-web`，以它为准替换下文所有 `lemo-web`。

### 3.2 回滚

```sh
cd /opt/lemo
docker tag lemo-web:prev-<发版前记录的时间戳> lemo-web:latest
docker compose up -d --no-build --force-recreate web
```

验证（三条都要过）：

```sh
# ① 容器实际运行的镜像 == 目标 tag 的镜像（不是“latest 字样”）
cid=$(docker compose ps -q web)
run_id=$(docker inspect -f '{{.Image}}' "$cid")
tag_id=$(docker image inspect -f '{{.Id}}' lemo-web:latest)
test "$run_id" = "$tag_id" && echo IMAGE_OK || echo IMAGE_MISMATCH

# ② 后端与首页
curl -fsS https://<你的域名>/api/health
curl -fsS -o /dev/null -w '%{http_code}\n' https://<你的域名>/

# ③ 浏览器外部验收：首页、帖子详情、搜索、登录各一次
```

> 若事故来自 PocketBase 迁移/钩子而不是 web，按同一思路回退 **PB 镜像 tag**：
> 先确认最近备份 < 24h，再 `docker tag` 回退 + `docker compose up -d --no-build --force-recreate pocketbase`。
> **禁止**在没有备份确认时手写 down 迁移或删 `pb_data` 卷（`docker compose down -v` 永不使用）。

## 4. L3 索引层（目标 ≤ 3 分钟，通常在 L1 之后）

> 仅当 `COMPOSE_PROFILES` 含 `knowledge`（或 `docker compose ps` 里确实有 knowledge 容器）时执行；
> 未启用知识服务时本层不适用，保持 `LEMO_KNOWLEDGE_MODE=off` 即可。下文 `jq` 仅用于展示，
> 服务器没装就用 Python/`grep` 取同样的字段。

知识服务的索引在 `knowledge_data` 卷（`/data/knowledge.db`）。回滚索引 = 恢复上一版卷快照，
并把 web 的预期版本改回旧值；**不是**重新跑 embedding。

### 4.1 先确认当前/目标版本

```sh
cd /opt/lemo
docker compose exec -T web printenv LEMO_KNOWLEDGE_EXPECT_INDEX_VERSION
docker compose exec -T knowledge \
  python -c "import json,urllib.request;print(json.load(urllib.request.urlopen('http://127.0.0.1:8091/healthz')))" \
  | jq '{status,mode,index_version,retrieval_config_sha256,retrieval_config_version}'
```

失败/版本不符时的第一动作仍是 L1：`LEMO_KNOWLEDGE_MODE=off`（引用链路立即停用，聊天不受影响）。

### 4.2 恢复上一版索引

```sh
cd /opt/lemo
# 前提：发版前已把 knowledge_data 打成快照（例如 /opt/lemo/backups/knowledge_data-<ts>.tgz）
docker compose stop knowledge
docker run --rm \
  -v lemo_knowledge_data:/data \
  -v /opt/lemo/backups:/backup:ro \
  alpine sh -c 'rm -rf /data/* && tar xzf /backup/knowledge_data-<ts>.tgz -C /data'
docker compose up -d --no-build knowledge
```

同时把 web 的预期值改回与快照一致的版本（`nano .env`）：

```env
LEMO_KNOWLEDGE_EXPECT_INDEX_VERSION=<快照对应的旧 index_version>
LEMO_KNOWLEDGE_EXPECT_CONFIG_SHA256=<快照对应的旧 config sha256>
```

```sh
docker compose up -d --no-build web
```

验证：

```sh
docker compose exec -T knowledge \
  python -c "import json,urllib.request;d=json.load(urllib.request.urlopen('http://127.0.0.1:8091/healthz'));print(d.get('status'),d.get('index_version'))"
# 期望 status=ok 且 index_version == .env 里的预期值
curl -s -H "X-Lemo-Internal-Key: $LEMO_INTERNAL_SECRET" https://<你的域名>/api/agent/diagnostics \
  | jq '{indexVersion:.index.indexVersion, configSha256:.index.retrievalConfigSha256, mode:.knowledge.mode}'
```

**没有可用卷快照时**：保持知识链路 off，按 P1-B 的固定 commit 重建索引（不是 10 分钟动作，
需要升级到事故负责人决策）；不要用"旧索引 + 新预期值"硬顶，健康核验会失败并降级。

## 5. 总体验证与恢复条件

| # | 验证 | 通过标准 |
| --- | --- | --- |
| 1 | `docker compose ps` | web/pocketbase 均 Up，`RestartCount` 不增长 |
| 2 | `curl /api/health` | 200 |
| 3 | 首页 + 登录 + 帖子详情 | 200，无白屏/未水合 |
| 4 | 小乐 | 关闭时 503；恢复时流式回答正常 |
| 5 | 知识 | off 时无 `[S1]`/来源卡片；恢复时引用正常 |
| 6 | 镜像 | 容器运行镜像 ID == 目标 tag 镜像 ID |
| 7 | 索引 | `/healthz` 的 `index_version` == 预期值 |

全部通过后，把本次回滚写进事故记录：触发信号、执行层级、实际耗时、根因、后续修复 PR。

## 6. 明确禁止

- `docker compose down -v`（删 `pb_data` / `knowledge_data` 卷）；
- 未确认备份 < 24h 时回滚数据库迁移；
- 回滚时顺手把 `LEMO_AI_FALLBACK_MODEL` 填回默认模型（未授权回落 = 新的合规事故）；
- 在 `next dev` 占着 `.next` 时跑 `npm run build`（LESSONS §1.1）；
- 通过 `echo >> .env` 追加（CRLF/重复键，LESSONS §五.11/12）。

## 7. 10 分钟目标拆解

| 阶段 | 目标 |
| --- | --- |
| 取证 + 决策 | 1 min |
| L1 改 env + 重建 web + 三条验证 | 2 min |
| L2 retag + 强制重建 + 镜像一致性验证 | 5 min（含外部 curl） |
| L3 停 knowledge + 恢复卷 + 重建 + 健康核验 | 3 min |
| 缓冲 | 余量不足时**只做 L1**，先保证用户可聊天、无错误引用 |

## 8. 演练记录

> **2026-12-15 本机演练（L1 开关层）**。环境：Windows + Docker Desktop（Docker 29.2.1），
> RC HEAD `5b4c3f3`，web 用本工作树 Dockerfile 构建的 `lemo-web:p4-evidence`（345MB），
> 数据面接隔离 PB（`%TEMP%\lemo-p4-evidence`，非生产）。
> **未连接生产、未 push、未部署**；L2（镜像回退）与 L3（数据/索引回滚）**未演练**——需要生产环境。

### 8.1 演练方法

L1 的「生效」用两条独立证据链判定，不靠人眼：

1. **行为**：`POST /api/agent/chat` 的实际状态码与响应体（关小乐 → 503）；
2. **服务端自述**：`GET /api/agent/diagnostics` 的 `agent.enabled` / `knowledge.mode`（要求 `LEMO_AGENT_DIAGNOSTICS=1` + 内部凭证头）。

每次演练都**重建容器**（等价于 runbook 的「改 env + 重建 web」），耗时按
**`docker run` 发出 → 首次验证通过**计。

```sh
# 变更（本机等价形态；生产是 nano .env + docker compose up -d --no-build web）
docker rm -f lemo-web-p4
docker run -d --name lemo-web-p4 ... -e LEMO_AGENT_ENABLED=false ...   # 或 LEMO_KNOWLEDGE_MODE=off

# 验证 ①：关小乐
curl -s -o - -w '\n%{http_code}\n' -X POST http://127.0.0.1:3311/api/agent/chat \
  -H 'Content-Type: application/json' \
  --data-binary @%TEMP%\lemo-p4-chat-body.json      # 期望 503

# 验证 ②：服务端自述
curl -s http://127.0.0.1:3311/api/agent/diagnostics \
  -H "X-Lemo-Internal-Key: $LEMO_INTERNAL_SECRET" | jq '{agent:.agent.enabled,k:.knowledge.mode,ke:.knowledge.enabled}'
```

### 8.2 演练结果

| 序 | 动作 | 验证内容 | 期望 | 实测 | 耗时 |
| --- | --- | --- | --- | --- | --- |
| D1 | `LEMO_AGENT_ENABLED=false`（知识仍 `answer`） | chat 状态码 + 自述 | 503 | **503**，响应体 `{"ok":false,"error":"小乐对话尚未开放，先去工具箱玩玩"}` | **2,175 ms** |
| D1 | 同上 | 开关独立性 | agent 关、knowledge 开 | `agent.enabled=false`、`knowledge.mode=answer`、`knowledge.enabled=true` | 同批 |
| D2 | `LEMO_KNOWLEDGE_MODE=off`（Agent 保持 `true`） | 自述 | mode=off、enabled=false | **`knowledge.mode=off`、`enabled=false`、`agent.enabled=true`** | **1,396 ms** |
| D2 | 同上 | chat 路由仍存活 | 不是 503 | **401 `{"ok":false,"error":"请先登录"}`**（已越过总开关，进入鉴权） | 同批 |
| D2b | 同上 | 页面不受影响 | 首页 200 | **200**（首次 200 用时 **2,681 ms**） | 2,681 ms |
| D3 | 恢复 `LEMO_KNOWLEDGE_MODE=answer` | 自述 | mode=answer | **`mode=answer`、`enabled=true`** | **2,781 ms** |

补充基线（同一镜像、同一机器，见 [资源水位](2026-12-15-resource-watermark.md)）：
容器冷启动到首页首次 200 = 22.4s（镜像首次运行）/ 2.3–2.7s（后续启动），热请求 50ms。

### 8.3 「回答无引用」这一条怎么算验证过

关掉知识后，**回答里不该出现 `[S1]` 与来源卡片**。本次零费用约束下不调用生成模型，
因此这一条用两层证据：

1. **运行时**：`diagnostics` 自述 `knowledge.mode=off`、`enabled=false`；
   `src/lib/knowledge/config.ts` 在 `enabled=false` 时把 `baseUrl` 归零、`shouldRetrieve()` 直接 false，
   chat 路由不会进入检索分支（`knowledgeConfig.enabled` 判定）。
2. **测试**：`tests/lib/knowledge-route-integration.test.ts` 的
   「off：完全不触发知识回合，上下文不带证据」断言 `runKnowledgeTurn` **未被调用**、注入证据为空；
   「LEMO_AGENT_ENABLED=false：chat 直接 503，不扣额度、不调模型」断言总开关在鉴权之前生效。

即：**「关掉后不会再有引用」由「不检索 + 不注入」保证，而不是靠肉眼看看回答**。

### 8.4 本次未演练（诚实记录）

| 未演练项 | 原因 | 何时补 |
| --- | --- | --- |
| L2 镜像回退（retag + `--force-recreate`） | 需要至少两个已验证 tag 与生产 compose 工程 | 发版前在目标机留 `lemo-web:prev-<ts>` 并演练一次 |
| L3 索引回滚（`knowledge_data` 卷快照） | 需要生产卷与备份；本机 knowledge 无权重 | 目标机首次发版后 24h 内 |
| 生产形态 `docker compose up -d --no-build web` 的耗时 | 本机用 `docker run` 等价替代，未含 compose 依赖编排与 healthcheck 等待 | 目标机按 §2 实测并记录 |
| PB 侧开关（`LEMO_AI_*` 额度）回滚 | 属配置回退，不改变行为代码 | 随 L1 一并演练 |

### 8.5 演练结论

- **L1 有效且秒级**：两个开关单独生效、互不影响（关小乐不影响知识自述，关知识不影响 chat 路由存活），
  单次重建到验证通过 1.4–2.8 秒；10 分钟目标里 L1 的两分钟预算在目标机上仍然充裕。
- **注意口径**：本机 `docker run` 重建 ≠ 生产 `docker compose up -d --no-build web`，
  后者的耗时必须在目标机复测；本机数字只能证明「改 env 重建后开关确实生效」。
- **回滚顺序仍然成立**：先 L1 止血 → 用户侧不再恶化 → 再考虑 L2/L3。本次没有出现需要 L2 的信号。

### 8.6 2026-12-15 新增：关闭 secondary（双知识库 → 单库 help）

> **执行状态：本工作树未执行，待目标机演练。** 本节是「双知识库检索路由」上线后的**新增回滚预案**：
> 第二知识库（models）出问题时，只关第二库、保留单库 help，**不需要回滚代码、不需要动索引卷**。
> 依据：[双知识库检索路由](2026-12-15-dual-kb-routing.md) §9（回滚 = 关闭第二库恢复单库）。
> 未执行原因：本工作树没有生产 compose 工程，也没有目标机上已挂载正式权重 + `knowledge_models_data` 卷
> 的 knowledge 实例；本机 knowledge 镜像缺权重会 fail-closed，无法复现“双库 → 单库”形态。
> **下面的耗时/观测一律是“预期”，不是实测；执行后填 §8.6.6 才可写“已演练”。**

#### 8.6.1 何时用这一条

| 信号 | 用哪条 |
| --- | --- |
| 模型/教程类回答引用错乱、models 索引版本不符、models 检索 5xx/超时，但 help 正常 | **本节（只关 secondary）** |
| 知识链路整体不可用或错误面扩大到站内帮助问题 | 先走 §2.2 的 L1（`LEMO_KNOWLEDGE_MODE=off`）止血，再决定是否回来只关第二库 |
| 页面/聊天本身异常（非知识） | 走 §2.1 关小乐或 §3 L2 镜像回退 |

> 只关第二库不会删除 `knowledge_models_data` 卷；问题修复后按 §8.6.5 重新启用即可。

#### 8.6.2 先取证（不改变任何状态）

```sh
cd /opt/lemo
# ① web 侧：第二库地址与预期版本（非空才说明当前启用了 models）
docker compose exec -T web printenv \
  LEMO_KNOWLEDGE_ENABLED LEMO_KNOWLEDGE_MODE \
  LEMO_KNOWLEDGE_MODELS_URL LEMO_KNOWLEDGE_MODELS_EXPECT_INDEX_VERSION

# ② knowledge 侧：第二库 DB 与 namespace
docker compose exec -T knowledge printenv KNOWLEDGE_SECONDARY_DB KNOWLEDGE_SECONDARY_NAMESPACE

# ③ 服务端自述：/healthz 顶层（help）+ secondary（models）
docker compose exec -T knowledge \
  python -c "import json,urllib.request;d=json.load(urllib.request.urlopen('http://127.0.0.1:8091/healthz'));print(json.dumps({'status':d.get('status'),'index_version':d.get('index_version'),'docs':d.get('docs'),'chunks':d.get('chunks'),'secondary':d.get('secondary')},ensure_ascii=False,indent=2))" \
  | tee /tmp/lemo-rollback-secondary-before.json

# ④ web 侧诊断（需 LEMO_AGENT_DIAGNOSTICS=1 + 内部凭证头）
curl -s -H "X-Lemo-Internal-Key: $LEMO_INTERNAL_SECRET" https://<你的域名>/api/agent/diagnostics \
  | jq '{mode:.knowledge.mode,enabled:.knowledge.enabled,indexVersion:.index.indexVersion,secondary:.index.secondary}'
# 注意：diagnostics 当前只探主库、没有 secondary 字段；第二库状态以 ③ 的 /healthz.secondary 为准，不要伪造字段。
```

记录到值班记录：`LEMO_KNOWLEDGE_MODELS_URL`、`KNOWLEDGE_SECONDARY_DB/NAMESPACE`、`/healthz.secondary`
的 `namespace/index_version/docs/chunks/status`、web 的 `knowledge.mode`、help 的 `index_version`。

#### 8.6.3 变更（只重建 web 与 knowledge，`--no-build`）

```sh
cd /opt/lemo
nano .env      # 以下三项都改成“值为空”，不是注释掉即可（两种写法最终都等于空，但显式空更好核对）
# LEMO_KNOWLEDGE_MODELS_URL=
# KNOWLEDGE_SECONDARY_DB=
# KNOWLEDGE_SECONDARY_NAMESPACE=

# 只重建这两个容器；不动 pocketbase，不 down 全套
docker compose up -d --no-build web knowledge
docker compose config | grep -E 'LEMO_KNOWLEDGE_MODELS_URL|KNOWLEDGE_SECONDARY_DB|KNOWLEDGE_SECONDARY_NAMESPACE'
# 期望渲染结果为空值（不是默认地址）
```

> 禁止：`docker compose down -v`、删 `knowledge_models_data` 卷、`--build`、改 help 的
> `KNOWLEDGE_DB/NAMESPACE` 或 `LEMO_KNOWLEDGE_URL`（单库路径必须保持原值）。

#### 8.6.4 预期观测（三条独立证据链，全部通过才算回滚生效）

| # | 观测 | 期望 | 证据 |
| --- | --- | --- | --- |
| 1 | `docker compose exec -T web printenv LEMO_KNOWLEDGE_MODELS_URL` | 空 | 终端输出（不含其它密钥） |
| 2 | `docker compose exec -T knowledge printenv KNOWLEDGE_SECONDARY_DB KNOWLEDGE_SECONDARY_NAMESPACE` | 均为空 | 同上 |
| 3 | knowledge `/healthz` | `secondary` 为 `null`；顶层 `status=ok`、`index_version` 与关闭前 help 值一致（帮助库 20 docs / 59 chunks 的冻结身份，以 8.6.2 取证为准） | `/tmp/lemo-rollback-secondary-after.json` |
| 4 | `POST /v1/retrieve` 带 `domain:"models"` | **400**，detail 含「domain=models 的知识库未配置（跨库请求被拒绝）」；不得 200、不得静默回落 help | 请求/响应原文 |
| 5 | `POST /v1/retrieve`（原 help 请求体，不带 domain 或 `domain:"help"`） | **200**，命中/`index_version` 与关闭前一致 | 请求/响应原文 |
| 6 | web `/api/agent/diagnostics` | `knowledge.mode`/`enabled` 与关闭前一致；`index.indexVersion` 仍为 help 冻结值；出现 `index.reachable=false` 才说明主库出问题 | diagnostics JSON |
| 7 | 用户侧 | 首页 200；聊天照常（不因关第二库 503）；站内帮助类回答引用正常；模型/教程类问题降级为“无 models 证据”，**不得报错或伪造引用** | 浏览器外部验收记录 |
| 8 | 单库路由语义 | `LEMO_KNOWLEDGE_MODELS_URL` 为空 → `resolveKnowledgeConfig()` 的 `secondary=null` → `resolveKnowledgeRoute()` 恒返回 `help`，不跨库重试 | `tests/lib/knowledge-intent.test.ts`「secondary=null 永远 help」、`tests/lib/knowledge-dual-route.test.ts` 相关用例（离线证据，非运行时） |

> 第 4 条是关键：它直接证明“第二库真的关了”，比看 `.env` 文本强；第 8 条只是离线行为保证，
> 不能替代运行时观测。**没有真实聊天调用就写“运行时未验证路由（零费用约束）”，不要编造指标。**

#### 8.6.5 恢复 secondary（问题修复后）

```sh
cd /opt/lemo
nano .env
# LEMO_KNOWLEDGE_MODELS_URL=http://knowledge:8091   （单进程双库时与主库地址同值）
# KNOWLEDGE_SECONDARY_DB=/data-models/knowledge-models.db
# KNOWLEDGE_SECONDARY_NAMESPACE=docs/models
docker compose up -d --no-build web knowledge

docker compose exec -T knowledge \
  python -c "import json,urllib.request;d=json.load(urllib.request.urlopen('http://127.0.0.1:8091/healthz'));print(json.dumps(d.get('secondary'),ensure_ascii=False))"
# 期望 secondary 对象回来，且 index_version == LEMO_KNOWLEDGE_MODELS_EXPECT_INDEX_VERSION
```

恢复后按 §5 的总体验证表再走一遍；确认 models 引用/版本正确后才算恢复完成。

#### 8.6.6 演练记录（待填；未执行前不得写“已演练”）

| 字段 | 待填 |
| --- | --- |
| 演练日期（ISO 8601 带时区） | |
| 执行人 / 复核人 | |
| 环境（目标机 / 隔离机；compose 工程） | |
| 关闭前 secondary 的 `index_version` / `docs` / `chunks` | |
| 变更命令与开始时间 | |
| `up -d --no-build web knowledge` → 第 4 条 400 通过的总耗时 | |
| 观测 1–8 逐条结果（通过/不通过 + 证据文件路径） | |
| 用户侧验收（首页/聊天/help 引用/模型类降级） | |
| 恢复 secondary 是否成功、耗时 | |
| 结论 | |

### 8.7 L2 镜像回退 / L3 索引回滚：仍待生产演练（不写未做结果）

| 层级 | 现有文档位置 | 状态 | 演练时必须留的证据 |
| --- | --- | --- | --- |
| L2 镜像回退 | §3.1–§3.2（发版前 `lemo-web:prev-<ts>`；回滚 `docker tag` + `up -d --no-build --force-recreate web`） | **未演练**（本机没有两个已验证 tag 与生产 compose 工程） | 容器 `.Image` == 目标 tag `.Id`；`/api/health` 200；首页 200；从决定回滚到三条验证通过的总耗时；外部浏览器验收 |
| L3 索引回滚 | §4（`knowledge_data` 卷快照恢复 + `LEMO_KNOWLEDGE_EXPECT_INDEX_VERSION` 回退） | **未演练**（需要生产卷与备份；本机 knowledge 无权重） | `/healthz.index_version` == 预期旧值；`retrieval_config_sha256` 匹配；引用/检索恢复；耗时；快照文件名与校验和 |
| PB 镜像回退 | §3.2 末段（先确认备份 < 24h 再 retag PB） | **未演练** | PB 容器镜像 ID、备份时间、`/api/health`、登录/列表抽验 |

> **口径纪律**：本节列出的都是“待演练”，事故记录/周报里只能写“未演练（计划在 … 窗口补）”。
> 任何耗时、成功率、观测结果**必须来自目标机实操**；本机 `docker run` 的 L1 数字不能套用到 L2/L3。
> 演练完成后：把实测填进上面表格、更新 §8.5 结论、在事故记录附证据路径。
