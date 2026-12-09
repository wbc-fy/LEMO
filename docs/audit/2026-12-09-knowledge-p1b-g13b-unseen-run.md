# G13-b 第二轮独立验收执行记录（2026-12-09）

> 本轮**只执行测试与收集证据**：不判分、不试跑、不针对题集整改。
> 判分由独立审查方按 24 道原题的标准答案完成。

> **所有者/审查方最终判定：BLOCKED**（原始结果不改写、不删除失败题、不重新定义评分）。
> 阶段放行调整见 [所有者决策记录](2026-12-09-knowledge-p1b-owner-decision.md)。

## 1. 冻结校验（`problems: []`）

| 项 | 冻结值 | 实测 | 结果 |
| --- | --- | --- | --- |
| HEAD | `bf068157d0b4a832f0217f8207302b9082024f39` | 同值 | ✅ |
| 语料 | 20 docs / 59 chunks / 59 vectors | 20 / 59 / 59（dim 512） | ✅ |
| 语料指纹 | `16da05000a9a070faebe6a74dc382eaef51a76b72941e4b6a66de6bad68557e1` | 同值 | ✅ |
| 模型 revision | `bge-small-zh-v1.5-torch2.6.0-opset17-fp32-97089b2e0cca` | 同值 | ✅ |
| 检索配置 | Hybrid v4 / `perm-v2` / `compat-v1` | 同值 | ✅ |
| 配置指纹 | `fbcaa872c8350b23b87d30248967da2844c5f6c7cb53ea942b04df460d43f601` | 同值 | ✅ |
| index_version | `idx2.bge-small-zh-v1.5-…97089b2e0cca.38461df4.27fa725384142536` | 同值 | ✅ |
| 题集 | 24 题，SHA-256 `c3ce1e851cb37cd9fd51b8407fd0360ab41e1a4614f31cd098131257122e48d4` | 24 题、同哈希 | ✅ |
| 授权健康 | `ok` | `ok` | ✅ |

`/healthz` 测试前后：`status=ok`、`retrieval_engine=hybrid`、`retrieval_config_version=v4`、
`retrieval_config_sha256=fbcaa872…`、`retrieval_config_frozen=true`、`index_version` 未变。

## 2. 执行方式

- 复用上一轮 G13 执行器（`tools/g13_unseen.py`），冻结参数通过环境变量注入，**未改动检索代码**。
- 现有正式授权库 + 冻结 Hybrid v2/v4 配置启动本地 formal API
  （`uvicorn --factory knowledge.api:create_app`，`KNOWLEDGE_MODE=formal`、`KNOWLEDGE_ENGINE=hybrid`）。
- 逐题 `POST /v1/retrieve`，`top_k=5`，**每题仅一次**，间隔 0.2s；测试前后各取完整 `/healthz`。
- 未提前试跑、未修改题干或顺序、未生成参考答案、未针对结果整改。

## 3. 执行事实（非判分）

| 指标 | 值 |
| --- | --- |
| 题数 | 24 |
| HTTP 200 | **24** |
| HTTP 错误 / 异常 | 0 / 0 |
| evidence_status 分布 | `sufficient` 19、`conflict` 2、`insufficient` 1、`none` 2 |
| `boundary_note` 出现 | 3 次（V20、V21、V23） |
| `clarify_prompt` 出现 | 2 次（V12、V24） |
| 空命中（0 hits） | 3 题（V21、V23、V24） |
| 延迟 | p50 45.39 ms、p95 71.76 ms、max 76.97 ms、min 22.90 ms |
| index_version 一致性 | 24 条全部为冻结值 |

逐题状态与命中分布见 `unseen-results.jsonl`（含完整响应 JSON、`boundary_note`、`clarify_prompt`、
全部命中 `chunk_id`/`source_id`/`section`/`excerpt`、`keyword_score`/`vector_score`/名次、
每题 HTTP 状态、耗时与异常字段）。

**以上只是执行计数与状态分布，不构成通过/失败结论。**

## 4. 交付文件与 SHA-256

| 文件 | SHA-256 |
| --- | --- |
| `unseen-results.jsonl` | 见 `unseen-manifest.json` |
| `unseen-health-before.json` | 同上 |
| `unseen-health-after.json` | 同上 |
| `unseen-run-summary.json` | 同上 |
| `frozen-check.json` | 同上 |
| `unseen-manifest.json` | 汇总上述五项（含题集来源哈希） |

## 5. 边界声明

- 未针对本轮结果做任何整改；未重复使用同一 unseen 集调参；未创建新的独立题集。
- 未修改模型、参数、切片规则、语料、授权清单、兼容性规则或检索代码
  （`tools/g13_unseen.py` 仅为执行器，本轮只把冻结常量改为可注入，未改判定逻辑）。
- 未调用生成式模型 API、未使用生产密钥、未合并、未部署、未进入 P2。
- 本轮**不**宣布 G13-b 通过；结论等待独立审查方判分。
