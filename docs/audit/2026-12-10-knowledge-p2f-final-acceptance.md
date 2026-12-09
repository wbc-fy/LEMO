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
  Windows 与 Linux 干净检出都得到原授权字节；**该规则本身仍等待所有者最终确认**，
  确认前不修改任何授权哈希；
- 20 篇语料逐字节校验通过（Windows 工作树、干净 Windows clone、Linux `alpine/git` clone、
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

### 关键结果（服务端 metrics 口径，均由原始 JSON 重算）

每组每模式 **11 个样本**（冷 1 + 热 10）；soak 为 **81 个样本**（冷 1 + 热 80）。
重算脚本：`npm run bench:knowledge-summary`；机器可读结果：
`docs/audit/experiments/p2f-final-summary-2026-12-10.json`。

| profile | mode | 样本 | 知识回合 p50/p95/p99 | 检索 p50/p95/p99 | 首字 p50/p95 | 单轮总耗时 p50/p95 | 知识请求(health/retrieve) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 2c2g | off | 11 / 0 检索 | — | — | 9 / 26.5 | 78 / 105 | 0 / 0 |
| 2c2g | shadow | 11 / 11 检索 | 65 / 156 / 212.8 | 65 / 106 / 122.8 | 70 / 166 | 132 / 232.5 | 1 / 11 |
| 2c2g | answer | 11 / 11 检索 | 69 / **119** / 151 | 69 / 105 / 125.8 | 75 / 127 | 140 / 194 | 2 / 11 |
| 4c4g | off | 11 / 0 检索 | — | — | 3 / 19 | 68 / 86 | 0 / 0 |
| 4c4g | shadow | 11 / 11 检索 | 79 / 92 / 93.6 | 72 / 89 / 89.8 | 84 / 98 | 149 / 164 | 2 / 11 |
| 4c4g | answer | 11 / 11 检索 | 71 / **90.5** / 100.5 | 71 / 77.5 / 77.9 | 76 / 98.5 | 141 / 163.5 | 1 / 11 |

- **81 次连续测试（soak）**：2c2g 知识回合 **p95 87ms**（p50 68 / p99 120 / max 132）；
  4c4g **p95 118ms**（p50 71 / p99 188.6 / max 195）；两组均 81 个样本、0 OOM/重启。
- **容错降级最大耗时**：知识服务断开场景客户端观测 2c2g **1373.4ms** / 4c4g **1620.9ms**
  （含 fake provider 与响应传输）；对应**知识回合** 2c2g 1278ms / 4c4g 1375ms，
  均未超 1500ms 预算。故障矩阵整体最大客户端耗时为 4c4g 1620.9ms（断开场景），
  不将客户端总耗时与知识回合预算混为一谈。
- **客户端 1.9s 待确认**：旧口径客户端总耗时 p95 2c2g **1961.0ms** / 4c4g **1951.7ms**
  （历史 JSON 只记录完整响应，未拆分响应头/首个 chunk/start/首个 text_delta/done）；
  与服务端 `totalMs` p95 194/163.5ms 的差异仅记录为待确认现象，**未证明**端口转发抖动是根因。
- **各容器实际配额之和**：2c2g = 1728MiB / 2.0 CPU（web 768/0.8、PB 384/0.4、
  knowledge 512/0.6、fake 64/0.2）；4c4g = 3968MiB / 4.0 CPU（1536/1.5、768/0.6、
  1536/1.7、128/0.2）。**这是独立容器配额之和，不是父级共享 cgroup**；Docker Desktop
  的 cgroup 文件系统只读，无法创建父 cgroup。
- **cgroup memory.peak 之和 ≠ 同时采样峰值**：2c2g 各容器生命周期 `memory.peak` 合计
  **437.5MiB**（fake 17.3 / PB 113.0 / knowledge 217.7 / web 89.5），但同一时刻采样总和峰值
  仅 **385.4MiB**；4c4g 分别为 **450.9MiB**（18.3 / 108.4 / 226.3 / 97.9）与 **386.3MiB**。
  前者是每个容器各自历史峰值相加，不能当作同时占用；后者才是在场并发采样。
- **off 零知识网络请求**：知识容器日志 `health=0 / retrieve=0`（两个 profile 均为 0）；
- 并发：双用户并行 2×200；同一用户第二个请求 **429**；全程无内部错误混入；
- 取消：3 次 250ms 取消均 200/aborted，随后请求 200，槽位无泄漏；
- 知识服务断开：聊天 200 降级，`retrievalState=started` / `reason=unavailable`；
  恢复后 `retrieved=true` 且 200；
- 索引版本异常：聊天 200 降级，`retrievalState=not_started` / `health=index_mismatch`，无 500；
- OOM/重启：**0**；PocketBase 探测 p95 3.1–8.3ms；
- CPU 节流（`cpu.stat`，本轮采样）：2c2g knowledge 77 次 / 15.1s、PB 203 次 / 17.2s、
  web 33 次 / 1.8s；4c4g knowledge 19 次 / 5.4s、PB 84 次 / 5.0s、web 1 次 / 0.01s；
- 冷启动：knowledge **34.7s（2c2g）/ 6.6s（4c4g）**，含 ONNX 模型加载与正式索引打开；
  2C2G 的 0.6 CPU 上限下模型加载显著变慢，属于需要观测的容量事实。

### 说明（口径与限制）

- **本轮是独立容器配额约束下的联合运行，不是真正的父级共享 cgroup**；各容器单独设上限，
  同网络并发运行，整体预算由上限之和表达，并用 cgroup 峰值/节流与采样交叉核对。
- **不得宣称完整生产整机容量验收已通过**：2C2G/4C4G 结果只覆盖本机 Docker Desktop
  上的这一组服务与本轮负载；4C4G/独立节点部署要求继续有效。
- **81 次短时重复请求不能证明长期无内存泄漏**：只说明本轮采样窗口内无 OOM/重启、
  内存峰值趋稳；长期 soak、真实流量与 GC 行为仍需在预发/生产前复测。
- **客户端约 1.9s 与服务端指标的差异是待确认现象**：本轮只有客户端观测值，
  尚未证明根因是端口转发抖动；不将未验证的推测写成结论。性能闸门只采用服务端 metrics。
- fake provider 的首字延迟只代表本地接线，不是真实模型首字延迟。
- 历史原始实验数据保持原样（`p2f-joint-*`、`p2f-soak/*` 未改写）；本节的百分位与样本数
  由这些原始 JSON 重新计算，差异以本节和 `p2f-final-summary-2026-12-10.json` 为准。

## S1 指标严格校验

- TypeScript `sanitizeKnowledgeMetrics` 与 PocketBase `agent.pb.js` 双侧执行同一套规则：
  - 每层只允许已知键；任何额外键（含携带用户原文的 `note`）整条拒绝；
  - `mode` / `retrievalState` / `skipReason` / `health.outcome` / `retrieval.outcome` /
    `retrieval.reason` / `evidenceStatus` 必须是枚举值；
  - `networkCalls` 0–100、`status` 100–599、`hits` 0–10、证据 items 0–10、
    chars/tokens 0–100000、耗时 0–600000、并发 0–1000 / limit 1–100；
  - `maxActiveSince` / `processStartedAt` 必须是 ISO 时间串；`scope` 固定
    `process_since_start`；
  - 语义一致：`started` ⇒ retrieved=true 且非 skipped；`not_started` ⇒ retrieved=false 且 failed；
    `skipped` ⇒ skipped=true 且 skipped outcome。
- 非法指标整条丢弃，**额度结算继续完成**；单测覆盖 15 类非法值，Mock harness 覆盖 13 类，
  真实 PB 回归新增 4 类“合法字段名 + 非法值”（嵌套对象/越界/非法枚举/非法 scope），
  均验证 `knowledgeMetrics=null` 且请求行 `state=settled`。
- 合法指标仍原样持久化，可通过真实 PB 读回。

## S2 实验报告重算

本节所有百分位与样本数由原始 JSON 通过 `scripts/knowledge-joint-summary.mjs` 重新生成，
机器可读结果：`docs/audit/experiments/p2f-final-summary-2026-12-10.json`。
重点核对结果见下文“关键结果”与“说明”：81 次 soak 知识回合 p95 为 **87ms（2c2g）/
118ms（4c4g）**；故障降级最大客户端耗时 **1620.9ms（4c4g）**（对应知识回合 1375ms）；
配额之和 **1728MiB/3968MiB**；cgroup `memory.peak` 之和 **437.5/450.9MiB** 与同时采样峰值
**385.4/386.3MiB** 明确区分；本轮为**独立容器配额**下的联合运行，不是父级共享 cgroup，
不宣称完整生产整机容量验收通过，81 次短时请求也不解释为长期无内存泄漏证明。
4C4G/独立节点部署要求继续有效。

## S3 压测脚本口径（下一轮运行启用，历史数据不改写）

`scripts/lib/knowledge-bench-client.mjs` 现在分别记录：

| 字段 | 含义 |
| --- | --- |
| `clientHeadersMs` | 客户端首次收到响应头（首次响应字节） |
| `clientFirstChunkMs` | 客户端首个响应 body chunk（历史 JSON 的 `firstTokenMs` 同义） |
| `startEventMs` | SSE `start` 事件到达 |
| `firstTextDeltaMs` | 首个**非空** `text_delta` 到达 |
| `doneEventMs` | SSE `done` 事件到达 |
| `clientTotalMs` | 客户端完整响应（读到流结束） |

- 完成判定不再只看 HTTP 200：`doneSeen`、`errorSeen`、`completed` 分开记录；
  200 但无 `done`、SSE `error`、取消都不算正常完成。
- 失败/取消请求会回查真实 PB 额度请求行，记录 `settlementOf()`：
  `state` / `settleStatus` / `inputTokens` / `outputTokens`。
- 每轮记录 `codeHead`、三个镜像的 ID/创建时间、`runParams`（模式切换 = 重建 web）、
  容器生命周期（重建前/最终 `OOMKilled`/`RestartCount`/`ExitCode`）。
- **历史原始 JSON 不改写**：`p2f-joint-*` / `p2f-soak/*` 仍是旧口径（`totalMs`/`firstTokenMs`），
  汇总时以 `legacyTiming=true` 标记；新一轮才使用上述字段。
- 客户端约 1.9s 与服务端指标的差异是**待确认现象**：没有验证端口转发抖动是根因，
  不写成已证实结论；性能闸门只用服务端 metrics。

## F5 最终闸门

| 门槛 | 结果 |
| --- | --- |
| 完整知识回合新增等待 p95 ≤1500ms | ✅ 2c2g **119ms** / 4c4g **90.5ms**（soak p95 87/118ms） |
| 单轮知识网络预算 ≤1500ms | ✅ 代码预算 + 断开场景知识回合 1278/1375ms 降级 |
| 无 OOM / 非预期退出 / 持续内存增长 | ✅ 两轮 + 81 次 soak 无 OOM/重启；仅证明采样窗口内峰值趋稳，**不等于长期无泄漏** |
| 无槽位泄漏 / 重复额度结算 | ✅ 取消后恢复、真实 PB 幂等结算测试 |
| off 零知识 / shadow 不改上下文 | ✅ 知识日志 0/0；shadow 由既有单测断言上下文不变 |
| 站内页面无新增首屏知识请求 | ✅ P2-E E2E network guard |
| T1–T3（R1–R4） | ✅ |

## 未通过 / 仍需注意

1. **真实生成模型质量评测仍 BLOCKED**（P2-G 不启动；本轮 fake provider 不代表回答质量）。
2. 2C2G 通过本轮联合运行，但**不取消原 4C4G/独立节点部署要求**；4C4G 也已实测作为对照。
3. 客户端观测与服务端指标的差异（约 1.9s vs 163–232ms）是**待确认现象**；
   未证明端口转发抖动是根因，性能闸门只采用服务端 metrics。
4. 81 次 soak 中内存从 364→385.4MiB（2c2g，max 392.1）/372→391.6MiB（4c4g，max 391.9）
   后趋稳，无 OOM/重启；这是**短时间窗口**，不能解释为长期无内存泄漏证明。
5. 知识服务断开时首次检索要等 1.278–1.375s 才降级（连接失败未立即返回）；
   未超过 1500ms 知识回合预算，但可观测性上应继续观察。
6. 本轮是**独立容器配额约束下的联合运行**，不是父级共享 cgroup，也不是完整生产整机容量验收。

## 回滚

- PR #138 单批：`migrate down 1`（仅 knowledgeMetrics）；citations、历史引用、消息正文、
  额度请求行/账本全部保留（演练已验证）。
- 整体 P2-E/F：再 `down 1`（citations）仅作为整体演练。
- 代码：`git revert` 本 PR；Docker 默认 off，knowledge profile 默认关闭。

## 本轮验证

| 闸门 | 结果 |
| --- | --- |
| `npx tsc --noEmit` | 0 |
| `npm test` | **1151 passed / 37 skipped**（135 文件） |
| `npm run test:pb` | **124 passed / 0 failed** |
| 迁移演练 | **PASS**（#138 单批 `down 1`） |
| P2-E E2E | **3 passed** |
| `npm run build` | 0 |
| `npm run verify:head` | 5/5 |\n| CI | PR checks 七项全绿（以 PR 页面当前 HEAD 的 Checks 为准） |

压测脚本本轮仅做短时 smoke（1 次 off）验证新计时字段、镜像身份、codeHead、容器生命周期
与 PB 结算状态可落盘；不重跑 2C2G/4C4G 长测，正式数据仍引用既有原始 JSON。

## 边界

未合并、未部署、未进入 P3；Hybrid v4、Embedding、检索参数、20 篇正式语料未改；
未使用生产密钥；未下载/提交模型文件。
