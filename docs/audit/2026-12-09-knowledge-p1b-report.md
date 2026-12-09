# P1-B 实施报告（2026-12-09）

> 范围：在 P1-A 只读关键词服务上增加本地 Embedding、向量检索与混合检索，关闭六项技术债。
> **不接 Agent、不改 Next.js/PB/生产配置、不部署、未使用生产密钥**。
> 关键前提：**模型权重与正式语料均未获授权**，因此模型对比与正式基线保持 BLOCKED/N/A；
> 本文所有检索数字来自 diagnostic 语料 + `HashEmbedder`（机制验证，不代表 BGE 语义效果）。

## 0. 结论

| 项 | 状态 |
| --- | --- |
| T1–T3 遗留 | ✅ 已关闭（首个提交 `b8a56bc`，测试见 `test_p1b_t1_t3.py`） |
| Embedding 接口 / ONNX 校验 | ✅ 实现；权重缺失时 fail closed |
| SQLite 向量 + NumPy 余弦 | ✅ |
| FTS + 向量 + RRF 混合 | ✅；keyword 仍为默认与降级路径 |
| 精确型号保护 | ✅ 信号必须整体命中，RG-18/RG-190 不被 RG-19 召回 |
| 六项技术债 | ✅ 全部实现并有回归测试（见 [债务关闭报告](2026-12-09-knowledge-p1b-debt-closure.md)） |
| Docker profile | ✅ 默认关闭、无宿主端口、无运行时下载；镜像构建在 CI 验证 |
| 模型对比（BGE-small / BGE-M3） | ⛔ **BLOCKED**：无权重下载许可；协议已就绪 |
| 正式语料基线 | N/A（20 篇未授权） |
| Core Evidence Recall@5 ≥ 85% | ⛔ 不能用 HashEmbedder 判定；待真实模型 + 正式语料 |

## 1. 架构与接口

```
导入 CLI ──► importer（授权/清洗/切片）
              ├─► docs/chunks/FTS（同一事务）
              └─► Embedder.embed(chunks) ──► chunk_vectors（同一事务，模型 revision + 校验和）

检索 API/CLI ──► engine=keyword | vector | hybrid
                 ├─ keyword: FTS5 + 覆盖率（P1-A 路径，默认/降级）
                 ├─ vector : 模型向量 + NumPy 余弦（独立读连接）
                 └─ hybrid : 两路 top10 → RRF(k=60) → top5 → 型号过滤 → token 预算
```

- `KNOWLEDGE_ENGINE`（默认 `keyword`）、`KNOWLEDGE_EMBEDDER`（`none|hash|onnx`）、
  `KNOWLEDGE_MODEL_DIR`；`KNOWLEDGE_MODE`/`KNOWLEDGE_NAMESPACE` 供隔离模式启动。
- `index_version = idx2.<model_revision>.<preproc8>.<corpus16>`；向量校验和进入 `corpus16`，
  所以向量增删改与文档变更一样会触发版本变化。
- 模型 revision 固定进 meta；换模型必须换 revision 并全量重建。

## 2. 检索评测（diagnostic + HashEmbedder，非正式）

语料：`docs/help` 20 篇 / 59 切片；模式 `diagnostic`；模型 `hash512-v1`；
`index_version=idx2.hash512-v1.38461df4.75395c1cc707b3f6`。

| 引擎 | core candidate / evidence | regression candidate / evidence | 负例通过 |
| --- | --- | --- | --- |
| keyword | 20/25 = 80% | 11/12 = 91.7% | 18/20（无关 6/8、低相关 6/6、冲突 6/6） |
| vector（hash） | 0/25 = 0% | 0/12 = 0% | 20/20 |
| hybrid | 20/25 = 80% | 11/12 = 91.7% | 18/20 |

- **HashEmbedder 不是语义模型**：vector 0% 只证明管道与负例安全，不代表 BGE 效果；
  hybrid 与 keyword 同分也是因为向量路无有效命中。
- 阈值校准（core，目标 `answered_correct − 2×false_sufficient`，平局偏向 0.6）：
  keyword 选择 **0.4**（答对 13/25、误答 0）；vector 因无有效证据选 0.9；hybrid 同 keyword。
- 无关查询仍有 2/8 命中（语料含"北京时间"等词），属关键词同义/词面重叠，需 P1-B 真实模型+负例调优。

### 延迟（59 切片，100 次/引擎，热态）

| 引擎 | p50 | p95 | max |
| --- | --- | --- | --- |
| keyword | 2.89 ms | 3.45 ms | 5.59 ms |
| vector | 2.08 ms | 2.92 ms | 6.28 ms |
| hybrid | 5.05 ms | 5.77 ms | 5.96 ms |

（真实 ONNX 查询编码预计增加 10–40ms CPU，待权重到位实测。）

## 3. 资源与规模（合成基准）

`cli.py bench-scale`，10,000 切片，HashEmbedder（64 维 / 512 维）：

| 指标 | dim=64 | dim=512 |
| --- | --- | --- |
| 版本重算 | 49 ms | 150 ms |
| 导入 1 万切片 | 651 ms | 1.89 s |
| keyword | 110 ms | 114 ms |
| vector | 673 ms | **767 ms** |
| hybrid | 783 ms | **764 ms** |
| Python 峰值内存 | 17.8 MB | **58.0 MB** |
| DB 文件 | 6.6 MB | 44.5 MB |

- 1 万切片、512 维下混合检索 ~764ms，已接近 800ms 内部预算；超过 1 万切片应触发
  ADR D7 的 Qdrant 重新评估。
- 容器上限 `mem_limit: 512m` / `cpus: 1.0`；本机 Windows tasklist 读数不可靠，
  容器内实测待 Docker 环境（CI 仅构建镜像，不启动）。

## 4. 重启与恢复

本地 uvicorn 进程级重启（同一 DB，formal 模式 8 篇夹具）：
FIRST/SECOND 的 `index_version`、`docs`、命中的 `section` 完全一致，healthz 均 `ok`。
容器 `restart: unless-stopped` 与卷持久化已配置；容器级重启演练待 Docker 环境。

## 5. 安全与边界

- 授权健康（T1）：清单缺失/损坏 → 已索引库标 degraded，检索/API 503，healthz degraded；
  重新导入成功恢复 ok。
- 重复授权（T2）：原始 source_id 重复时（含字段非法记录）全部作废并下线旧索引。
- 路径（T3）：正式模式固定根/前缀；夹具/诊断独立库；根与祖先链接在 resolve 前拒绝。
- 型号保护：查询出现复合型号 token（如 `rg18`）时，候选必须整体包含该 token；
  相近型号（RG-19/RG-190）不会被召回。
- 不引入 Qdrant/Redis/reranker；不调生成式模型；向量检索失败时 keyword 仍可用（默认引擎）。

## 6. 未完成 / 待批准

1. **模型权重许可**：BGE-small / BGE-M3 未下载，模型对比与真实向量评测 BLOCKED。
2. **正式语料授权**：20 篇草案未批准；正式基线 N/A。
3. **unseen 集**：由独立审查方在语料与实现冻结后准备 ≥12 题；本轮未创建、未使用。
4. **容器级资源与重启实测**：本地 Docker daemon 不可用；CI 只验证镜像可构建。
5. 生产同机 / 独立节点建议：见 [资源建议](#7-资源建议)。

## 7. 资源建议

- 当前语料（59 切片）与 ONNX small 模型：512m/1 CPU 足够，常驻预计 < 300MB（待实测）。
- 1 万切片、512 维：Python 峰值 ~58MB + SQLite ~45MB + 模型运行时（CPU，估 200–400MB），
  建议 **独立 4C4G 节点或同机扩容到 4C4G**，不要压在生产 2C2G 上。
- 超过 1 万切片或混合 p95 > 1s：按 ADR D7 评估 Qdrant，需所有者另行批准。
