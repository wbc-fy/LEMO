# 双知识库检索路由（站内帮助 + 专业模型知识）

- 日期：2026-12-15
- 工作树：`E:\LEMO-rc`，分支 `release/v1.0-rc`（基线 `876052f`）
- 范围：知识服务（`services/knowledge`）+ Next 接入（`src/lib/knowledge`）+ compose/env 样例 + 测试
- 不在范围：新增知识引擎/依赖、改动 P2 冻结 help 索引、改动 137 题与评分、调用生成模型、push/部署

## 1. 目标与结论

站点有两套**独立索引、独立授权、独立 `index_version`** 的公开知识：

| 库 | namespace | 语料 | DB | 规模 |
| --- | --- | --- | --- | --- |
| help | `docs/help` | 20 篇站内帮助 | `E:\LEMO-eval-data\knowledge\knowledge.db` | 20 docs / 59 chunks |
| models | `docs/models` | 105 条模型档案 + 70 篇制作资料 | `E:\LEMO-kb100\.p3-index\knowledge-models.db` | 175 docs / 245 chunks |

本批实现：

1. **服务端一个进程开两个 Store**，BGE ONNX 只加载一次，同一 `Embedder` 实例服务两个库；
2. `POST /v1/retrieve` 的 `domain` 与 namespace 绑定，跨库请求 400；
3. `/healthz` 顶层字段仍指主库，第二库放 `secondary` 对象（老客户端零改动）；
4. Next 侧**确定性意图路由**：型号/制作主题 → models，其余 → help；每轮只检索一次；
5. 默认全关：`LEMO_KNOWLEDGE_MODELS_URL` / `KNOWLEDGE_SECONDARY_DB` 为空时，
   行为与单库版本逐字节一致。

## 2. 架构

```
Next /api/agent/chat
  └─ resolveKnowledgeConfig()              主库(help) + secondary(models, 可选)
       └─ resolveKnowledgeRoute(question)  纯字符串意图路由（无框架/无模型）
            ├─ help   → LEMO_KNOWLEDGE_URL + 冻结 help 预期
            └─ models → LEMO_KNOWLEDGE_MODELS_URL + models 预期
  └─ runKnowledgeTurn()                    健康核验 → 检索（每轮最多一次）
       ├─ GET  /healthz                    主库读顶层；models 优先读 secondary 段
       └─ POST /v1/retrieve {domain}       模型请求带 domain=models，help 不带（旧体不变）
  └─ buildEvidence / buildCitations        sourceId 决定 source_type 与站内链接
  └─ knowledgeMetrics.index                {library, version, secondaryIndexVersion}
```

服务端：

```
lemo-knowledge 进程
  ├─ Store(primary)   ← KNOWLEDGE_DB / KNOWLEDGE_NAMESPACE（默认 docs/help）
  ├─ Store(secondary) ← KNOWLEDGE_SECONDARY_DB / KNOWLEDGE_SECONDARY_NAMESPACE（可选）
  └─ Embedder（ONNX/BGE，只构造一次，两个 Store 共用）
```

`domain` → namespace 的绑定是**唯一映射**（`services/knowledge/knowledge/config.py`）：

```python
DOMAIN_NAMESPACES = {"help": "docs/help", "models": "docs/models"}
```

- 正式命名空间（`docs/help` / `docs/models`）严格执行绑定；
- 诊断/夹具命名空间（如 `diag:*`）保留历史行为：不启用绑定，任意合法 domain 都打当前单库，
  保证既有测试与本地实验脚本不受影响；
- `domain=models` 但第二库未配置 → **400**（跨库复用被拒绝），不是 503、不静默回落到 help。

## 3. 服务端契约变化

### 3.1 `POST /v1/retrieve`

- `domain`：仍只允许 `help | models`（缺省 = 主库，旧行为）；
- 命中 `docs/help` / `docs/models` 时按 `DOMAIN_NAMESPACES` 路由到对应 Store；
- 请求未配置的库 → `400 {"detail": "domain=models 的知识库未配置（跨库请求被拒绝）"}`；
- 响应字段不变；`hits[].source_type` 现在按 `source_id` 前缀派发：
  - `docs/help/**` → `user_help`（与冻结行为一致）
  - `docs/models/profiles/**` → `model_profile`
  - `docs/models/guides/**` → `model_guide`

### 3.2 `GET /healthz`

向后兼容：**顶层原字段全部保留且仍指主库**。

新增：

```json
{
  "secondary": {
    "status": "ok",
    "index_version": "idx2.…cd21bcb771c0d7a6",
    "docs": 175,
    "chunks": 245,
    "namespace": "docs/models",
    "mode": "formal",
    "model_revision": "bge-small-zh-v1.5-…",
    "auth_health": "ok",
    "vectors": 245,
    "model_dim": 384,
    "retrieval_config_sha256": "fbcaa872…",
    "retrieval_config_frozen": true,
    "retrieval_engine": "hybrid"
  }
}
```

- 第二库关闭/缺失/损坏 → `secondary: null` + 一条 WARNING，**顶层 `status` 仍由主库决定**，
  主库照常检索（第二库的任何问题都不能让 help 不可用）；
- 第二库的 `status` 独立计算，避免 models 降级连带让 Next 的健康核验拒用 help。

## 4. 环境变量

| 变量 | 作用域 | 默认 | 说明 |
| --- | --- | --- | --- |
| `KNOWLEDGE_DB` | 服务端 | `data/knowledge.db` | 主库（help）DB 路径，不变 |
| `KNOWLEDGE_NAMESPACE` | 服务端 | `docs/help` | 主库 namespace，不变 |
| `KNOWLEDGE_SECONDARY_DB` | 服务端 | 空 | 第二库 DB 路径；空 = 关闭 |
| `KNOWLEDGE_SECONDARY_NAMESPACE` | 服务端 | 空 → `docs/models` | 第二库 namespace |
| `LEMO_KNOWLEDGE_URL` | Next | — | 主库服务地址，不变 |
| `LEMO_KNOWLEDGE_MODELS_URL` | Next | 空 | 第二库地址；空 = 不启用（行为同今天） |
| `LEMO_KNOWLEDGE_MODELS_EXPECT_INDEX_VERSION` | Next | P3 冻结值 | models 的索引身份（与 help 分开核对） |
| `LEMO_KNOWLEDGE_MODELS_EXPECT_CONFIG_SHA256` | Next | 冻结值 | 默认与 help 相同（同一代码/引擎） |
| `LEMO_KNOWLEDGE_MODELS_EXPECT_ENGINE` | Next | `hybrid` | 默认与 help 相同 |

生产 compose：第二库使用**独立卷** `knowledge_models_data` 挂到容器 `/data-models`，
`KNOWLEDGE_SECONDARY_DB=/data-models/knowledge-models.db`；**绝不复用** help 的 `knowledge_data` 卷。
首次启用前需把正式 models 库导入该卷（导入命令见 `services/knowledge/README.md`，`--namespace docs/models`）。

## 5. 路由规则表

实现：`src/lib/knowledge/intent.ts`（纯字符串、零网络、零模型调用）。

| 优先级 | 信号 | 例子 | 结果 |
| --- | --- | --- | --- |
| 1 | 7 位品番 | `2587102 是哪个型号` | models |
| 1 | 等级 `HG/MG/RG/PG`（两侧非 ASCII 字母数字） | `HG 独角兽怎么样`、`RG-19 是什么` | models |
| 1 | 比例 `1/144`、`1/100`、`1/60`… | `1/144 的尺寸` | models |
| 1 | 任意假名（日文型号名） | `ストライクフリーダムについて` | models |
| 1 | 档案英文名 / 别名 / 机体编号 | `Freedom Gundam 怎么样`、`RX-78-2 特点` | models |
| 2 | 制作主题词 | 渗线 / 水贴 / 消光 / 无缝 / 打磨 / 补土 / 喷涂 / 旧化 … | models |
| 3 | 以上都没有 | `发布笔记最多几张图`、`草稿箱在哪里`、`你好` | help |
| 4 | 两者都像 | `发布笔记几张图，顺便问 HG 独角兽水贴` | **models**（优先），仍只检索一次 |
| 5 | 第二库未配置 | 任意型号问题 | help（单库行为完全一致） |

保守性设计：

- 档案名/别名：ASCII ≥4 字符、CJK ≥3 字符才参与匹配，避免「自由」「正义」「闪光」这类
  两字通用词把普通站内问题误判成模型问题；
- 等级信号要求两侧不是 ASCII 字母数字，避免 `pg` 命中英文单词内部；
- 品番用 `\b\d{7}\b`，不会命中 8 位数字的一部分；
- 制作主题词只收模型制作专有词（不含「比例」「颜色」这类站内问题也可能出现的泛词）。

## 6. 单轮一次检索与失败降级

- `runKnowledgeTurn()` 先路由，再**只对命中的库**做健康核验 + 一次 `POST /v1/retrieve`；
- `guard`（`already_retrieved`）保持原语义：同一轮最多一次有效检索；
- 失败（health 失败 / 503 / 超时 / 版本不符）→ 沿用现有策略：本轮 `off`，
  **不重试、不跨库重试**（2C2G 上不做双倍放大）；聊天照常生成，只是无证据注入；
- 健康检查缓存按「库地址 + healthz 读取段（primary/secondary）+ 预期身份」分键，
  两个库各自缓存、互不污染；
- 同一进程双库时，models 的健康核验读 `/healthz` 的 `secondary` 段；
  若 models 是独立进程（顶层即 models），自动回落到顶层，两种部署都兼容。

## 7. 共享内存方式与 2C2G 资源估算

**共享方式**：`create_app()` 只调用一次 `load_embedder()`，把同一个 `Embedder` 实例
传给两个 Store 的检索调用（`retrieve_engine(..., embedder=embedder)`）。
ONNX `InferenceSession` 与权重只在进程内存在一份；两个 Store 只各自持有 SQLite 连接
（`check_same_thread=False` + 进程内锁），不复制模型。

**估算**（锚点：P1-B 容器实测 `214.6MB current / 225.1MB peak`；本批复跑 soak 单库基线
`227.8MB` 预热 → `242.2MB` 结束，峰值未超 512MB 限额）：

| 项 | 单库（今天） | 双库（本批） | 说明 |
| --- | --- | --- | --- |
| Python + FastAPI/uvicorn 基线 | ~35–45MB | 同左 | 一份进程 |
| ONNX Runtime + BGE-small 权重/会话 | ~160–180MB | 同左（**共享**） | 若拆两个进程将 ×2 |
| help SQLite（59 chunks + FTS + WAL） | ~5–10MB | 同左 | 协同页缓存 |
| models SQLite（245 chunks + 245×384 float32 向量 ≈ 0.38MB + FTS） | — | ~8–15MB | 第二份连接/页缓存 |
| 查询瞬时（tokenizer + 余弦矩阵） | ~10–20MB | 同左 | 245×384 float32 ≈ 0.38MB，主要是一次性编码 |
| **常驻合计（估算）** | **~215–235MB** | **~230–255MB** | 仍在 compose `mem_limit: 512m` 内 |

结论：2C2G 主机上，知识服务继续 `512m / 1 CPU`；双库新增成本主要是第二份 SQLite
页缓存与 Python 对象（约 15–30MB），**不是第二份模型**。这也是「一个进程两个库」而不是
「两个知识服务容器」的原因：后者会多出一份 ~180MB 的 ONNX 常驻，且模型加载时间翻倍。

## 8. 指标

`agent_usage_requests.knowledgeMetrics` 新增可选字段（旧行缺省，清洗器向后兼容）：

```json
{
  "index": {
    "library": "models",
    "version": "idx2.…cd21bcb771c0d7a6",
    "secondaryIndexVersion": "idx2.…27fa725384142536"
  }
}
```

- `library`/`version`：本轮实际路由到的库与核验/返回的索引版本；
- `secondaryIndexVersion`：另一个库的预期版本（第二库未配置为 `null`），
  用于按库分别统计「help 命中率 vs models 命中率」；
- 严格清洗器只接受 `help|models`、`null` 或 ≤200 字符的版本串，未知字段整条拒绝。

## 9. 回滚

**回滚 = 关闭第二库，恢复单库，不需要回滚代码**：

1. 清空 `LEMO_KNOWLEDGE_MODELS_URL`（Next 侧立即回到只走 help）；
2. 清空 `KNOWLEDGE_SECONDARY_DB` / `KNOWLEDGE_SECONDARY_NAMESPACE`（服务端不再打开第二库，
   `/healthz` 的 `secondary` 变为 `null`）；
3. 重启 web 与 knowledge 容器。

help 的索引、阈值、检索行为在整批改动中未变；单库模式下 Next 的请求体仍是
`{query, top_k}`（不带 `domain`），与改动前逐字节一致。

## 10. 验证

- 服务端：`python -m pytest services/knowledge/tests -q --ignore=services/knowledge/tests/test_p1b_debts.py`
  → **exit 0，全绿**（本机缺 `pyyaml` 故按指令跳过 `test_p1b_debts.py`；含容器 soak，
  该轮报告 `sequential 40/40`、`concurrent 4/6`（其余为显式 503）、`final 10/10`、
  内存 `227.8MB → 242.2MB`，均为单库基线）。
  新增 `tests/test_dual_kb.py` 10 条：domain 路由、跨库 400、healthz 兼容、
  第二库缺失/损坏降级、同 namespace 忽略、共享 Embedder 实例、模型只加载一次、source_type 派发。
- Next：`npx vitest run tests/lib/knowledge-*.test.ts` → **26 files / 277 tests passed**
  （新增 `knowledge-intent.test.ts` 13 条、`knowledge-dual-route.test.ts` 9 条；其余为既有知识用例回归）。
- 类型：`npx tsc --noEmit` → 0 错误。
- compose：`docker compose config --quiet` → 0（新增 env 与 `knowledge_models_data` 卷解析通过）。
