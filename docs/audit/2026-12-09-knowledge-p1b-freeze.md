# P1-B 冻结记录（2026-12-09 最终验收批次）

> 本文件把"验收报告里的参数"与"实际运行参数"绑在同一个指纹上。
> 代码单一真相源：`services/knowledge/knowledge/frozen.py`。
> 任何参数变动 → `RETRIEVAL_CONFIG_VERSION` bump → 指纹变化 → 本文件与验收报告必须同步更新。

## 1. 默认模型（已冻结）

| 字段 | 值 |
| --- | --- |
| 模型 | **`BAAI/bge-small-zh-v1.5`**（V1 默认候选） |
| commit | `7999e1d3359715c523056ef9478215996d62a620` |
| 许可 | MIT |
| 维度 | 512 |
| 池化 / 输出 | CLS + L2 / `last_hidden_state` |
| 查询指令 | `为这个句子生成表示以用于检索相关文章：`（仅查询，文档不加） |
| 截断 | 512 |
| 导出 | torch 2.6.0+cpu / opset17 / fp32 |
| revision | `bge-small-zh-v1.5-torch2.6.0-opset17-fp32-97089b2e0cca` |
| `model.onnx` SHA-256 | `54aabef568089a9ec6aa3256ae9a284c24b449df906d5fb3e3a6bdfd07ba2101` |
| `tokenizer.json` SHA-256 | `8844e2158f1473ec45388fd3187068c04dad2c3735c6eee28056a55f9aab24b2` |
| 模型大小 | 95.4 MB |

**M3 不再专项调优**：保留实验报告与本地权重（`E:\LEMO-models\bge-m3`），不申请扩容，
不作为候选；容器 512MB 下 OOM 结论保持有效。

## 2. 检索参数（已冻结，v1）

| 参数 | 值 | 说明 |
| --- | --- | --- |
| `engine_default` | `keyword` | 服务默认；切 hybrid 需 P2 评审 |
| `rrf_k` | 60 | RRF 常数 |
| `rrf_vector_weight` | 2.0 | 向量路权重（core 集调参） |
| `recall_pool` | 10 | 两路各取前 10 融合 |
| `top_k_default` / `top_k_max` | 5 / 10 | 返回与接口上限 |
| `keyword_sufficient` | 0.4 | 关键词覆盖率阈值（core 网格校准） |
| `hybrid_keyword_override` | 0.6 | 强关键词绕过向量阈值 |
| `hybrid_keyword_min` | 0.35 | 低于此覆盖率不进融合 |
| `vector_sufficient_bge_small` | 0.5628 | `min(core top-1 cosine) − 0.01` |
| `min_vector_score` | 0.25 | 候选最低余弦 |
| `excerpt_tokens` / `evidence_tokens_total` | 250 / 1500 | 证据预算（Embedding tokenizer 计数） |
| `retrieval_timeout_ms` | 800 | 含排队 + 推理 + 打分 |
| `embed_workers` / `embed_queue` | 1 / 2 | 有界执行器容量 3 |

`index_format = 2`；`preprocess = nfkc-lower-v2 / cjk-bigram-model-v2 / 500 / 80 / p1a-2`。

## 3. 配置指纹

```
retrieval_config_version = v1
retrieval_config_sha256  = 7c589a52ab7db457c8cb71298256162d5a05dfb478b4f54363422ebdbb32daf7
```

计算方式：`sha256(JSON{config_version, model(含文件哈希), params, index_format, preprocess})`。
`GET /healthz` 返回同名两个字段；机器闸门 `tests/test_p1b_frozen.py::test_frozen_params_match_runtime`
在参数漂移时直接报错。

## 4. 负例使用声明

- **负例（`tests/knowledge/eval/negative.jsonl`）从未参与任何阈值或参数选择。**
- 阈值只用 **core 集**：`min(core top-1 cosine) − 0.01`；keyword 覆盖率网格目标
  `答对 − 2×误答`，同样只用 core。
- 因此本报告中的 core 成绩是**开发集成绩**，不是独立泛化成绩；独立泛化由审查方提供的
  unseen 集（本轮未创建、未使用）判定。
- `regression.jsonl` 是公开回归集（P1-A 已跑过），仅用于回归，不承担最终验收。

## 5. 可复现材料

`docs/audit/experiments/p1b-2026-12-09/`（不含权重/密钥/私人信息）：

| 文件 | 内容 |
| --- | --- |
| `per-question-small.json` | small 三引擎逐题结果（core/regression/negative + 延迟） |
| `per-question-m3.json` | M3 同结构 |
| `consistency.json` | ONNX vs torch 参考向量一致性（min cosine） |
| `models.json` | 两模型 revision / 许可 / 维度 / 哈希 / 大小 |
| `container.json` | 512MB/1CPU 容器启动与检索（含 M3 OOM 证据） |
| `container-soak.json` | small 连续 40 次 + 并发 6 次 + 资源回收 |
| `environment.json` | 机器、Python、依赖版本、Docker |
| `manifest.json` | 上述文件 SHA-256 与"未包含内容"声明 |

脚本（工作树无关，任意 worktree 可跑）：`tools/prepare_models.py`（下载/导出/参考/一致性）、
`tools/real_experiment.py`、`tools/calibrated_experiment.py`、`tools/measure_model.py`、
`tools/container_models.py`、`tools/collect_artifacts.py`。

## 6. 状态

| 项 | 状态 |
| --- | --- |
| 代码 / 模型 / 参数 | ✅ 已冻结（本文件 + `frozen.py`） |
| 正式语料 | ⛔ 未授权（`authorizations.json` 仍为空） |
| 正式基线 | **N/A** |
| unseen 终集 | 待独立审查方提供，开发方未创建 |
| 验收门槛 | 保持不变：core Evidence Recall@5 ≥ 85%、p95 ≤ 1s、三类负例分别判定 |
