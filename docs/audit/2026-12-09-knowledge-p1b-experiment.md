# P1-B 检索实验报告（diagnostic 语料 + 非语义嵌入，2026-12-09 复审后重跑）

> **范围与诚实边界**：本报告是 **diag­nostic** 库、**草案语料**、**`HashEmbedder`（非语义模型）** 的
> 机制验证。它证明"向量链路已通、索引非空、三引擎可对比"，**不代表** BGE 语义效果，
> **不能**作为 P1-B 验收或 ≥85% 目标的依据。真实模型对比要求见
> [模型对比报告](2026-12-09-knowledge-p1b-model-comparison.md)（BLOCKED：无权重许可）。

## 1. 环境与索引

| 项 | 值 |
| --- | --- |
| 语料 | `docs/help` 20 篇（草案，未获所有者授权） |
| 切片 / 向量 | **59 / 59**（dim=512，向量数与切片数一致——这是本次复审修复的重点） |
| 模式 | `diagnostic`，namespace `diagnostic:experiment` |
| 嵌入 | `HashEmbedder`，revision `hash512-v1`（test-only） |
| `index_version` | `idx2.hash512-v1.38461df4.a36ab0a8999104ea` |
| 机器 | Windows 开发机，CPU；Python 3.13；SQLite FTS5 |
| 采样 | 每个引擎 25 题 × 4 轮 = 100 次（热态）+ 1 次冷态 |

> 上一轮报告的 0% 是**索引里没有向量**（CLI 未把 embedder 传给导入器）导致的空向量索引，
> 已修复并废弃该结论。本轮向量索引非空，`vector` 召回 32%，说明链路工作、模型能力有限。

## 2. 三引擎对比

| 引擎 | core candidate/evidence/full（n=25） | regression（n=12） | 负例通过（n=20） |
| --- | --- | --- | --- |
| keyword | 20/25 = 80.0% | 11/12 = 91.7% | 18/20 |
| vector（hash） | 8/25 = 32.0% | 5/12 = 41.7% | **20/20** |
| hybrid | 20/25 = 80.0% | 11/12 = 91.7% | 18/20 |

- `candidate` 与 `evidence` 在所有引擎上都相等（59 个短切片，锚点都落在 excerpt 窗口内）；
  长切片场景由 `test_eval.py` 单独证明两者会分离。
- `hybrid` 与 `keyword` 同分：向量路贡献的是同样的少量命中，RRF 未能超越关键词排序。
  **这是 HashEmbedder 无语义导致的，不是混合机制缺陷**——机制本身有单元测试覆盖。

## 3. 负例表现（逐类）

| 类别 | keyword | vector | hybrid |
| --- | --- | --- | --- |
| unrelated 无关（8） | 6/8 | 8/8 | 6/8 |
| low_relevance 低相关（6） | 6/6 | 6/6 | 6/6 |
| conflict 冲突（6） | 6/6 | 6/6 | 6/6 |

keyword/hybrid 未通过的 2 条：

- `neg-001`「明天北京天气怎么样？」——语料含「北京时间」被词面命中，需语义模型或负例词表；
- `neg-002`「帮我写一个快速排序。」——语料含「快速搜索/排序」类词面重叠。

vector（hash）8/8 全过是因为哈希向量与自然语言无关，属"碰巧安全"，不能作为安全证据。

## 4. 阈值校准（只用 core，regression 不参与）

| 引擎 | 选定阈值 | 敢答数 | 答对数 | 误答 | 目标值 |
| --- | --- | --- | --- | --- | --- |
| keyword | **0.4** | 13 | 13 | 0 | 13 |
| vector | 0.6 | 2 | 0 | 2 | **-4**（全网格都负） |
| hybrid | **0.4** | 13 | 13 | 0 | 13 |

- vector 的校准结果是"任何阈值都不安全"（目标值恒为负），这是对 HashEmbedder 的诚实结论。
- 0.4 是 diagnostic 下的机制值，**不是生产值**；真实模型 + 正式语料必须重跑后冻结。
- `sufficient` 仍是检索启发式，**不是事实可信度**；RRF 分数量级 ~0.01，只用于排序。

## 5. 延迟（59 切片，100 次/引擎）

| 引擎 | 冷态首查 | p50 | p95 | max |
| --- | --- | --- | --- | --- |
| keyword | 6.34 ms | 3.76 ms | 4.71 ms | 5.61 ms |
| vector | 5.88 ms | 4.57 ms | 5.21 ms | 7.00 ms |
| hybrid | 8.59 ms | 5.96 ms | 7.39 ms | 9.72 ms |

远低于 800ms 内部预算；真实 ONNX 查询编码（small≈5–20ms、M3≈30–80ms CPU）需权重到位实测。

## 6. 容器实测（真实 Docker，R6）

`tests/test_p1b_container.py` 在本机 Docker Desktop（29.2.1）上完整跑通：

| 步骤 | 结果 |
| --- | --- |
| 镜像构建 | 成功（`lemo-knowledge:p1b-test`） |
| 容器启动 + healthz | `status=ok`，响应体校验（不只看 HTTP 200） |
| 容器内 CLI 导入 | 20 篇/59 切片，退出码 0 |
| 重启后检索 | 命中，版本 `idx2.hash512-v1.38461df4.d0f0472c3566f7b5` |
| 撤销授权 + 重启 | 该来源不再返回 |
| 清单损坏 + 重启 | `healthz=degraded`，检索 **503** |
| 恢复清单 + 重新导入 | `ok`，检索恢复 |
| cgroup 内存（512m 限额） | `memory.current` **50.7 MB**，`memory.peak` **52.1 MB** |

> 容器内 fixture 库与 service 用同一 DB/namespace（`--namespace` 对齐），
> 仓库默认开发库守卫只拦 `REPO_ROOT/data/knowledge.db`。

## 7. 规模基准（合成数据，`bench-scale`）

| 指标 | 10k 切片 dim64 | 10k 切片 dim512 |
| --- | --- | --- |
| 版本重算 | 49 ms | 150 ms |
| 导入 | 651 ms | 1.89 s |
| keyword | 110 ms | 114 ms |
| vector | 673 ms | 767 ms |
| hybrid | 783 ms | **764 ms** |
| Python 峰值 | 17.8 MB | **58.0 MB** |
| DB 文件 | 6.6 MB | 44.5 MB |

512 维 hybrid 已接近 800ms 预算 → 1 万切片以上按 ADR D7 重新评估 Qdrant（需所有者批准）。

## 8. 复跑命令

```bash
cd services/knowledge
python tools/experiment.py /tmp/experiment.json     # 三引擎 + 负例 + 校准 + 延迟
python -m pytest tests/test_p1b_container.py -s      # 容器全生命周期（需 Docker daemon）
python cli.py --db /tmp/b.db bench-scale --chunks 10000 --dim 512
```

## 9. 结论与限制

1. 向量链路已修复：导入时向量数 = 切片数，非空索引下 `vector` 召回 32%（不再是 0%）。
2. 三引擎都能跑、负例与冲突判定有结果；冲突在信号过滤之前判定（6/6 全过）。
3. **不能**据此选择生产模型：HashEmbedder 无语义，`vector`/`hybrid` 数字仅证明机制。
4. 正式语料未授权、真实权重未授权 → 正式基线与模型对比仍为 **N/A / BLOCKED**。
5. 最终验收需独立审查方在冻结后提供的 ≥12 道 unseen 题；本轮未创建、未使用。
