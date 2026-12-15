# LEMO 知识服务

## 随版本自动同步

本地使用 `npm run docker:up`，发布使用仓库部署脚本。首次配置时将 knowledge 加入 COMPOSE_PROFILES，KNOWLEDGE_MODEL_DIR_HOST 指向已验签的 BGE 模型目录。双库同进程时将 LEMO_KNOWLEDGE_URL 与 LEMO_KNOWLEDGE_MODELS_URL 都设为 http://knowledge:8091，两个 EXPECT_INDEX_VERSION 留空。问答仍受 ENABLED、MODE 和灰度控制，构建索引不会开启问答。裸 docker compose up 可能复用旧容器，单纯保存文件不会热更新。

- 前端和小乐共读 src/lib/public-business.json，覆盖主导航、已登记的个人中心菜单、私信开关、图片数量与大小、GLB 大小。新增业务类型时需在 public_corpus.py 登记对应模板，并让页面使用同一配置。不会抓取任意 JSX、用户内容或后台数据。
- 模型档案只维护 src/lib/models/data/batch-数字.json。通过审核的公开事实使用 publication=approved、rights=facts-only。新增批次自动发现，修改档案时同步更新 updatedAt，改回 pending 或移除记录会撤下索引与引用。现有 105 条的生成文本已与历史授权摘要逐条核对。拒绝意外清空全部档案。
- 历史 docs/models 和授权清单保留作审核基线。人工编写的帮助原文与教程仍须通过原有摘要校验。公开配置派生内容单独标明 public-config-v1，日期取档案更新日或本规则生效日，不能视为新的人工签名。

部署预检按来源摘要、切片规则和向量模型版本查找快照。变更时复制上一版 SQLite，删除已撤回来源，复用校验通过的相同切片向量。新旧版本分别保存在 /data/releases 下，旧数据卷保留。校验通过后启动脚本原子替换 /release/current.json，Web 只读该清单，显式指定版本优先。健康检查核对启用的各库版本。预检失败中止部署，启动后异常需按发布流程回退到上一提交并重新部署，已有快照可直接复用。快照目前保留，需关注卷空间。

## 历史 P1-A 说明

> 状态：P1-A（含 PR #132 复审整改 R1–R14）。**仅本地离线**：不接 Next.js、不写 PocketBase、
> 不调生成式模型、不开放公网端口；未引入 Embedding/NumPy/Qdrant/reranker/Redis。
> 契约与阈值见 [P1 计划](../../docs/audit/2026-12-08-knowledge-engine-p1-plan.md)、
> [ADR-001 D5–D7](../../docs/audit/2026-12-08-knowledge-engine-adr-001.md)；
> 门禁见 [stage-gates](../../docs/audit/2026-12-08-knowledge-engine-stage-gates.md)；
> 复审整改证据见 [remediation](../../docs/audit/2026-12-09-knowledge-p1a-remediation.md)。

## 1. 能力与边界

| 做 | 不做 |
| --- | --- |
| FastAPI + SQLite + FTS5 关键词（默认/降级） | Qdrant / Redis / reranker（未获批准） |
| 本地 ONNX Embedding + SQLite 向量 + NumPy 余弦 + RRF 混合 | 运行时下载权重 / 云端模型 |
| 契约：`POST /v1/retrieve`、`GET /healthz` | 修改现有 Agent 对话链路 / Next.js / PB / 迁移 |
| 授权对账、清洗、切片、幂等、删除、撤销、FTS 重建 | 生成式模型调用 / 生产密钥 / 公网端口 |
| `index_version` 四项输入、事务、一致读快照 | 自动抓取、管理后台、P2 引用 |

## 2. 快速开始（本地）

```bash
cd services/knowledge
python -m venv .venv && . .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements.txt -r requirements-dev.txt

# 工厂模式启动，import 阶段不会建库（R13）
uvicorn --factory knowledge.api:create_app --host 127.0.0.1 --port 8091
curl -s http://127.0.0.1:8091/healthz
```

> 只监听 `127.0.0.1`；仓库里没有任何 compose 或端口映射把它暴露出去。

## 3. 语料、授权与模式

- **正式模式（默认）**：`KNOWLEDGE_NAMESPACE` 未设置时语料根固定 `docs/help`、前缀固定 `docs/help/`；传 `--root/--prefix` 直接 exit 2。
- **第二个正式命名空间 `docs/models`**：同一代码与镜像，设置
  `KNOWLEDGE_NAMESPACE=docs/models` 与 `KNOWLEDGE_CORPUS_ROOT`（默认 `/app/docs/models`），
  前缀自动切到 `docs/models/`；授权清单默认 `corpus/models-authorizations.json`。
  `docs/help` 的根目录、前缀、授权清单、冻结索引与默认值完全不变。
- **夹具/草案诊断**：必须 `--mode fixture|diagnostic --root <独立目录>`，且 `--db` 不能是正式默认库。
- **模式持久化**：`mode`（formal/fixture/diagnostic）与 `namespace` 写在 SQLite meta 里；
  同一库换模式打开直接报 `IndexModeMismatch`；正式服务拒绝 fixture/diagnostic 索引（不靠 cwd/默认路径猜）。
- 授权清单 `corpus/authorizations.json`（`docs/help`）与
  `corpus/models-authorizations.json`（`docs/models`）字段：
  `source_id / approved / approver / approved_at / license / scope / version / content_sha256`。
  - `approved` 必须是布尔值（`"false"` 字符串会被拒绝）；
  - `scope` 全局白名单为 `public-user-help / public-model-knowledge`，且**按命名空间绑定**：
    `docs/help` 只接受 `public-user-help`，`docs/models` 只接受 `public-model-knowledge`；
  - `license` 只允许 `project / licensed / public-domain`；
  - `approved_at/source_updated_at` 为 `YYYY-MM-DD`，`version` 匹配 `[A-Za-z0-9._-]{1,64}`，
    `content_sha256` 为 64 位小写十六进制。
- `content_sha256` 是**文件字节**的 SHA-256；文件改动后旧授权失效（导入失败并下线旧索引）。
- **元数据指纹**：标题、许可、审核、可见性、授权状态与引用、`active`、来源 URL、更新时间、
  文档版本统一算 `metadata_hash`；幂等判断、实际更新、`index_version` 都只认它。
- **权威对账**：不在清单、记录移除、`approved=false`、源文件缺失、许可/字段非法、哈希不匹配，
  都会把旧索引下线（删除 docs/chunks/FTS），不会继续服务旧内容。
- **重复记录**：同一 `source_id` 出现多条（无论批准/撤销）时**全部作废**并下线旧索引，绝不先到先得。
- **清单损坏**：整份缺失/JSON 损坏/结构不对 → fail-closed（exit 2），不打开数据库、不动索引。
- 路径安全：拒绝绝对路径、`..`、`~`、百分号编码、符号链接与 Windows junction（含父目录）。
- 引用 URL 白名单：`/help`、`/tools`、`/agent`；未收录返回 `null`，不拼 `/help/<slug>`。
- 逐篇审核清单：[2026-12-09-knowledge-p1a-corpus-review.md](../../docs/audit/2026-12-09-knowledge-p1a-corpus-review.md)。

## 4. 导入 / 删除 / 重建

```bash
# 正式模式：--db 在子命令之前；dry-run 走内存库，不创建任何文件
python cli.py --db data/knowledge.db import --auth corpus/authorizations.json --dry-run
# dry-run = 空库导入预演（输出 preview: "empty-db"），不预测已有库差异
python cli.py --db data/knowledge.db import --auth corpus/authorizations.json

# 夹具模式（独立库 + 显式 root）
python cli.py --db /tmp/fixture.db --mode fixture --root ../fixtures/corpus import --auth /tmp/auth.json

# docs/models 正式命名空间（容器内；本机需把 KNOWLEDGE_CORPUS_ROOT 指向仓库 docs/models）
KNOWLEDGE_NAMESPACE=docs/models KNOWLEDGE_CORPUS_ROOT=/app/docs/models \
  python cli.py --db /data/knowledge-models.db --mode formal --namespace docs/models \
  --embedder onnx --model-dir /models/bge-small-zh-v1.5 \
  import --auth corpus/models-authorizations.json

python cli.py --db data/knowledge.db remove --source-id docs/help/build.md
python cli.py --db data/knowledge.db rebuild-fts
python cli.py --db data/knowledge.db stats
```

- 退出码：有 `failed` 或授权 schema 错误 → 1；模式/参数错误 → 2；全部成功 → 0。
- 失败报告：`--report report.json`；`warnings` 列出"未授权已跳过"的文件。
- `rebuild-fts` 从 chunks 全量重建 FTS；启动时行数不一致会自动重建。

## 5. 检索契约

```http
POST /v1/retrieve
{"query": "发布笔记最多几张图", "domain": "help", "top_k": 5, "request_id": "req_..."}
```

```json
{
  "status": "ok",
  "evidence_status": "sufficient",
  "index_version": "idx1.none.38461df4.67e65f61a56610aa",
  "hits": [
    {
      "chunk_id": "…",
      "doc_id": "…",
      "section": "图片数量",
      "excerpt": "从底部导航中间的「+」进入发布笔记。单帖最多 9 张图片…",
      "source_type": "user_help",
      "source_id": "docs/help/publish-note.md",
      "source_url": "/help",
      "source_updated_at": "2026-12-09",
      "score": 0.625,
      "matched_terms": 5
    }
  ],
  "message": "检索到相关帮助条目（检索状态，不代表事实已核验）",
  "request_id": "req_..."
}
```

- `product_ids` 非空 → **400**（P1-A 不支持结构化产品过滤，明确拒绝而不是静默忽略）。
- `domain` 接受 `help` / `models`；自 2026-12-15 起与库 namespace **绑定**：
  `help ↔ docs/help`、`models ↔ docs/models`，请求了未配置的库一律 **400**（跨库复用被拒绝）。
  未声明 `domain` 的请求仍打主库（旧行为）。诊断/夹具 namespace 不启用绑定。
- `top_k` 1–10，默认 5；查询 1–500 字。
- `evidence_status`：`sufficient / insufficient / conflict / none`。
  **`sufficient` 是检索启发式状态（覆盖率 ≥0.6），不是事实可信度**，P2 不得作为唯一放行依据。
- `excerpt` 是命中词附近的有界窗口（≤240 字），总预算 ≤1200 字；不是整片。
- 检索内部预算 800ms，超时 503；P2 客户端另设 1500ms。
- 检索使用一致读快照：`index_version` 与 hits 同一事务读取。

## 6. 索引版本

```
index_version = idx<format>.<model>.<preproc8>.<corpus16>
```

- `format`：索引 schema 版本（当前 `1`）；`model`：P1-A 固定 `none`；
- `preproc8`：归一化/分词/切片参数指纹；
- `corpus16`：实际索引集合清单哈希（16 位），每行含 chunk/doc 哈希、审核、可见性、许可、
  `authorization_status`、`authorization_ref`、`doc_version`、`active`。
- 启动校验 format/model/preprocess；不匹配抛 `IndexFormatMismatch`，禁止复用旧库。
- 事务：docs/chunks/FTS/index_version 同一 `BEGIN IMMEDIATE`。

## 7. 测试与评测

```bash
python -m pytest                        # 100 例：契约/导入/路径/清洗/检索/版本/安全/整改/评测器/S1-S3
python cli.py --db data/knowledge.db eval --questions ../../tests/knowledge/eval/questions.jsonl --top-k 5
```

- 评测器区分 `candidate_recall@k`（返回切片含锚点）与 `evidence_recall@k`（excerpt 含锚点，主指标），
  summary 含分子/分母。
- 正式语料未批准 → **关键词 Recall@5 基线 N/A**；草案诊断 core 20/25=80%、regression 11/12=91.7%，
  只作 P1-B 对照（见测试报告）。

## 8. 已知限制（P1-B 要解决）

1. 纯关键词对同义改写敏感（太久/超时、聊天记录/历史会话、搜/搜索），草案诊断的 miss 全部来自这里。
2. `conflict` 只认型号/比例信号；语义级冲突要到 P1-B 用向量+阈值再校准。
3. 证据窗口 240 字：长切片里靠后的锚点可能不在 excerpt 内（这是"模型实际可见证据"的真实约束），
   P1-B 需要在预算内调整窗口或分片。
4. 单写者 + RLock 适合当前规模；万级切片需按 ADR D7 评估 Qdrant。


## 9. P1-B（向量 / 混合 / 技术债 / Docker）

### 9.1 检索引擎

- `keyword`（默认，P1-A 路径）／`vector`／`hybrid`；环境变量 `KNOWLEDGE_ENGINE`。
- 向量：`chunk_vectors` 表 + NumPy 余弦；模型 revision 进入 `index_version`。
- 混合：关键词 top10 + 向量 top10 → RRF(k=60) → top5；精确型号信号必须整体命中候选。
- 导入时同事务写 docs/chunks/FTS/vectors/version；删除/撤销同步级联删除向量。

### 9.2 Embedding

- `Embedder` 协议：`HashEmbedder`（仅测试/开发对照）与 `OnnxEmbedder`（CPU）。
- 权重放在 `models/`，必须带 `MANIFEST.json`（revision/dim/license/文件 SHA-256）；
  校验失败直接拒绝加载；运行时零下载。详见 [models/README.md](models/README.md)。

### 9.3 评测 / 校准 / 规模

```bash
python cli.py --db data/knowledge.db --embedder onnx --model-dir models \
  eval --questions ../../tests/knowledge/eval/questions.jsonl --split core --engine hybrid
python cli.py ... eval-negative --questions ../../tests/knowledge/eval/negative.jsonl --engine hybrid
python cli.py ... calibrate --questions ../../tests/knowledge/eval/questions.jsonl --split core --engine hybrid
python cli.py bench-scale --chunks 10000 --dim 512
```

- 指标分开：`candidate_recall@k`（返回切片）与 `evidence_recall@k`（模型可见 excerpt）。
- 默认 k=5；`sufficient` 只是检索启发式，不是事实可信度。
- 1 万切片、512 维：版本重算 150ms、hybrid ~764ms、Python 峰值 ~58MB。

### 9.4 Docker（默认关闭）

```bash
COMPOSE_PROFILES=proxy,knowledge docker compose up -d knowledge
```

- 无宿主端口（仅 expose 8091）；`mem_limit: 512m`、`cpus: "1.0"`；healthcheck 探 `/healthz`。
- 权重只读挂载、运行时零下载；`knowledge_data` 卷持久化。

### 9.5 测试

```bash
python -m pytest   # 契约/导入/路径/清洗/检索/版本/安全/向量/混合/双知识库（test_dual_kb.py 10 例）
```

### 9.6 双知识库（一个进程两个库，默认关闭）

同一进程可再打开一个只读库（站内帮助 + 专业模型知识），**BGE ONNX 只加载一次**，
同一个 `Embedder` 实例服务两个库（2C2G 下模型内存只有一份）。

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `KNOWLEDGE_SECONDARY_DB` | 空（关闭） | 第二库 DB 路径，例如 `/data-models/knowledge-models.db` |
| `KNOWLEDGE_SECONDARY_NAMESPACE` | 空 → `docs/models` | 第二库 namespace；必须与主库不同 |

```bash
# 1) 把正式 docs/models 索引导入第二库（一次性任务容器；DB 落到 models 独立卷）
#    --model-dir 必须指向含 MANIFEST.json 的模型目录（compose 里是 /models）；
#    corpus 需挂到容器内 /app/docs/models（镜像只自带 docs/help 授权清单）。
docker run --rm --user root \
  -e KNOWLEDGE_NAMESPACE=docs/models -e KNOWLEDGE_CORPUS_ROOT=/app/docs/models \
  -v "$PWD/docs/models:/app/docs/models:ro" \
  -v "$PWD/services/knowledge/models:/models:ro" \
  -v knowledge_models_data:/data-models \
  lemo-knowledge:p2f python cli.py --db /data-models/knowledge-models.db \
  --mode formal --namespace docs/models --embedder onnx --model-dir /models \
  import --auth /app/corpus/models-authorizations.json

# 2) 启动（两个 env 都设置才启用第二库；缺失文件只降级第二库并打 WARNING）
KNOWLEDGE_SECONDARY_DB=/data-models/knowledge-models.db \
KNOWLEDGE_SECONDARY_NAMESPACE=docs/models \
uvicorn --factory knowledge.api:create_app --host 0.0.0.0 --port 8091
```

- `/healthz` 顶层字段仍指主库（向后兼容），第二库在 `secondary` 对象里；关闭时 `secondary: null`。
- 第二库缺失/损坏/namespace 与主库相同 → 忽略第二库 + WARNING，主库继续服务；
  `domain=models` 请求返回 400，不会静默回落到 help。
- 回滚 = 清空这两个 env 并重启（无需回滚代码）。
