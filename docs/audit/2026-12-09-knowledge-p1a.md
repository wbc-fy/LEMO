# P1-A 实施报告：本地知识库与关键词检索 MVP（2026-12-09）

> 许可依据：所有者 2026-12-09 明示「P0 复审通过，启动 P1-A」；范围仅 P1-A。
> 结论：**P1-A 已实现并通过本地与 CI 验证**；PR #132 第一轮复审 R1–R14 的整改见 [复审整改报告](2026-12-09-knowledge-p1a-remediation.md)。正式语料尚未批准，**关键词 Recall@5 基线标记 N/A**，
> 草案诊断数据单独列出、不作为验收依据。未启动 P1-B / P2，未合并、未部署。
>
> 门禁：G1-A（stage-gates §4）。阈值统一以 [ADR-001 D7](2026-12-08-knowledge-engine-adr-001.md) 为准。

## 1. 交付范围（A01–A10）

| 编号 | 交付 | 落点 | 状态 |
| --- | --- | --- | --- |
| A01 | FastAPI 骨架、请求/响应契约、健康检查 | `services/knowledge/knowledge/api.py`、`contracts.py` | ✅ |
| A02 | SQLite 文档表/切片表/索引/事务 | `knowledge/store.py` | ✅ |
| A03 | 来源/公开性/授权/审核/路径校验 | `knowledge/importer.py`、`knowledge/paths.py` | ✅ |
| A04 | Markdown 清洗、章节切片、内容哈希、稳定 ID | `knowledge/clean.py`、`knowledge/chunker.py` | ✅ |
| A05 | 导入 CLI、dry-run、幂等 upsert、更新、删除、失败报告 | `cli.py`、`knowledge/importer.py` | ✅ |
| A06 | FTS5 中文关键词、型号归一化、参数校验、公开性过滤 | `knowledge/lexical.py`、`knowledge/text.py`、`store.py` | ✅ |
| A07 | 版本指纹、重启一致、备份恢复/全量重建、FTS 恢复 | `knowledge/version.py`、`store.py`、`cli.py` | ✅（含 R4/R14） |
| A08 | Python 测试、锁定依赖、CI、安全边界 | `tests/`、`requirements*.txt`、`.github/workflows/pr-checks.yml` | ✅ |
| A09 | 20 篇用户帮助文档草案 + 逐篇审核清单 | `docs/help/*.md`（20）、[审核清单](2026-12-09-knowledge-p1a-corpus-review.md) | ✅ 待所有者审核 |
| A10 | 夹具全链路 + 关键词 Recall 基线 | `tests/`、`cli.py eval`、[测试报告](2026-12-09-knowledge-p1a-test-report.md) | ✅ 夹具；正式基线 N/A |

## 2. 契约与启动修订（七项）

| # | 要求 | 实现 |
| --- | --- | --- |
| 1 | `corpus` 哈希 ≥16 位十六进制，含审核/可见性/授权与实际索引集合 | `version.py`：每行含 `review_status / visibility / license / authorization_status / active`，取 SHA-256 前 16 位；写入 `meta.index_version` |
| 2 | G2 拆分为开发许可与上线许可 | [stage-gates](2026-12-08-knowledge-engine-stage-gates.md) §6/§7：G2-dev 不含行为测试，G2-deploy 才要求 |
| 3 | `.status` 与 `.evidence_status` 分离，四态 | `contracts.py` + `lexical.py`：`sufficient / insufficient / conflict / none`；检索验收与 P2 回答验收分开 |
| 4 | 白名单 + 逐篇授权 + 内容哈希 + 路径规范化 + 符号链接防绕过 | `paths.py`、`importer.py`：NFC、反斜杠、拒绝绝对/`..`/`~`/`%`；每级父目录与目标文件拒绝 symlink；授权记录含文件字节 SHA-256 |
| 5 | 保留 heldout，P1-B 增加独立未见题集 | heldout 12 题原样保留；`unseen.jsonl` 写入 P1-B 验收前置（≥12 题，语料冻结后撰写） |
| 6 | 引用 URL 必须真实存在 | `config.ALLOWED_SOURCE_URLS = {"/help","/tools","/agent"}`；不在白名单返回 `null`，绝不拼 `/help/<slug>` |
| 7 | ADR 与 P1 计划阈值/阶段/Qdrant 条件统一 | ADR D7 为单一来源（Recall 85%、p95 1s、证据 5 片/1500 token、充分阈值 0.6、Qdrant >1 万片或过滤 p95 >300ms）；P1 计划与 stage-gates 引用它 |

## 3. 关键实现决定

1. **关键词不用 jieba**：中文按 2-gram 索引 + 拉丁/数字整词，避免额外依赖与分词歧义；查询同样切 2-gram。
   归一化用 NFKC（全半角）+ 小写 + 去零宽/控制字符 + 型号分隔符压缩（`RG-19`＝`rg19`＝`ＲＧ－１９`）。
2. **FTS5 不可用时自动降级**：建表失败或 MATCH 抛错时退回全表扫描 + 覆盖率排序，API 不 5xx。
3. **写入单事务 + 单锁**：`BEGIN IMMEDIATE` 包住"删旧切片→写文档→写切片→写 FTS"；
   连接 `check_same_thread=False` + `RLock`，适配 FastAPI 同步端点的线程池。
4. **文档身份稳定**：`doc_id = sha256("doc:"+source_id)[:16]`，编辑不换身份；旧切片按 doc 整批替换。
5. **证据状态不是回答**：`evidence_status` 只说明检索证据质量；P2 的拒答/引用/措辞单独验收。
6. **冲突判定保守**：只认机体族（HG/RG/MG/PG/MGEX）与比例（1/144 等）两类信号；
   语义级冲突留给 P1-B 向量与阈值校准。
7. **版本可复现**：同样输入重跑导入、重启进程，`index_version` 不变（测试覆盖）。

## 4. 未做（边界确认）

- 未引入 Embedding/NumPy 向量/Qdrant/reranker/Redis（P1-B 范围）。
- 未改现有 Agent 对话链路、Next.js 业务、PocketBase、迁移与生产配置（`src/`、`backend/` 零改动）。
- 未调用生成式模型 API、未使用生产密钥、未部署、未开放公网端口。
- 正式语料未导入：`services/knowledge/corpus/authorizations.json` 为空，等待 20 篇草案审核。

## 5. 交付清单

- 服务与 CLI：`services/knowledge/`（`knowledge/`、`cli.py`、`tests/`、`corpus/`、`fixtures/`）
- 帮助文档草案：`docs/help/` 20 篇
- 审核清单：[2026-12-09-knowledge-p1a-corpus-review.md](2026-12-09-knowledge-p1a-corpus-review.md)
- 测试报告：[2026-12-09-knowledge-p1a-test-report.md](2026-12-09-knowledge-p1a-test-report.md)
- 契约修订：ADR-001、P1 计划、stage-gates、`tests/knowledge/README.md`、`corpus-manifest.json`
- CI：`pr-checks.yml` 新增 `Knowledge service (P1-A)` job（Python 3.12，锁定依赖，`pytest -q`）
