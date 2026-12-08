# ADR-001：小乐知识引擎的组件选型与部署形态

- 状态：**已采纳（2026-12-08 复审）**；D1 按审查意见确认：P1 使用独立 SQLite + FTS5 + NumPy，
  不引入 Qdrant，不迁移 PocketBase；Qdrant 仅在规模/性能触发条件满足时再评估。
- 日期：2026-12-08（初次 23:00，复审整改 23:50）
- 相关：[P0 基线审计](2026-12-08-knowledge-engine-baseline.md) · [P1 实施建议](2026-12-08-knowledge-engine-p1-plan.md) · [阶段闸门](2026-12-08-knowledge-engine-stage-gates.md) · [计划原文](../planning/LEMO-Knowledge-Engine-V1.0.md)
- 决策范围：在**建议层**定组件与边界；不写代码、不改 Compose、不部署。

## 1. 背景与约束

计划已经定了大方向（免费云端 LLM + 本地知识供给、不迁移 PocketBase、不自部署生成式 LLM）。
本 ADR 只解三个 P0 必须回答的问题：**向量库放哪、Embedding 用哪个、服务怎么部署**。

硬约束（全部来自 P0 实测，不是假设）：

| # | 约束 | 来源 |
| --- | --- | --- |
| C1 | 生产 2 vCPU / 1.7 GiB 内存 / 19 GiB 可用盘；PB 已占 232/384 MiB | 审计 §5 |
| C2 | 服务器直连 HuggingFace 与 Docker Hub 均为 000；PyPI 可通但慢 | 审计 §5.3 |
| C3 | 首批语料只有 100–300 切片量级，扩到 1 万才谈索引优化 | 计划 §03/§05 |
| C4 | 中文为主，混英文/日文型号别名；必须做标点与全半角归一化 | 计划 §03 |
| C5 | 不允许新增公网端口；浏览器不得直连；不传用户 token | 计划 §01/§05 |
| C6 | 组件许可必须可商用（BGE-M3 MIT、Qdrant Apache-2.0 已核） | 审计 §6.3 |
| C7 | 回滚优先关开关，其次切旧索引/旧镜像；索引可全量重建 | 计划 §05 |

## 2. 决策

### D1：向量库

**P1 采用「SQLite（元数据 + FTS5 关键词）+ 进程内 numpy 余弦暴力检索」，不引入 Qdrant。**
（2026-12-08 审查采纳。）Qdrant 保留为**升级路径**，触发条件写死在 D1.1。

理由：

1. 300 个 1024 维向量 = 约 1.2 MB 原始内存；每次查询 300×1024 次乘加，单核毫秒级。
   在这个规模上，向量库带来的过滤/索引能力用不到，却要多一个容器、端口、卷、健康检查与升级面。
2. 生产已经用 SQLite（PocketBase）作为唯一持久化形态，运维心智不变；
   SQLite 文件可直接快照、可 `.backup`、可整目录进现有备份链。
3. 关键词与向量在同一事务里读写同一份切片表，**去重、失效删除、幂等 upsert 只需要一套逻辑**；
   跨两个存储做双写一致性是 P1 最不该引入的复杂度。
4. 反正是「可重建索引」，换库的成本 = 重建脚本，而不是数据迁移。

**D1.1 何时换 Qdrant（任一满足，与 D7 一致）**：切片数 > 10,000；或过滤检索 p95 > 300ms；
或多写者/多副本需求。换库时 `POST /v1/retrieve`、`GET /healthz` 契约不变，只换存储实现。

> 这是对计划「默认候选 Qdrant」的**有意偏离**，请审查时明确批准或驳回。
> 若驳回，P1 按 Qdrant 实施，代价是多一个容器（估算常驻 100–200 MiB）与一次 compose 变更。

### D2：Embedding 模型

**P1 并行评测两个候选，用冻结题集选一个，不先验选型：**

| 候选 | 维度 | 许可 | 优点 | 风险 |
| --- | --- | --- | --- | --- |
| `BAAI/bge-m3` | 1024 | MIT | 多语言（中/英/日）、长文本、检索表现强 | 权重体积 GB 级；CPU 编码慢；13.7 GB 的 HF 仓（含多格式）对 19 GB 可用盘不友好 |
| `BAAI/bge-small-zh-v1.5` | 512 | MIT | 体积小一个量级、CPU 快、中文检索够用 | 英文/日文别名弱，型号跨语言匹配可能掉点 |

**选择规则（写在前面，避免事后找理由）**：

- 在 P1 的 25 道站内帮助题 + 计划导入的 30–60 篇文档上，分别计算 `Recall@5` 与 p95 编码/检索延迟；
- 若轻量模型 `Recall@5 ≥ 85%` 且与 BGE-M3 差距 ≤ 5 个百分点 → **选轻量模型**（资源优先）；
- 若 BGE-M3 领先 > 5 个百分点，且其常驻内存能被 P2 的预算吸收 → 选 BGE-M3；
- 两者都不达标 → 先调切片/别名/归一化，不换更重的模型。

**过渡默认值**：`bge-small-zh-v1.5`（int8/ONNX，CPU）。它让 P1 在开发机上一天内跑通闭环；
BGE-M3 只作为对照实验，不默认下载到生产机。

**阶段切分（复审补充）**：P1-A 只做服务骨架、契约、导入、清洗、幂等与关键词检索，**不引入模型推理**；
P1-B 才做本地 Embedding、NumPy 向量检索、混合与模型对比。这样"模型下载失败/选型未定"不会堵住
语料与导入链路，也避免把未验证的推理代码提前塞进仓库。

### D3：服务形态与部署

| 项 | 决策 |
| --- | --- |
| 语言/框架 | Python 3.11 + FastAPI + uvicorn（单 worker） |
| 位置 | `services/knowledge/`（新目录），独立镜像，独立 Compose profile `knowledge`，**默认不启动** |
| 端口 | 容器内 8091；**不发布宿主端口**；只挂在 `lemo_default` 内网，web 通过服务名访问 |
| 资源 | P2 若同机：`mem_limit: 384m`、`cpus: "1.0"`（与 PB/worker 同款"爆炸半径上限"语义）；扩容后放宽 |
| 健康 | `GET /healthz` 返回 `{status, index_version, model_revision, chunks}` |
| 持久化 | 命名卷 `knowledge_data`（SQLite + 切片）；模型权重进镜像或独立只读卷，**运行时下载禁止** |
| 镜源 | 构建期 pip 走清华镜像；权重来自 ModelScope 或 hf-mirror，下载后校验 SHA-256 并写进镜像标签 |
| 启动 | 只在本地/测试环境验证；生产 P2 前不得 `up` |
| 回滚 | 关 `LEMO_KNOWLEDGE_ENABLED`；其次切回上一镜像/索引版本；不碰 PB 数据 |

### D4：检索融合

| 项 | 决策 |
| --- | --- |
| 召回 | 向量 top-10 + 关键词（SQLite FTS5，中文按 2-gram 或 jieba 分词）top-10；FTS5 编译不可用时降级为 Python 内的 2-gram 倒排（切片量小，内存装得下） |
| 融合 | RRF（k=60），取前 5 |
| 阈值 | 不设硬性相似度阈值；用冻结题集校准，只在 shadow 期观察 |
| 重排 | **不引入 reranker**（计划明确：召回够但排序差才考虑，且需要真实数据） |
| 归一化 | 全半角、大小写、型号标点（`-`/`／`/空格/`·`）、常见别名表 |
| 切分 | 标题+小节头作为前缀；目标 400–600 字/片，重叠 80–120 字；表格与步骤不跨片 |
| 预算 | 证据 ≤ 5 片 / ≤ 1500 token；超出按 RRF 截断 |

### D5：数据契约

沿用计划 §05，补三条实现决定：

1. `doc_id` = `sha256("doc:" + source_id)[:16]`（编辑不换身份），`chunk_id` = `sha256(doc_id + section_path + text)[:16]`；
   原文修订靠 `content_hash` 判定，**禁止用自增序号当稳定 ID**。
2. 索引只收 `active && review_status=approved && visibility=public` 三态齐备的切片；
   三态之外一律不出现在 `hits[]`（在 SQL 层过滤，不靠应用层事后筛）。
3. `index_version` 必须由**四项输入**共同决定（复审 R3 + P1-A 启动修订）：

   | 输入 | 含义 | 变更触发 |
   | --- | --- | --- |
   | `index_format` | 索引格式版本（chunk 表结构、ID 规则） | 任何 schema/ID 规则改动 |
   | `embedding_model_revision` | 模型短哈希 + 修订号；P1-A 固定 `none` | 换模型或换权重版本 |
   | `preprocess_fingerprint` | 归一化规则、切片长度/重叠、分词器版本的哈希 | 改切片/清洗/分词 |
   | `corpus_manifest_sha256` | **实际索引集合**清单哈希（见下） | 增/删/改任何文档，或审核/可见性/许可/授权状态变化 |

   `index_version = idx<format>.<model>.<preproc8>.<corpus16>`（例：`idx2.none.38461df4.67e65f61a56610aa`）。
   **禁止**用日期、自增号或切片数当版本号。

   清单哈希规范（P1-A 已实现于 `services/knowledge/knowledge/version.py`）：

   - 只取**实际可检索**的切片：`docs.active=1` 且 `authorization_status='approved'` 且 `review_status='approved'` 且 `visibility='public'`
     且 `license` 在白名单内；
   - 按 `chunk_id` 升序，每行
     `chunk_id \t doc_id \t chunk_content_hash \t doc_content_hash \t metadata_hash \t active`；
   - 行间 `\n`，取 SHA-256 的**前 16 位十六进制**（少于 16 位即不合规）；
   - `metadata_hash` 是文档元数据统一指纹（S3）：标题、许可、审核、可见性、授权状态与引用、
     `active`、来源 URL、来源更新时间、文档版本；撤销授权、转私有、改 URL 都会换版本，即使正文没变。
   - `mode`（formal/fixture/diagnostic）与 `namespace` 持久化在 meta 里；打开时不一致直接拒绝（S2），
     正式服务种拒绝 fixture/diagnostic 索引。

### D6：语料边界（复审新增，P1-A 启动修订）

**首批语料只允许 `docs/help/**`——经过公开性与授权审核的 LEMO 自有用户帮助资料。**

配套四条硬机制（均由 P1-A 实现并有测试）：

1. **逐篇授权记录**：`source_id / approved / approver / approved_at / license / scope / version / content_sha256`；
   缺记录或 `approved=false` 一律不导入；`content_sha256` 是文件字节哈希，文件改动即失效。
2. **内容哈希**：授权记录与文件不一致 → 导入失败（不是"更新一下就好"），必须重新审核。
3. **路径规范化**：NFC + 反斜杠归一；拒绝绝对路径、空段、`..`、`~`、百分号编码。
4. **符号链接防绕过**：根目录、每一级父目录与目标文件都拒绝符号链接；`realpath` 必须仍在根内。

明确排除（写入 `tests/knowledge/eval/corpus-manifest.json` 的 `never_import`，导入器按它拒绝）：

- 内部安全审计与风险登记（`docs/audit/**`）、内部路线图（`docs/planning/**`）；
- 服务器/部署/运维文档（`docs/DEPLOY.md`、`docs/OPERATIONS.md` 等）与任何含地址、口令、拓扑的内容；
- 代码与实现（`src/**`、`backend/**`、`worker/**`、`scripts/**`）；
- 评测题目/答案本身（`tests/knowledge/**`）——题目不是帮助文档，入库即污染评测；
- 真实用户数据（帖子、评论、私信、展柜、个人进度）。

理由：知识引擎要回答的是"用户怎么用 LEMO"，不是"LEMO 内部怎么实现"。内部资料一旦入库，
既过不了公开性审核，也会把攻击面（路径、配置名、内部规则）带进回答。

### D7：阈值与阶段（单一来源，复审第 7 条）

ADR 与 P1 计划必须引用同一组数字；下列数值为唯一来源，改动需同时改两处并说明理由。

| 项 | 值 | 适用阶段 | 说明 |
| --- | --- | --- | --- |
| 段落级 `Recall@5` | **≥ 85%** | P1-B 验收 | core 25 题；regression 12 题是公开回归集（P1-A 已跑），最终验收另用 unseen ≥12 题 |
| 检索 p95 | **≤ 1000 ms** | P1-B 验收 | 冷/热各 100 次，指定机器 |
| 检索客户端超时 | 1500 ms | P2 | 超时降级，不阻塞回答 |
| 证据预算 | ≤ 5 片 / ≤ 1500 token | P2 | 超出按 RRF 截断 |
| `evidence_status` 充分阈值 | 覆盖率 **0.6**（可配置） | P1-A 起 | P1-B 用 core 集校准后冻结 |
| Qdrant 重新评估 | 切片 **> 10,000**；或带过滤检索 p95 **> 300 ms**；或需要多写者/副本 | P1-B 之后 | 任一满足才评估，不提前引入 |
| 阶段 | P1-A（无模型）→ P1-B（Embedding）→ P2（暂不批准） | — | 见 [阶段闸门](2026-12-08-knowledge-engine-stage-gates.md) |

## 3. 备选方案与否决理由

| 方案 | 否决理由 |
| --- | --- |
| pgvector / Postgres | 站点没有 Postgres；为 300 片引入一套新数据库违背"不迁移、不新增组件" |
| Zilliz/Milvus/Weaviate | 对 300 片是重型组件，运维与内存成本远超收益 |
| 云端 Embedding API（如智谱 Embedding-3） | 数据要出站、按量计费、与"本地知识引擎"目标冲突；且免费档条款已受限 |
| LangChain / LlamaIndex | 抽象层会掩盖切片与 RRF 的真实行为，出问题难定位；本项目代码量小，直接实现更可控 |
| 在 Next.js 进程内做向量检索 | 会污染 web 的内存与构建产物，且 Node 侧没有成熟的本地 embedding 运行时；失败面与主站耦合 |
| 直接把文档全文塞进上下文 | 200K 上下文虽大，但每题都塞会拖慢延迟、放大注入面、无法给出可核验引用 |
| 让模型自主决定是否检索（工具化） | 计划明确"检索不依赖免费模型发起工具调用"；免费档不稳定，工具循环会吃掉首字延迟 |

## 4. 资源预算（估算，P1 必须实测替换）

| 方案 | 常驻内存（估） | 首次下载 | 同机可行性 |
| --- | --- | --- | --- |
| A：BGE-M3 fp32 + Qdrant + FastAPI | 模型权重 GB 级 + 运行时 + 向量库 → **≥ 2.5 GB** | 数 GB | ❌ 超过整机 1.7 GiB（明确不可行） |
| B：bge-small-zh int8 + SQLite + FastAPI | 约 **250–400 MiB** | 数百 MB | ⚠️ 勉强，但 web 构建期会争抢；建议 P2 扩容或独立节点 |
| C：知识服务独立节点（bge-m3 可选） | 4 GiB 机器上可从容运行 | 数 GB | ✅ 推荐用于 P2 之后的正式回答模式 |

> 数字是**预算假设**，不写进验收门槛；P1 结束时用 `docker stats` / `psutil` 实测回填本表。

## 5. 后果（Consequences）

**正面**：P1 组件数最少（一个容器 + 一个文件），失败面小；接口契约与存储实现解耦，未来换 Qdrant 不动调用方；
许可干净（MIT/Apache-2.0）；不需要 GPU、Redis、reranker。

**负面**：暴力检索在 1 万片以上会退化（已写切换条件）；SQLite 单写者不适合高并发写入（P1 只有导入任务写）；
轻量模型在英文/日文别名上可能掉点（用 D2 的选择规则兜底）。

**需要后续 ADR 的事项**：P2 的 provider 商业化路径（与智谱条款相关，属于商务而非技术）；
P3 的产品标识字段迁移；P5 是否引入缓存与 reranker。

## 6. 复审整改对照（2026-12-08）

| 审查项 | 本 ADR 的落点 |
| --- | --- |
| D1 采纳 SQLite，不引 Qdrant | 状态改为「已采纳」；D1 保留 Qdrant 升级触发条件 |
| Qdrant 按性能决定 | D1.1 三个触发条件不变，未提前引入 |
| P1 仅本地、P2 不批准 | 见 [阶段闸门](2026-12-08-knowledge-engine-stage-gates.md) G1/G2 |
| R3 版本生成规则 | D5.3 改为四项输入 + 清单哈希规范 |
| R1 语料污染 | D6 语料边界 + `corpus-manifest.json` |
| 免费条款独立登记 | 见 [供应商条款登记](2026-12-08-agent-provider-license-register.md) |
