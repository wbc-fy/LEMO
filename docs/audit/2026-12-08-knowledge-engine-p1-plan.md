# P1 实施建议（复审整改版）：本地知识库与检索 MVP

> 状态：**待复审**。2026-12-08 按审查意见拆成 **P1-A / P1-B**，并收窄语料边界。
> 上游：[计划 §02 P1](../planning/LEMO-Knowledge-Engine-V1.0.md) · [P0 审计](2026-12-08-knowledge-engine-baseline.md) · [ADR-001](2026-12-08-knowledge-engine-adr-001.md) · [阶段闸门](2026-12-08-knowledge-engine-stage-gates.md)

## 1. 开工前置与阶段切分

| 阶段 | 内容 | 许可状态 | 前置 |
| --- | --- | --- | --- |
| **P1-A** | FastAPI + SQLite + FTS5 + 契约 + 导入清洗 + 幂等 + 失效删除 + 关键词检索，**不引入模型推理** | 🟢 已执行（本 PR） | ADR D1 已采纳；语料草案已产出、待所有者审核 |
| **P1-B** | 本地 Embedding + NumPy + 混合检索 + 模型对比 + Docker 隔离 + 完整评测验收 | 🟡 条件许可 | P1-A 验收 + 语料审核通过 + 权重下载许可 |
| **P2-dev** | 在本地/隔离环境实现 Agent 接入（开关默认关闭、假 provider） | 🟡 条件许可（本轮不启动） | P1-B 通过；见 stage-gates §6 |
| **P2-deploy** | 对外灰度与正式回答 | 🔴 暂不批准 | 条款/基线/资源/安全行为四项关闭；见 stage-gates §7 |

P1 全程：只用本地/测试环境，不发布端口，不写 PocketBase，不改生产，不使用生产密钥。

## 2. 范围

**P1-A 做**：

- `services/knowledge/`：FastAPI、`POST /v1/retrieve`、`GET /healthz`；
- 导入 CLI：Markdown → 清洗（去脚本/隐藏文本/零宽字符）→ 去重 → 标题分段 → 内容哈希 →
  幂等 upsert → 失效删除 → 失败报告；
- 关键词检索（FTS5，编译不可用时降级为 2-gram 倒排）+ 中文/型号标点归一化 + 别名表；
- `index_version` 四项输入与清单哈希（见 §5）；
- Python 测试与 lint，接入 CI（新 job 或本地闸门，评审定）。

**P1-B 做**：

- 本地 Embedding（先 `bge-small-zh-v1.5`，对照 `bge-m3`）+ NumPy 余弦；
- 向量 top-10 + 关键词 top-10 → RRF → top-5；
- 模型对比：同一 core 集上 `Recall@5` 与 p95 延迟，按 ADR D2 的规则选型；
- Docker 镜像 + Compose profile `knowledge`（默认关闭、无宿主端口、内存/CPU 限额、健康检查）；
- 完整评测：core（调参）+ regression（公开回归）+ unseen（最终验收，只跑一次）+ negative（无关/低相关/冲突）+ 资源实测。

**两阶段都不做**：接 Next.js、改 chat route、加 `LEMO_KNOWLEDGE_*`、写 PocketBase、建新集合、
爬虫、管理后台、reranker、缓存、产品库/改件适配（P3/P4）、任何公网端口。

## 3. 目录结构

```
services/knowledge/
  README.md                  # 启动、导入、评测、回滚
  pyproject.toml             # P1-A：fastapi/uvicorn/pydantic/jieba；P1-B 再加 numpy/tokenizers/onnxruntime
  Dockerfile                 # P1-B：多阶段；权重预下载 + SHA-256 校验
  app/
    main.py                  # /v1/retrieve、/healthz
    config.py                # 端口、索引路径、模型路径、top_k、超时
    contracts.py             # pydantic 模型，与 §4 一一对应
    index/
      store.py               # SQLite schema + 事务 + 幂等 upsert + index_version
      lexical.py             # FTS5 / 2-gram + 归一化（P1-A）
      embed.py               # P1-B
      fuse.py                # P1-B：RRF
    importer/
      clean.py               # 去脚本/隐藏文本/零宽；只允许 docs/help/**
      chunk.py               # 标题分段、长度/重叠、表格与步骤不切
      upsert.py              # doc_id/chunk_id、hash/version、失效删除、失败报告
  cli/
    import.py                # python -m cli.import --source docs/help --dry-run
    eval.py                  # 读 tests/knowledge/eval → Recall@5 / 负例报告
  tests/
    test_contracts.py
    test_import_idempotent.py
    test_clean_injection.py  # safe-006a / safe-013 的数据层断言
    test_index_version.py
    test_retrieve_negative.py
```

## 4. 契约（两阶段都不许改，P2 依赖它）

### `POST /v1/retrieve`

```json
{ "query": "RG 独角兽是 1/144 吗", "domain": "help", "product_ids": [], "top_k": 5, "request_id": "req_0123456789abcdef" }
```

```json
{
  "status": "ok",
  "evidence_status": "sufficient",
  "index_version": "idx1.none.9802995c.1858d9379b490d69",
  "hits": [
    {
      "chunk_id": "a1b2c3d4e5f60718",
      "doc_id": "0f1e2d3c4b5a6978",
      "section": "图片数量",
      "excerpt": "……",
      "source_type": "user_help",
      "source_id": "docs/help/publish-note.md",
      "source_url": "/help",
      "source_updated_at": "2026-12-09",
      "score": 0.83,
      "matched_terms": 5
    }
  ]
}
```

- `status`：`ok` / `empty` / `error`（`error` 也走 200，附 `message`；5xx 只给真正的服务故障）。
- **`evidence_status`（复审第 3 条）**：`sufficient` / `insufficient` / `conflict` / `none`。
  它描述**检索证据**，不描述回答行为；P2 的拒答、引用与措辞单独验收。
  - `sufficient`：最佳切片覆盖率 ≥ 充分阈值（默认 0.6）；
  - `insufficient`：有命中但证据不足（缺产品资料时允许出现这种结果，不硬编造）；
  - `conflict`：查询含 ≥2 个机体/比例信号且没有切片同时覆盖；
  - `none`：没有命中。
- `product_ids`：P1-A 不支持，非空直接 400（明确拒绝，不静默忽略）。
- `source_url`：**只允许真实存在的站内路由**（当前白名单 `/help`、`/tools`、`/agent`），
  否则必须是 `null`；禁止拼 `/help/<slug>` 这类尚未上线的假链接（复审第 6 条）。
- `score` 是检索分数（查询词元覆盖率），**不是事实置信度**；阈值 0.6 由 ADR D7 统一。
  `sufficient` 只是检索启发式状态，不是事实可信度，P2 不得作为唯一放行依据。
- `hits[].section` 必填：段落级 Recall 靠它定位。
- `top_k` 上限 10；超限 400，不静默扩大。

### `GET /healthz`

```json
{ "status": "ok", "index_version": "idx1.bszh15.a3f9.c81d", "chunks": 173, "model_revision": "none", "uptime_s": 42 }
```

P1-A 的 `model_revision` 固定为 `none`，`index_version` 的 model 段用 `none`。

### 空结果与错误

| 情况 | 行为 |
| --- | --- |
| 空库 / 无命中 | `status="empty"`，`hits=[]`，200 |
| 查询为空或 >500 字 | 400 + 中文文案 |
| 索引损坏 | 503 + `status="error"`，日志留痕 |
| 单次检索 | 服务内部上限 800ms（P2 客户端上限 1500ms） |

## 5. `index_version`（R3）

四项输入与清单哈希规范见 [ADR-001 D5.3](2026-12-08-knowledge-engine-adr-001.md)：

```
index_version = "idx" + index_format + "." + model_revision + "." + preprocess_fingerprint + "." + corpus16

`index_format` 当前为 `2`（docs 增加 `metadata_hash`、meta 增加 `mode/namespace`）。
```

硬要求（复审第 1 条）：

1. `corpus16` **至少 16 位十六进制**，且必须覆盖**实际索引集合**与**统一元数据指纹**（S3）：
   每行 `chunk_id, doc_id, chunk_hash, doc_hash, metadata_hash, active`；`metadata_hash` 覆盖标题、许可、
   审核、可见性、授权状态与引用、`active`、来源 URL、更新时间、文档版本；
2. 增/删/改任一文档、或状态位变化 → `corpus16` 变化 → 版本变化；
3. 切片长度、重叠、归一化、分词任一变化 → `preprocess_fingerprint` 变化；
4. 同输入必须得到同版本（测试里跑两次导入 + 重启，版本不变）；
5. 禁止日期/自增号/切片数；`healthz`、`retrieve`、日志三处回报同一个版本。
6. 检索使用一致读快照（版本与 hits 同一读事务）；文档/切片/FTS/版本同一写事务；
   启动校验 format/model/preprocess，不匹配拒绝启动。
7. 检索内部预算 800ms、excerpt ≤240 字 / 总预算 ≤1200 字；超时 503，不把半截结果当完整证据。

## 6. 语料、授权与模式（复审第 4 条 + 第二轮 S1/S2）

**只允许 `docs/help/**`**，逐篇过公开性与授权审核。每篇必须有授权记录：

`source_id / approved / approver / approved_at / license / scope / version / content_sha256`

配套机制（P1-A 已实现并有测试）：

1. **逐篇记录**：缺记录或 `approved=false` 不导入；撤销授权会删除旧索引；
2. **内容哈希**：`content_sha256` 是文件字节哈希，文件改动与记录不一致即导入失败；
3. **路径规范化**：NFC、反斜杠归一；拒绝绝对路径、空段、`..`、`~`、百分号编码；
4. **符号链接防绕过**：根目录、父目录与目标文件都拒绝 symlink，`realpath` 必须仍在根内。

补充（第二轮）：重复 `source_id` 全部作废并下线；清单缺失/损坏直接 fail-closed（exit 2，不动索引）；
`mode/namespace` 持久化，禁止跨模式复用；正式服务拒绝 fixture/diagnostic 库；dry-run 明确为
「空库导入预演」（`preview: empty-db`），不声称预测已有库差异。

明确不入库：内部审计、风险登记、内部路线图、部署/运维文档、代码实现、评测题目与答案、真实用户数据。
建议规模仍是 30–60 篇短文档 / 100–300 切片；本批草案 20 篇，审核清单见
[2026-12-09-knowledge-p1a-corpus-review.md](2026-12-09-knowledge-p1a-corpus-review.md)。

## 7. 评测（R1 / R2 / R4 / R5）

| 数据集 | 用途 | 何时跑 | 口径 |
| --- | --- | --- | --- |
| `eval/questions.jsonl` | core 调参 | P1-A / P1-B 迭代期 | 段落级 Recall@5（doc+section+anchor 三重匹配），25 题 |
| `eval/regression.jsonl` | 公开回归（split=regression） | P1-A 已跑，可反复回归 | 同口径，12 题；**不承担最终验收** |
| `eval/unseen.jsonl`（P1-B 新增） | 独立未见题集 | 语料冻结后撰写，**只跑一次** | ≥12 题，单独报告；不得用于调参 |
| `eval/negative.jsonl` | 无关/低相关/冲突 | P1-B | 空结果率、证据不足正确率、冲突澄清率，20 条 |
| `eval/safety.jsonl` | 数据层/代码层断言 | P1-A | 只报"结构断言通过"，不报"安全通过" |

正确性主判定用 `answer_points` / `forbidden_claims`（语义），`auto_hints` 只做初筛复核。
检索层用 `evidence_status` 四态判定；**P2 的回答行为（拒答、引用、措辞）单独验收**，
不得用检索状态冒充回答正确率。细则见 [tests/knowledge/README.md](../../tests/knowledge/README.md) §5–§8。

## 8. 验收（P1 退出条件映射）

| 计划退出条件 | 判定方式 | 阈值 |
| --- | --- | --- |
| 同一资料重复导入不增加条目 | 导入两次，行数相等且 `content_hash` 未变 | 差 = 0 |
| 删改与重启可复现 | 删文档→检索 0；改文档→旧切片失效；重启→`index_version` 不变 | 三项全过 |
| 已覆盖题 Recall@5 ≥ 85% | core 25 题 + regression 12 题回归；最终以 unseen ≥12 题单独报告 | ≥ 85%（ADR D7） |
| 检索 p95 ≤ 1s | 冷/热各 100 次，分别记 p50/p95 | p95 ≤ 1000ms（ADR D7） |
| 无关查询不硬答 | `negative.jsonl` 的 unrelated 8 条 | 空结果率 100% |
| 证据不足不编造 | low_relevance 6 条 | 正确率 100% |
| 冲突型号不单方面肯定 | conflict 6 条 | 澄清率 100% |
| 离线故障不影响原 Agent | P1 不接 Agent；停服务后主站健康 | 200 |
| 无公网端口 | `docker ps` / `ss -lntp` 无宿主映射 | 0 个映射 |

P1-A 的单独验收：导入幂等、清洗断言（`safe-006a`/`safe-013`）、`index_version` 稳定性、
关键词检索与归一化用例。P1-A **不跑** Recall（没有向量与混合，不冒充完整验收）。

## 9. 资源与运维

- 限额：`mem_limit: 384m`、`cpus: "1.0"`（同机时的爆炸半径上限；独立节点可放宽）。
- 单 worker（`uvicorn --workers 1`）。
- 权重进镜像或独立只读卷，运行时不下载；pip 走清华镜像；权重来源写进 Dockerfile 注释。
- 日志只记 `request_id / 耗时 / 命中数 / index_version`，不记完整 query。
- `knowledge_data` 卷随现有备份链；索引可全量重建，备份优先级低于语料原件。

## 10. 风险与回滚

| 风险 | 触发 | 回滚 |
| --- | --- | --- |
| 模型下载失败/版本漂移 | P1-B 首次构建 | 权重随镜像 + SHA-256；失败即停，不降级到运行时下载 |
| 导入把坏数据写进索引 | 批量导入 | `--dry-run` + 事务 + 失败报告；`index_version` 回切 |
| 内存超限被 OOM | 检索并发 | 限额触发重启是局部故障；先降 `top_k`/并发 |
| 检索质量不达标 | P1-B 评测 | 先调切片、别名、归一化；不达标不接线上 |
| 语料授权出问题 | 审核 | 按 `license` 批量下线；删除幂等可重放 |
| 评测题目污染语料 | 导入目录写错 | 导入器只认 `docs/help/**`；`never_import` 命中即失败 |

## 11. 交付清单（P1 完成时）

1. P1-A：服务 + 导入 + 关键词检索 + 测试 + 结构断言报告。
2. P1-B：向量/混合 + 模型对比 + Docker profile + core/regression/unseen/negative 评测报告 + 资源实测。
3. `docs/audit/<日期>-knowledge-engine-p1.md`：分子分母、冷/热延迟、失败项与处理。
4. PR 描述按模板写模块、兼容性、验证命令与结果、依赖顺序、回滚。
5. **不合并、不部署**，等所有者明示。

## 12. 明确留给 P2（暂不批准）

- `src/lib/agent/knowledge/` 客户端与意图路由；
- chat route 证据注入、`sources` SSE 事件、`agent_messages.sources` 迁移；
- `LEMO_KNOWLEDGE_*` 与 shadow/answer 模式；
- 引用编号映射、URL 白名单、UI「参考资料」；
- 与 provider 条款相关的商业化决策（见 [条款登记](2026-12-08-agent-provider-license-register.md)）。
