# G13 独立验收执行记录（2026-12-09）

> 本轮**只执行测试与收集证据**，不做任何针对 unseen 的开发整改，也**不由开发方判分**。
> 判分由独立审查方按原题集完成。

> **所有者/审查方最终判定：BLOCKED**（原始结果不改写、不删除失败题、不重新定义评分）。
> 阶段放行调整见 [所有者决策记录](2026-12-09-knowledge-p1b-owner-decision.md)。

## 1. 冻结校验（逐项核对，全部一致）

| 项 | 冻结值 | 实测 | 结果 |
| --- | --- | --- | --- |
| 代码 HEAD | `4efe93be077024d32733b8ff3646d9177ac593ff` | `4efe93be077024d32733b8ff3646d9177ac593ff` | ✅ |
| 正式语料 | 20 篇 / 59 chunks / 59 vectors | 20 / 59 / 59（dim 512） | ✅ |
| 语料指纹 | `16da05000a9a070faebe6a74dc382eaef51a76b72941e4b6a66de6bad68557e1` | 同值 | ✅ |
| 模型 | BGE-small-zh-v1.5 | 同 | ✅ |
| 模型 revision | `bge-small-zh-v1.5-torch2.6.0-opset17-fp32-97089b2e0cca` | 同值 | ✅ |
| 检索配置 | Hybrid v2 | `retrieval_engine=hybrid`、`frozen=true` | ✅ |
| 配置指纹 | `c0e54c67a6026a52b57a528996f77c2ef3c9b45035c4a777aff0d6e282563c34` | 同值 | ✅ |
| index_version | `idx2.bge-small-zh-v1.5-…97089b2e0cca.38461df4.27fa725384142536` | 同值 | ✅ |
| 题集 | `LEMO_G13_unseen_questions.jsonl`，24 题，SHA-256 `07f08a8f…4c8d` | 24 题，哈希一致 | ✅ |

`problems: []`（见 `unseen-run-summary.json` → `freeze.problems`）。任一不符本应 BLOCKED，本轮未触发。

## 2. 执行方式

- 用**现有正式授权库**（`%TEMP%\lemo-formal\formal.db`）与冻结 Hybrid v2 启动本地 formal API：
  `uvicorn --factory knowledge.api:create_app`，`KNOWLEDGE_MODE=formal`、`KNOWLEDGE_ENGINE=hybrid`。
- 逐题 `POST /v1/retrieve`，`top_k=5`，**每题仅一次正式请求**，间隔 0.2s。
- 测试前后各取一次完整 `/healthz`。
- 未修改题干、未重排、未挑选、未生成参考答案、未调整任何检索逻辑。

## 3. 执行事实（非判分）

| 指标 | 值 |
| --- | --- |
| 题数 | 24 |
| HTTP 200 | **24** |
| HTTP 错误 / 异常 | 0 / 0 |
| evidence_status 分布 | `sufficient` 17、`none` 6、`conflict` 1 |
| `clarify_prompt` 出现 | 1 次（U24） |
| 空命中（0 hits） | 7 题（U03、U06、U19、U20、U21、U22、U24） |
| 延迟 | p50 43.0 ms、p95 68.85 ms、max 78.68 ms、min 15.72 ms |
| index_version 一致性 | 24 条全部为冻结值 |

**以上只是执行计数与状态分布，不构成通过/失败结论。** 召回是否正确、`sufficient` 是否误判、
冲突题是否澄清到位，均由独立审查方按 24 道原题的标准答案判定。

原始逐题数据（含完整响应 JSON、全部命中 `chunk_id`/`source_id`/`section`/`excerpt`、
`keyword_score`/`vector_score`/名次、每题的 HTTP 状态与耗时）见
`docs/audit/experiments/p1b-g13-unseen-2026-12-09/unseen-results.jsonl`。

## 4. 交付文件

| 文件 | SHA-256 |
| --- | --- |
| `unseen-results.jsonl` | `584347236dccad8a1f41f5aff74a56e47ce3fc1f99b9eb166d710d2f5b6eb857` |
| `unseen-health-before.json` | `46da240a100d915d7b4afc0c74c92ca00b0c513cba47027a3af36d2d1844deb3` |
| `unseen-health-after.json` | `7398593ad203b3249698777c0ec90735a7a7893695b5ce0b265c9390b89a3a25` |
| `unseen-run-summary.json` | `61505b4804dd8139651bdcac44a7e4c4524d910625b573ea8da7fdf2d827704e` |
| `unseen-manifest.json` | 汇总上述四项（含题集来源哈希） |

健康检查：测试前后 `status=ok`、`index_version` 与配置指纹均未变化。

## 5. 边界声明

- 未针对本轮结果做任何整改；未重复使用同一 unseen 集调参。
- 未修改模型、参数、切片规则、语料、授权清单、兼容性规则或检索代码
  （本轮新增的 `tools/g13_unseen.py` 是测试执行器，不参与检索逻辑）。
- 未调用生成式模型 API、未使用生产密钥、未合并、未部署、未进入 P2。
- 本轮**不**宣布 G13 通过；结论等待独立审查方判分。
