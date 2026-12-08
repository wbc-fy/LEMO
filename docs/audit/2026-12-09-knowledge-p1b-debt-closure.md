# P1-B 六项技术债关闭证据（2026-12-09，第一轮复审后修订）

> 状态用三态：**已通过**（实现 + 自动化测试）、**部分完成**（实现但缺少真实模型/生产环境验证）、
> **阻塞**（依赖外部授权或环境）。
> 来源：`docs/audit/2026-12-09-knowledge-p1b-todo.md`。

## 汇总

| # | 条目 | 状态 | 一句话 |
| --- | --- | --- | --- |
| 1 | 真正的检索超时控制 | ✅ 已通过 | SQLite progress handler + 模型推理线程超时 + 统一 deadline |
| 2 | tokenizer 证据预算 | 🟡 部分完成 | 计数抽象与 ONNX tokenizer 接入就绪；真实模型 token 数待权重实测 |
| 3 | FTS 内容级一致性校验 | ✅ 已通过 | 行数 + 内容摘要双重校验，同数篡改可发现并重建 |
| 4 | 独立连接并发读写 | ✅ 已通过 | `query_only` 读连接 + `busy_timeout`，写事务不阻塞检索 |
| 5 | sufficient 阈值校准 | 🟡 部分完成 | 校准工具与规则已实现；阈值仍是 diagnostic 机制值 |
| 6 | 万级切片版本计算成本 | ✅ 已通过（本机合成基准） | 10k 切片版本 49/150ms；容器内 CPU/内存复测待生产环境 |

## 1. 查询超时与取消（已通过）

- `Store.retrieve_snapshot` / `hybrid_snapshot` 给连接装 progress handler（每 1000 VM 步），
  超时抛 `QueryTimeout` → 检索层转 `RetrievalTimeout` → API 503。
- **模型推理**：`_embed_query_with_deadline` 用线程池 `future.result(timeout=剩余预算)`，
  超时立即失败（`test_model_inference_timeout`）。
- 统一 deadline 覆盖 embedding + 快照 + 打分 + 截断。
- 残余：Python 线程无法强杀，超时后该线程会在后台跑完（仅 CPU 浪费，结果被丢弃）。

## 2. tokenizer 证据预算（部分完成）

- 计数抽象 `text.count_tokens()`；`OnnxEmbedder.count_tokens()` 使用模型 `tokenizer.json` 真实计数。
- 预算：单片 ≤250 token、总量 ≤1500 token；窗口先按命中词截取再按 token 截断。
- **区分**：这是 **Embedding tokenizer**（BGE 的 XLM-R tokenizer）的计数，用于决定"喂给模型多少证据"；
  **生成式 provider 的 tokenizer 完全不同**（中文 token 化比例、system prompt 计入方式都不同），
  P2 必须用真实 provider 的 tokenizer 复验 1500 token 预算与上下文上限。
- 待权重：真实 BGE tokenizer 下的 token 分布未实测。

## 3. FTS 内容级校验（已通过）

- 启动比较 `chunks` 与 `chunks_fts` 的**行数 + 内容摘要**（rowid/chunk_id/tokens 的 SHA-256）；
  不一致即全量重建，重建后复检。
- 导入/删除/重建后在同一位置更新 `fts_digest`。
- 测试：`test_fts_content_digest_detects_same_count_tamper`（行数不变、改一条 tokens，重启后重建）。

## 4. 独立连接并发读写（已通过）

- 文件库检索用新的 `query_only` 只读连接（WAL 快照）；`load_vectors` 同样独立。
- 读写连接都设 `busy_timeout=1500`，锁等待有上界。
- 测试：`test_read_connection_does_not_block_on_writer`（写事务持锁期间检索 <1s 返回）。
- 快照一致性：`test_snapshot_consistent_during_concurrent_write`（写线程 + 30 次 hybrid 检索，
  版本与命中不跨版本）。

## 5. sufficient 阈值校准（部分完成）

- `cli.py calibrate`：只在 core 上网格扫描（0.3–0.9），目标 `answered_correct − 2×false_sufficient`，
  平局偏向 0.6；regression 不参与选择。
- diagnostic 结果（HashEmbedder）：keyword/hybrid 选 **0.4**（答对 13/25、误答 0）；
  vector 全网格目标值为负 → 说明哈希向量不可用于判定，诚实记录。
- 状态为"部分完成"的原因：0.4 是机制值，真实模型 + 正式语料必须重跑并冻结；`sufficient`
  永远只是检索启发式，P2 不得单独依赖。
- 测试：`test_calibration_picks_threshold_from_core`。

## 6. 万级切片版本成本（已通过·本机合成）

- `bench-scale` 合成 10,000 切片：版本重算 **49ms（dim64）/150ms（dim512）**；hybrid **783/764ms**；
  Python 峰值 **17.8/58.0 MB**；DB 6.6/44.5 MB。
- 结论：版本计算不是瓶颈；512 维向量检索已接近 800ms 预算，超过 1 万切片按 ADR D7 评估 Qdrant。
- 测试：`test_bench_scale_reports_cost`（小规模进 CI）。
- 残余：生产/容器内 CPU 与内存限额复测（容器实测已覆盖 512m 限额下的 RSS：50.7MB current / 52.1MB peak）。

## 阻塞项（不属于六项，但影响 P1-B 验收）

| 项 | 阻塞原因 |
| --- | --- |
| 真实模型对比（BGE-small / BGE-M3） | 未获权重下载许可 |
| Core Evidence Recall@5 ≥ 85% | 需要真实模型 + 正式语料 |
| 正式语料基线 | 20 篇草案未获所有者授权 |
| unseen 最终验收集 | 需独立审查方在冻结后提供 |
