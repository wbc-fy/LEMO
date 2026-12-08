# P1-B 第一轮复审整改证据（PR #134 · R1–R7）

> 范围：仅修 R1–R7，不扩大 P1-B 范围；不接 Agent、不调生成式模型、不用生产密钥、
> 不启用生产 profile、不部署、不合并。模型权重与正式语料仍未授权。

## R1 CLI 向量导入链路

**问题**：`cmd_import` 没把 embedder 传给 `import_authorized`，导入只写切片不写向量；
三引擎诊断的 `vector 0%` 被错误归因于模型能力。

| 修复 | 位置 |
| --- | --- |
| `cmd_import` 解析 embedder 并传入导入器 | `cli.py::cmd_import` |
| 启用模型时校验**切片数 = 有效向量数 + 维度 + 模型版本** | `store.assert_vector_consistency()`；`_open_store(require_vectors=True)` 与 `create_app` 都调用 |
| 子进程端到端测试：CLI 导入 → 向量数检查 → 重启（新进程）→ vector 查询 → hybrid 查询 → 修改 → 删除 → 撤销 | `tests/test_p1b_round1.py::test_cli_vector_import_restart_query_update_delete_revoke` |

**结果**：59 切片 / 59 向量，`vector` core 召回 **8/25 = 32%**（不再是 0%）。旧结论已废弃，
新报告见 [实验报告](2026-12-09-knowledge-p1b-experiment.md)。

## R2 真实模型推理契约

| 项 | 实现 |
| --- | --- |
| CLS pooling | 取 `last_hidden_state[:,0]` 后 L2 归一化（BGE 参考实现）；`pooling=mean` 需在 MANIFEST 显式声明 |
| 查询指令 | `embed_query` 前置 `query_instruction`（BGE-zh 官方「为这个句子生成表示以用于检索相关文章：」） |
| 文档编码 | `embed_documents` 只用 `document_prefix`，**不加查询指令** |
| 输出节点 | 优先 MANIFEST `output`（`last_hidden_state` / `sentence_embedding`），取不到退回首个输出；二维输出视为已池化 |
| 维度与归一化 | 输出维度必须等于 `MANIFEST.dim`；`normalize=true` 时 L2 归一化并校验 NaN/零向量 |
| 指纹 | `name + export_version + pooling + output + query_instruction + document_prefix + max_length + normalize + dim + 每个文件 SHA-256` → revision |
| 路径边界 | 拒绝绝对路径、`..`、符号链接、越界 realpath；只允许 MANIFEST 登记的文件 |
| 正式模式禁用 HashEmbedder | `cli.main`（formal + hash → exit 2）与 `create_app`（抛 `EmbeddingError`） |

**测试**：`tests/test_p1b_embedding_contract.py`（8 例）用确定性假 session/tokenizer 断言
CLS/mean pooling 与参考实现逐元素一致、查询指令只加查询、文档前缀、指纹随权重/配置变化、
维度不符拒绝、绝对/上级路径拒绝。

**未完成（BLOCKED）**：真实权重未授权 → 与官方参考实现的**向量一致性**测试尚未执行；
脚本与验收口径已冻结，见 [嵌入契约报告](2026-12-09-knowledge-p1b-embedding-contract.md)。

## R3 混合检索快照一致性

- 新增 `Store.hybrid_snapshot()`：**授权健康、关键词候选、向量候选、`index_version`
  在同一个读事务里读取**；授权非 ok 时在同一事务内直接抛 `IndexUnavailable`。
- 检索层改为单次 `hybrid_snapshot()`，不再分别调用 `assert_retrieval_allowed()` + 两次查询。
- **测试**：`test_p1b_round1.py::test_snapshot_consistent_during_concurrent_write`
  —— 独立线程持写事务插入新文档，同时 30+ 次 hybrid 检索；断言"看到新切片 ⇒ 版本是写入后版本"、
  "没看到 ⇒ 版本属于写入前/后"，不出现跨版本结果。
- 独立只读连接 + `busy_timeout=1500`（写连接同），锁等待有上界。

## R4 检索质量

| 项 | 实现 |
| --- | --- |
| 向量最低相关性 | `MIN_VECTOR_SCORE=0.25` 以下直接丢弃（可用 `KNOWLEDGE_MIN_VECTOR_SCORE` 覆盖），避免低相关切片冒充证据 |
| 型号信号 vs conflict 顺序 | 先在**未过滤**的候选上判冲突，再按信号过滤；修复"过滤成空集→误判无资料" |
| 带/不带分隔符反例 | `RG-18` / `RG 18` / `rg18` 三种写法都归一为同一信号；`test_near_model_separators_do_not_leak` 覆盖 |
| sufficient 依据 | 关键词覆盖率 **或** 向量余弦；**不使用 RRF 分数**（有单测断言 RRF 量级 ~0.01） |
| 真实非空向量索引下的负例/校准 | 见实验报告 §3–§4：keyword 18/20、vector 20/20、hybrid 18/20；校准 keyword/hybrid=0.4、vector 全网格为负（诚实报告） |

## R5 授权健康

| 要求 | 实现 |
| --- | --- |
| 降级不依赖模型加载 | `_mark_auth_degraded` 直接用 sqlite3 读 meta 的 model，再构造 Store；不加载 embedder |
| 导入/对账未完成禁止检索 | `import_authorized` 开始时先置 `degraded`（"导入与对账进行中"），**全部成功**（无 schema 错误、无 failed）才恢复 `ok` |
| 异常中止保持不可用 | 失败项或 schema 错误 → 保持 `degraded` 并写原因 |
| 清单哈希与解析同一份字节 | 新增 `load_authorizations_bytes()`；CLI 只读一次 `read_bytes()`，哈希与解析共用 |
| dry-run 不改库/不改授权 | dry-run 走 `:memory:` 且不调用 `set_auth_health`；`test_dry_run_keeps_auth_state` 断言版本与健康不变 |

## R6 Docker 实际运行

| 要求 | 实现 |
| --- | --- |
| 容器内仓库根定位 | `_detect_repo_root()`：优先 `LEMO_REPO_ROOT`，否则向上找 `docs/help` |
| 语料挂载契约 | compose 只读挂载 `./docs/help:/app/docs/help:ro`，并设 `LEMO_REPO_ROOT=/app`、`KNOWLEDGE_MODE=formal`、`KNOWLEDGE_NAMESPACE=docs/help` |
| healthcheck 校验响应体 | Dockerfile 与 compose 都解析 JSON 并要求 `status == "ok"`，非 200 或 degraded 均判 unhealthy |
| 真实容器生命周期 | `tests/test_p1b_container.py`：启动 → healthz → 容器内导入 → 重启 → 查询 → 撤销+重启 → 清单损坏（degraded+503）→ 恢复 → 查询恢复 |
| RSS/cgroup | 读容器 `/sys/fs/cgroup/memory.current` 与 `memory.peak`：**50.7 MB / 52.1 MB**（512m 限额） |

本机 Docker Desktop 29.2.1 上该用例**实际通过**（不是 skip）。

## R7 技术债收尾

| 债务 | 状态 | 说明 |
| --- | --- | --- |
| 模型推理超时 | ✅ 新实现 | `_embed_query_with_deadline`：线程池 + `future.result(timeout)`，超时抛 `RetrievalTimeout`（`test_model_inference_timeout`） |
| SQLite 读取超时 | ✅ | progress handler（查询中每 1000 步检查）+ `busy_timeout=1500` |
| 锁等待 | ✅ | 写/读连接都设 `busy_timeout=1500`；只读连接 `query_only` |
| 完整请求超时 | ✅ | `RETRIEVAL_TIMEOUT_MS=800` 覆盖"embedding + 快照 + 打分 + 截断"，各阶段共享同一 deadline |
| 两种 tokenizer 预算区分 | ✅ 已记录 | 证据预算是 **Embedding tokenizer**（`tokenizer.json`）计数，≤250/片、≤1500/次；生成式模型 tokenizer 完全不同，P2 必须用真实 provider tokenizer 复验上下文 |
| 六项债务报告三态 | ✅ 已改 | [债务关闭报告](2026-12-09-knowledge-p1b-debt-closure.md) 改为"已通过/部分完成/阻塞" |

## 验证

| 闸门 | 结果 |
| --- | --- |
| Python | **144 passed / 8 skipped**（skip 均为 Windows 链接能力或容器缺失时的显式分支） |
| 容器用例 | 本机真实执行通过（cgroup 见上） |
| TS / 构建 | `tsc --noEmit`、评测集结构闸门、`next build` 见 PR |
| CI | 见 PR checks（含 `docker build`） |

## 仍未完成（需所有者批准）

1. **模型权重下载与许可**：BGE-small-zh-v1.5 / BGE-M3 未下载；真实向量一致性、模型对比、
   ≥85% 目标全部 BLOCKED。需明确批准后按 [模型实验清单](2026-12-09-knowledge-p1b-model-comparison.md) 执行。
2. **正式语料授权**：20 篇草案未批准，正式索引不得写入；正式基线 N/A。
3. **unseen 题集**：由独立审查方在冻结后提供，本轮未创建/未使用。
