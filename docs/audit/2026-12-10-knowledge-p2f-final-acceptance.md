# P2-F 验收阻塞解除与最终整改（2026-12-10）

> 基线 `main` @ `968b1d5`；继续在 PR #138 / `E:\LEMO-knowledge-p2f` 内整改。
> 本轮只做指标真实性、正式索引前置检查、回滚范围、冻结验收参数、跨平台语料与真实联合运行；
> **不新增产品功能、不重构 RAG、不修改正式语料内容或检索算法**。

## R1 指标真实性

`src/lib/knowledge/metrics.ts` 与 `src/app/api/agent/chat/route.ts`：

- `retrievalState` 三态：`skipped`（主动跳过）/ `not_started`（健康/预算失败未发起）/ `started`（实际检索）；
- 健康检查、实际检索、**完整知识回合**（`knowledgeTurnMs`）分开记录；未检索的 0 不进入检索延迟样本；
- `firstTokenMs=0` 单独计为 `missingFirstToken`，不当作 0ms 成功样本；
- 证据分 `candidates`（通过授权/切片预算）与 `injected`（最终真正注入）；注入值按
  `buildAnswerContext().evidenceMarkers` 反查；
- 共享健康检查：只有真正发起网络的那一个调用方 `networkCalls=1`，加入 inflight 的调用方为 0；
- 并发峰值带 `scope=process_since_start`、`processStartedAt`、`maxActiveSince`；
- 聚合报告 `scripts/knowledge-metrics-report.mjs` 输出每组样本数、缺失/非法指标数、截断状态；
- 服务端 `agent.pb.js` 对 `knowledgeMetrics` 做**严格白名单**（顶层/嵌套键、类型、长度），
  非法/超长写空，**结算照常成功**；真实 PB 集成验证“指标非法不破坏账本与幂等结算”。

## R2 正式索引前置检查

`scripts/knowledge-formal-index-check.mjs` 重写：

- 支持 `--model-dir` / `LEMO_MODEL_DIR`，优先 `E:\LEMO-models`（Linux `/opt/LEMO-models`），
  回退仓库 `services/knowledge/models`；
- 直接调用 Python `knowledge.frozen` 取冻结身份：name、commit、revision、512 维、MIT、
  必需文件、每个冻结文件 SHA-256、Hybrid v4 指纹、`index_version`；
- `MANIFEST.json` 仅作辅助：其自声明 revision/哈希必须与 frozen 一致，**不能替代 frozen**；
- 缺失文件、空 `files`、错误 revision、错误哈希、错误冻结预期、索引 20/59/59 不符均非 0；
- 语料路径全部由仓库根解析，不再依赖 Windows 绝对路径；
- 失败关闭自测：`tests/lib/knowledge-formal-check.test.ts` 在临时仓库骨架运行真实脚本，
  覆盖空 files/错误 revision/错误哈希/缺失文件/指纹漂移/索引数量不符。

## R3 回滚范围

`scripts/migration-drill.mjs` 改为两段：

1. **PR #138 单批回滚 = `down 1`**：只撤销 `1799000000`（knowledgeMetrics）；
   验证 citations 字段仍在、旧消息正文保留、真实额度请求行 `state=settled`/token 完整、
   日账本 `requestCount/tokenUsage` 完整；
2. **P2-E/F 整体回滚演练**：再 `down 1` 撤销 citations（明确不是 #138 单批指令）。

演练通过；`down 2` 不再作为 #138 单批回滚指令。

## R4 冻结验收参数

`tests/lib/knowledge-acceptance-config.test.ts` + 前置检查脚本同时校验：

- Hybrid v4（`RETRIEVAL_CONFIG_VERSION=v4`，engine=hybrid）；
- 知识回合总预算 1500ms（Next `DEFAULT_TIMEOUT_MS`）；
- TopK=5；
- 全局并发 2 / 单人 1；
- 知识服务 worker=1、队列=2；
- 检索内部预算 800ms。

任一项放宽都会让测试/脚本失败。

## F2 正式索引（Linux 容器构建）

- `.gitattributes` 明确 `docs/help/*.md text eol=crlf`（方案 A）：不改文本内容、不改授权 SHA，
  Windows 与 Linux 干净检出都得到原授权字节；
- 20 篇语料逐字节校验通过（Windows 工作树、`core.autocrlf=false` 干净 checkout、
  Docker 容器内 `sha256sum` 均 20/20）；
- 模型目录 `E:\LEMO-models\bge-small-zh-v1.5`：与 `frozen.py` 的 revision/512/MIT/
  `model.onnx`/`tokenizer.json` SHA-256 完全一致；
- 在 `python:3.12-slim` 的 Linux 容器内构建 formal 索引：

| 项 | 结果 |
| --- | --- |
| 文档 / 切片 / 向量 | **20 / 59 / 59** |
| mode / auth_health | `formal` / `ok` |
| engine | `hybrid` |
| config fingerprint | `fbcaa872…`（v4） |
| index_version | `idx2.bge-small-zh-v1.5-torch2.6.0-opset17-fp32-97089b2e0cca.38461df4.27fa725384142536` |
| 核心集 | 23/25 = 92.0%（基线 23/25） |
| 回归集 | 11/12 = 91.7%（基线 11/12） |
| 负例集 | 20/20 = 100%（safe 20/20） |

原始证据：`docs/audit/experiments/p2f-formal-index-2026-12-10/manifest.json`、`eval-*.json`。

## F3/F4 真实联合运行

环境：真实 Next.js web + 真实 PocketBase + 真实 formal 知识服务 + 隔离 fake provider，
同一 Docker 网络、同一 compose 资源预算；每组限制为**整套共享预算**（各服务上限之和等于组预算，
不是每容器各拿一份）：

| profile | 总预算 | web | PB | knowledge | fake |
| --- | --- | --- | --- | --- | --- |
| 2c2g | 2 CPU / 1736MiB | 0.8 / 768MiB | 0.4 / 384MiB | 0.6 / 512MiB | 0.2 / 64MiB |
| 4c4g | 4 CPU / 4096MiB | 1.5 / 1536MiB | 0.6 / 768MiB | 1.7 / 1536MiB | 0.2 / 128MiB |

> Docker Desktop 的 cgroup 文件系统只读，无法建父 cgroup；因此用同一网络内上限之和表达共享预算，
> 并以 cgroup `memory.peak` / `cpu.stat` 与采样总和交叉核对。不是“每容器各自压测再相加”。

每组执行 off / shadow / answer，冷启动 + 热态（10 次）+ 双用户并发 + 单人上限 + 取消 +
知识服务断开/恢复 + 索引版本异常。原始数据：

- `docs/audit/experiments/p2f-joint-2c2g-20261209193035.json`
- `docs/audit/experiments/p2f-joint-4c4g-20261209193311.json`
- soak：`docs/audit/experiments/p2f-soak/`

### 关键结果（服务端 metrics 口径）

| profile | mode | 知识回合 p50/p95/p99 | 检索 p50/p95/p99 | 首字 p50/p95 | 单轮总耗时 p50/p95 | 知识请求(health/retrieve) |
| --- | --- | --- | --- | --- | --- | --- |
| 2c2g | off | — | — | 9 / 26.5 | 78 / 105 | 0 / 0 |
| 2c2g | shadow | 65 / 156 / 212.8 | 65 / 106 / — | 89 / 166 | 132 / 232.5 | 1 / 11 |
| 2c2g | answer | 69 / **119** / 151 | 69 / 105 / 125.8 | 75 / 127 | 140 / 194 | 2 / 11 |
| 4c4g | off | — | — | 3 / 19 | 68 / 86 | 0 / 0 |
| 4c4g | shadow | 79 / 92 / 93.6 | 72 / 89 / 89.8 | 84 / 98 | 149 / 164 | 2 / 11 |
| 4c4g | answer | 71 / **90.5** / 100.5 | 71 / 77.5 / 77.9 | 76 / 98.5 | 141 / 163.5 | 1 / 11 |

- **off 零知识网络请求**：知识容器日志 `health=0 / retrieve=0`（两个 profile 均为 0）；
- 并发：双用户并行 2×200；同一用户第二个请求 **429**；全程无内部错误混入；
- 取消：3 次 250ms 取消均 200/aborted，随后请求 200，槽位无泄漏；
- 知识服务断开：聊天 200 降级，`retrievalState=started` / `reason=unavailable`，
  知识回合 1279–1292ms（<1500）；恢复后 `retrieved=true` 且 200；
- 索引版本异常：聊天 200 降级，`retrievalState=not_started` / `health=index_mismatch`，无 500；
- OOM/重启：**0**；PocketBase 探测 p95 3.1–8.3ms；
- 内存（cgroup `memory.peak`，2c2g）：fake 17.3 / PB 113.0 / knowledge 217.7 / web 89.5 MiB，
  合计 ≈438MiB；4c4g 合计 ≈451MiB；采样总和峰值 375–386MiB；
- CPU 节流（`cpu.stat`，2c2g）：knowledge 104 次 / 19.5s，PB 187 次 / 17.1s，web 23 次 / 1.1s；
  4c4g 明显更低（knowledge 16 次 / 5.9s，web 1 次 / 24ms）；
- 冷启动：knowledge **34.7s（2c2g）/ 6.6s（4c4g）**，含 ONNX 模型加载与正式索引打开；\n  2C2G 的 0.6 CPU 上限下模型加载显著变慢，属于需要观测的容量事实。

### 说明

- **客户端总耗时 p95 ≈1.9s 是 Docker Desktop 宿主端口转发抖动**：同一批请求服务端
  `totalMs` p95 仅 163–232ms；本报告的性能闸门只采用服务端 metrics，客户端值保留在原始 JSON
  供对照，不用于放行。
- fake provider 的首字延迟只代表本地接线，不是真实模型首字延迟。

## F5 最终闸门

| 门槛 | 结果 |
| --- | --- |
| 完整知识回合新增等待 p95 ≤1500ms | ✅ 2c2g **119ms** / 4c4g **90.5ms** |
| 单轮知识网络预算 ≤1500ms | ✅ 代码预算 + 断开场景 1292ms 降级 |
| 无 OOM / 非预期退出 / 持续内存增长 | ✅ 两轮 + 80 次 soak 无 OOM/重启；内存峰值 438–451MiB，未触及 2C2G 预算 |
| 无槽位泄漏 / 重复额度结算 | ✅ 取消后恢复、真实 PB 幂等结算测试 |
| off 零知识 / shadow 不改上下文 | ✅ 知识日志 0/0；shadow 由既有单测断言上下文不变 |
| 站内页面无新增首屏知识请求 | ✅ P2-E E2E network guard |
| T1–T3（R1–R4） | ✅ |

## 未通过 / 仍需注意

1. **真实生成模型质量评测仍 BLOCKED**（P2-G 不启动；本轮 fake provider 不代表回答质量）。
2. 2C2G 通过本轮联合运行，但**不取消原 4C4G/独立节点部署要求**；4C4G 也已实测作为对照。
3. 客户端观测受 Docker Desktop 宿主端口转发影响，不作为性能闸门；生产需在真实 Linux 入口复测。
4. 80 次 soak 中内存从 364→378MiB（2c2g）/373.5→385MiB（4c4g）后趋稳，未出现持续线性增长；
   更长时间的 soak 仍建议在预发环境执行。
5. 知识服务断开时首次检索要等 1.28–1.29s 才降级（连接失败未立即返回）；
   未超过 1500ms 预算，但可观测性上应继续观察。

## 回滚

- PR #138 单批：`migrate down 1`（仅 knowledgeMetrics）；citations、历史引用、消息正文、
  额度请求行/账本全部保留（演练已验证）。
- 整体 P2-E/F：再 `down 1`（citations）仅作为整体演练。
- 代码：`git revert` 本 PR；Docker 默认 off，knowledge profile 默认关闭。

## 边界

未合并、未部署、未进入 P3；Hybrid v4、Embedding、检索参数、20 篇正式语料未改；
未使用生产密钥；未下载/提交模型文件。
