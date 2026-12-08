# P1-A 复审整改报告（R1–R14，2026-12-09）

> 提交：`133aa2d`；CI run `48117464221` 七项全绿（含 `Knowledge service (P1-A)`）。
> 范围：PR #132 第一轮代码审查整改。仍只做 P1-A：未引入 Embedding/NumPy/Qdrant，
> 未接 Agent，未使用生产密钥，未改生产、未部署、未合并、未进入 P1-B。
> 本报告逐条对应审查意见；测试明细见 [P1-A 测试报告](2026-12-09-knowledge-p1a-test-report.md)。

## 0. 结论

| 项 | 结果 |
| --- | --- |
| 必修 R1–R6 | 全部修复，均有回归测试 |
| 配套 R7–R14 | 全部修复（R12 超时与证据预算已实现，非仅登记） |
| Python 测试 | 100 例：本机 100 passed / 5 skipped（Windows 链接用例），CI Linux 全跑 |
| 正式语料 | 仍为空；20 篇草案待所有者审核，基线 N/A |
| 新增依赖/组件 | 无 |
| 未解决 | 关键词同义改写（P1-B 向量解决）、正式基线（待授权）、P1-B unseen 集 |

## 1. R1 授权失效与权威对账

**要求**：授权撤销、记录移除、源文件删除、许可非法、哈希不匹配时按明确策略下线旧索引；
`DOC_FILTER` 与版本计算包含 `authorization_status='approved'`；补实际检索回归。

**实现**：

- `importer.import_authorized()` 把授权清单当**权威集合**：处理完记录后，
  `store.list_indexed_source_ids() - approved_valid` 的文档全部删除（`revoked`，原因"清单已移除"）。
- 五类失效均调用 `delete_document()` 下线旧索引（不是保留旧内容）：
  `approved=false`、记录被移除、源文件缺失、许可/scope/字段非法、文件哈希不匹配。
- `store.DOC_FILTER` 与 `version._VERSION_SQL` 都加了 `authorization_status='approved'`；
  统计、检索、版本三处同源。
- 版本清单每行含 `authorization_status / authorization_ref / doc_version`。

**测试**：`test_remediation.py::test_revoke_offlines_index`、`test_removed_record_offlines_index`、
`test_missing_source_file_offlines_index`、`test_invalid_authorization_offlines_old_index`、
`test_hash_mismatch_offlines_old_index`、`test_counters_require_authorization_approved`
（全部断言"检索返回空 + 统计为 0 + 版本变化"）。

## 2. R2 严格授权校验

**要求**：禁止 `bool("false")` 隐式转换；校验 scope 白名单、SHA-256 格式、审核人、时间、版本。

**实现**：`importer.parse_authorization()` 逐字段显式校验：

| 字段 | 规则 |
| --- | --- |
| `approved` | `type(x) is bool`，字符串/数字直接报错 |
| `source_id` | 非空 + 路径规范化（拒绝绝对/`..`/`~`/`%`） |
| `approver` | 非空字符串 |
| `approved_at` | `YYYY-MM-DD` |
| `license` | 白名单 `project / licensed / public-domain` |
| `scope` | 白名单 `public-user-help` |
| `version` | `[A-Za-z0-9._-]{1,64}` |
| `content_sha256` | 64 位小写十六进制 |
| `source_url` | 站内白名单 `/help` `/tools` `/agent` 或 null |

单条记录错误进 `errors`，CLI 非零退出；该 source 的旧索引同时下线。

**测试**：`test_security.py::test_authorization_schema_is_strict`（10 组非法字段）、
`test_authorization_list_rejects_traversal`（4 组越界路径）。

## 3. R3 路径安全与模式隔离

**要求**：正式模式固定 `docs/help` 根与前缀；夹具/草案独立模式与数据库；修复先 resolve 后查根链接；
验证文件类型/父目录/根/Windows junction；字节只读一次。

**实现**：

- `cli.py` 新增 `--mode formal|fixture`：formal 固定 `docs/help` + `docs/help/`，传 `--root/--prefix` 直接 exit 2；
  fixture 必须显式 `--root`，且 `--db` 不得等于正式默认库（防混库）。
- `paths.assert_corpus_root()` 先 `is_link` 再 resolve；`resolve_within()` 逐级检查父目录与目标文件；
  `is_link()` 同时识别 symlink 与 `os.path.isjunction`（Windows junction）。
- 只接受 `.md` 普通文件；`read_corpus_bytes()` 一次读取，返回同一份 bytes 供哈希与清洗使用。

**测试**：`test_paths.py`（8 类越界/链接/类型）、`test_remediation.py::test_paths_reject_non_markdown_and_links`、
`test_formal_mode_rejects_custom_root`、`test_fixture_mode_rejects_default_db`、`test_root_symlink_rejected`。

## 4. R4 事务、一致读、格式校验

**要求**：文档/切片/FTS/版本同一事务；检索结果与版本一致快照；启动校验格式；版本含许可/授权/引用；
故障注入、并发、重启测试。

**实现**：

- `upsert_document` / `delete_document` 在同一个 `BEGIN IMMEDIATE` 内完成
  "删旧→写 docs→写 chunks→写 FTS→重算并写 index_version→COMMIT"；失败整体回滚。
- `retrieve_snapshot()` 在一个读事务里同时取 `index_version` 与命中行，`lexical.retrieve` 只用该快照。
- `Store.__init__` 校验 `format / model / preprocess`，不一致抛 `IndexFormatMismatch`，拒绝复用旧索引。
- 版本清单新增 `authorization_ref`、`doc_version`（R1 同源）。

**测试**：`test_remediation.py::test_transaction_rolls_back_on_version_failure`（注入异常）、
`test_startup_rejects_format_mismatch`、`test_concurrent_reads_are_consistent`（4 线程×20 次）、
`test_version_includes_authorization_ref`；`test_version.py` 的重启一致与备份/重建。

## 5. R5 评测器

**要求**：严格 doc+section+anchor；区分候选召回与最终返回证据召回；默认 top_k=5；指标名与 k 一致；
重跑并报告分子/分母/逐题。

**实现**：`cli.cmd_eval` 改为：

- 严格匹配：`hit.source_id == evidence.doc`、`normalize(section) == normalize(evidence.section)`、
  锚点子串匹配；
- `candidate_recall@k`：返回的**完整切片**含锚点（检索能力）；
- `evidence_recall@k`：返回给模型的 **excerpt** 含锚点（实际可见证据，主指标）；
- `full_evidence@k`；summary 带 `numerator / denominator / top_k`，指标名随实际 k 变化；
- 默认 `--top-k 5`。

**结果（草案语料，非正式）**：

| 指标 | core | regression |
| --- | --- | --- |
| `candidate_recall@5` | 20/25 = 80% | 11/12 = 91.7% |
| `evidence_recall@5` | 20/25 = 80% | 11/12 = 91.7% |
| 命中证据锚点存在性 | 37/37 | — |

core 未命中 5 题：help-005（举报入口被同类"举报记录/举报与拉黑"挤到第 6）、help-009（哪儿打开 vs 桌宠入口）、
help-012（太久 vs 超时）、help-014（聊天记录 vs 历史会话）、help-024（搜 vs 搜索）；regression 未命中 held-003（超时同义）。
短切片下候选=证据；长切片测试（`test_eval.py`）证明两者会分离且不会用完整切片冒充 excerpt。

**测试**：`test_eval.py::test_candidate_vs_evidence_recall`、`test_metric_names_follow_k`、
`test_section_match_is_strict`。

## 6. R6 回归集纪律

**要求**：原 12 题 heldout 已在 P1-A 跑过，改为公开回归集；P1-B 用冻结后的独立 unseen 集。

**实现**：`regression.jsonl` 的 `split` 改为 `regression`；CLI `--split` 只接受 `core|regression`；
validator/README/schema/stage-gates/P1 计划同步：regression 可反复跑但**不得当作最终验收**；
P1-B 最终验收使用 `unseen.jsonl`（≥12 题，语料与实现冻结后撰写，只跑一次）。

## 7. R7–R14 配套修复

| 项 | 实现 | 测试 |
| --- | --- | --- |
| R7 `product_ids` | 非空直接 400「product_ids 暂不支持非空条件」 | `test_product_ids_rejected` |
| R8 型号等价 | `MODEL_COMPOUND` 把 `RG-19/RG_19/RG/19/RG·19` 归一为 `rg19`；相近型号反例 | `test_model_token_equivalence_and_negatives`、`test_model_query_does_not_mix_near_models` |
| R9 CLI 退出码 | 有 `failed` 或 schema `errors` 返回 1；参数/模式错误返回 2 | `test_cli_exit_codes_and_output` |
| R10 README/CLI | 修正 `python cli.py --db … import …` 顺序、`uvicorn --factory` 启动；子进程集成测试 | `test_cli_exit_codes_and_output`、`test_cli_dry_run_creates_no_database`、`test_module_import_has_no_database_side_effect` |
| R11 sufficient 语义 | API message 明示「检索状态，不代表事实已核验」；文档禁止作为 P2 唯一放行依据 | `test_sufficient_message_marks_heuristic` |
| R12 超时/预算 | 检索内部 800ms 预算（超时抛 `RetrievalTimeout`→503）；excerpt 240 字、总预算 1200 字 | `test_retrieval_timeout`、`test_excerpt_budget` |
| R13 dry-run 副作用 | dry-run 使用 `:memory:` 库，不创建/迁移任何文件 | `test_cli_dry_run_creates_no_database` |
| R14 FTS 恢复 | 启动时行数不一致自动从 chunks 全量重建；支持 `rebuild-fts`；关联按 rowid | `test_fts_rebuilt_when_missing`、`test_fts_offline_import_then_recovery` |

## 8. 语料复核

20 篇草案仍保持 `authorizations.json` 为空。重点复核 7 篇：

| 文档 | 本轮修正 |
| --- | --- |
| `publish-note.md` | 删除「不会自动压缩」错误表述，改为真实压缩策略（长边 2560 / WebP / GIF 与小图直通 / 负优化回退） |
| `build.md` | 明确"恢复最近一次成功同步的进度"，不承诺实时同步 |
| `messages.md` | 删除"解除后可重新发私信"未经证实表述 |
| `publish-mod-part.md` | 删除"详情页不挂 3D 画布"（规划未落地），只保留图文展示 |
| `reports.md` | 删除"不需要截图"未经证实表述 |
| `agent-history.md` | 保留"仅本人可见 / 可删除 / 不可撤销"，与现有实现一致 |
| `agent-limits.md` | 20/100、1/2、60s、3 次与生产配置一致 |

审核清单与 20 个 SHA-256 已重新生成：[corpus-review](2026-12-09-knowledge-p1a-corpus-review.md)。

## 9. 剩余风险

1. **同义改写**：关键词召回在 5 道题上掉分，P1-B 向量/混合需给出前后对照；不因此放宽验收。
2. **sufficient 只是启发式**：0.6 阈值未经真实语料校准，P1-B 冻结；P2 不得单独依赖。
3. **事务串行**：单写者 + RLock 适合当前规模；切片数增长到万级需评估 Qdrant（ADR D7 条件）。
4. **FTS 重建成本**：启动时行数不一致会全量重建，当前规模毫秒级；万级需改为增量校验。
5. **正式语料未审**：所有 80%/91.7% 数字仅草案诊断，正式基线 N/A。


## 10. 第二轮复审 S1–S3（2026-12-09 收尾）

| 项 | 要求 | 实现 | 证据 |
| --- | --- | --- | --- |
| **S1** | 重复 source_id 不得先到先得；清单缺失/损坏失败策略；回归测试 | `load_authorizations` 两遍扫描：重复 source_id 全部作废并报错，对账逻辑下线旧索引；JSON/结构损坏直接抛 → CLI exit 2 且不打开数据库 | `test_final_review.py`：重复（批准/撤销/双批准）、4 类损坏清单 fail-closed、CLI 非零与检索回归 |
| **S2** | meta 持久化 formal/fixture/diagnostic 与命名空间；禁止跨模式复用；自定义库/cwd/根及祖先链接测试；禁止提前 resolve | `Store(mode, namespace)` 校验 meta；`create_app` 只接受 formal；`namespace_for` 用根真实路径短哈希；`assert_corpus_root` 先查自身与祖先链接再 resolve | `test_final_review.py`：跨模式拒绝、正式服务拒绝 fixture 库、自定义库+异地 cwd、祖先链接 |
| **S3** | 统一元数据指纹；幂等/更新/版本一致；仅元数据变更测试 | `metadata_fingerprint` 覆盖 10 个字段并落 `docs.metadata_hash`；幂等判断、写入、版本清单都用它 | `test_final_review.py`：10 字段敏感性、仅元数据变更更新版本且切片不变、二次导入幂等 |

**P1-B 必验项**已登记：[2026-12-09-knowledge-p1b-todo.md](2026-12-09-knowledge-p1b-todo.md)（超时控制、tokenizer 预算、
FTS 内容级错配、独立连接并发、sufficient 校准、版本计算成本）。

**dry-run 语义**：CLI 输出 `preview: "empty-db"`——空库导入预演，不读取已有库、不预测差异。

**草案诊断**（format 2）：core 20/25=80%、regression 11/12=91.7%；
`index_version=idx2.none.38461df4.498c2c2b7a74f273`（diagnostic 命名空间），正式基线仍 N/A。
