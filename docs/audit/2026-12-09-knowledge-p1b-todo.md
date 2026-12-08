# P1-B 必验项登记（2026-12-09 第二轮复审）

> 来源：PR #132 第二轮复审意见「P1-B 待办登记」。这些不是 P1-A 的遗留缺陷，
> 而是**P1-B 必须验证/实现后才能上线**的条目；P1-B 开工前逐项给出结论。
> 门禁：G1-B（[stage-gates](2026-12-08-knowledge-engine-stage-gates.md) §5）。

| # | 条目 | 现状（P1-A） | P1-B 验收判据 |
| --- | --- | --- | --- |
| 1 | **真正的检索超时控制** | 只在词元循环里检查 `time.monotonic()`；SQLite 查询本身不可中断 | 给出查询级超时/取消策略（如 `progress_handler` + 中断），800ms 预算下超时率与回收耗时实测；超时不得返回半截证据 |
| 2 | **tokenizer 证据预算** | 按字符估算（excerpt ≤240 字、总 ≤1200 字，中文≈1 token/字） | 用实际 tokenizer 计数；证据总预算 ≤1500 token 的实测分布与截断策略；与 provider 上限对齐 |
| 3 | **FTS 行数错配检测** | 只比较 `chunks` 与 `chunks_fts` 行数；同数损坏会漏检 | 行数 + 内容校验（如 chunk_id/token 哈希抽样或全量校验）；损坏时自动重建并可告警 |
| 4 | **独立连接并发读写** | 单连接 + `RLock` 串行化；并发读测试只覆盖同一连接 | 读写连接分离（WAL 下读快照）；写入不阻塞检索的并发压测；锁等待与 p95 延迟 |
| 5 | **sufficient 阈值校准** | 固定覆盖率 0.6，未用真实语料校准 | 用 core/regression 网格校准并冻结阈值；报告阈值变化对误答/拒答的影响 |
| 6 | **index_version 计算成本** | 每次写后对索引集合做全量清单哈希（当前 59 切片，毫秒级） | 万级切片下的写入延迟；必要时改增量/分段哈希，版本语义不变 |

## 其他登记（非 P1-B 验收项）

- **dry-run 语义**：CLI 已输出 `preview: "empty-db"`。它只做"空库导入预演"，
  不读取已有数据库、不预测与现有索引的差异；不要把它当变更预览。
- **正式语料基线**：授权清单为空时保持 `N/A`；草案诊断（core 20/25=80%、regression 11/12=91.7%）
  只作 P1-B 对比基线，不作验收。
- **最终验收集**：P1-B 使用语料与实现冻结后撰写的 `unseen.jsonl`（≥12 题，只跑一次）；
  `regression` 集是公开回归集，不承担最终验收。

## 关闭方式

P1-B 报告按上表逐项写「结论 + 证据（脚本/日志/数字）」，缺一项不得申请 P2-dev 之后的上线许可。


## 关闭记录（2026-12-09，P1-B）

| # | 条目 | 状态 | 证据 |
| --- | --- | --- | --- |
| 1 | 真正的检索超时控制 | ✅ 已实现 | progress handler + deadline；`test_query_timeout_interrupts_long_scan`；残余：向量矩阵不可抢占 |
| 2 | tokenizer 证据预算 | ✅ 已实现 | ONNX tokenizer 计数、250/1500 token；`test_token_budget_uses_counter` |
| 3 | FTS 内容级错配检测 | ✅ 已实现 | 行数 + 内容摘要；`test_fts_content_digest_detects_same_count_tamper` |
| 4 | 独立连接并发读写 | ✅ 已实现 | query_only 读连接；`test_read_connection_does_not_block_on_writer` |
| 5 | sufficient 阈值校准 | ✅ 已实现（机制验证） | `calibrate`；diagnostic 选择 0.4；正式阈值待真实模型/语料 |
| 6 | 万级版本计算成本 | ✅ 已测 | 10k 切片版本 49/150ms；`bench-scale`；残余：容器资源待实测 |

详见 [六项技术债关闭证据](2026-12-09-knowledge-p1b-debt-closure.md)。


## 第一轮复审（PR #134）后状态（2026-12-09）

| # | 条目 | 状态 | 证据 |
| --- | --- | --- | --- |
| 1 | 查询超时控制 | ✅ 已通过 | SQLite progress handler + 模型推理线程超时 + 统一 deadline |
| 2 | tokenizer 证据预算 | 🟡 部分完成 | 计数抽象 + ONNX tokenizer 接入；真实 token 分布待权重实测 |
| 3 | FTS 内容级校验 | ✅ 已通过 | 行数 + 内容摘要；同数篡改可发现 |
| 4 | 独立连接并发读写 | ✅ 已通过 | query_only 读连接 + busy_timeout + 快照一致性测试 |
| 5 | sufficient 阈值校准 | 🟡 部分完成 | 工具与规则已实现；0.4 仍为 diagnostic 机制值 |
| 6 | 万级版本成本 | ✅ 已通过（本机合成） | 10k 切片 49/150ms；容器 RSS 50.7MB |

三态汇总与逐项说明见 [六项技术债关闭证据](2026-12-09-knowledge-p1b-debt-closure.md)。
R1–R7 整改证据见 [第一轮复审整改](2026-12-09-knowledge-p1b-round1-remediation.md)。
