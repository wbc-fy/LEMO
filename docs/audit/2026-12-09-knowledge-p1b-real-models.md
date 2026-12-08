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

| 模型 | 引擎 | core candidate / evidence / full（n=25） | regression（n=12） | 负例（n=20） |
| --- | --- | --- | --- | --- |
| small | keyword | 20 / 20 / 20 = **80.0%** | 11/12 = 91.7% | 18/20 |
| small | vector | 23 / 23 / 23 = **92.0%** | 11/12 = 91.7% | **20/20** |
| small | hybrid | 23 / 23 / 23 = **92.0%** | 11/12 = 91.7% | **20/20** |
| M3 | keyword | 20 / 20 / 20 = **80.0%** | 11/12 = 91.7% | 18/20 |
| M3 | vector | 23 / 23 / 23 = **92.0%** | **12/12 = 100%** | 17/20 |
| M3 | hybrid | 23 / 23 / 23 = **92.0%** | **12/12 = 100%** | 17/20 |

**Core Evidence Recall@5 ≥ 85% 目标：两个模型的 vector / hybrid 均达标（92%）。**
keyword 仍为 80%，差距正是同义改写（见 §3）。

### 逐题未命中

| 模型 | 引擎 | core 未命中 | regression 未命中 |
| --- | --- | --- | --- |
| small | vector/hybrid | help-012（回答太久→超时）、help-014（聊天记录→历史会话） | held-003 |
| M3 | vector/hybrid | help-009（入口/打开→桌宠）、help-011（同时问→并发） | 无 |

keyword 未命中 5 题（help-005/009/012/014/024），与 P1-A 一致。

### 负例逐类

| 模型 | 引擎 | unrelated(8) | low_relevance(6) | conflict(6) | 未通过 |
| --- | --- | --- | --- | --- | --- |
| small | keyword | 6 | 6 | 6 | neg-001（天气）、neg-002（快速排序） |
| small | vector/hybrid | **8** | **6** | **6** | 无 |
| M3 | keyword | 6 | 6 | 6 | 同上 |
| M3 | vector/hybrid | 8 | **3** | 6 | neg-012（公告）、neg-013（未发布改件）、neg-014（私信内容） |

M3 的 3 条失败是**语义近邻**：这些问题与帮助文档主题（通知/改件/私信）语义相近，余弦 0.63–0.68
高于 core 最小值 0.615 → 单靠余弦阈值无法区分。**这是 M3 在该语料上的真实短板，不通过调低标准掩盖**；
改进方向（P1-B 复审决定）：把"权限类/实时类"问题在意图层直接判为不检索，或引入按来源类型的门槛。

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
| bge-small-zh-v1.5 | ✅ 启动、容器内导入 8 篇/31 切片（DB 在容器 /tmp）、重启后检索 5 条命中、cgroup **current 214.6 MB / peak 225.1 MB**，首查 494.5 ms（含冷启动） | `container.json` |
| bge-m3 | ❌ **OOMKilled（exit 137，oom=true）**；权重 2.28 GB 远超 512 MB 限额 | `docker inspect` 记录 |

结论：**512MB/1CPU 只能跑 small**。M3 需要 ≥2 GB 常驻（实测 1.5 GB RSS + 推理峰值），
在现有生产 2C2G 上不可行；按要求**不增加生产资源、不改生产配置**，仅记录。

## 6.1 连续请求与超时回收（small，容器内 127.0.0.1）

| 项 | 结果 |
| --- | --- |
| 连续 40 次顺序请求 | **40/40 = 100%**（p50 302ms、p95 600ms、max 699ms） |
| 并发 6 次（容量 1+2） | 5/6 成功、1 次显式 503（容量保护，非静默丢弃） |
| 并发退去后 10 次 | 9–10/10 成功（容量归还） |
| cgroup 内存 | warm 227MB → 顺序后 229MB → 并发后 234MB → 最终 235MB（**无累积泄漏**） |
| cgroup 峰值 | 235MB / 512MB 限额 |

宿主满载时（同机并行跑测试）同一用例出现 p95 703ms、max 1100ms、部分 503 —— 这是
**1 CPU 上 800ms 预算的真实边缘**，不通过放宽预算或降低标准掩盖；生产需在目标机型复测。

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
2. 质量：small 与 M3 的 vector/hybrid core Evidence Recall@5 = **92%**，达到 ≥85% 目标；
   M3 的 regression 满分（12/12）。
3. 负例：small 20/20；M3 17/20，3 条为"同主题不同问题"的语义近邻，需意图层或来源门槛解决。
4. 资源：small 可跑在 512MB/1CPU；M3 需要 ≥2GB，当前生产不可行。
5. **正式基线仍为 N/A**：20 篇帮助文档仍是草案，未获所有者授权；以上均为 diagnostic 结果。
6. 未创建、未使用最终 unseen 集；未接 Agent、未调生成式模型、未部署、未合并。
