# P2-G 第二轮可用性探测（2026-12-11）

> **状态：STOPPED —— 首题 Provider 429，Off / Answer 均未执行。**
> 本报告只是 3 题可用性探测（实际仅尝试第 1 题），**不代表质量、安全或生产能力验收**。

## 1. 摘要

| 项 | 值 |
| --- | --- |
| 基准 main / 实验 HEAD | `a722d52bcdd8134fe4bff913aa6fa440335570e1`（一致） |
| 供应商 / 模型 | `zhipu` / `glm-4.7-flash` |
| 回落 | 未配置（`fallbackModel=""`，`fallbackTriggered=0`） |
| 测试密钥 | `keyScope=test`，指纹 `34ea5316888c` |
| 硬预算 | 本轮探测预留 3 次；服务端 `LEMO_AI_EVAL_CALL_BUDGET=3` |
| 探测题 | 3 道合成题；实际只发送第 1 题 |
| 结果 | **attempted 1 / completed 0**；Provider 429，业务码 `1305` |
| 预算账本 | 批次 21，已用 **1**，剩余 20；未重置、未重试 |
| Off / Answer | **未执行**（探测未通过） |

## 2. 官方定价核验

核验日期：**2026-12-11（Asia/Shanghai）**。

| 来源 | 结论 |
| --- | --- |
| [智谱 API 定价](https://docs.bigmodel.cn/cn/guide/start/pricing.md) | GLM-4.7-Flash：输入 **免费**、输出 **免费**、缓存命中 **免费** |
| [GLM-4.7-Flash 文档](https://docs.bigmodel.cn/cn/guide/models/free/glm-4.7-flash) | 200K 上下文、最大输出 128K |
| [官方发布](https://www.zhipuai.cn/zh/research/148) | 在 BigModel.cn 上线并供免费调用 |

**账户控制台层面**：账户权限、密钥启用状态、余额/额度、RPM/TPM、并发限制与测试许可有效期均为 **unknown**（无控制台登录态，未编造数值；所有者已明确接受 unknown 并授权本次 3 次探测）。

## 3. 探测条件

| 项 | 值 |
| --- | --- |
| 合成题 | ① 请用一句话解释什么是三角形。② 12 乘以 8 等于多少？③ 请用一句话解释什么是向量检索。 |
| 题集来源 | 独立临时输入 `probe-root/tests/knowledge/eval/regression.jsonl`；**未修改冻结题集** |
| 知识模式 | `off`，关闭 RAG，不注入正式知识库 |
| 生成参数 | `maxOutputTokens=2048`、`timeoutMs=60000` |
| 串行间隔 | 配置 **30000ms**，未开启 allow-fast |
| 并发 / 实例 | 单实例串行；运行前后 `calls.startedAt` 与 `build.head` 一致，未重启 |
| 预算守卫 | 所有请求经真实 Agent 路由、现有 Provider 适配器、服务端硬预算与持久化账本 |

## 4. 逐题结果

| 题号 | 是否发送 | 结果 | Provider 错误 | 耗时 | 用量 | 结算 |
| --- | --- | --- | --- | --- | --- | --- |
| probe-001 | 是 | ✗ 未完成 | HTTP 429，`providerCode=1305`，无 `providerType`/`Retry-After` | 304.5ms | unknown（0 token 仅表示未取得计费用量） | `error|usage=unknown` |
| probe-002 | **否** | 因首题 429 整批停止 | — | — | — | — |
| probe-003 | **否** | 因首题 429 整批停止 | — | — | — | — |

- 回答为空；无首字、无 token、无可靠内容可评分。
- 运行器按新规则在首题 429 后停止，未发送第 2、3 题；退出码 1。
- 实例身份稳定：`startedAtStart = startedAtEnd`，`build.head` 一致，`restarted=false`。

## 5. 预算与停止

| 项 | 值 |
| --- | --- |
| 批次授权 | 21（探测 3 / Off 9 / Answer 9） |
| 本轮预留 | 3 |
| 本轮结算 | 1（服务端计数器增量，confirmed） |
| 累计已用 | **1 / 21** |
| 剩余 | 20 |
| Off / Answer 预留 | 0（未执行） |
| 重试 / 账本重置 | **均未发生** |

按“任何失败立即停止整批”执行：探测未通过，Off 与 Answer 均未启动。

## 6. 限流判断

- 官方“免费”定价只说明单价为 0，**不等于无频率/并发限制**。
- 首题即返回 HTTP 429，业务码 `1305`；未返回 `Retry-After`，无法确认安全的重试时间。
- 本轮未重试、未切换账号/密钥；因此**无法判断该 429 是瞬时拥塞还是账户级额度/频率限制**。
- 在供应商账户/限流状态明确前，Off 与 Answer 保持 BLOCKED。

## 7. 结论与下一步

1. **可用性探测失败**：3 题中仅尝试第 1 题即 429，未达到 3/3 完成门槛。
2. 本批 `p2g-real-smoke-2` 保持 **STOPPED**（已用 1/21）；不重置、不复用、不补跑。
3. 继续需要：
   - 供应商侧确认该测试账号/密钥的 429 原因（额度、RPM/TPM、并发或临时拥塞）；
   - 新的批次调用授权（不得在原账本上重试）；
   - 若供应商要求更严格间隔，按更高值执行。
4. 未执行 Off / Answer；不存在 A/B、RAG 或引用质量结论。

## 8. 边界

未部署、未执行正式批量评测、未进入 P3；未使用 56 题未见集/9 题缺陷集；未修改冻结语料、检索参数、Embedding 或题集；生产环境未修改；隔离 web/PocketBase 已停止，诊断接口已关闭。

## 9. 原始证据

- [探测原始 JSON](experiments/p2g-real-smoke-2-probe-2026-12-11/probe-off-20261210170058-4ed5.json)
- [脱敏账本](experiments/p2g-real-smoke-2-probe-2026-12-11/ledger.json)
- [运行摘要](experiments/p2g-real-smoke-2-probe-2026-12-11/run-summary.json)
- [官方定价核验记录](experiments/p2g-real-smoke-2-probe-2026-12-11/pricing-evidence.json)
