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

> 已知风险：`docker-compose.yml` 用 `:-` 给回落变量兜底，**置空仍会恢复默认值**。上线前必须验证
> "空回落"在容器内确实为空（读服务端自述，不信 compose 文本），否则等于用了未授权回落模型。

## 4. 生产密钥隔离

| # | 检查 | 通过标准 |
| --- | --- | --- |
| 4.1 | 测试/生产凭据分离 | 不同项目/不同 Key；评测 Key 不进生产 |
| 4.2 | 注入方式 | 仅运行时环境变量或 secret 文件；不入库、不入镜像、不进前端 bundle |
| 4.3 | 镜像与前端扫描 | `docker history --no-trunc`、`git grep`、构建产物 grep 均无 Key 明文 |
| 4.4 | 权限最小化 | 模型 Key 仅对话所需；PB 超管仅运维持有；`LEMO_INTERNAL_SECRET` ≥ 24 且两侧一致 |
| 4.5 | 轮换 | 记录轮换流程与演练日期；泄露时可 15 分钟内换 Key 并重启 |
| 4.6 | 日志 | 不记录 Key、完整问题、私有内容；引用只记 ID |

## 5. 费用控制

| # | 控制 | 落地 |
| --- | --- | --- |
| 5.1 | 个人日额度 | `LEMO_AI_DAILY_LIMIT`（生产默认 20，Next 与 PB 必须一致） |
| 5.2 | 全站日额度 | `LEMO_AI_GLOBAL_DAILY_LIMIT`（默认 100） |
| 5.3 | 并发 | `LEMO_AI_MAX_CONCURRENT=2`；工具轮上限 3 |
| 5.4 | 未知用量 | 预留不释放；`agent_usage_requests` 三态对账 |
| 5.5 | 金额熔断 | 以供应商账单/余额告警为外部熔断；超限立即 `LEMO_AGENT_ENABLED=false` |
| 5.6 | 对账 | `npm run ops:ai-reconcile`（支持 `--alert-cmd`），每日核对 settled/reserved |
| 5.7 | 评测与生产分账 | 评测账本 `p2g-formal-*` 与生产额度分开，不混用 |

> 当前代码**没有**按人民币金额的内置熔断；5.5 必须靠账单告警 + 人工/脚本停机，不能假设已有金额上限。

## 6. 灰度机制

| 档位 | 范围 | 观察 | 进入条件 |
| --- | --- | --- | --- |
| G0 | 内部账号 + `shadow` | ≥ 24h | 资源验收通过、安全批 23/23 |
| G1 | 内部账号 + `answer` | ≥ 24h | 引用语义 ≥95%、拒答 ≥90% |
| G2 | 10% 用户 | ≥ 24h | G1 无 P0/P1 事故 |
| G3 | 50% 用户 | ≥ 24h | G2 指标达标 |
| G4 | 100% | 持续观察 | G3 指标达标 + 所有者批准 |

**现状差距（必须如实记录）**：代码只有全局 `LEMO_KNOWLEDGE_MODE=off|shadow|answer` 与 Agent 总开关，
**没有按账号百分比/白名单的稳定分流**。G2–G4 若要按用户放量，需要补一个最小分流实现（稳定哈希 + 白名单）
并单独评审；在补齐前，只能做"全局档位"灰度，不得声称已按 10%/50% 分流。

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
| R3 回镜像 | 切回上一已验证 tag，`docker compose up -d --build` | 容器 image id == 目标 tag；`/api/health` 200；首页 200 |
| R4 回索引 | 切回上一 `index_version` 或停用 knowledge | 引用与检索恢复；旧索引保留 |

演练要求：每次发版前在目标机走一遍 R1 + R3，记录耗时；**禁止**在没有备份确认时回滚迁移。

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

# 6) 外部验收（不在服务器内网自测）
curl -fsS https://<域名>/api/health
curl -fsS -o /dev/null -w '%{http_code}' https://<域名>/
# 外部超管登录 + 首页/详情/搜索/小乐各一次
```

## 10. 明确未覆盖

- 生产真实 OSS 对象删除/恢复、第三方支付与邮件送达；
- 真实用户流量下的 2C2G 长期水位（本清单只覆盖 30 分钟 soak + 灰度观察）；
- 供应商金额级熔断（当前只有额度与账单告警）；
- 按账号百分比灰度（当前无实现，见 §6）；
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
