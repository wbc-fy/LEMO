# LEMO 知识服务（P1-A：关键词检索 MVP）

> 状态：P1-A，**仅本地离线**。不接 Next.js、不写 PocketBase、不调生成式模型、不开放公网端口。
> 契约与阈值见 [P1 计划](../../docs/audit/2026-12-08-knowledge-engine-p1-plan.md) 与
> [ADR-001](../../docs/audit/2026-12-08-knowledge-engine-adr-001.md)；阶段闸门见
> [stage-gates](../../docs/audit/2026-12-08-knowledge-engine-stage-gates.md)。

## 1. 能力与边界

| 做 | 不做 |
| --- | --- |
| FastAPI + SQLite + FTS5 关键词检索 | Embedding / NumPy 向量 / Qdrant / reranker / Redis |
| 契约：`POST /v1/retrieve`、`GET /healthz` | 修改现有 Agent 对话链路 / Next.js / PB / 迁移 |
| 导入：授权校验、清洗、切片、幂等、删除、撤销 | 生成式模型调用 / 生产密钥 / 公网端口 |
| `index_version` 四项输入与重启一致性 | 自动抓取、管理后台、P2 引用 |

## 2. 快速开始（本地）

```bash
cd services/knowledge
python -m venv .venv && . .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements.txt -r requirements-dev.txt

# 空库也能起服务与健康检查（工厂模式，避免 import 时就建库）
uvicorn --factory knowledge.api:create_app --host 127.0.0.1 --port 8091
curl -s http://127.0.0.1:8091/healthz
```

> 服务只监听 `127.0.0.1`；仓库里没有任何 compose 或端口映射把它暴露出去。

## 3. 语料与授权

- 语料根：`docs/help/**`（公开用户帮助资料）。内部审计、部署配置、路线图、代码、评测题、用户数据一律不得入库。
- 授权清单：`corpus/authorizations.json`，字段
  `source_id / approved / approver / approved_at / license / scope / version / content_sha256`。
- `content_sha256` 是**文件字节**的 SHA-256；文件改动后旧授权自动失效（导入会失败并报"内容哈希不一致"）。
- 逐篇审核清单：[2026-12-09-knowledge-p1a-corpus-review.md](../../docs/audit/2026-12-09-knowledge-p1a-corpus-review.md)。
- 路径安全：拒绝绝对路径、`..`、`~`、百分号编码、符号链接（含父目录）与根外真实路径。
- 引用 URL 白名单：`/help`、`/tools`、`/agent`；未收录的一律返回 `null`，不拼假链接。

## 4. 导入

```bash
# 先 dry-run，看会导入什么、失败在哪
python cli.py import --root ../../docs/help --auth corpus/authorizations.json --db data/knowledge.db --dry-run

# 正式写入（幂等：内容与授权都没变时 action=skipped）
python cli.py import --root ../../docs/help --auth corpus/authorizations.json --db data/knowledge.db

# 删除 / 撤销
python cli.py remove --source-id docs/help/build.md
# 或把授权记录 approved 改成 false 再 import（等价于撤销并删除旧索引）

# 统计与版本
python cli.py stats
```

失败报告：`--report report.json` 落盘；`failed` 项带原因，`warnings` 列出"未授权已跳过"的文件。

## 5. 检索契约

```http
POST /v1/retrieve
{"query": "发布笔记最多几张图", "domain": "help", "top_k": 5, "request_id": "req_..."}
```

```json
{
  "status": "ok",
  "evidence_status": "sufficient",
  "index_version": "idx1.none.9802995c.c8e20995c6122a9f",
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
  "message": null,
  "request_id": "req_..."
}
```

`evidence_status` 四态：

| 值 | 含义 | 典型场景 |
| --- | --- | --- |
| `sufficient` | 最佳切片覆盖 ≥ `KNOWLEDGE_SUFFICIENT_COVERAGE`（默认 0.6）的查询词元 | 帮助文档里有答案 |
| `insufficient` | 有命中但覆盖不足 | 只命中型号名、缺产品资料 |
| `conflict` | 查询含 ≥2 个机体/比例信号且无切片同时覆盖 | 跨比例/跨版本适配问题 |
| `none` | 没有命中 | 无关问题 |

**这是检索状态，不是回答行为**：P2 是否拒答、是否带引用、如何措辞，单独验收（见 P1 计划 §7）。

## 6. 索引版本

```
index_version = idx<format>.<model>.<preproc>.<corpus16>
```

- `format`：索引 schema 版本（当前 `1`）
- `model`：P1-A 固定 `none`；P1-B 换成模型短哈希
- `preproc`：归一化/分词/切片参数的指纹（8 位）
- `corpus16`：**实际索引集合**清单哈希（16 位），每行含 chunk/doc 内容哈希与审核、可见性、许可、授权状态

四项任一变化 → 版本变化；同输入重启 → 版本一致。禁止用日期/自增号/切片数。

## 7. 测试与评测

```bash
python -m pytest -q                     # 约 48 例：契约、导入、路径、清洗、检索、版本、安全边界
python cli.py eval --questions ../../tests/knowledge/eval/questions.jsonl --top-k 5
```

- 评测集与口径见 [tests/knowledge/README.md](../../tests/knowledge/README.md)。
- 当前正式语料未批准，**关键词 Recall@5 基线为 N/A**；用草案语料跑出的
  84%（core）/91.7%（heldout）只作 P1-B 对照参考，不作为验收依据。

## 8. 已知限制（P1-B 要解决）

1. 纯关键词检索对同义改写敏感（"聊天记录" vs "对话历史"、"太久" vs "超时"），草案诊断里正是这类题掉分。
2. `conflict` 只认型号/比例信号，语义级冲突（同系列不同机体）要到 P1-B 用向量+阈值再校准。
3. 证据段落级匹配依赖 `section + anchor`；锚点由文档反推（不是先写答案再凑文档），P1-B 冻结后不得再改。
