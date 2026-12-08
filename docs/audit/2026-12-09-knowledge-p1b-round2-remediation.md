# P1-B 第二轮收尾（S1–S3）整改证据（PR #134）

> 范围：只做复审要求的三个小范围收尾 + 真实模型实验；不接 Agent、不调生成式模型、
> 不用生产密钥、不启用生产 profile、不部署、不合并。
> 真实模型实验结果见 [真实模型实验报告](2026-12-09-knowledge-p1b-real-models.md)。

## S1 RRF 融合丢分

**问题**：融合时把两路原始评分覆盖成 RRF 排序分，命中片段只能看到 ~0.01 的融合分，
无法判断"这条到底关键词命中强还是语义命中强"，也无法做后续校准。

**修复**：

- `Candidate` / `Hit` / `HitOut` 增加 `keyword_score`、`vector_score`、`rank_keyword`、`rank_vector`；
  `score` 只保留融合排序分（并有注释说明它不是置信度）。
- `_rrf()` 在融合前记录两路原始分与名次；`setdefault` 保证同名片段合并时两路分都保留。
- keyword / vector 单引擎也分别写回自己的原始分（`score == keyword_score` / `vector_score`）。
- 加权 RRF：`RRF_VECTOR_WEIGHT=2.0`（真实模型向量召回 92% vs 关键词 80%，未加权时关键词噪声会挤掉向量命中）。
- hybrid 只融合覆盖率 ≥ `HYBRID_KEYWORD_MIN=0.35` 的关键词候选（0.2 覆盖率的噪声实测会挤掉 rank4 向量命中）。

**测试**：`test_p1b_s1_s3.py::test_rrf_keeps_both_raw_scores`、
`test_rrf_preserves_coverage_and_semantic`、`test_keyword_and_vector_engines_expose_scores`。

**效果**：hybrid core 从 84%（未加权 RRF）提升到 **92%**，与 vector 持平。

## S2 模型推理执行器

**问题**：每次调用新建 `ThreadPoolExecutor`，连续超时会不断创建线程；且"响应超时"与"推理取消"
混为一谈。

**修复**：

- 改为**模块级共享有界执行器**：`KNOWLEDGE_EMBED_WORKERS`（默认 1）+
  `BoundedSemaphore(workers + queue)`（`KNOWLEDGE_EMBED_QUEUE` 默认 2）；
  排队超时 → `rejected`，不再堆积后台任务。
- 区分两种结果并计数：`future.cancel()` 成功 → `cancelled`（真正取消，未开始执行）；
  已在执行 → `timeouts`（只停止等待，推理会在后台完成并释放槽位）。
- 错误文案区分两种情形；`embed_stats()` 暴露 `submitted/completed/timeouts/cancelled/rejected`。

**测试**：`test_bounded_executor_rejects_when_queue_full`（连续 3 次超时后必有拒绝/超时，不无限堆积）、
`test_repeated_timeouts_release_slots`（5 次超时后槽位释放、正常请求仍可完成）、
`test_timeout_distinguishes_cancel_vs_wait`（cancelled 与 timeouts 分开计数）。

## S3 授权降级顺序与不重启撤销

**问题**：`cmd_import` 先加载模型再降级；模型加载失败时旧索引仍保持 `ok`，会继续对外提供
未经重新确认的知识。

**修复**：

- 非 dry-run 导入顺序改为：**先 `degraded`（原因"导入开始：等待模型与授权重新校验"）→ 加载模型 →
  解析清单 → 对账 → 完整成功才恢复 `ok`**。
- 模型加载失败：再写一次 `degraded`（原因"模型加载失败：…"）后抛错，CLI 退出码 2，索引保持不可用。
- 降级标记不依赖模型加载（`_mark_auth_degraded` 直接读 meta 的 model 后开库）。
- 服务不重启撤销：检索每次都从 `hybrid_snapshot()` 的新读事务取授权健康与文档状态，
  所以重新导入（撤销）后**无需重启**即可生效。

**测试**：`test_model_load_failure_keeps_index_degraded`（模型目录缺失 → exit 2 + degraded +
原因含"模型加载失败"）、`test_revoke_without_service_restart`（TestClient 常驻，撤销后同一进程
再次检索不再返回该来源）、`test_incomplete_import_keeps_degraded`、
`test_dry_run_keeps_auth_state`。

## 真实模型实验（摘要）

| 项 | 结果 |
| --- | --- |
| 一致性 | small / M3 ONNX vs torch 参考：min cosine **0.9999999** |
| core Evidence Recall@5 | keyword 80%；small vector/hybrid **92%**；M3 vector/hybrid **92%** |
| regression | small 91.7%；M3 **100%** |
| 负例 | small 20/20；M3 17/20（3 条语义近邻） |
| 延迟 p95（59 切片） | small 32ms；M3 248ms；800ms 预算下超时率 0% |
| RSS | small 218MB / 峰值 224MB；M3 1.50GB / 峰值 1.57GB |
| 容器 512MB/1CPU | small ✅（cgroup peak 229.7MB）；**M3 ❌ OOMKilled 137** |

## 验证

| 闸门 | 结果 |
| --- | --- |
| Python | **153 passed / 8 skipped**（含 S1–S3 新增用例） |
| 真实模型 | 两模型下载 → ONNX → 参考一致性 → 三引擎 → 资源 → 容器，全部实测 |
| CI | 见 PR checks |

## 仍未完成

1. **正式语料授权**：20 篇草案未批准 → 正式基线 N/A；取得后需按同口径重跑三种引擎。
2. **M3 生产可行性**：512MB 容器 OOM；需 ≥2GB，当前生产 2C2G 不可行（不申请扩容，仅记录）。
3. **M3 的 3 条负例**：语义近邻问题，需意图层或来源类型门槛（P1-B 复审决定是否纳入下一轮）。
4. **unseen 终集**：由独立审查方在冻结后提供，本轮未创建/未使用。
