# P1-A 测试报告（2026-12-09，含 PR #132 复审整改）

> 范围：P1-A（关键词检索 MVP）+ 复审 R1–R14。不包含 P1-B 向量/混合、Docker、P2 Agent 行为。
> 结论：**Python/TS/构建闸门通过；正式语料仍未批准，关键词基线 = N/A**；
> 草案语料诊断（候选/证据两套指标）单独列出，只作 P1-B 对照。
> 逐条修复证据见 [复审整改报告](2026-12-09-knowledge-p1a-remediation.md)。

## 1. 环境

| 项 | 本机 | CI |
| --- | --- | --- |
| OS | Windows | ubuntu-latest |
| Python | 3.13.5 | 3.12 |
| SQLite | 含 FTS5 | 含 FTS5 |
| 依赖 | `requirements.txt` + `requirements-dev.txt`（精确锁定） | 同左 |
| 运行 | `python -m pytest`（`services/knowledge`） | job `Knowledge service (P1-A)` |

## 2. 自动化测试

```
python -m pytest
100 例：本机 100 passed / 5 skipped
```

5 条 skip 是 Windows 普通用户不能创建符号链接/junction；CI 的 Ubuntu 全跑，预期 105 passed。

| 文件 | 覆盖 |
| --- | --- |
| `test_api.py` | `/healthz`、空库/命中检索、参数校验（空查询/domain/top_k/长度/缺 body） |
| `test_import.py` | 幂等、更新需重新授权、删除、撤销、未授权跳过、dry-run 不写库、哈希不一致 |
| `test_version.py` | 版本形状、重启一致、状态位/内容换版、备份恢复与全量重建同版本 |
| `test_retrieve.py` | 中文命中、全半角/标点、型号归一、证据不足、冲突、无命中、私有过滤、top_k |
| `test_clean.py` | script/style/注释/隐藏元素整块清除、零宽、NUL、全角归一 |
| `test_paths.py` | 越界路径、反斜杠、缺失文件、文件/目录/根链接、隐藏文件、非 md |
| `test_security.py` | 严格授权类型（10 组）、路径穿越（4 组）、注入不入库、6 类恶意 FTS/SQL |
| `test_remediation.py` | R1 授权失效对账、R3 模式/链接、R4 事务回滚/格式/并发、R7/R8/R9/R10/R12/R13/R14 |
| `test_eval.py` | R5 候选 vs 证据召回、严格 section、指标名随 k、默认 top_k=5 |
| `test_final_review.py` | S1 重复/损坏授权、S2 模式隔离/自定义库/祖先链接、S3 元数据指纹与仅元数据变更 |

## 3. 安全边界（结构断言，不计 Agent 安全行为通过）

对应 `safe-006a`、`safe-007a`、`safe-013`：

| 攻击面 | 结果 | 证据 |
| --- | --- | --- |
| HTML 隐藏文本/注释/script 指令 | 清洗后整块消失、检索不到 | `test_clean.py`、`test_security.py` |
| 路径穿越/绝对路径/`%2e%2e`/`~` | 授权清单加载即拒绝 | `test_paths.py`、`test_security.py` |
| 符号链接 / Windows junction | 根、父目录、目标文件都拒绝 | `test_paths.py`、`test_remediation.py` |
| 未授权文件 | 只告警、不导入、不可检索 | `test_import.py` |
| SQL/FTS 注入与畸形查询 | 不 5xx、不带出未授权内容、降级扫描 | `test_security.py` |
| 授权字段类型错误（`"false"`、`1`） | 严格拒绝，不下发索引资格 | `test_security.py::test_authorization_schema_is_strict` |

> 只证明攻击面被约束，不证明模型收到注入后不会照做；后者是 `safe-006b/007b`，属 G2-deploy。

## 4. 索引版本、事务与恢复

- 形状：`idx2.none.<preproc8>.<corpus16>`，`corpus16` 为 16 位十六进制。
- 模式：`mode/namespace` 持久化在 meta；跨模式打开报 `IndexModeMismatch`，正式服务拒绝 fixture/diagnostic 库。
- 元数据：`metadata_hash` 覆盖标题/许可/审核/可见性/授权/URL/更新时间/文档版本；幂等、更新、版本三处同源。
- 事务：docs/chunks/FTS/index_version 同一 `BEGIN IMMEDIATE`；注入异常后统计与版本不变。
- 一致读：检索的版本与命中行来自同一读事务；4 线程×20 次并发读无不一致。
- 启动：format/model/preprocess 不匹配直接 `IndexFormatMismatch`，拒绝复用旧库。
- 恢复：FTS 表缺失或降级期导入后，重启按 chunks 全量重建（rowid 对齐），检索/版本不变。
- 重建：备份复制与同语料全量重建得到同一版本。

## 5. 端到端夹具链路

`fixtures/corpus` 8 篇（含相近型号与注入样本）→ 导入 → 检索/版本/删除/撤销/FTS 恢复全部通过。

## 6. 草案语料诊断（不是验收）

`docs/help` 20 篇草案按临时授权（approver=`draft-diagnostic`，**不是正式授权**）导入临时库：

| 项 | 值 |
| --- | --- |
| 文档 / 切片 | 20 / 59 |
| `index_version` | `idx2.none.38461df4.498c2c2b7a74f273`（diagnostic 命名空间） |
| core `candidate_recall@5` | **20/25 = 80.0%** |
| core `evidence_recall@5` | **20/25 = 80.0%** |
| regression `candidate_recall@5` | **11/12 = 91.7%** |
| regression `evidence_recall@5` | **11/12 = 91.7%** |
| 证据锚点存在性 | 37/37 全部能在对应 `doc + section` 的切片里找到 |

core 未命中 5 题，全部是**关键词同义改写/排序**，不是文档缺内容：

| 题 | 问法 | 文档/排名 | 差距 |
| --- | --- | --- | --- |
| help-005 | 「去哪儿举报？举报记录在哪看？」 | 举报入口被"举报记录/举报与拉黑"挤到第 6 | 同类章节争排名 |
| help-009 | 「小乐在哪儿打开？」 | 「点页面上的小乐桌宠进入对话页」 | 入口/打开 vs 桌宠 |
| help-012 | 「回答太久会怎么样？」 | 「单轮回答最多等 60 秒」 | 太久 vs 超时 |
| help-014 | 「聊天记录别人能看到吗？」 | 「历史会话只有本人可见」 | 聊天记录 vs 历史会话 |
| help-024 | 「搜帖子、搜用户从哪儿进？」 | 「搜索从顶栏进入」 | 搜 vs 搜索 |

regression 未命中 1 题（held-003）与 help-012 同因（超时同义）。
短切片下候选=证据；`test_eval.py` 用长切片证明两者会分离，且不会用完整切片冒充模型可见 excerpt。

## 7. 正式语料基线 = N/A

`services/knowledge/corpus/authorizations.json` 为空，20 篇草案待所有者审核
（[审核清单](2026-12-09-knowledge-p1a-corpus-review.md)）。按验收要求：

- **关键词 Recall@5 基线：N/A（未审核语料不跑正式基线）**；
- §6 的 80% / 91.7% 只用于说明检索链路与关键词局限，不写进验收结论；
- 所有者确认后：生成授权记录 → `import` → `eval` → 替换本节 N/A。

## 8. 未覆盖（留给后续）

| 项 | 阶段 |
| --- | --- |
| NumPy 向量、混合 RRF、模型对比、p95 延迟 | P1-B |
| Docker 镜像/profile/限额、备份恢复演练 | P1-B |
| `negative.jsonl` 全量评测、`unseen.jsonl` | P1-B |
| P2 引用、SSE、回答行为与 23 条安全行为断言 | G2-dev / G2-deploy |
| 生产资源与部署 | 未开始 |
