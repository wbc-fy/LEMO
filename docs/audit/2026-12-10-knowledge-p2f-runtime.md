# P2-F 联合运行验收（2026-12-10）

> **后续更新**：F2 正式索引与 F3/F4 联合运行已在本 PR 后续整改中解除阻塞，
> 最终结果见 [验收阻塞解除与最终整改](2026-12-10-knowledge-p2f-final-acceptance.md)。
> 本文保留首轮 BLOCKED 记录与 T1–T3 初版证据。

> 基线 `main` @ `968b1d5`（PR #137 合并后）。工作树 `E:\LEMO-knowledge-p2f`，分支 `feat/knowledge-p2f`。
> 本批只做运行时保护、遗留边界收尾、指标、联合负载/故障验收与证据；**不新增产品功能、不重构 Agent、不进入 P3**。
> 真实生成模型质量评测仍 **BLOCKED**。

## 1. T1 授权一致性

- `src/lib/knowledge/sources.ts` 的来源记录新增 `approved/license/scope`，运行时
  `isActiveAuthorization()` 要求 approved 严格为 true、license ∈ {project, licensed, public-domain}、
  scope = public-user-help；`authorizedSource()` / `authorizedSourceByFile()` 均先过该检查。
- 测试同时校验：
  - TS 注册表 20 条 sourceId/title 与 Python `authorizations.json` 一致；
  - approved/license/scope 与清单一致；
  - 清单所有记录满足适用条件；
  - 正式字节哈希由 `scripts/knowledge-formal-index-check.mjs` 校验；Linux LF 检出与 CRLF 授权字节不一致时报告 **BLOCKED**，不伪装通过；
  - approved=false 但文档仍存在 → 不可用。
- 未修改 20 篇授权文档、冻结语料、模型或检索参数。

### 撤权同步流程（明确）

1. 在 `services/knowledge/corpus/authorizations.json` 将记录 `approved=false`（或移除）；
2. 用正式模式重新导入索引（importer 会下线该文档 docs/chunks/vectors/FTS，检索不再返回）；
3. 在 `src/lib/knowledge/sources.ts` 同步 approved=false/移除；
4. CI 的授权一致性测试会阻止两边漂移；发布顺序建议：索引重建 → web 发布；
5. 历史引用读取时按当前注册表二次校验，撤权来源不再显示；**已发送/落库的历史正文不会被删除或收回**。

## 2. T2 重新生成收尾

- 前端 `agentStore` 只有在 `done.messageId` 为**合法且非空**的 PocketBase id（15 位字母数字）时
  才允许移除旧回答；缺失/空白/短 id/非法字符/非字符串一律按失败处理，恢复旧回答及引用。
- 服务端旧回答替换范围改为「本轮问题之后的全部 assistant」，与前端 `replaceIds` 完全一致，
  避免多次失败后重新加载历史出现前端已删、服务端仍留的旧回答。
- 失败/取消保留旧回答与引用；成功才替换。
- 测试：缺失/空白/非法 messageId 六种输入、HTTP 失败、SSE 中断、用户取消、多次失败后多 assistant 同范围替换。

## 3. T3 真实安全回归

真实 PocketBase HTTP 集成（`tests/pocketbase/agent-citations.integration.mjs`，11 项子测试）：

| # | 场景 | 结果 |
| --- | --- | --- |
| 1 | 普通用户创建消息携带伪造 citations | ✅ 清空 |
| 2 | 合法 sourceId + 伪造 excerpt | ✅ 清空 |
| 3 | 普通用户修改正文 | ✅ 旧引用清空 |
| 4 | 错误内部凭证 | ✅ 不写入 |
| 5 | 正确服务端凭证 | ✅ 持久化；本人 token + 内部凭证列表/详情可读 hidden 字段 |
| 6 | 他人 token + 内部凭证 | ✅ 详情 404、列表 0、不能写 |
| 7 | 钩子异常 | ✅ 503 且不落库 |
| 8 | 普通用户实时订阅 | ✅ 事件不含 hidden citations |
| 9 | 本地 ALLOW_OPEN=1 | ✅ 直写可持久化（证明该开关**不具防伪造能力**，生产禁用） |
| 10 | 内部凭证缺失且未开放 | ✅ 清空 citations，消息仍可写（降级） |

- 全量 `npm run test:pb`：**123 passed / 0 failed**（`--experimental-eventsource` 用于真实实时订阅）。
- 撤权真实历史 API 回归：E2E 种子消息额外存储 `docs/help/revoked.md` 的 S3；
  真实 `/api/agent/history` 只返回当前授权的 S1/S2，页面不展示撤权摘录。
- 内部凭证错误/配置不一致均等同“不可信”，citations 清空但不阻断消息；缺失 secret 且未开放同此。
- 未新增独立数据库；仍复用 `agent_messages` / `agent_usage_requests`。

## 4. P2-F1 指标

- 复用 `agent_usage_requests`（每次提问一行）；迁移 `1799000000` 增加可选 `knowledgeMetrics` JSON。
- 每请求记录：mode、skipped/skipReason、retrieved、health（cached/networkCalls/耗时）、
  retrieval（outcome/reason/status/evidenceStatus/hits/耗时）、evidence（items/chars/估算 tokens）、
  firstTokenMs/totalMs、concurrency（activeAtStart/activeAtEnd/maxActive/limit）。
- **不保存**原始问题、token、完整对话、页面内容或知识摘录正文；字段长度上限 4000。
- 审计脚本 `scripts/knowledge-metrics-report.mjs`（`npm run ops:knowledge-metrics`）：
  超管只读拉取请求行，按 mode 聚合请求/跳过/检索/健康缓存/错误分类/空证据/有效证据/
  p50-p95-p99（检索、总耗时、首字）/并发峰值。shadow 不再只依赖 SSE。
- 单元测试覆盖聚合百分位、错误分类、证据计数与“无用户内容字段”。

## 5. P2-F2 正式索引与 Linux 构建

- `node scripts/knowledge-formal-index-check.mjs`：
  - **语料字段通过**：20 篇 approved/license/scope；字节校验在 Windows 工作树通过；Linux CI 检出为 LF 时与 CRLF 授权哈希不一致（已由 CI 日志实证），脚本报告 BLOCKED；
  - **BLOCKED**：仓库无 `services/knowledge/models/MANIFEST.json` 与真实 ONNX 权重
    （`models/` 只有 README/example），本机 Docker daemon 也未运行；
  - 未修改授权哈希、未放宽校验、未下载/提交模型文件。
- 因此 **冻结 Hybrid v4 正式索引的 Linux 构建/加载未完成**，不能声称 F2 通过。

### 需要所有者授权的修复方案

1. 提供与冻结 `bge-small-zh-v1.5` revision 一致的 ONNX 权重 + `MANIFEST.json`（含 license/文件哈希）；
2. 在 Linux（CI 或授权主机）设置 `KNOWLEDGE_EMBEDDER=onnx`、模型目录、正式索引目录；
3. 运行 `python cli.py --db <index> --embedder onnx --model-dir <models> import --auth corpus/authorizations.json`；
4. 校验 `index_version`/`retrieval_config_sha256` 与冻结预期完全一致；
5. 再执行 P2-F3/F4 联合资源与故障测试。

## 6. P2-F3 资源压力

**BLOCKED**：本机 Docker daemon 未运行（`docker version` 连接 `dockerDesktopLinuxEngine` 失败），
无法建立 2C2G/4C4G 共享资源组；且 F2 正式索引被权重阻断。没有真实容器级数据，不能用单进程 RSS
或“每个容器单独测试相加”冒充联合资源结果。

- 不因为 2C2G 局部通过自动取消原 4C4G/独立节点部署要求。
- 需要：可用的 Docker/资源组、正式索引与权重、fake provider、按 web/PB/knowledge 同一限制启动；
  采集各服务与资源组内存峰值、CPU/节流、OOM/重启、DB 响应、knowledge 冷启动、首字/检索附加耗时。
- 本批不提供伪造数据；该项列为未通过项。

## 7. P2-F4 并发与故障

已用真实路由 + 真实上下文/编排器 + 本地 HTTP 知识服务 + fake PB/provider 覆盖：

| 场景 | 证据 |
| --- | --- |
| off 基线 | `knowledge-e2e-chain` 1 / F1 off 指标 |
| shadow | 同 1 / F1 shadow 指标 |
| answer | 多条 e2e / 路由集成 |
| 单用户连续 | 多轮 e2e、取消后重问 |
| 双用户并行 | P2-F4 并发槽测试（tok/tok-b 同时 200） |
| 超过并发上限 | 第三人 429（全局 2）；同用户第二请求 429（单人 1） |
| 高频取消 | 3 次取消后成功请求，槽位无泄漏 |
| 健康缓存冷启动 | health 测试 + `resetHealthRegistry` 恢复 |
| 知识服务 503 | 降级生成；有界冷却；重置后可再检索 |
| 服务断开/恢复 | 同上（503→恢复） |
| 索引版本异常 / 授权健康异常 / 慢响应 / 非法响应体 | `knowledge-health.test`、`knowledge-client.test`、`knowledge-body-limit.test` |
| 前端重新生成及历史加载 | `agent-store-citations` 8 项 + R3 状态测试 |

并发限制保持全局 2 / 单人 1，未扩大。正常 429 与内部错误分开断言。

## 8. P2-F5 验收门槛

| 门槛 | 状态 |
| --- | --- |
| off 零知识网络请求 | ✅ 测试 |
| shadow 不改变生成上下文 | ✅ 测试 |
| 检索新增等待 p95 ≤1500ms / 单轮知识预算 ≤1500ms | ✅ 代码预算 + 客户端/路由超时测试；无真实生产 p95 |
| 无无限重试/无界排队 | ✅ 客户端无重试 + 并发 429 |
| 无未经授权数据传输 | ✅ 来源白名单/隐藏字段/真实 PB 测试 |
| 无并发槽泄漏 | ✅ 并发/高频取消测试 |
| 无错误重复额度结算 | ✅ 既有幂等测试 |
| 无 OOM/非预期退出/持续内存增长 | **BLOCKED**（无 2C2G/4C4G 资源组） |
| 知识服务关闭后聊天降级 | ✅ 503/健康失败测试 |
| 站内页面无新增首屏知识请求 | ✅ P2-E E2E network guard |
| T1–T3 完成 | ✅ |

Fake provider 耗时只作为本地接线基准，**不能冒充真实模型首字延迟**。

## 9. 验证汇总

| 闸门 | 结果 |
| --- | --- |
| `npx tsc --noEmit` | 0 |
| `npm test` | **1138 passed / 37 skipped**（132 文件） |
| `npm run test:pb` | **123 passed / 0 failed** |
| `node scripts/migration-drill.mjs` | **PASS**（107 迁移；citations hidden + knowledgeMetrics + down 2 回滚） |
| `npm run test:e2e -- --grep "P2-E 引用展示"` | **3 passed**（含撤权真实历史 API） |
| `npm run build` | 0 |
| `node scripts/knowledge-formal-index-check.mjs` | **BLOCKED**（语料校验通过；缺权重/MANIFEST） |
| 2C2G/4C4G 联合压力 | **BLOCKED**（Docker daemon 不可用 + 正式索引阻塞） |

## 10. 回滚

- 迁移：`down 2` 移除 `agent_messages.citations` 与 `agent_usage_requests.knowledgeMetrics`；
  消息/请求行/额度账本保留（引用与指标元数据丢失，可重新生成）。
- 代码：`git revert` 本 PR；`FEATURE` 默认仍 off，knowledge profile 默认关闭。
- 未调整 Hybrid v4、Embedding、检索参数、20 篇正式语料；未新增常驻服务/第三方依赖。

## 11. 已知风险 / 未通过项

1. P2-F2 正式索引 Linux 构建 **BLOCKED**：缺授权 ONNX 权重/MANIFEST，且本机无 Docker daemon。
2. P2-F3 2C2G/4C4G 联合资源测试 **BLOCKED**，未采集 OOM/节流/内存峰值；不得据此取消原部署闸门。
3. 真实生成模型质量仍 **BLOCKED**（P2-G 不启动）。
4. 本地 E2E 三 viewport 不是移动端真机验收。
5. 指标为进程内汇总写入请求行；跨实例聚合由审计脚本按行汇总，未引入常驻指标服务。
