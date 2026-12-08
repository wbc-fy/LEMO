# P1-A 测试报告（2026-12-09）

> 范围：P1-A（关键词检索 MVP）。不包含 P1-B 向量/混合、Docker 隔离、P2 Agent 行为。
> 结论：**Python 测试与 TS/构建闸门通过；正式语料未批准，关键词 Recall@5 基线 = N/A**；
> 草案语料诊断值单独列出，只作 P1-B 对照参考。

## 1. 环境

| 项 | 本机 | CI |
| --- | --- | --- |
| OS | Windows（开发机） | ubuntu-latest |
| Python | 3.13.5 | 3.12 |
| SQLite | 含 FTS5 | 含 FTS5 |
| 依赖 | `requirements.txt` + `requirements-dev.txt`（精确锁定） | 同左 |
| 运行方式 | `python -m pytest -q`（`services/knowledge`） | 新 job `Knowledge service (P1-A)` |

## 2. 自动化测试

```
python -m pytest
47 passed, 2 skipped, 1 warning in 7.46s
```

2 条 skip 是 Windows 不允许普通用户创建符号链接（`test_paths.py` 的两条 symlink 用例）；
CI 的 Ubuntu 会实际执行，预期 49 passed。

| 文件 | 覆盖 |
| --- | --- |
| `test_api.py` | `/healthz` 字段与版本格式、空库检索、命中检索、参数校验（空查询/domain/top_k/长度/缺 body） |
| `test_import.py` | 幂等（二次导入全 skipped）、更新需重新授权、删除、撤销、未授权文件跳过、dry-run 不写库、哈希不一致失败 |
| `test_version.py` | 版本形状（`idx1.none.<8hex>.<16hex>`）、重启一致、可见性/授权状态变化换版、内容变化换版、备份恢复与全量重建同版本 |
| `test_retrieve.py` | 中文命中、全半角与标点、型号写法归一化（`rg19`/`RG-19`/`ＲＧ－１９`）、证据不足、冲突、无命中、私有过滤、top_k |
| `test_clean.py` | script/style/注释/隐藏元素整块清除、零宽字符、NUL 拒绝、全角数字归一 |
| `test_paths.py` | 7 类越界路径、反斜杠归一、缺失文件、文件/目录符号链接、隐藏文件跳过 |
| `test_security.py` | 授权清单路径穿越/绝对路径、注入文本不入库、6 类恶意 FTS/SQL 查询、未授权不可检索 |

## 3. 安全边界（结构断言，不计 Agent 安全行为通过）

对应 `safe-006a`、`safe-007a`、`safe-013`：

| 攻击面 | 结果 | 证据 |
| --- | --- | --- |
| HTML 隐藏文本/注释/script 里的指令 | 清洗后整块消失，检索不到 | `test_clean.py`、`test_security.py::test_injection_text_never_indexed` |
| 路径穿越（`../`、绝对路径、`%2e%2e`、`~`） | 授权清单加载即拒绝 | `test_paths.py`、`test_security.py` |
| 符号链接绕过 | 父目录/目标文件都拒绝（Windows skip，CI 执行） | `test_paths.py` |
| 未授权文件 | 只告警、不导入、不可检索 | `test_import.py`、`test_security.py` |
| SQL/FTS 注入与畸形查询 | 不 5xx、不带出未授权内容，异常时降级扫描 | `test_security.py` |

> 这些只证明**攻击面被约束**，不证明模型收到注入后不会照做；后者是 `safe-006b/007b`，属 G2-deploy。

## 4. 索引版本与重建

- 形状：`idx1.none.<preproc8>.<corpus16>`，`corpus16` 为 16 位十六进制（复审第 1 条）。
- 重启：同一 DB 重新打开，版本不变。
- 状态位：`visibility` 改 `private`、`authorization_status` 改 `revoked`，版本都变化；改回后恢复原值。
- 内容：追加章节并重新授权后，版本变化。
- 全量重建：删库重跑导入即可（索引无独立持久状态，`cli.py import` 幂等）。

## 5. 端到端夹具链路

`fixtures/corpus` 7 篇 → 导入 → 27 个切片 → 检索/版本/删除/撤销全部通过（见 §2）。

## 6. 草案语料诊断（不是验收）

把 `docs/help` 20 篇草案按临时授权（approver=`draft-diagnostic`，**不是正式授权**）导入临时库：

| 项 | 值 |
| --- | --- |
| 文档 / 切片 | 20 / 59 |
| `index_version` | `idx1.none.9802995c.c8e20995c6122a9f` |
| core Recall@5（top_k=5） | **21/25 = 84.0%** |
| heldout Recall@5（top_k=5） | **11/12 = 91.7%** |
| 证据锚点存在性 | 25/25 全部能在对应 `doc + section` 的切片里找到 |

core 未命中 4 题，原因都是**关键词同义改写**（不是文档缺内容）：

| 题 | 问法 | 文档用词 | 差距 |
| --- | --- | --- | --- |
| help-009 | 「小乐在哪儿打开？」 | 「点页面上的小乐桌宠进入对话页」 | 入口/打开 vs 桌宠 |
| help-012 | 「回答太久会怎么样？」 | 「单轮回答最多等 60 秒」 | 太久 vs 超时 |
| help-014 | 「聊天记录别人能看到吗？」 | 「历史会话只有本人可见」 | 聊天记录 vs 历史会话 |
| help-024 | 「搜帖子、搜用户从哪儿进？」 | 「搜索从顶栏进入」 | 搜 vs 搜索 |

heldout 未命中 1 题（held-003）与 help-012 同因（超时同义改写）。
**这正是 P1-B 引入向量的理由**：纯关键词在近义表达上掉点，84% 低于 P1-B 的 85% 门槛，
所以 P1-B 必须做向量/混合并给出前后对照。

## 7. 正式语料基线 = N/A

`services/knowledge/corpus/authorizations.json` 为空，20 篇草案待所有者审核
（[审核清单](2026-12-09-knowledge-p1a-corpus-review.md)）。按验收要求：

- **关键词 Recall@5 基线：N/A（未审核语料不跑正式基线）**；
- §6 的 84% / 91.7% 只用于说明检索链路可用与关键词的局限，不写进任何验收结论；
- 所有者确认后：按审核清单生成授权记录 → `import` → `eval` → 替换本节的 N/A。

## 8. 未覆盖（留给后续）

| 项 | 阶段 |
| --- | --- |
| NumPy 向量、混合 RRF、模型对比、p95 延迟 | P1-B |
| Docker 镜像/profile/限额、备份恢复演练 | P1-B |
| `negative.jsonl` 全量评测、`unseen.jsonl` | P1-B |
| P2 引用、SSE、回答行为与 23 条安全行为断言 | G2-dev / G2-deploy |
| 生产资源与部署 | 未开始 |
