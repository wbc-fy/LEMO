# LEMO V1.0 生产部署清单（2C2G 实际资源验收 · 2026-12-14）

> **适用范围**：小乐 V1.0 集成候选版本（P2 单轮验收 + P3 知识库 + P4 改件适配）的**生产部署前检查**。
> **不自动部署**：本清单只定义验收项、阈值、取证命令与回滚步骤；任何上线动作须所有者当轮明示。
> **不新增机型**：优先使用现有 2 核 2GB 服务器；不把 4C4G 作为硬前置，改为本清单的实际资源验收。
> 基线证据：PR #138 的 2C2G/4C4G 联合测试（`docs/audit/experiments/p2f-joint-2c2g-20261209193035.json`），
> 以及 [P2-F 最终验收](2026-12-10-knowledge-p2f-final-acceptance.md)。该证据来自开发机 Docker Desktop，
> **不等于生产整机验收**；本次必须在目标机重测水位并留证。

## 1. 部署拓扑与开关

| 组件 | 形态 | 默认 |
| --- | --- | --- |
| `web` | Next.js standalone（Docker） | 常开 |
| `pocketbase` | PB 0.4x + `pb_migrations` + `pb_hooks` | 常开 |
| `knowledge` | FastAPI + SQLite + BGE-small-zh-v1.5（轻量） | `LEMO_KNOWLEDGE_ENABLED=false` |
| `worker` | 单 Worker、有限队列（媒体加工） | 按需 |
| `caddy` | 反代 + HTTPS（profile `proxy`） | 按需 |

保留：单 Worker、SQLite、有限队列、BGE-small-zh-v1.5；**不新增**独立知识引擎、不新增 GPU/Redis/reranker。

## 2. 2C2G 实际资源验收（必须留证）

### 2.1 采集方法

```sh
# 主机水位（连续 30 分钟，每分钟一次）
for i in $(seq 1 30); do date -Is; free -m; vmstat 1 2 | tail -1; sleep 60; done | tee /tmp/lemo-resource.log

# 容器水位与限额
docker stats --no-stream --format '{{.Name}} {{.CPUPerc}} {{.MemUsage}} {{.MemPerc}}'
docker inspect -f '{{.Name}} oom={{.State.OOMKilled}} restarts={{.RestartCount}} status={{.State.Status}}' $(docker compose ps -q)

# cgroup 峰值与节流
for c in $(docker compose ps -q); do
  echo "== $c"; cat /sys/fs/cgroup/system.slice/docker-$(docker inspect -f '{{.Id}}' $c).scope/memory.peak 2>/dev/null || true
done
```

### 2.2 阈值（达到才允许进入灰度）

| 指标 | 阈值 | 说明 |
| --- | --- | --- |
| 主机可用内存（全栈常驻后） | ≥ 250 MiB | `MemAvailable`；低于则不得开答案模式 |
| 全栈容器配额之和 | ≤ 1.6 GiB | 参考 P2-F：web 768 / PB 384 / knowledge 512 / worker 128 MiB |
| knowledge RSS 峰值 | ≤ 512 MiB（其配额） | 超限先降并发，不靠扩容掩盖 |
| OOM / 非预期重启 | 30 分钟 soak 内 **0** | `OOMKilled=false`、`RestartCount=0` |
| 冷启动到 `/healthz` 200 | ≤ 60s | 2C2G 上 ONNX 模型加载显著变慢（历史 34.7s） |
| 知识回合 p95 | ≤ 1500ms（硬门槛） | 目标 ≤ 500ms；冷/热分列 |
| 检索 p95 | ≤ 500ms（目标） | 硬门槛看端到端知识回合 |
| 主机 CPU 5 分钟均值 | ≤ 70% | 持续 > 90% 超 60s 视为不合格 |
| 磁盘剩余 | ≥ 2 GiB | 含索引、备份、日志轮转 |
| 交换抖动 | `si/so` 接近 0 | 持续换页视为内存不足 |

> 2C2G 的结论只能是"**本清单负载下通过**"，不得写成"容量充足"；扩容前不得提高并发或开启更大模型。

## 3. 商业使用许可

| # | 检查 | 通过标准 |
| --- | --- | --- |
| 3.1 | 主模型 `glm-4.7-flashx`（或实际生产模型） | 付费档/书面授权的商用范围凭证，覆盖生产用途 |
| 3.2 | 回落模型 `LEMO_AI_FALLBACK_MODEL` | 逐一路径覆盖；**无法覆盖则必须置空并验证不回落** |
| 3.3 | 条款版本 | 记录协议版本与核对日期，条款更新需复核 |
| 3.4 | 语料与档案 | P3 档案/文档的来源、许可、日期齐全；未授权素材不进索引 |

> 已知风险（原始记录，保留）：`docker-compose.yml` 用 `:-` 给回落变量兜底，**置空仍会恢复默认值**。上线前必须验证
> "空回落"在容器内确实为空（读服务端自述，不信 compose 文本），否则等于用了未授权回落模型。
>
> **2026-12-14 整改**：compose 已改为 `${LEMO_AI_FALLBACK_MODEL-}`（`-` 语义：置空保持空），
> `zhipu.ts` 与 diagnostics 已去掉代码内默认回落模型（未设置/置空都等于禁止回落），
> 并新增 `tests/lib/agent-fallback-empty.test.ts` 证明 429/5xx 时不会调用回落。
> 仍需在目标机人工执行本节 §9 的空回落验证并把输出留证。

## 4. 生产密钥隔离

| # | 检查 | 通过标准 |
| --- | --- | --- |
| 4.1 | 测试/生产凭据分离 | 不同项目/不同 Key；评测 Key 不进生产 |
| 4.2 | 注入方式 | 仅运行时环境变量或 secret 文件；不入库、不入镜像、不进前端 bundle |
| 4.3 | 镜像与前端扫描 | `docker history --no-trunc`、`git grep`、构建产物 grep 均无 Key 明文 |
| 4.4 | 权限最小化 | 模型 Key 仅对话所需；PB 超管仅运维持有；`LEMO_INTERNAL_SECRET` ≥ 24 且两侧一致 |
| 4.5 | 轮换 | 记录轮换流程与演练日期；泄露时可 15 分钟内换 Key 并重启 |
| 4.6 | 日志 | 不记录 Key、完整问题、私有内容；引用只记 ID |

> **2026-12-14 代码/配置层自查（不读真实密钥）**：新增
> `tests/scripts/production-key-isolation.test.ts`，把四条钉死——
> ① 服务端密钥不得进入 compose `build.args`/Dockerfile 镜像层；
> ② `NEXT_PUBLIC_*` 不得承载 Key/Secret/Password（demo 口令例外且生产必须为空）；
> ③ `.env.production.example` 的密钥项只能是空值或 `<…>` 占位；
> ④ 引用 `LEMO_AI_API_KEY` 的源码必须在 server-only / 服务端路由 / 服务端组件边界内。
> 真机 `docker history --no-trunc`、构建产物 grep、轮换演练仍必须在目标机执行并留证（§4.3/§4.5）。

## 5. 费用控制

| # | 控制 | 落地 |
| --- | --- | --- |
| 5.1 | 个人日额度 | `LEMO_AI_DAILY_LIMIT`（生产默认 20，Next 与 PB 必须一致） |
| 5.2 | 全站日额度 | `LEMO_AI_GLOBAL_DAILY_LIMIT`（默认 100） |
| 5.3 | 并发 | `LEMO_AI_MAX_CONCURRENT=2`；工具轮上限 3 |
| 5.4 | 未知用量 | 预留不释放；`agent_usage_requests` 三态对账 |
| 5.5 | 金额熔断 | 以供应商账单/余额告警为外部熔断（**人工/外部机制，不是代码硬限**）；超限立即 `LEMO_AGENT_ENABLED=false` |
| 5.6 | 对账 | `npm run ops:ai-reconcile`（支持 `--alert-cmd`），每日核对 settled/reserved |
| 5.7 | 评测与生产分账 | 评测账本 `p2g-formal-*` 与生产额度分开，不混用 |
| 5.8 | 人民币日上限（可选，2026-12-14） | `LEMO_AI_SPEND_CAP_CNY` + 两个单价；调用前按 `agent_usage_requests` 当日估算，超限 429、无法确认 503；不接外部账单、不写账本 |

> 当前代码**没有**接入供应商账单级熔断；5.5 仍必须靠账单告警 + 人工/脚本停机，
> 不能把 5.8 的本地估算当成账单。
>
> **2026-12-14 已补可选实现**：`LEMO_AI_SPEND_CAP_CNY`（空=关闭，0=一律拦截）+
> `LEMO_AI_INPUT_PRICE_CNY_PER_1K` / `LEMO_AI_OUTPUT_PRICE_CNY_PER_1K`。
> 设置上限但未配单价、PB 汇总查询失败、响应结构不合法 → **fail-closed 503**（宁可停聊不瞎烧）；
> 单元测试 `tests/lib/agent-spend-cap.test.ts` 用注入 fake 查询覆盖超限/失败/结构不合法。
> 依赖 PB 的 `action:"summary"`：**先发 PB、再开上限**，否则旧 PB 会让 chat 全部 503。

### 5.9 口径澄清：**金额是估算控制，调用次数才是硬限**（2026-12-15）

上线评审时最容易说错的一句话是「我们用金额上限兜住了费用」。按 `src/lib/agent/spend-cap.ts`
的实际实现，人民币上限**只能**算估算控制，原因逐条可查：

| 事实 | 代码依据（`src/lib/agent/spend-cap.ts`） |
| --- | --- |
| 金额 = 当日已结算 token × **运维手填单价**，不接供应商账单 | `estimateSpendCny()`；`queryDailyUsage()` 只读 `agent_usage_requests` 汇总 |
| 单价填错就估错；设了上限但没填单价 → **fail-closed 503** | `resolveSpendCapConfig()` 的 `price_not_configured` |
| 汇总查询失败 / 响应结构不认识 → **fail-closed 503**，绝不按 0 计 | `checkSpendCap()` 的 `spend_unconfirmed` + `queryDailyUsage()` 的 `summary_body_invalid` |
| 未设置 `LEMO_AI_SPEND_CAP_CNY` = 关闭，零网络、零行为变化 | `enabled: false` 直接放行 |
| 估算只用于**调用前拦截**，不写账本、不结算、不回写任何额度 | 文件头「铁律」+ 代码无写路径 |

**所以：能硬性阻止请求的是「次数」类闸门；金额上限只是单价正确、PB 汇总可用时的第二道兜底。**
写运营周报/事故复盘时不要把它说成「金额硬限」，也不要因为设了上限就放松次数额度。

硬限来源（全部是调用次数或并发，超限即拒，不依赖单价）：

| # | 硬限 | 变量与默认 | 落地点 / 拒绝方式 | 自动化证据 |
| --- | --- | --- | --- | --- |
| 5.9.1 | 个人日额度 | `LEMO_AI_DAILY_LIMIT=20`（**Next 与 PB 必须一致**） | PB `backend/pb_hooks/agent.pb.js` 原子自增后回读，超限 `throw` 回滚，不消耗额度 | `tests/hooks/agent-usage.test.ts` |
| 5.9.2 | 全站日额度 | `LEMO_AI_GLOBAL_DAILY_LIMIT=100` | 同一张表 `ownerId="_global"` 行，同上判定 | 同上 |
| 5.9.3 | 并发 | `LEMO_AI_MAX_CONCURRENT=2`；同一用户单飞 1 路；工具轮 `LEMO_AI_MAX_TOOL_CALLS=3` | `src/app/api/agent/chat/route.ts` 的 `active`/`perUser`/`inflight` → 429 / 409 | 路由用例（并发与 requestId 去重） |
| 5.9.4 | 请求频率 | 12 次 / 60s / uid | `rateLimitResponse(req,"agent-chat",12,60000,uid)` → 429 | `tests/lib/rate-limit*` |
| 5.9.5 | 评测预算 | `LEMO_AI_EVAL_CALL_BUDGET`（默认 0 = 关闭） | `src/lib/agent/eval-budget.ts`，评测账本 `p2g-formal-*` 与生产额度**分账** | `tests/lib/p2g-eval-budget.test.ts` |
| 5.9.6 | **金额估算（不是硬限）** | `LEMO_AI_SPEND_CAP_CNY` + 两个单价（空 = 关闭） | 调用前拦截 → 超限 429 / 无法确认 503 | `tests/lib/agent-spend-cap.test.ts` |

> 一句话版：**次数硬限挡量，金额估算挡价；价算不准时金额闸门选择 fail-closed（503），而不是放行。**

## 6. 灰度机制

| 档位 | 范围 | 观察 | 进入条件 |
| --- | --- | --- | --- |
| G0 | 内部账号 + `shadow` | ≥ 24h | 资源验收通过、安全批 23/23 |
| G1 | 内部账号 + `answer` | ≥ 24h | 引用语义 ≥95%、拒答 ≥90% |
| G2 | 10% 用户 | ≥ 24h | G1 无 P0/P1 事故 |
| G3 | 50% 用户 | ≥ 24h | G2 指标达标 |
| G4 | 100% | 持续观察 | G3 指标达标 + 所有者批准 |

**现状差距（原始记录，保留）**：代码只有全局 `LEMO_KNOWLEDGE_MODE=off|shadow|answer` 与 Agent 总开关，
**没有按账号百分比/白名单的稳定分流**。G2–G4 若要按用户放量，需要补一个最小分流实现（稳定哈希 + 白名单）
并单独评审；在补齐前，只能做"全局档位"灰度，不得声称已按 10%/50% 分流。

> **2026-12-14 已补最小实现**：`LEMO_KNOWLEDGE_GRAY_PERCENT`（0–100）、
> `LEMO_KNOWLEDGE_GRAY_ALLOWLIST`（uid 列表，allowlist 优先）、`LEMO_KNOWLEDGE_GRAY_SALT`
> （稳定哈希 `sha256(salt:uid)%100`）。只影响 `answer`：未命中本轮降级为 off（不检索、不注入），
> 聊天照常；`shadow`/`off` 完全不变；metrics 记录 `grayCohort`/`grayDenied`。
> 单测覆盖 0%/100%/50% 稳定性、allowlist、同 uid 多请求一致、未登录不走；
> 路由接线用例 `tests/lib/knowledge-route-integration.test.ts` 覆盖降级与白名单放行。
> **仍需人工**：G0–G4 的观察窗口与指标门槛、所有者逐档批准、目标机实测分流比例；
> 未设置 `LEMO_KNOWLEDGE_GRAY_PERCENT` 时默认 100（保持启用 answer 的旧行为），
> 生产放量应显式从 10/50 开始，不要依赖默认值。

## 7. 监控与告警

| 指标 | 来源 | 告警阈值（建议） |
| --- | --- | --- |
| 首字延迟 p95 / 总耗时 p95 | `agent_usage_requests.knowledgeMetrics.timings` | 首字 > 5s 或总耗时 > 10s 连续 5 分钟 |
| 检索 outcome / p95 | `knowledgeMetrics.retrieval` | failed 比例 > 5% 或 p95 > 500ms |
| 引用非法率 | `citationMetrics` | > 1% |
| 知识未命中率 | `evidenceStatus=none` 比例 | 环比 +20% |
| 429 / 额度耗尽 | 路由日志 + usage | 任意 429 告警 |
| token / 费用 | usage 结算 | 日用量 > 80% 额度 |
| 容器 OOM / 重启 | docker inspect | 任意一次 |
| 健康检查 | `/healthz`、PB `/api/health` | 连续 3 次失败 |

日志：保留 7 天；不落全文问题与私有内容；告警渠道必须有人值守。

## 8. 回滚（10 分钟内）

| 级别 | 动作 | 验证 |
| --- | --- | --- |
| R1 关知识 | `LEMO_KNOWLEDGE_MODE=off` + 重启 web | 回答回到无引用旧链路，SSE 正常 |
| R2 关 Agent | `LEMO_AGENT_ENABLED=false` | chat 503，桌宠/工具箱正常 |
| R3 回镜像 | `docker tag lemo-web:prev-<ts> lemo-web:latest` + `docker compose up -d --no-build --force-recreate web` | 容器 `.Image` == 目标 tag `.Id`；`/api/health` 200；首页 200 |
| R4 回索引 | 切回上一 `index_version`（`LEMO_KNOWLEDGE_EXPECT_INDEX_VERSION` + 恢复 `knowledge_data` 卷快照）或停用 knowledge | 引用与检索恢复；旧索引保留；`/healthz.index_version` == 预期值 |

演练要求：每次发版前在目标机走一遍 R1 + R3，记录耗时；**禁止**在没有备份确认时回滚迁移；
**回滚禁止 `--build`**（2C2G 上重建会突破 10 分钟目标），也禁止 `docker compose down -v`。

> **2026-12-14**：三层（开关 / 镜像 tag / 索引快照）的逐条命令、验证钩子与 10 分钟拆解已写入
> [V1 回滚 Runbook](2026-12-14-v1-rollback-runbook.md)。本文只保留层级与验收口径；
> 回滚是**预案**，本工作树未执行、未部署。层级对应：本文 R1/R2 = 手册 L1 开关，
> R3 = L2 镜像，R4 = L3 索引。

## 9. 部署前命令级检查

```sh
# 1) 配置体检（服务器侧，密钥不出机）
node scripts/preflight.mjs --prod

# 2) 闸门
npx tsc --noEmit && npm test && npm run build

# 3) 迁移演练（全新库 + 存量升级）
node scripts/migration-drill.mjs

# 4) 备份确认（最近备份 < 24h）
docker compose exec pocketbase ls -t /pb/pb_data/backups | head -1

# 5) 发版（本地构建外运；服务器只换容器）
npm run deploy

# 5b) 2026-12-14 新增：三个“置空/灰度/上限”必须在容器内看实值
docker compose exec -T web printenv LEMO_AI_FALLBACK_MODEL
#   期望：空（未授权回落禁用）。非空则先补 §3.2 授权；再读服务端自述确认：
curl -s -H "X-Lemo-Internal-Key: $LEMO_INTERNAL_SECRET" https://<域名>/api/agent/diagnostics \
  | jq '{fallback:.agent.fallbackModel, mode:.knowledge.mode, gray:.knowledge.gray}'
#   期望 fallback=""；gray.percent 与 .env 一致、saltConfigured=true
docker compose config | grep -A0 'LEMO_AI_FALLBACK_MODEL'
#   期望渲染结果为空值（不是 glm-4-flash-250414）
docker compose exec -T web printenv \
  LEMO_KNOWLEDGE_MODE LEMO_KNOWLEDGE_GRAY_PERCENT LEMO_KNOWLEDGE_GRAY_ALLOWLIST \
  LEMO_AI_SPEND_CAP_CNY LEMO_AI_INPUT_PRICE_CNY_PER_1K LEMO_AI_OUTPUT_PRICE_CNY_PER_1K

# 6) 外部验收（不在服务器内网自测）
curl -fsS https://<域名>/api/health
curl -fsS -o /dev/null -w '%{http_code}' https://<域名>/
# 外部超管登录 + 首页/详情/搜索/小乐各一次
```

## 10. 明确未覆盖

> 下列是 2026-12-14 之前的原始缺口记录，**保留不删**；括号内为整改后的状态。
> 代码已具备能力 ≠ 生产已验收，仍需目标机实测与所有者签字。

- 生产真实 OSS 对象删除/恢复、第三方支付与邮件送达；
- 真实用户流量下的 2C2G 长期水位（本清单只覆盖 30 分钟 soak + 灰度观察）；
- 供应商金额级熔断（原始状态：只有额度与账单告警；2026-12-14 已补**可选的本地估算上限**
  `LEMO_AI_SPEND_CAP_CNY`，但仍不接账单，不能替代 5.5 的账单告警）。
  **2026-12-15 口径澄清：金额相关的一定是「估算控制 / 外部告警」，不是硬限；
  真正的硬限是 §5.9 的次数与并发闸门**；
- 按账号百分比灰度（原始状态：无实现；2026-12-14 已补稳定哈希 + allowlist，
  见 §6；**目标机分流实测与逐档批准仍未做**）；
- P3 全量 100 款/70 篇完成前的索引体积与构建耗时（按批次复测）。

## 11. 签字

| 项 | 负责人 | 日期 | 结论 |
| --- | --- | --- | --- |
| 资源验收（§2） |  |  |  |
| 商用许可（§3） |  |  |  |
| 密钥隔离（§4） |  |  |  |
| 费用控制（§5） |  |  |  |
| 灰度与回滚（§6/§8） |  |  |  |
| 所有者批准灰度 |  |  |  |

## 12. 2026-12-14 整改记录（不替代 §3/§5/§6/§8/§10 的原始风险项）

| 项 | 代码/配置改动 | 自动化证据 | 仍需人工/生产授权 |
| --- | --- | --- | --- |
| 空回落 | compose `${LEMO_AI_FALLBACK_MODEL-}`；`zhipu.ts` 无默认回落；diagnostics 显示空 | `tests/lib/agent-fallback-empty.test.ts`（429/5xx 不回落） | 目标机 `printenv` + diagnostics 留证 |
| 按账号灰度 | `knowledge/gray.ts`；chat 路由 answer 降级；metrics 新增 `grayCohort`/`grayDenied` | `tests/lib/knowledge-config-gray.test.ts`、路由接线用例 | G0–G4 观察/批准、目标机分流实测 |
| 费用上限 | `agent/spend-cap.ts`；PB `usage {action:"summary"}`；chat 调用前拦截。**金额=估算控制，不是硬限（§5.9）** | `tests/lib/agent-spend-cap.test.ts`、路由拦截用例、`tests/hooks/agent-usage.test.ts` | 目标机单价确认、先发 PB 再开上限 |
| 密钥隔离 | 仅配置/代码层静态检查，未读真实密钥 | `tests/scripts/production-key-isolation.test.ts` | `docker history`/构建产物 grep/轮换演练 |
| 回滚 | 三层 runbook | [回滚 Runbook](2026-12-14-v1-rollback-runbook.md) | 目标机演练 R1+R3 并记录耗时 |

> 本工作树未 push / 未合并 / 未部署，也未连接生产；以上"仍需人工"项必须在所有者批准的窗口内完成。
