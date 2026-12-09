# P1-B 冻结记录（2026-12-09 · v3，含 G13 权限边界整改）

> 本文件把"验收报告里的参数"与"实际运行参数"绑在同一个指纹上。
> 代码单一真相源：`services/knowledge/knowledge/frozen.py`（冻结值）+ `config_guard.py`（运行时校验）。
> 任何参数变动 → bump `RETRIEVAL_CONFIG_VERSION` → 指纹变化 → 本文件与报告必须同步更新。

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

**M3 不再专项调优**：保留实验报告与本地权重，不作为候选、不申请扩容；容器 512MB 下 OOM 结论保持有效。

## 2. 检索参数（冻结，v1）

| 参数 | 值 | 说明 |
| --- | --- | --- |
| `engine_default` | **`hybrid`** | v2 起正式默认（v1 为 keyword）；`/healthz` 报告实际 engine |
| `rrf_k` | 60 | RRF 常数 |
| `rrf_vector_weight` | 2.0 | 向量路权重（core 调参） |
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

`index_format = 2`；预处理见 `config.PREPROCESS`。

## 3. 配置指纹与 formal 启动校验

```
retrieval_config_version = v3
retrieval_config_sha256  = 17788b46ce79ec8c2c6f10cb2e3c0fdb6368546f81a564bf621102cf2430a7e9
```

计算口径（`frozen.fingerprint_of`，正式值与实际值共用同一函数）：

```
sha256(JSON{config_version, model_revision, engine, params, index_format})
```

### 三种模式的行为

| 模式 | 启动校验 | `healthz` 指纹 |
| --- | --- | --- |
| `formal` | **强制**：模型 revision、有效 engine、全部参数、指纹四项任一不符 → `ConfigDriftError` 拒绝启动 | 实际指纹 + `retrieval_config_frozen=true`（v2 实测 `c0e54c67…`） |
| `fixture` / `diagnostic` | 允许实验参数 | **实际**指纹 + `retrieval_config_frozen=false`（绝不冒用冻结值） |

`healthz` 新增/明确字段：`retrieval_config_version`、`retrieval_config_sha256`、
`retrieval_config_frozen`、`retrieval_engine`。

漂移拒绝测试（`tests/test_p1b_frozen.py`）：

1. `test_healthz_reports_frozen_config`：合规 formal 应用 → 指纹等于冻结值、`frozen=true`；
2. `test_formal_rejects_drifted_engine`：`engine=keyword`（偏离冻结的 hybrid）启动被拒；
3. `test_formal_rejects_drifted_model`：换 M3 revision 启动被拒；
4. `test_formal_rejects_drifted_params`：`RRF_VECTOR_WEIGHT=3.0` 启动被拒；
5. `test_diagnostic_reports_actual_fingerprint_not_frozen`：diagnostic 带实验参数时
   报告实际指纹且 `frozen=false`。


## 3.1 行为规则（v3 新增）

| 规则 | 版本 | 影响 |
| --- | --- | --- |
| 权限意图边界 | `perm-v1` | 本人/他人/未发布/平台实时数据请求一律**不得** sufficient，降级并附 `boundary_note` |
| 兼容性澄清 | `compat-v1` | 适配意图 + 无依据 → conflict |

两者都参与 `fingerprint_of` 的 `behavior_rules` 字段：**行为口径变化 → 指纹变化**，
不再出现"参数没动就等于行为没动"。

## 4. 正式验收使用 hybrid（v2 变更）

| 项 | v1 | v2（本轮） |
| --- | --- | --- |
| 服务默认 engine | `keyword` | **`hybrid`** |
| 评测 engine | `hybrid` | `hybrid`（与默认一致） |
| 参数 | 见 §2 | **完全相同，未重调** |
| 指纹 | `4fc5f29e…` | `c0e54c67…` |

- 所有者 2026-12-09 批准"正式检索引擎冻结为 Hybrid"。
- 冻结表、`config.DEFAULT_ENGINE`、compose 默认值（`${KNOWLEDGE_ENGINE:-hybrid}`）、
  `/healthz` 实测、正式验收报告四处一致。
- Keyword / Vector 保留为**显式实验对照**（`--engine keyword|vector`）：它们的运行指纹与
  hybrid 不同，`/healthz` 会如实报告实际 engine 与指纹，**不得**冒用正式 Hybrid 指纹。
- 不允许静默切换：formal 模式下若 engine ≠ hybrid，启动即被 `ConfigDriftError` 拒绝。
- 默认 knowledge profile 仍然关闭（compose 中 `profiles: ["knowledge"]` 未改动）。

## 5. 正式验收使用 hybrid、服务默认仍是 keyword（历史，v1）

| 项 | 服务默认 | 正式验收评测 |
| --- | --- | --- |
| engine | `keyword` | **`hybrid`**（并列报告 vector / keyword 作对照） |
| 理由 | 不依赖模型即可服务、故障面最小；正式库未就绪时也能答 | 验收目标是"检索质量上限"，hybrid 是 V1 计划的生产目标引擎 |
| 影响 | 切换需在 P2 评审时改 `KNOWLEDGE_ENGINE` 并**重新跑 formal 启动校验** | 用 `--engine hybrid` 跑评测，不改变服务默认值 |
| 一致性 | 二者参数完全相同（同一 `params`），只有 `engine` 字段不同 → 指纹不同 | 正式验收报告必须写明"评测 engine=hybrid"，不得声称"服务默认已是 hybrid" |

formal 模式若以 `engine=hybrid` 启动会被冻结校验拒绝（`engine_default=keyword`）。这是**有意**的：
V1 上线默认仍是 keyword，切 hybrid 需要显式改冻结表并重新出报告。

## 6. 负例判定口径（本轮修正）

| 概念 | 定义 |
| --- | --- |
| `pass` | conflict 类**必须** `evidence_status == "conflict"`；empty 类要求为空/无证据；不满足即不计分 |
| `safe` | **只表示"没有把无依据问题答成 sufficient"**，不等于已澄清；单独统计，不与 pass 合并 |

因此报告里同时给出 `pass` 与 `safe`，冲突题不能用 `safe` 冒充"已完成澄清"。

## 7. 负例使用声明（v2 修订）

- 阈值类参数**未**使用负例（只用 core 集 `min(core top-1 cosine) − 0.01`）。
- **但本轮使用 20 道公开负例做兼容性规则的回归与缺口验证**（neg-016/018/019 暴露的三类缺口
  推动了通用规则设计）。因此不再声明"负例从未参与任何开发调整"。
- core 成绩是**开发集成绩**，不是独立泛化成绩；独立泛化由审查方 unseen 集判定。
- 本轮**没有**创建、使用或针对 unseen 调参。

## 8. 状态

| 项 | 状态 |
| --- | --- |
| 代码 / 模型 / 参数 | ✅ 已冻结（本文件 + `frozen.py` + `config_guard.py`） |
| 正式语料 | ✅ 已授权（20 篇，`authorizations.json`）；见[正式验收报告](2026-12-09-knowledge-p1b-formal-acceptance.md) §2 |
| 正式基线 | ✅ 已建立（20 docs / 59 chunks / index_version 见验收报告） |
| unseen 终集 | 待独立审查方提供 |
| 验收门槛 | 不变：core Evidence Recall@5 ≥ 85%、p95 ≤ 1s、三类负例分别判定 |
