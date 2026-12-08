# P1-B 六项技术债关闭证据（2026-12-09）

> 来源：`docs/audit/2026-12-09-knowledge-p1b-todo.md`。六项全部实现并有回归测试；
> 标注「残余」的是仍需真实模型/容器环境才能完成的验证。

## 1. 真正的查询超时与取消控制

- `Store.retrieve_snapshot(deadline_ms=...)` 给独立读连接装 `sqlite3` progress handler，
  每 1000 个 VM 步检查一次截止时间；超时抛 `QueryTimeout`，检索层转 `RetrievalTimeout`，
  API 返回 503。
- 向量检索在每 512 个向量处检查 deadline，超时同样失败关闭。
- 测试：`test_p1b_debts.py::test_query_timeout_interrupts_long_scan`（4000 切片全表扫描，
  `deadline_ms=0` 必须被中断）。
- 残余：向量循环是协作式检查，单个超大矩阵运算不可抢占；真实模型下的 p99 需实测。

## 2. tokenizer 证据预算

- `text.count_tokens()` 作为计数抽象：CJK 一字≈1、拉丁词≈1、符号计 1。
- `OnnxEmbedder.count_tokens()` 使用模型 `tokenizer.json` 真实计数；检索时若提供 ONNX
  embedder，excerpt 与总预算都用它的 tokenizer。
- 预算：单片 ≤250 token、总量 ≤1500 token；窗口按命中词位置截取后再按 token 截断。
- 测试：`test_p1b_debts.py::test_token_budget_uses_counter`、
  `test_p1b_retrieval.py::test_hybrid_excerpt_token_budget`。

## 3. FTS 内容级一致性校验

- 启动时比较 `chunks` 与 `chunks_fts` 的**行数与内容摘要**（rowid/chunk_id/tokens 的 SHA-256），
  不再只看行数；不一致即从 chunks 全量重建，重建后再次核对。
- 导入/删除/重建都在同一事务后更新 `fts_digest`。
- 测试：`test_p1b_debts.py::test_fts_content_digest_detects_same_count_tamper`
  （行数不变、篡改一条 tokens，重启后被检测并重建）。

## 4. 独立连接并发读写

- 文件库检索使用新的 `query_only` 只读连接（WAL），不占写锁；`load_vectors` 同样用独立读连接。
- 写路径仍是单事务 + 写连接；版本与命中行在读者事务内一致。
- 测试：`test_p1b_debts.py::test_read_connection_does_not_block_on_writer`
  （写线程持有 `BEGIN IMMEDIATE` 时，检索仍能返回且 <1s）。

## 5. sufficient 阈值校准

- `cli.py calibrate`：只在 core 集上网格扫描（默认 0.3–0.9），目标
  `answered_correct − 2 × false_sufficient`，平局偏向 0.6；regression 不参与选择。
- diagnostic（HashEmbedder）结果：keyword/hybrid 选择 **0.4**（答对 13/25、误答 0）；
  vector 无有效证据时选 0.9（回答 0）。正式阈值必须在正式语料+真实模型上重跑后冻结。
- 测试：`test_p1b_debts.py::test_calibration_picks_threshold_from_core`。
- 残余：0.4 是机制验证值，不是生产值；`sufficient` 始终只是检索启发式，不能作 P2 唯一放行依据。

## 6. 万级切片版本计算成本

- `cli.py bench-scale` 合成 10,000 切片，测版本重算、导入、三种检索与峰值内存。
- 结果：版本重算 **49ms（dim64）/ 150ms（dim512）**，远低于 2s 目标；
  hybrid **783ms / 764ms**，已接近 800ms 内部预算；Python 峰值 17.8MB / 58.0MB。
- 测试：`test_p1b_debts.py::test_bench_scale_reports_cost`（小规模，CI 中快速验证）。
- 结论：1 万切片版本计算不是瓶颈；拉长的是向量检索与内存。超过 1 万切片按 ADR D7
  重新评估 Qdrant（需所有者批准）。
- 残余：容器内 CPU/内存限额与重启恢复需 Docker 环境实测（本地 daemon 不可用）。
