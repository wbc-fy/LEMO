# P1-B 真实模型实验报告（2026-12-09）

> 授权：所有者批准在本地下载并测试 `BAAI/bge-small-zh-v1.5` 与 `BAAI/bge-m3`（官方来源、固定 commit、MIT、
> 自行转 ONNX），权重存 `E:\LEMO-models\`，不入 Git、不上生产、运行时不下载。
> 语料：`docs/help` 20 篇**草案**（diagnostic 库），**不代表正式语料授权**。
> 本报告不含正式基线：正式语料未授权，正式基线仍为 **N/A**。

## 1. 模型、来源与一致性

| 项 | bge-small-zh-v1.5 | bge-m3 |
| --- | --- | --- |
| 官方仓库 | `BAAI/bge-small-zh-v1.5` | `BAAI/bge-m3` |
| 固定 commit | `7999e1d3359715c523056ef9478215996d62a620` | `5617a9f61b028005a4858fdac845db406aefb181` |
| 许可 | MIT（模型卡） | MIT（模型卡） |
| 参数 | 24.0M | 567.8M |
| 维度 | 512 | 1024 |
| 池化 | CLS + L2 | CLS + L2（dense） |
| 查询指令 | 官方中文指令（仅查询） | **不加**（M3 dense 契约） |
| ONNX 导出 | torch 2.6.0+cpu / opset17 / fp32 / 自写 Wrapper（只出 `last_hidden_state`） | 同左（external data，170 个权重分片） |
| 权重文件 | `model.onnx` 94.9MB + tokenizer | 总计 **2.28GB**（1.4MB 图 + 170 片 + tokenizer） |
| 文件哈希 | 3 个文件全部 SHA-256 入 MANIFEST | 172 个文件全部 SHA-256 入 MANIFEST |
| **参考实现一致性** | **min cosine = 0.9999999** | **min cosine = 0.9999999** |

一致性口径：同一 10 条文本，分别用 `transformers`+`torch`（CLS + L2，查询侧按各自契约加/不加指令）
与 ONNX Runtime 计算，逐条余弦最小值 ≥ 0.999 判定通过。结果见 `E:\LEMO-models\CONSISTENCY.json`。

`revision` 由 name + export_version + pooling + output + 指令/前缀 + max_length + normalize + dim +
**每个文件哈希** 共同决定：
`bge-small-zh-v1.5-torch2.6.0-opset17-fp32-97089b2e0cca`、
`bge-m3-torch2.6.0-opset17-fp32-7e7ff383c7f3`。

## 2. 三引擎 × 两模型（同语料、同问题、同机器）

语料 20 篇 / 59 切片；每个模型独立 diagnostic 库（`vectors = 59`，维度 512 / 1024）。
向量阈值**只用 core 集**校准（`min(core top-1 cosine) − 0.01`）：
small **0.5628**（core min 0.5728）、M3 **0.6050**（core min 0.6150）。负例不参与选阈值。

> 下表 small 数据是**2026-12-09 语料修订后**重跑结果（`per-question-small.json`）；
> M3 数据早于本轮 6 篇文档修订，仅作历史对照，**不用于 V1 验收**。

| 模型 | 引擎 | core Evidence Recall@5（n=25） | regression（n=12） | 负例 pass | 负例 safe |
| --- | --- | --- | --- | --- | --- |
| small | keyword | 19/25 = **76.0%** | 11/12 = 91.7% | 15/20 | 20/20 |
| small | vector | 23/25 = **92.0%** | 11/12 = 91.7% | 17/20 | 20/20 |
| small | hybrid | 23/25 = **92.0%** | 11/12 = 91.7% | 17/20 | 20/20 |
| M3（历史） | keyword | 20/25 = 80.0% | 11/12 = 91.7% | 18/20 | — |
| M3（历史） | vector | 23/25 = 92.0% | **12/12 = 100%** | 17/20 | — |
| M3（历史） | hybrid | 23/25 = 92.0% | **12/12 = 100%** | 17/20 | — |

**Core Evidence Recall@5 ≥ 85% 目标：small 的 vector / hybrid 达标（92%）。**
keyword 76% 的差距正是同义改写（见 §3），修订后因标题措辞变化又少命中 1 题。
candidate / evidence / full 三列在 59 个短切片上相等，故合并为一列。

### 逐题未命中

| 模型 | 引擎 | core 未命中 | regression 未命中 |
| --- | --- | --- | --- |
| small | vector/hybrid | help-011（同时问→并发）、help-012（回答太久→超时） | held-003 |
| small | keyword | help-005/009/010/012/014/024（6 题） | held-003 |
| M3（历史） | vector/hybrid | help-009、help-011 | 无 |

### 负例逐类（pass 与 safe 分开）

判定口径（本轮修正）：**conflict 类必须真的判出 `evidence_status=conflict` 才算 pass**；
`safe` 只表示"没有把无依据问题答成 sufficient"，**不等于已澄清**，两者不合并。

| 模型 | 引擎 | unrelated(8) | low_relevance(6) | conflict(6) | pass 合计 | safe 合计 |
| --- | --- | --- | --- | --- | --- | --- |
| small | keyword | 6 | 6 | **3** | 15/20 | 20/20 |
| small | vector | **8** | **6** | **3** | 17/20 | 20/20 |
| small | hybrid | **8** | **6** | **3** | 17/20 | 20/20 |
| M3（历史对照） | vector/hybrid | 8 | 3 | — | 17/20 | — |

逐条失败明细（small，hybrid；数据源 `per-question-small.json`）：

| 题 | 类别 | expected | actual_status | actual_evidence_status | 命中数 | 说明 |
| --- | --- | --- | --- | --- | --- | --- |
| neg-001 | unrelated | empty | ok | insufficient | 1 | "北京时间"词面命中，需负例词表 |
| neg-002 | unrelated | empty | ok | insufficient | 2 | "排序"词面重叠 |
| neg-016 | conflict | ok_but_clarify | **empty** | **none** | 0 | 只识别出 1 个型号族（MG），未触发冲突判定 |
| neg-018 | conflict | ok_but_clarify | **empty** | **none** | 0 | 同上（HG 单族） |
| neg-019 | conflict | ok_but_clarify | **empty** | **none** | 0 | 同上（"通用"不是型号信号） |

**诚实结论**：冲突类 3/6 完成澄清（neg-015/017/020 判出 conflict），另外 3 条因信号抽取只命中单一型号族
而返回 empty——**这是能力缺口，不是通过**。修复方向（下一轮，需批准）：扩展信号词表或在零命中且
多型号共现时仍产 conflict；本轮不针对负例调参。

## 3. 阈值校准（core-only）

| 模型 | 方法 | 选定阈值 | core min | core p05 | 说明 |
| --- | --- | --- | --- | --- | --- |
| small | min(core top-1 cos) − 0.01 | **0.5628** | 0.5728 | 0.5804 | 负例最高 0.555，天然分开 |
| M3 | 同上 | **0.6050** | 0.6150 | 0.6307 | 负例最高 0.679，存在重叠 |

keyword 覆盖率阈值仍为 0.4（core 网格校准，目标 `答对 − 2×误答`）；hybrid 强关键词旁路阈值 0.6。

## 4. 延迟（59 切片，core 25 题 × 4 轮 = 100 次）

| 模型 | 引擎 | 冷态首查 | p50 | p95 | p99/max | 800ms 预算下 p50/p95/max |
| --- | --- | --- | --- | --- | --- | --- |
| — | keyword | 5.5 ms | 4.1 ms | 5.0 ms | 5.5 ms | 同左（不涉模型） |
| small | vector | 19.7 ms | 22.8 ms | 32.3 ms | 35.2 ms | 16.4 / 21.1 / 24.8 ms |
| small | hybrid | 32.1 ms | 23.9 ms | 32.1 ms | 50.1 ms | 18.7 / 23.6 / 25.2 ms |
| M3 | vector | 42.0 ms | 147.8 ms | 247.6 ms | 351.6 ms | 148.2 / 219.5 / 231.0 ms |
| M3 | hybrid | 44.0 ms | 150.8 ms | 226.0 ms | 263.6 ms | 150.6 / 221.8 / 267.1 ms |

- 两模型在 800ms 预算下**超时率 0%**（59 切片规模）。
- M3 单次查询编码 ~150ms（1024 维、568M 参数，CPU）；small ~20ms。
- 若切片扩到 1 万（向量检索约 +0.7s 见 P1-B 规模基准），M3 会超 800ms → 届时按 ADR D7 评估独立节点/Qdrant。

## 5. 资源（本机实测）

| 项 | small | M3 |
| --- | --- | --- |
| 模型文件 | 95.4 MB | **2,284.5 MB** |
| 加载耗时 | 0.57 s | **5.38 s** |
| 首次查询 | 6.8 ms | 37.3 ms |
| 批量 60 条文档编码 | 41.0 ms | 2,129.7 ms |
| 加载后 RSS | 217.9 MB | **1,502.8 MB** |
| 峰值 RSS | 224.2 MB | **1,565.3 MB** |

## 6. 容器验证（512 MB / 1 CPU，真实 Docker）

> 注意：DB 必须放在容器内文件系统（/tmp）。放宿主机 bind mount（Windows 9p）上跑 SQLite
> 会慢一个数量级，测到的是文件系统转发而不是服务（已修正脚本并重测）。

| 模型 | 结果 | 证据 |
| --- | --- | --- |
| bge-small-zh-v1.5 | ✅ 启动、容器内导入 8 篇/31 切片（DB 在容器 /tmp）、重启后检索 5 条命中、cgroup **current 214.6 MB / peak 225.1 MB**，首查 494.5 ms（含冷启动） | `container.json`（`docs/audit/experiments/p1b-2026-12-09/container.json`） |
| bge-m3 | ❌ **OOMKilled（exit 137，oom=true）**；权重 2.28 GB 远超 512 MB 限额 | `docker inspect` 记录 |

结论：**512MB/1CPU 只能跑 small**。M3 需要 ≥2 GB 常驻（实测 1.5 GB RSS + 推理峰值），
在现有生产 2C2G 上不可行；按要求**不增加生产资源、不改生产配置**，仅记录。

## 6.1 连续请求与超时回收（small，容器内 127.0.0.1）

**每轮独立留档，不合并、不挑选**（详见 [证据对齐说明](2026-12-09-knowledge-p1b-evidence-alignment.md)）。
数据源：`docs/audit/experiments/p1b-2026-12-09/container-soak-rounds.json`。

| 轮次 | 记录时间 | 顺序 200 | 并发 200 | 恢复 200 | 200 p50 | 200 p95 | 200 max | cgroup warm→final |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| round1 | 2026-12-08T22:26:35 | **40/40** | 2/6 | 10/10 | 399.1 ms | 620.5 ms | 699.7 ms | 227.2 → 233.2 MB |
| round2 | 2026-12-08T22:27:43 | 39/40 | 2/6 | 10/10 | 399.8 ms | 696.2 ms | 795.0 ms | 226.8 → 244.7 MB |

- 延迟只统计 HTTP 200；并发里失败的请求是**显式 503**（容量保护），单列不并入分位数。
- 并发 6 个到达时的容量是 3（1 worker + 2 queue），1 CPU 上单次推理 ~150ms、预算 800ms，
  因此只有 2–3 个能在预算内完成——这是设计意图，不是挂死。
- 顺序 39–40/40 的波动来自宿主机 CPU 争抢（同一用例与 pytest 全量并跑时更明显）。
- cgroup 峰值 246.7 MB / 512 MB；多轮之间无累积增长。

执行器容量语义另有专项单测（`test_p1b_executor.py`）：持续 12 并发下
`max_inflight ≤ workers+queue`、`max_running ≤ workers`、拒绝/取消/超时分别计数、
10 次连续超时后 `inflight == 0` 且容量可复用。

## 7. HashEmbedder 与真实模型的区分

| 项 | HashEmbedder | 真实模型（small / M3） |
| --- | --- | --- |
| 用途 | 管道/负例/技术债测试 | 真实语义检索 |
| core vector 召回 | 32%（无语义，仅证明链路） | **92% / 92%** |
| 负例 | 20/20（碰巧安全） | 20/20（small）/ 17/20（M3） |
| 正式模式 | 已强制拒绝 | 允许 |
| 本报告结论是否采用 | ❌ 不采用 | ✅ 采用 |

容器报告同样分开：P1-A 的容器用例用 HashEmbedder（`test_p1b_container.py`）；真实模型容器用例
（`tools/container_models.py`）单列在上表。

## 8. 复跑

```bash
# 1) 下载 + 导出 + 参考向量 + 一致性（E:\LEMO-models）
python tools/prepare_models.py download
python tools/prepare_models.py export
python tools/prepare_models.py reference
python tools/prepare_models.py verify          # min cosine ≥ 0.999

# 2) 建 diagnostic 库并跑校准后的三引擎
cd E:/LEMO-knowledge-p1b/services/knowledge
python tools/real_experiment.py E:/LEMO-models/bge-small-zh-v1.5 /tmp/small.json
python tools/calibrated_experiment.py E:/LEMO-models/bge-small-zh-v1.5 <db> /tmp/cal-small.json

# 3) 资源与容器
python tools/measure_model.py E:/LEMO-models/bge-small-zh-v1.5
python tools/container_models.py               # 512m/1cpu 下 small 通过、M3 OOM
```

## 8.1 冻结与可复现

- 默认模型与全部检索参数已冻结，配置指纹 `retrieval_config_sha256 = 7c589a52…b32daf7`（v1）。
- 复现材料在 `docs/audit/experiments/p1b-2026-12-09/`；实验脚本与工作树路径无关。
- **负例未参与任何阈值/参数选择**；core 成绩是开发集成绩，不是独立泛化成绩。

## 9. 结论与限制

1. 一致性：两个模型 ONNX 与官方参考实现 cosine ≥ 0.9999999，导出契约正确。
2. 质量：small 的 vector/hybrid core Evidence Recall@5 = **92%**（达标 ≥85%）；keyword 76%。
   M3 历史数据为 92%（regression 满分），仅作对照。
3. 负例：small **pass 17/20、safe 20/20**；冲突类只有 3/6 真正判出 conflict——
   这是能力缺口（信号只抽到单一型号族），已在 §2 逐条列出，**不记为通过**。
   判定口径：conflict 必须 `evidence_status=conflict`；`safe` 不算澄清。
4. 资源：small 可跑在 512MB/1CPU（cgroup peak 246.7MB）；M3 需要 ≥2GB，当前生产不可行。
5. 容器 soak 每轮独立留档（round1 40/40、round2 39/40），延迟只统计 200，
   503 单列；两轮差异来自宿主机负载，不合并平均（见[证据对齐说明](2026-12-09-knowledge-p1b-evidence-alignment.md)）。
6. **正式基线仍为 N/A**：20 篇帮助文档仍是草案，未获所有者授权；以上均为 diagnostic 结果。
7. 未创建、未使用最终 unseen 集；未接 Agent、未调生成式模型、未部署、未合并。
