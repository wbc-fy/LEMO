# P1 实施建议：本地知识库与检索 MVP

> 状态：**建议稿，待 P0 审查通过后执行**。本文不是施工记录，是给下一个会话/协作者的施工单。
> 上游：[计划 §02 P1](../planning/LEMO-Knowledge-Engine-V1.0.md) · [P0 审计](2026-12-08-knowledge-engine-baseline.md) · [ADR-001](2026-12-08-knowledge-engine-adr-001.md)

## 1. 开工前置（P0 审查时必须先决）

| # | 事项 | 不决的后果 |
| --- | --- | --- |
| A | ADR-001 的 D1（SQLite 代替 Qdrant）是否批准 | 若驳回，P1 工时与 compose 结构要重做 |
| B | 首批语料的授权清单（站内自有文档的边界；是否有获授权的制作资料） | 只能导入仓库内文档，`making` 组 25 题继续不启用 |
| C | 是否允许下载模型权重到开发机（约数百 MB 到数 GB） | 无法做 D2 的双模型对照实验 |
| D | P2 的运行位置（同机扩容 / 独立节点） | 只影响镜像与预算默认值，不阻塞 P1 |

P2 的两个硬阻塞（免费档条款 R1、同机资源 R2）**不需要在 P1 解决**，但必须在 P2 开工前解决。

## 2. 范围

**做**（对应计划 §02 P1）：

- `services/knowledge/`：FastAPI 服务、`POST /v1/retrieve`、`GET /healthz`；
- 导入 CLI：Markdown/JSONL → 清洗（去脚本/隐藏文本/零宽字符）→ 去重 → 标题分段 → 内容哈希 →
  幂等 upsert → 失效删除 → 失败报告；
- 混合检索：向量 top-10 + 关键词 top-10 → RRF → 最多 5 片；
- 中文与型号标点归一化、别名表；
- 独立 Compose profile（默认关闭）、内存/CPU 限额、健康检查、命名卷；
- Python 测试与 lint，接入 CI；
- 用冻结题集跑 Recall@5 与延迟，写 P1 验收报告。

**不做**（越界即拒）：

- 不接 Next.js、不改 chat route、不加 `LEMO_KNOWLEDGE_*`（那是 P2）；
- 不写 PocketBase、不建新集合、不改业务数据；
- 不做爬虫、不做管理后台、不做 reranker、不做缓存；
- 不做产品库、不做改件适配（P3/P4）；
- 不把任何端口暴露到公网，不在生产 `docker compose up` 这个 profile。

## 3. 建议的目录结构

```
services/knowledge/
  README.md                 # 启动、导入、评测、回滚
  pyproject.toml            # 锁定依赖（fastapi/uvicorn/pydantic/numpy/tokenizers/onnxruntime/jieba）
  Dockerfile                # 多阶段；模型权重预下载 + SHA-256 校验
  docker-compose.knowledge.yml   # 或并入根 compose 的 profile: ["knowledge"]（二选一，评审定）
  app/
    main.py                 # FastAPI 路由：/v1/retrieve、/healthz
    config.py               # env：端口、索引路径、模型路径、top_k、超时
    contracts.py            # pydantic 请求/响应模型（与计划 §05 一一对应）
    index/
      store.py              # SQLite schema + 事务 + 幂等 upsert
      embed.py              # 模型加载、批量编码、版本指纹
      lexical.py            # FTS5 / n-gram 关键词召回 + 归一化
      fuse.py               # RRF
    importer/
      clean.py              # HTML/Markdown 清洗、隐藏文本、零宽字符
      chunk.py              # 标题分段、长度/重叠、表格与步骤不切
      upsert.py             # doc_id/chunk_id、hash/version、失效删除、失败报告
  cli/
    import.py               # python -m cli.import --source ... --dry-run
    eval.py                 # 读 tests/knowledge/eval/questions.jsonl → Recall@5 报告
  data/
    corpus/                 # 授权语料（小文件随镜像；大文件不进 Git）
  tests/
    test_contracts.py       # 契约/错误码
    test_import_idempotent.py
    test_retrieve.py        # 空库、单条、过滤、归一化
    test_healthz.py
```

> 文件清单是实现建议，评审可以改结构；**契约与验收标准不能改**（见 §5）。

## 4. 任务分解（建议按此顺序，每步可独立验证）

| # | 任务 | 产出 | 验证 |
| --- | --- | --- | --- |
| P1-1 | 服务骨架 + 契约 | `/healthz`、`/v1/retrieve` 空实现（`status="empty"`） | `pytest tests/test_contracts.py`；curl 两种请求 |
| P1-2 | SQLite schema + 幂等导入 | `docs/chunks` 表、唯一索引、hash 比对 | 同一资料导入 2 次，行数不变 |
| P1-3 | 清洗与切片 | 去脚本/隐藏文本/零宽；标题前缀；长度与重叠 | 用 3 篇含注入样本的文档做夹具断言 |
| P1-4 | 关键词召回 | 归一化 + FTS5/2-gram | 中文、型号标点、全半角各 3 例；FTS5 未编译时自动降级为 2-gram 倒排 |
| P1-5 | 向量召回 | 模型加载 + 批量编码 + numpy 余弦 | 25 题 Recall@5 初测；p95 编码/检索 |
| P1-6 | RRF 融合 + 过滤 | top-5、三态过滤（active/approved/public） | 构造 hidden 切片断言不返回 |
| P1-7 | 失效删除与失败报告 | 删除/改写重导入 | 删文档后检索为 0；坏文件进失败报告 |
| P1-8 | Docker + profile + 限额 | 镜像、健康检查、卷、`mem_limit` | 本地 `docker compose --profile knowledge up`，全程不发布端口 |
| P1-9 | 评测报告 | `docs/audit/<日期>-knowledge-engine-p1.md` | 冻结题集 Recall@5、延迟冷/热、资源实测 |

**建议拆两个 PR**（评审决定）：PR-1a = P1-1..P1-4（服务 + 导入 + 关键词，可独立合并、无模型）；
PR-1b = P1-5..P1-9（向量 + 融合 + 镜像 + 评测）。这样"模型下载失败"不会堵住前面已完成的四步。

## 5. 契约（P1 不许改，P2 依赖它）

### `POST /v1/retrieve`

```json
{
  "query": "RG 独角兽是 1/144 吗",
  "domain": "help",
  "product_ids": [],
  "top_k": 5,
  "request_id": "req_0123456789abcdef"
}
```

响应：

```json
{
  "status": "ok",
  "index_version": "20261208-b3m3-0173",
  "hits": [
    {
      "chunk_id": "a1b2c3d4e5f60718",
      "doc_id": "0f1e2d3c4b5a6978",
      "excerpt": "……",
      "source_type": "project_doc",
      "source_id": "src/app/help/page.tsx",
      "source_url": "/help",
      "source_updated_at": "2026-12-02",
      "score": 0.83
    }
  ]
}
```

- `status`：`ok` / `empty` / `error`（`error` 也走 200，附 `message`；5xx 只给真正的服务故障）。
- `score` 是检索分数，**不是事实置信度**；阈值必须用冻结题集校准。
- `request_id` 只用于日志关联，不进索引。
- 超过 `top_k` 或 `top_k>10` 按契约截断/400，不许静默扩大。

### `GET /healthz`

```json
{ "status": "ok", "index_version": "...", "model_revision": "...", "chunks": 173, "uptime_s": 42 }
```

### 错误与超时

| 情况 | 行为 |
| --- | --- |
| 空库 | `status="empty"`，`hits=[]`，200 |
| 查询为空/超长（>500 字） | 400 + 中文文案 |
| 索引损坏 | 503 + `status="error"`，日志留痕 |
| 单次检索 | 服务内部上限 800ms；P2 客户端上限 1500ms |

## 6. 语料与授权

**首批（P1 只做这些）**：

1. 站内帮助页（`/help` 的 4 条 FAQ + 反馈 + 备案说明）；
2. 站内功能说明（从 `docs/`、`README.md`、`docs/MODULES.md`、`docs/planning/AGENT-ROADMAP.md` 抽取的**可公开摘要**，
   不是整篇搬运）；
3. 项目自编的制作/涂装短文——**只有在所有者确认版权与署名方式后**才入库。

**明确不入库**：用户帖子与评论、私信、展柜、未发布改件、外部教程原文、商品图、说明书扫描件、付费内容。
每篇文档必须有 `source_type / source_url / license / review_status / source_updated_at` 五个字段，
缺一个就进失败报告，不进索引。

建议规模：**30–60 篇短文档、100–300 个切片**（计划原值）。数量服从质量：宁可 30 篇能核验的，
不要 300 篇来源不明。

## 7. 验收（P1 退出条件映射）

| 计划退出条件 | 判定方式 | 本轮先写死阈值 |
| --- | --- | --- |
| 同一资料重复导入不增加条目 | 导入两次，`SELECT count(*)` 相等；`content_hash` 未变 | 行数差 = 0 |
| 删改与重启可复现 | 删文档→检索为 0；改文档→旧切片失效；重启容器→`index_version` 不变 | 三项全过 |
| 已覆盖题 Recall@5 ≥ 85% | `cli/eval.py` 跑 `site_help` 25 题；分母 = 25 | ≥ 85% |
| 检索 p95 ≤ 1s | 冷启动/热态各 100 次，分别记 p50/p95 | p95 ≤ 1000ms |
| 离线故障不影响原 Agent | P1 不接 Agent，天然不影响；用"停掉知识服务后主站健康"作为旁证 | 200 |
| 无公网端口 | `docker ps` / `ss -lntp` 看不到宿主映射 | 0 个映射 |

评测口径与 `tests/knowledge/README.md` 一致：分子/分母必须写清，`N/A` 不许写成 100%。

## 8. 资源与运维

- 容器限额：`mem_limit: 384m`、`cpus: "1.0"`（P2 同机时的爆炸半径上限；独立节点可放宽）。
- 单 worker（`uvicorn --workers 1`）：CPU 上多 worker 只会争抢，不会更快。
- 模型权重进镜像或独立只读卷；**运行时不下载**（C2：HF/Docker Hub 直连失败）。
- pip 走清华镜像；镜像源与权重来源写进 Dockerfile 注释与 `README`。
- 日志只记 `request_id / 耗时 / 命中数 / index_version`，**不记完整 query**（隐私边界与主站一致）。
- 备份：`knowledge_data` 卷随 `pb_data` 一起进现有备份链；索引可全量重建，所以备份优先级低于语料原件。

## 9. 风险与回滚

| 风险 | 触发 | 回滚 |
| --- | --- | --- |
| 模型下载失败/版本漂移 | 首次构建 | 权重随镜像 + SHA-256 校验；失败即停，不降级到"运行时下载" |
| 导入把坏数据写进索引 | 批量导入 | 导入前 `--dry-run`；失败报告 + 事务；`index_version` 回切 |
| 内存超限被 OOM | 检索并发 | 限额触发重启是"响亮的局部故障"；先降 `top_k`/并发，再谈扩容 |
| 检索质量不达标 | 评测 | 先调切片、别名、归一化；不达标不接线上（计划明确） |
| 语料授权出问题 | 审核 | 按 `license` 字段批量下线；删除接口幂等、可重放 |

## 10. 交付清单（P1 完成时）

1. 代码与镜像（`services/knowledge/`，默认关闭的 compose profile）。
2. `docs/audit/<日期>-knowledge-engine-p1.md`：Recall@5、延迟（冷/热）、资源实测（替换 ADR §4 的估算）、
   导入统计（篇数/切片数/失败数）、未达标项与处理。
3. `tests/knowledge/results/` 下的评测 JSON（可复跑）。
4. PR 描述按模板写：模块、兼容性、验证命令与结果、依赖顺序、回滚方式。
5. **不合并、不部署**，等所有者明示。

## 11. 明确留给 P2 的事（不要提前做）

- `src/lib/agent/knowledge/` 客户端与意图路由；
- chat route 的证据注入、`sources` SSE 事件、`agent_messages.sources` 迁移；
- `LEMO_KNOWLEDGE_*` 环境变量与 shadow/answer 模式；
- 引用编号映射、URL 白名单、UI「参考资料」区；
- 与 provider 条款相关的商业化决策。
