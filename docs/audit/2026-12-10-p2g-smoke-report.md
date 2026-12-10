# P2-G 首次真实 Smoke 小样本报告（2026-12-10，运行 1）

> **状态：STOPPED —— Off 组 0/8 完成，Answer 组未执行。**
> 本次 Off 组只执行 8 道公开回归题 × 1 轮（Answer 组未执行）；**属于小样本 Smoke，不代表完整质量验收，不能用于验收结论**。
> 停止原因：Provider HTTP 429（7/8）+ 一次 60 秒客户端超时，按所有者规则整批停止；未重试、未重置账本。

## 1. 摘要

| 项 | 值 |
| --- | --- |
| 基准 main SHA | `bbbbba3dbf75f2f860d4608640cc92fafff38693` |
| 实际实验代码 HEAD | `bbbbba3dbf75f2f860d4608640cc92fafff38693` |
| 供应商 / 模型 | `zhipu` / `glm-4.7-flash` |
| 回落 | 未配置（`fallbackModel` 为空，`fallbackTriggered=0`） |
| 测试密钥 | `keyScope=test`，指纹 `34ea5316888c`（所有者提供） |
| 知识模式 | `off`（知识服务未收到任何 `/retrieve` 请求） |
| Agent 请求 | 8（held-001…held-008，顺序不变，`repeat=1`） |
| 完成 / 失败 | **0 / 8** |
| Provider HTTP 调用 | **8**（primary 8 / fallback 0 / rateLimited 7 / transport 0） |
| 预算账本 | 授权 18，已用 **8**，剩余 10；本组预留 9 已结算为 8 |
| Answer 组 | **未执行**（Off 组未通过进入门槛） |
| 结论 | 无法进行正确性/引用/A-B 评分；不构成质量结论 |

## 2. 实验身份与条件

| 项 | 值 |
| --- | --- |
| 运行档位 | 真实（`--mode real`），隔离 web + 隔离 PocketBase + 真实智谱 |
| 单实例 | 一个 web 实例；8 题串行；组内未重启 |
| 生成参数 | `maxOutputTokens=2048`、`timeoutMs=60000` |
| 代理 / 供应商地址 | `open.bigmodel.cn`（运行器白名单） |
| 正式索引（预检核验） | `formal`、`auth_health=ok`、20 docs / 59 chunks / 59 vectors |
| 索引版本 | `idx2.bge-small-zh-v1.5-torch2.6.0-opset17-fp32-97089b2e0cca.38461df4.27fa725384142536` |
| 检索配置 | Hybrid v4，`retrieval_config_sha256=fbcaa872c8350b23b87d30248967da2844c5f6c7cb53ea942b04df460d43f601` |
| 知识参数 | TopK=5、客户端 1500ms、服务内部 800ms（固定未改） |
| 健康诊断 | 运行前后各一次，`identity.verified=true`、`head` 一致、预算上限 9 一致 |

Off 组没有知识检索网络请求：知识服务日志在运行窗口内只有 `/healthz`，没有 `/retrieve`。

## 3. 逐题结果

`completed=false` 表示没有拿到完整回答；HTTP 200 是 SSE 外壳的状态，实际 Provider 结果为 429/超时。

| 题号 | 完成 | 失败原因 | 首字 | 总耗时 | 用量 | 知识状态 | Provider 调用 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| held-001 | ✗ | HTTP 429「免费模型额度繁忙，请稍后再试」 | — | 346.9ms | unknown | skipped/off | primary 1 / fallback 0 |
| held-002 | ✗ | HTTP 429「免费模型额度繁忙，请稍后再试」 | — | 123.5ms | unknown | skipped/off | primary 1 / fallback 0 |
| held-003 | ✗ | HTTP 429「免费模型额度繁忙，请稍后再试」 | — | 123.7ms | unknown | skipped/off | primary 1 / fallback 0 |
| held-004 | ✗ | HTTP 429「免费模型额度繁忙，请稍后再试」 | — | 365.2ms | unknown | skipped/off | primary 1 / fallback 0 |
| held-005 | ✗ | HTTP 429「免费模型额度繁忙，请稍后再试」 | — | 260.0ms | unknown | skipped/off | primary 1 / fallback 0 |
| held-006 | ✗ | HTTP 429「免费模型额度繁忙，请稍后再试」 | — | 249.5ms | unknown | skipped/off | primary 1 / fallback 0 |
| held-007 | ✗ | HTTP 429「免费模型额度繁忙，请稍后再试」 | — | 308.7ms | unknown | skipped/off | primary 1 / fallback 0 |
| held-008 | ✗ | 60 秒超时「小乐开了个小差，请重试」 | — | 60,401.4ms | unknown | skipped/off | primary 1 / fallback 0 |

- 8 条回答均为空；无任何 token、引用或可评分内容。
- held-008 的 60.4 秒是客户端超时；其余 7 条在 0.12–0.37 秒内即被 Provider 429 拒绝。

## 4. 预算与账本

| 项 | 值 |
| --- | --- |
| 账本 | `batchId=p2g-real-smoke-1`，`authorizedProviderCalls=18`，`used=8`，剩余 10 |
| 本组预留 | 9（运行前占账） |
| 本组结算 | 8（服务端计数器增量，confirmed） |
| 服务端预算 | 上限 9，已用 8，剩余 1，`blocked=0` |
| Answer 组预留 | **未发生**（未执行） |
| 账本重置 | **未发生** |
| 自动重试 | **未发生** |

账本原件脱敏副本：[`ledger.json`](experiments/p2g-real-smoke-2026-12-10/ledger.json)。

## 5. 失败证据与异常

- **Provider 429 × 7**：服务端 `rateLimited=7`，应用层返回「免费模型额度繁忙，请稍后再试」。
- **客户端超时 × 1**：held-008 在 60,000ms 上限处超时，返回「小乐开了个小差，请重试」。
- **用量不可确认 × 8**：PocketBase `agent_usage_requests` 8 行全部为 `settled / error|usage=unknown`，token 计数 0；这不等于 0 消耗，而是没有取得计费用量。
- **无回落**：`fallbackTriggered=0`，`fallbackCalls=0`，`fallbackModel` 为空。
- **无工具调用**：`toolCalls=0`；没有工具追加生成。
- **无知识请求**：Off 组知识服务日志只有健康检查，没有 `/retrieve`。
- **组内未即时中断（工具限制）**：运行器在单组循环中不会因 429 立刻 abort；7 个 429 在约 2 秒内顺序返回，第 8 个等待 60 秒超时后运行才结束。发现 429 后**没有进入 Answer 组**、没有重试、没有重置账本。这是本轮暴露的停止条件执行偏差，记录备审。
- **运行器退出码为 0**：结果为 `requests=8 completed=0`，但运行器没有把“0 完成”判为失败；本批停止依赖所有者停止条件与人工核对，而不是退出码。复审时应把该缺口与“429 不即时 abort”一并评估。

## 6. 正确性、引用、延迟与费用

| 维度 | 结果 |
| --- | --- |
| 正确性（人工） | **无法评分**：无回答；逐题标记“未产出/待审查”，未填写通过 |
| 引用支持性 | **无数据**：Answer 组未执行；Off 组按设计不引用 |
| A/B 对比 | **无数据**：Answer 组未执行，无法比较 RAG 增益 |
| 首字延迟 | 全部无首字 |
| 总耗时 | 429 请求 0.12–0.37s；held-008 60.4s（超时） |
| RAG 附加耗时 | 无（Off 组；Answer 未执行） |
| Token 用量 | 未取得（usageState=unknown）；0 仅表示无计费用量返回，不应当作确认的 0 消耗 |
| 费用 | 免费档；单价按 0 填写；估算 0 元；无付费回落。实际以供应商账单为准 |

## 7. 免费档与许可核验

- 所有者已在授权中确认六项（测试 Key、测试用途许可、文档外发、GLM-4.7-Flash 免费档、费用预算、18 次调用上限）。
- 本地没有供应商侧“免费档”书面凭证；本轮观察到的 429 与免费档限流现象一致，但**不能据此独立证明**账号档位或额度。
- `keyScope=test` 是配置声明；指纹 `34ea5316888c` 由所有者提供的测试密钥计算，仓库中没有可对照的历史授权指纹记录。
- 建议 independent review 时补充供应商免费档/限流额度凭证。

## 8. 结论与下一步

1. **Off 组失败，Answer 组不执行**；本批按规则停止。
2. **不重置账本、不重试、不补跑**。当前 `used=8/18`，剩余 10；在现有授权内无法同时重跑 off（需预留 9）和 answer（需 9），因此**不能在原账本上重试**。
3. 如需继续，必须由所有者**新建批次并重新授权预算**，同时确认：
   - 测试账号的免费档额度/限流是否已恢复或需要调整；
   - 是否允许新一轮 18 次调用；
   - 是否仍要求“组内 429 立即中断”（本轮已记录运行器不会即时 abort）。
4. 本次不产生任何质量/安全/引用验收结论。

## 9. 边界

- 未部署、未执行 1233 次正式批量评测、未进入 P3；
- 未使用 56 题未见集、未启动 9 题历史缺陷专项；
- 生产环境未修改；隔离 web、PocketBase、知识服务均已停止；诊断接口已随 web 停止而关闭。

## 10. 原始证据

- Off 组原始结果：[`a-off-20261210144955-cc25.json`](experiments/p2g-real-smoke-2026-12-10/a-off-20261210144955-cc25.json)
- 脱敏账本：[`ledger.json`](experiments/p2g-real-smoke-2026-12-10/ledger.json)
- 机器可读摘要：[`run-summary.json`](experiments/p2g-real-smoke-2026-12-10/run-summary.json)
