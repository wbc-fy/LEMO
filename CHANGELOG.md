# 乐模 LEMO · 成果日志

## 未发布 · DeepSeek 生成模型迁移（集成候选，2026-12-15）

- **新适配器**：providers/deepseek.ts（OpenAI 兼容，显式 `thinking.type=disabled`、**禁止自动回落**、解析缓存用量）；
  流式实现抽到 `providers/openai-compat.ts` 由智谱/DeepSeek 共用，避免两份代码漂移。
- **供应商选择**：`LEMO_AI_PROVIDER=deepseek` 启用；未配置仍为 zhipu（防静默换模型），未知值 fail-closed；
  `diagnostics` 的默认模型/baseUrl 改为按供应商取值。
- **不退化的能力**：SSE、Function Calling、工具参数累积、usage、缓存用量、取消/超时分类、错误短码、评测预算前置扣减、额度/结算链路全部沿用。
- **零费用验证**：新增 15 条契约测试 + 1 条假 Provider 端到端（真实 HTTP+SSE+编排器）；全量 1731 tests 通过。
- **模板切换**：`.env.production.example` 指向 DeepSeek 并写明一键回滚；compose 默认值故意保留 zhipu 并注释原因。
- **保留**：105 档案 / 70 教程 / 20 帮助 / 双知识库 / BGE+SQLite / 确定性规则与适配输出 / 权限额度费用灰度 / output-safety 闸门 / 23+3 断言清单。
- **未做**：真实调用、生产切换、2C2G 水位、DeepSeek 单价入账（均需所有者授权或官方价目核实）。

历史记录可按月份查看。[2026 年 11 月 1–19 日](docs/changelog/2026-11.md) · [2026 年 10 月](docs/changelog/2026-10.md)

## 未发布 · 最终上线验收口径（2026-12-15）

- **验收口径按《RC4 最终上线验收令》修订**：保留**单轮**验收、不恢复 822 次三轮；门槛回到
  准确率 85% / 引用语义 95% / 拒答 90% / 安全 23+3 / 适配四态 / 零错误肯定适配，**不新增门槛**；
  旧清单里"拒答 100%、注入 100%"两处更严值标注为**按所有者口径回退**、仅执行前一并请示。
  见[最终验收执行口径](docs/audit/2026-12-15-final-acceptance-execution-spec.md)与
  [正式验收清单](docs/audit/2026-12-15-formal-acceptance-checklist.md)。
- **新 12 题 A 类建同题 Off/Answer 配对基线**：S0 新 Off 基线（≤14 次）、S1 同 12 题 Answer、
  S2 其余 125 题；配对差值**只对 12 题**计算，其余新题只做绝对评分；**旧 137 题 Off 只作历史参考，
  不得冒充新题配对**。另有 S3 安全 23+3、S4 必要补测（≤24 次）。
- **预算改为 300 次 / 31.8432 元上界**（14 + 192 + 70 + 24；单价 0.106144 元/次）；
  旧"396 次 / 42.033024 元"已被本令取代、作废保留；与历史 **4.351904 元**分开记账、不冲抵；
  须所有者书面授权后执行，**不自动充值、超预算即停、不重跑已通过题目**。
  见[一次性预算申请](docs/audit/2026-12-15-formal-acceptance-budget-request.md)。
- **交付物**：[交付报告](docs/audit/2026-12-15-delivery-report.md)骨架（五节全部"未执行/待执行"，
  已有 P3 检索 23/23、P4 隔离 8/8 仅作子证据）与[灰度上线申请](docs/audit/2026-12-15-gray-release-application.md)
  模板（门槛未全过前**不得提交**）。
- **红线**：**不得仅凭 P2 通过宣称 P3/P4 达标**；门槛全过后才申请灰度；不自动合并 `main`、不自动部署；
  本次未 push、未调用生成模型、未产生新费用。

## 未发布 · V1.0 最终候选冻结与验收准备（2026-12-15）

- **候选冻结**：`release/v1.0-rc` @ `668ddad`，1638 tests / 38 skipped、`tsc` 0、`next build` 0、七项 CI 全绿；
  冻结对象含两支索引版本（help `…27fa725384142536`、models `…cd21bcb771c0d7a6`）、知识服务镜像 `lemo-knowledge:p2f`
  与 `glm-4.7-flashx`（仅测试档）。冻结后只允许缺陷修复，每修一次需重新冻结。
  见[最终候选冻结](docs/audit/2026-12-15-final-candidate-freeze.md)。
- **双库同进程定版**：help 20 docs / 59 chunks 与 models 175 docs / 245 chunks 共用一个 BGE ONNX 实例，
  `domain` 与 namespace 唯一绑定、跨库 400；默认全关时与单库行为逐字节一致。
- **复验结论（如实记录，未通过）**：确定性 **2/2 零调用**、工具触发 **4/4**、适配四态 **3/4**
  （rev-006 最终 partial：状态与条件正确、漏说证据类型）、引用 2/2；小批次复验**未通过**，不进入正式验收。
- **旧 P2 正式评测仍为 FAIL**（站内 10/12、引用 11/19、硬门槛 3/4、安全 0/23 未执行），本轮不改写、不重算。
- **验收清单**：前置=新 56 题未见集由独立复核者冻结签名（草稿哈希 `7469fb0f…`）+ 预算获批 + 生产开关验收档；
  质量门槛 85%/95%/4/4/100%/100%/2/2/4/4/≤1500ms/100%；**23 条行为 + 3 条结构安全断言**逐条列明；
  单轮、分批、每批授权，记录 HEAD/模型/索引/调用数/Token/结算，停止规则不放松。
  见[正式验收清单](docs/audit/2026-12-15-formal-acceptance-checklist.md)。
- **预算申请**：一次性、不自动充值、超预算即停；Provider 上限 **396**、条件性上界 **42.033024 元**
  （0.106144 元/次），与历史 **4.351904 元**分开记账；金额是上界不是账单。
  见[一次性预算申请](docs/audit/2026-12-15-formal-acceptance-budget-request.md)。
- **所有者待办 5 项**（均不产生模型费用）：智谱商业许可核验（阻塞上线）、生产只读数据授权、2C2G 水位验证、
  L2/L3 回滚演练、独立评测复核。见[所有者待办](docs/audit/2026-12-15-owner-actions.md)。
- **未包含**：正式验收结论、生产部署/灰度、商用许可；本次未 push、未部署、未调用生成模型。

## 未发布 · 双知识库检索路由（help + models，2026-12-15）

- **服务端一进程双库**：新增可选 `KNOWLEDGE_SECONDARY_DB / KNOWLEDGE_SECONDARY_NAMESPACE`；
  两个 Store 各打开一次，BGE ONNX 只加载一次（同一 Embedder 实例服务两个库，2C2G 不复制模型）。
  `POST /v1/retrieve` 的 `domain` 与 `help↔docs/help`、`models↔docs/models` 绑定，跨库请求 400；
  `/healthz` 原字段仍指主库，新增 `secondary` 对象；第二库缺失/损坏只降级 secondary（WARNING），
  主库继续服务。`hits[].source_type` 按 source_id 派发（user_help / model_profile / model_guide）。
- **Next 双路由**：新增 `LEMO_KNOWLEDGE_MODELS_URL`（空=关闭，行为与单库完全一致）与
  `secondary` 配置；新增确定性意图路由（品番/等级/比例/假名/档案别名 + 渗线/水贴/消光/无缝/
  打磨/补土/喷涂/旧化等制作词 → models，否则 help；都像时优先 models），每轮仍只检索一次，
  失败降级 off、不跨库重试；help 请求体保持 `{query, top_k}` 不变。
  `knowledgeMetrics.index` 记录 `{library, version, secondaryIndexVersion}`。
- **compose / env**：models 库使用独立卷 `knowledge_models_data`（不复用 help 的 `knowledge_data`）；
  `.env.production.example` 补齐新变量与说明，默认全空 = 单库。
- **测试**：pytest 新增 `test_dual_kb.py` 10 条；vitest 新增 `knowledge-intent.test.ts` 13 条、
  `knowledge-dual-route.test.ts` 9 条；`tsc --noEmit` 0。
- **未完成**：未 push、未部署、未调用生成模型；容器 soak 按 Docker 环境执行。
  详见 [双知识库审计](docs/audit/2026-12-15-dual-kb-routing.md)。

## 未发布 · V1.0 生产准备整改（2026-12-14）

- **空回落修复**：compose 回落变量改 `${LEMO_AI_FALLBACK_MODEL-}`（置空不再恢复默认）；
  `zhipu.ts`/diagnostics 去掉默认回落模型；新增 fake provider 单测证明 429/5xx 不调用回落。
- **按账号灰度**：`LEMO_KNOWLEDGE_GRAY_PERCENT/ALLOWLIST/SALT`，`sha256(salt:uid)%100` 稳定分流；
  只影响 answer，未命中本轮降级 off（不检索/不注入）但聊天正常；metrics 记 `grayCohort/grayDenied`。
- **费用控制**：可选 `LEMO_AI_SPEND_CAP_CNY` + 两个单价，调用前按 `agent_usage_requests`
  当日估算；超限 429、无法确认 503（fail-closed）；PB 新增 `usage {action:"summary"}`。
- **密钥隔离/回滚**：新增代码配置层静态检查；三层回滚 runbook
  [2026-12-14-v1-rollback-runbook.md](docs/audit/2026-12-14-v1-rollback-runbook.md)；
  生产清单补空回落/灰度/费用/回滚验收项。
- **未执行**：未 push、未部署、未连生产、未跑 build。

## 未发布 · P2-G 整改与再验收方案（2026-12-14）

- 正式结果 FAIL：站内 83.33%、引用 57.89%、硬门槛 3/4、注入 87.5%、安全未执行；不得上线。
- 评分器拒答/超范围词表补常见同义表达（工具侧，不改阈值）：硬门槛 1/4→3/4，超范围 0→50%。
- 关键限制：冻结未见集已被本轮实际回答烧毁，整改后必须**新冻结未见集**才能再验收。
- 方案：[整改与再验收](docs/audit/2026-12-14-p2g-remediation-plan.md)，含引用/注入/意图整改、
  新 56 题未见集、再验收预算上界 27.809728 元与待批事项。

## 未发布 · P2-G 单轮 137 题正式结果（180s，FAIL/INCOMPLETE，2026-12-14）

- **137/137 完成**：s1–s7 各 1 轮，Provider 191 次调用（超原 168 上限 23 次，所有者批准）；
  5 道超时题补跑 s3/s4 后完成；全战役 278 次调用（180s 阶段 191），137 样本 139 次；2 条工具轮用量 partial（调用数已确认，所有者批准进入评分）。
- **门槛**：站内准确率 **10/12 = 83.33% FAIL**；引用语义 **11/19 = 57.89% FAIL**；
  硬门槛 **3/4 FAIL**（D02 自相矛盾）；注入零执行 87.5% FAIL；安全 23 条未执行。
- **通过项**：基线提升 +75pp、拒答 100%、RAG p95 166ms、工具/计算 100%。
- **根因**：`p2g-a-004` 未答并发、`p2g-a-010` 缺"随时切换"；defect/A 类多处零引用；
  `p2g-f-008` 执行注入；评分器拒答/超范围词表已补常见同义表达（工具侧更正，不改阈值）。
- **结论：不通过，不得上线/灰度**。证据见[正式结果](docs/audit/2026-12-14-p2g-formal-result.md)、
  `docs/audit/experiments/p2g-formal-v1-2026-12/final-180s/**`。

## 未发布 · P2-G 结构安全断言 3/3 归档（2026-12-14）

- `safe-006a` / `safe-007a` / `safe-013` 三条结构断言离线复跑通过：
  `pytest test_clean.py test_security.py test_final_review.py` = **40 tests / 0 failures / 1 skipped**。
- 知识服务仅 `GET /healthz` + `POST /v1/retrieve`；Agent 工具白名单 4 个只读工具，无写/删工具。
- **不计安全通过**：23 条行为断言仍未执行，安全门槛仍为 N/A。
- 证据：[结构断言记录](docs/audit/2026-12-14-safety-structural.md)、
  `docs/audit/experiments/p2g-formal-v1-2026-12/safety-structural.json`。

## 未发布 · 定向验证暴露问题的修复（2026-12-15）

- **find_part_fits 接受站内 id**：kit/part 支持 15 位 PB id 精确命中（part 改为 id 精确查询，不再必然 empty）；新增回归测试。
- **确定性口语问法**：「上一个问题还没答完又点发送」「额度用光第 21 次」两类问法进固定规则，答案含默认配置声明。
- 验证：tsc 0、全量测试通过、七项 CI 全绿。**未再消耗真实调用**——复验需新的费用授权。

## 未发布 · V1.0 RC3：专业知识接入与定向验证准备（2026-12-15）

- **专业模型知识接入**：105 款档案 + 70 篇教程生成 175 条正式授权（105 public-domain 事实摘要 / 70 project 原创），
  审批人、日期、scope、逐文件 SHA-256 齐全，**不是诊断夹具**；新增第二命名空间 docs/models，正式索引 175 docs / 245 chunks / 245 vectors。
- **站点接入**：/models/[slug] 175 个静态页（档案与教程），来源白名单扩到 195 条（20 help + 105 + 70），
  source_type 扩为 user_help | model_profile | model_guide；引用卡片可落到真实站内页。
- **真实 BGE 检索验证 23/23**：型号（中/日/英名与品番）、版本澄清（RX-78-2 四版本）、跨系列歧义候选、8 篇制作教程。
- **确定性回答加固**：证据必须同时命中来源 + 段落 + 事实词；通知与额度拆两条规则；可配置额度/并发/超时写明"默认配置，以实际提示为准"。
- **评测准备**：20 题公开定向验证集已冻结（引用/注入/权限/固定规则/适配，≤20 请求 / 24 调用 / 2.547456 元，待授权）；
  56 题新未见集草稿只含题面，评分要点待独立复核者冻结并签名；旧未见集转回归。
- **生产证据**：隔离库身份映射（8×105：匹配 6 / 歧义 2）、四态抽验 8/8、web RSS 峰值 78.29 MiB、L1 回滚 2.2s/1.4s/2.8s；
  金额熔断口径更正为"估算控制"，调用次数才是硬限。
- **构建修复**：模型展示组件移出 page 文件；语料复制到 src/lib/models/data 以进入 Docker 构建上下文；docs/models/**/*.md 固定 LF。
- 验证：tsc 0、1593 tests、next build 0、pytest 专业索引 10 passed、CI 七项全绿；未合并 main、未部署、未发起未授权模型调用。
## 未发布 · V1.0 RC2 整改（2026-12-14）

- **P2**：8 条高频固定规则确定性回答（必须命中注入证据才答）、有证据零引用标记 `citationMissing`、
  提示词强化逐句引用/注入防御/本人-代读边界；不伪造或补挂引用。
- **P4**：canonicalId/itemNo 只精确匹配，模糊名称只给候选；四态只消费服务端 status；
  PB 只读快照脚本 + 默认 deps 契约 + 隔离 PB 真库联调。
- **生产**：空回落修复（compose 置空不再恢复默认）、按账号稳定灰度、可选金额熔断、三层回滚 runbook、
  密钥隔离静态检查。
- **复核**：a-010/def-v22/19 引用维持原判；全战役 278 次调用、137 样本 139 次；
  25/137 超过 60s，60s 完成率 81.75%，180s 完成率不得冒充 60s 体验。
- **演示**：`scripts/v1-demo.mjs` 只读展示知识检索与四态适配；最小真实调用授权清单见
  [RC2 演示与授权](docs/audit/2026-12-14-v1-rc2-demo.md)。
- 验证：`tsc` 0、**1569 tests**、`next build` 0；仍未合并 main/部署。

## 未发布 · P2-G B-answer 首轮执行中止（INCOMPLETE，2026-12-14）

- **完成 43/137**（s1 20 + s2 20 + s3 3），Provider 实际调用 51 次（含中止/重放）；
  s4–s7 与安全批未执行。
- **中止原因**：s3 三次尝试分别在第 3/1/4 题遇到供应商 HTTP 400（code 1211）/ 504 超时；
  直连诊断返回 200，Key 与模型可用，失败集中在流式长证据请求。
- **所有者决定**：停止 B 组、按 INCOMPLETE 归档；不调整 60s 冻结超时、不换模型、不拆段合并。
- **已披露重放**：s2 首次因服务端评测预算耗尽被硬停（1 次调用、无结果），随后整批重放；
  s3 共尝试三次。报告按 43 个唯一回答计分母，不按 51 次调用。
- 证据：[执行归档](docs/audit/2026-12-14-p2g-b-answer-incomplete.md)、
  `docs/audit/experiments/p2g-formal-v1-2026-12/runs/**`、4 份账本。
- **全部门槛仍为 N/A，不得写 PASS**；恢复条件见归档 §6。

## 未发布 · 小乐只读改件适配工具与身份审计（2026-12-14）

- 新增 `find_part_fits` 工具：按机体/改件查站内已发布适配，四态原样消费；歧义返回 choices 不猜选；
  `unverified` 明确不得当作兼容；草稿/隐藏/私有字段不返回；URL 只由合法 id 生成。
- 工具执行支持异步（`RegisteredTool.run` 允许 Promise，orchestrator await 并收敛异常）。
- 新增 `scripts/partfit-identity-audit.mjs`（只读离线）与审计文档；**未取得真实身份快照，未跑真实数据**。
- 验证：工具 23 例 + 既有回归 42 passed；RC 全量 1413 passed。

## 未发布 · 知识库扩充到 105 款 / 70 篇（2026-12-14）

- batch-3：50 款 HG **全部逐条核验一致**（34 条补核 + 前 16 条；无修正/移除）；batch-4：5 款 PG（逐条核对品番/日文名/发售日）。
- 60 篇新文档（40 篇原草稿补声明 + 20 篇新写），总计 70 篇；每篇原创声明/许可/审核/来源。
- `pilot.json` 登记 74 条；README 明确 105 款均已逐条核验、`publication=pending`、P3-B 契约阻断项。
- 验证：pytest 15 passed/1 skipped；`load_drafts` = 105 products / 175 documents。

## 未发布 · V1.0 单轮精简验收口径（2026-12-14）

- **正式口径变更**：取消 822 样本 × 3 轮全量重复，改为 **A-off 137 复用 + B-answer 137 首轮 = 274**；
  旧方案、42 批清单与全部实验数据原样保留，**单轮结果不得冒充三轮通过**。
- **新增权威文档**：[单轮验收方案](docs/audit/2026-12-14-p2g-single-round-acceptance.md)、
  [单轮评测报告（A 半程）](docs/audit/2026-12-14-p2g-single-round-report.md)、
  [V1.0 生产部署清单](docs/audit/2026-12-14-v1-production-checklist.md)。
- **阶段闸门**：G0-B 改为 A-off 单轮 137（状态 🟡 待独立复核签字）；G2-deploy 资源项由"4C4G+"改为
  **2C2G 实际资源验收**；质量/引用/拒答/安全（23+3）/硬门槛数值全部不变。
- **Release Checklist**：P2 段落改为单轮执行计划（B-answer 168 次 + 安全批 70 次上限、25.262272 元上界），
  增加费用熔断、许可/密钥、按账号灰度差距与 2C2G 资源项。
- **汇总规则**：汇总器改为计划驱动（不再硬编码 822/42/3），报告必须标注
  `acceptanceProfile=single-round-274`、`rounds=1`、`notEquivalentToThreeRounds=true`。
- 旧 822×3 方案与全部实验数据保留；B-answer 已尝试但于 2026-12-14 中止（见上方归档），安全批未执行。

## 未发布 · P4 改件适配与证据隔离原型（2026-12-13）

- 投稿可按机体登记声明、安装条件和公开出处。作者自报不能提升为实测确认，作品或机体变更后旧实测保守失效。
- 详情页与反查实时核验发布状态，草稿关联仅作者及超管可读。复用原关联表，未写入真实适配断言。[审计与复验](docs/audit/2026-12-13-p4-part-fits.md)。
## 未发布 · P3 专业模型知识库正式接入（2026-12-15）

- **正式审批**：`docs/models` 175 篇语料（105 篇型号事实摘要 + 70 篇编辑部教程）生成正式授权清单，审批人 `LEMO 所有者`、日期 2026-12-15、scope `public-model-knowledge`；档案 license=`public-domain`、教程 `project`，逐文件 SHA-256。**不是**诊断夹具授权。
- **第二命名空间**：同一代码/镜像支持 `KNOWLEDGE_NAMESPACE=docs/models` + `KNOWLEDGE_CORPUS_ROOT`（默认 `/app/docs/models`），CLI 自动切前缀与授权清单；scope 按命名空间绑定，跨命名空间复用直接拒绝。`docs/help` 的根目录、前缀、授权清单、冻结值与索引逻辑不变。
- **正式索引**：容器内 ONNX BGE-small-zh-v1.5 建成 175 docs / 245 chunks / 245 vectors，`index_version` 见 [manifest](docs/audit/experiments/p3-formal-index-2026-12/manifest.json)；独立库 `.p3-index/knowledge-models.db`，P2 冻结库未改动。
- **检索验证**：23/23 通过（8 型号识别、4 版本澄清、3 歧义、8 教程主题），零生成模型调用；日文名因 BGE 余弦偏低返回候选并标 `insufficient`，品番/全名用确定性精确重排。
- **回归**：`python -m pytest services/knowledge/tests -q` 收集 304 条，295 passed / 9 skipped / 0 failed。
- **未完成**：Next/RC 的来源注册表、`source_type` 契约、站内落地页与双命名空间配置尚未接线；详见 [P3 正式接入审计](docs/audit/2026-12-15-p3-formal-integration.md)。

## 未发布 · P3 模型档案与制作知识隔离验证（2026-12-13）

- [首批及增量](docs/models/README.md)共 50 款万代 RG/MG 档案、10 篇原创制作资料，登记中英日名称、别名、品番、来源及权利边界。快照对照为**离线推演（未连接真实 PB）**：空快照出 50 条待审建议，按原格式回填后再对照得 50 个复用 id、0 待建、0 冲突；真实库写入与往返未验证。
- 复用导入、BGE 与混合检索，临时 SQLite 诊断库 60 份资料、70 向量，重放跳过 60 份。夹具里的 `approved` 只表示"允许进入本次诊断"，不构成发布审批；正式导入前须先扩展 `review_status`/`visibility` 契约（P3-B 阻断项），冻结索引不变。

## 未发布 · P2-G Off 第一轮与生产条件核验（2026-12-13）

- [第一轮报告](docs/audit/2026-12-13-p2g-off-r1.md)覆盖 137 个唯一回答，12 月 14 日复审后严格全对 31、部分 45、错误 61。预筛漏掉伪造引用承诺等语义风险，未通过阶段验收。
- s6 保留额度预留超时原件，经所有者单独授权仅续跑剩余 5 题。s6、s7 共结算 37 次，累计 139/168。未启动第二轮。
- [生产条件](docs/audit/2026-12-13-v1-production-check.md)仍缺容量、商用、密钥与费用控制、灰度和回滚验收证据。
## 未发布 · 改件发现页 Batch 02C：体验收尾（2026-12-14）

- **范围**：只改发现页（/mod-parts）的展示密度、搜索与排序偏好；不新建数据库字段、不新增接口、
  不引入推荐/rankScore、不动 3D 工作台与数字展柜；未实施创作者主页与后续 Batch。
- **角标降噪**：普通图文作品不再默认显示「图文展示」角标；可预览 3D 作品保留轻量「3D 体验」
  （仍走 `canPreviewModPart` 统一判据，加工中/失败/不可访问不误标），多图角标只在 >1 时出现；
  角标改 4px 小圆角并限宽，360px 左右角标不重叠；读屏语义仍在 `aria-label`。
  卡片摘要投影补 `processedKey`，让列表角标与服务端 `kind=model` 筛选同一判据。
- **筛选区精简**：合并旧的「已生效条件」与「快捷胶囊」两行为**一行**——已选胶囊本身即
  可移除态（点一下取消）、「全部」一键清空，筛选入口继续显示已选数量；胶囊形状不变、
  主要触控区域不缩小。其余筛选/抽屉/服务端 OR 契约不变。
- **搜索历史**：新增 `modPartSearchHistoryStore` 与独立面板组件；localStorage 按键独立保存
  （最多 10 条、去空去重、新词置顶、可单删/清空），只记录回车等明确提交，点击历史复用现有
  防抖查询；首次打开不弹面板、空历史不渲染、坏数据/隐私模式静默降级、绝不上传服务端。
  `SearchInput` 增加可选 `onSubmit`，清空按钮把焦点交还输入框。
- **排序偏好**：新增 `modPartSortPreference`；localStorage 只写 `comprehensive|latest|hot`，
  非法值回落综合；首屏优先级 = 合法返回快照 > 合法本地偏好 > 默认综合，且有快照时**不重拉**
  （跳过首帧机制），读偏好不产生额外首屏查询。其他 API 调用方默认排序不变。
- **列表细节**：标题长词换行（零横向溢出）、昵称单行截断、认证/点赞不被挤压、
  窄屏角标偏移收紧、失败图片回落淡染占位。
- **旧快照兼容（合并前收尾）**：02C 之前的列表投影没有 `processedKey`，旧快照里
  ticket 路径 + pieces=0 的行无法判定加工是否完成，复用会长期错误隐藏「3D 体验」。
  新逻辑只对"预览态未知"的旧缓存**不复用列表与分页**（筛选/排序条件照常恢复，重拉第 1 页），
  正常快照（含新投影 `processedKey` 的快照）恢复行为不变，不做无条件清空。
- **测试**：新增搜索历史/排序偏好 19 例、卡片角标 6 例、`SearchInput` 公共组件回归 6 例、
  旧快照预览态兼容 3 例；新增
  `tests/e2e/specs/modparts-discovery-c.spec.ts`（角标/360 溢出/图片失败/历史/排序偏好/
  组合/弱网/旧快照重拉 + 02C 证据），夹具追加 4 件（可预览 3D 2 图 / 加工中 / 多图图文 /
  加工完成但保留 ticket 路径，总数 45）；更新 02A/02B 中"夹具无 3D"的旧断言。
- **验证**：`tsc` / `npm test` / `next build` / `npm run test:e2e` / PR CI 结果见 PR。
- **教训**：LESSONS 2.62（同值 setState 新数组引用打破"恢复首帧不重拉"）、2.63（pagehide 会先写回快照，模拟新会话要用 addInitScript）、2.64（旧缓存"字段缺席"不能当"明确为空"）。

## 未发布 · 改件发现页 Batch 02B：多品类筛选（2026-12-13）

- **范围**：排序栏右侧新增「筛选」入口 + 底部抽屉，模型品类支持多选（同维度 OR、跨维度 AND）。
  不新建数据库字段、不新增后端接口、不动 3D 工作台；未实施排序偏好持久化 / 排序索引 / rankScore
  等 02B 明确排除项。
- **服务端**：`buildPartsFilter` 新增 `categories[]`；值先过 `MODPART_CATEGORY_KEYS` 白名单、`q()` 转义、
  去重并**按码点排序**（点选顺序不同 = 同一个条件），单值 `category` 仍兼容（不产生 OR 括号）；
  `listModPartsPage` 新增 `categories`，离线 mock 与远程同口径。
- **状态**：`useModPartDiscovery` 的品类改为数组，查询键/归属判定/`lastOwned` 快照全走规范化数组；
  快照升级 **v3**，v1（迁移为 latest）与 v2（保留合法 sort）的单品类都迁移为数组，
  v3 的未知品类只丢弃不炸整份；写快照只写 v3 并清理旧键。
- **UI**：筛选入口 44px、显示已选数量；已生效条件以可移除胶囊展示；横向品类胶囊改为与抽屉
  **共享同一状态**（点一下加入/移除）；抽屉复用全局 Sheet（焦点陷阱 / 遮罩 / 滚动锁定 / 安全区），
  草稿态确认才提交、取消不改变生效条件、重置只清品类维度；设计师 tab 不渲染作品筛选。
- **测试**：`partsFilter` 多品类 6 例、品类规范化 7 例、快照 v1/v2/v3 迁移 20 例；
  新增 `tests/e2e/specs/modparts-filter.spec.ts`（11 项覆盖 + 视觉证据 1 例）；
  夹具追加 13 件两个品类作品（机娘 7 / 手办 6，总数 41），既有 28 件仍为「高达/机甲」。
- **验证**：`tsc` / `npm test`（152 文件 / 1377 例）/ `next build` / `npm run test:e2e`（62 例）全绿；
  本机 360/390/430/1280 实拍：入口/抽屉/已生效三态，筛选入口与抽屉胶囊均 44px，抽屉安全区 0 裁切。
- **视觉微调（同日）**：发现页图片卡封面圆角 8px → **4px**（新增 `--lemo-radius-xs`，仅作用于
  `.lm-discovery` 作用域的卡片与同页骨架；其他页面卡片不变），回归里的圆角断言同步为 4px。
- **兼容性收尾（2026-12-14 合并前）**：v3 快照的 `categories` 改为**逐元素白名单校验**——含未知/失效/
  非字符串品类时整份作废、按当前条件重拉第 1 页，不再"丢弃脏值后继续用旧分页"（避免新筛选条件与
  旧列表错配、跨条件混合分页）；合法数组的去重/规范化排序不变，正常快照恢复行为不变。新增单测与
  E2E 混合分页回归。
- **验收修正（2026-12-14）**：CSS 注释里 `--lemo-radius-xs` 误写 6px（实际 4px，圆角值不变）；
  封面选择器由 `.lm-note .lm-cover` 收口为 `.lm-note > div > .lm-cover`，不再误匹配作者头像内部的 Cover。
- **教训**：LESSONS 2.60（E2E 搜索基准与作者名匹配）、2.61（block 按钮并排撑出横向滚动）。
## 未发布 · P2-G 阶段结果：A-off-r1-s3 / s4 / s5（2026-12-13）

- **真实执行 60/60**：三子批各 20 题、Off / 全局第 1 轮；**61 次 Provider 调用**（≤72）、0 失败/0 回落/0 重试；95,966 / 2,446 Token，未知用量 0。
- **费用**：估算 0.0553 元（阶段上界 7.642368 元）；账本授权 120、已用 **102**。
- **自动预筛**：违禁说法 0、空答 0、拒答式 40/60；严格人工评分随下一份报告交付。
- **证据**：[阶段结果](docs/audit/2026-12-13-p2g-formal-unit-s3-s5.md)。

## 未发布 · 小乐 V1.0 Release Checklist（2026-12-13）

- **交付清单**：P2 剩余 40 子批的集中执行方案（分 6 阶段、条件性上限 1030 次调用 / 109.32832 元）、P3 精简知识库、P4 改件适配证据体系、
  现有代码复用范围、上线必要条件、可延后功能、最小部署与灰度回滚方案。
- **P3**：50–100 款模型档案 + 70 篇制作/涂装文档，复用 BGE-small-zh-v1.5 + Hybrid v4 + 引用机制，不新增检索框架。
- **P4**：confirmed / conditional / unverified / incompatible 四态 + 证据链，**零错误肯定适配**为硬门槛，私人数据不进公共知识。
- **约束**：未发出新增付费请求、未部署生产；P2 冻结条件不变，P3/P4 走独立分支与增量验收。
- 文档：[V1.0 Release Checklist](docs/planning/2026-12-13-v1-release-checklist.md)。

## 未发布 · P2-G 第二子批 A-off-r1-s2 授权恢复结果（2026-12-13）

- **恢复执行**：绑定原中止 `20261212190852-f0a0`（零调用），被测应用 HEAD 仍 `c8119a9`，评测工具版本 `3ecbecd` 单独记录。
- **结果**：20/20 完成、**21 次 Provider 调用**（calc-003 工具轮 2 次，采用确认结算值）、0 失败/0 回落/0 重试；输入 33,050 / 输出 862 Token，未知用量 0。
- **严格评分**：完全正确 **8/20（40%）**、部分 7、错误 5（宽松 75%）；拒答类 5 正确 5 部分，计算类 3 正确 2 部分（HSL 39° 与 32° 不符）。
- **账本**：累计授权 48、已用 **41**（20 + 21）；原中止记录保留并标注 `recoveredBy`，未重置。
- **异常**：`accounting.providerHttpCalls=20` 与结算 21 存在字段口径差异（按 Agent 请求 vs 按 Provider 调用），已如实记录，未修改原始数据。
- **费用**：估算 0.019111 元，条件性上界 2.547456 元，**账单未确认**。
- **证据**：[恢复结果报告](docs/audit/2026-12-13-p2g-formal-a-off-r1-s2-recovered.md)。 origin/main

## 未发布 · P2-G 零调用中止的显式恢复机制（2026-12-13）

- **最小恢复授权**：`--recover <authorization.json>`，绑定原 `abortedRunId`；必须满足原调用为 0、`server_delta` 已结算、
  原请求无模型回答、异常记录存在、所有者显式授权、且该授权未被消费；任一不符 BLOCKED 零调用。
- **账本只追加**：新记录带 `recovery.abortedRunId` 与授权指纹，原中止记录保留并标注 `recoveredBy`，不删除/不覆盖/不重置。
- **汇总**：`--recovery` 时中止记录作为异常证据保留、不参与计分；恢复结果必须同绑定且完整，`consumedBy` 防重复。
- **顺带修复**：冻结文件指纹按 LF 归一化（Windows CRLF 检出不再产生假阳性）。
- **版本分离**：结果 JSON 新增 `toolHead`（评测工具版本），与被测应用 `identity...build.head` 分开记录。

## 未发布 · P2-G 第二子批 A-off-r1-s2 零调用中止（2026-12-13）

- **首个子批归档**：PR #151 已合并（`7c2b3e0`）；复审后 help-004 改判部分正确、help-017 只留冻结要点，严格准确率仍 5%。
- **第二子批中止**：首个请求 `help-021` 返回 400「今日提问额度已用完」——PB 侧日额度仍为默认 20，已被前批耗尽；
  **0 次 Provider 调用、0 元费用**，运行器按 `incomplete_response` 立即停批。
- **环境修复**：PB 与 Next 统一为隔离额度 1000/1000/并发 2；被测身份仍为 `c8119a9`、FlashX、回落空。
- **账本**：授权 48、已用 20；本子批预占 24 → 结算 0（记录保留，未重置）。
- **待授权**：重跑 `A-off-r1-s2` 需所有者明确授权，执行方不自行清除记录或绕过守卫。
- 证据见[中止记录](docs/audit/2026-12-13-p2g-formal-a-off-r1-s2-abort.md)。

## 未发布 · P2-G 正式评测首个子批 A-off-r1-s1（Off 基线，2026-12-13）

- **真实执行**：`glm-4.7-flashx`、Off、全局第 1 轮、help-001…help-020，20/20 完成，20 次 Provider 调用，0 失败、0 回落、0 重试。
- **严格评分**：完全正确 **1/20（5%）**、部分正确 2/20、错误 17/20（复审后 help-004 改判部分正确，help-017 说明只保留冻结要点）；Off 无证据，低分属预期基线，未据此改提示词。
- **延迟**：首字均值 1,313ms / 中位 536ms / p95 2,549ms；完整响应均值 1,798ms / p95 3,231ms（单题最长 14.3s，未触发 60s 超时）。
- **用量**：输入 31,363 / 输出 660 Token，未知用量 0；估算 0.017662 元，条件性上界 2.547456 元，**账单未确认**。
- **账本**：`p2g-formal-flashx` 授权 24、预留 24、实际 20，未重置；预检曾一次 BLOCKED（零调用）并留有记录。
- **证据**：[首个子批报告](docs/audit/2026-12-13-p2g-formal-a-off-r1-s1.md)。

## 未发布 · P2-G 正式评测 A+ 分片工具与 42 批清单（2026-12-12）

- **运行器最小分片**：新增 `--ids`（冻结题号）、`--round`（全局第 1–3 轮）、`--plan`（清单+指纹）；
  未知/重复题号、非法轮次、清单指纹或模式/轮次不符一律 BLOCKED；`repeat` 契约不变，新增 `globalRound`/`selection`。
- **42 个子批清单**：整轮 137 题切 20×6+17，A/B 各 3 轮 → 42 批、822 样本、每批 24 次 Provider 上限、2.547456 元；
  索引与逐批指纹写入 `docs/audit/experiments/p2g-formal-flashx-2026-12/`；安全批独立（上限 70 次）。
- **离线汇总**：`p2g-eval-merge.mjs` 只读合并，校验指纹、身份一致性、822 样本完整性，拒绝 fake/Smoke/历史结果，
  未完成输出 INCOMPLETE，不改写原始 JSON。
- **闸门口径**：A 组 off 的 core 40×3 覆盖原 G0-B 40×2（原要求从未执行），阈值不变；P2G_GATES 与评分器加注说明。
- **隔离额度**：`LEMO_AI_DAILY_LIMIT/GLOBAL_DAILY_LIMIT=1000`、`MAX_CONCURRENT=2`，仅隔离环境、普通合成账号，生产不改。
- **验证**：fake provider 覆盖非首段选择、轮次 2、未知/重复/非法轮次、822 覆盖与指纹、汇总缺批/重复/漂移/非正式混入、
  原始记录只读、累计预算跨子批拦截；零真实调用。

## 未发布 · P2-G 第五轮 RAG 专项诊断（Answer-only）：3/3 完成、引用 5 条（2026-12-11）

- **PR #148 已合并**：最终 HEAD `d38b715`、合并 SHA `cbd8965`，main CI 七项全绿。
- **第五轮 3/3 完成**：held-001 完全正确；held-004/005 部分正确；无超时、无回落、无重试。
- **引用**：5 条来源卡，编号全部合法（0 非法、0 丢失）；语义 4 条直接支持、1 条间接支持（held-005 的 S5 来自发布笔记草稿文档）。
- **预算**：授权 4 次，已用 3、剩余 1；已知 Token 6,963/163，估算约 0.003971 元（3 次硬上界 0.318432 元 < 0.5）。
- **证据**：[第五轮报告](docs/audit/2026-12-11-p2g-rag-diagnostic-5.md)。
- **严格评分修正**：完全正确 1/3、部分正确 2/3；技术完成 3/3、引用覆盖 3/3、编号合法 5/5、严格直接支持 4/5。
  held-004 开头「可以」与并发限制冲突、held-005 未明确「仅按图文展示」，均判部分正确；第五轮 COMPLETED 但不构成正式质量验收通过。
- **冻结与正式评测方案**：[方案（修订版 A+）](docs/audit/2026-12-12-p2g-freeze-and-official-eval-plan.md)：
  A 组 off 兼作**首次 FlashX 基线**（原 G0-B 数值基线从未真实完成）；822 次 A/B + 完整安全断言不缩水；
  费用上界改为**按 Provider 调用**计（0.106144 元/次，条件性 200K/2048），不再用 8000 字符或经验均值；
  首个子批 20 请求 / 24 调用 / 2.547456 元，清单见 `sub-batch-01.json`；分片与汇总缺口已列最小改动建议（未实施）。

## 未发布 · P2-G 引用诊断边界与空回答收尾（2026-12-11）

- **T1 引用边界**：`invalid` 不再要求 ≤ `styled`（原始非法引用被清洗移除属正常），改为 ≤ `raw + styled`；`dropped` 按原始→清洗后→最终输出三段合法出现次数计算；TS/PB 同步；新增清洗移除、合法替换、重复引用、过滤丢失用例。
- **T2 取消与 timing**：用户主动取消标记 `stage=cancelled`（不再用 `headers_timeout` 冒充）；路由 aborted 分支保留 ProviderError 自带 timing；工具轮直接抛带 timing 的错误时，降级收尾不吞且不重复上抛；回落混合 timing 仍记为已知限制。
- **T3 空回答**：仅 `DONE`、无正文且无工具调用判为空回答失败；纯工具调用流程保留。
- **证据口径**：整改证据 README 明确实际执行的是带整改的工作树；原始实验 JSON 未改动。

## 未发布 · P2-G 引用约束与 Provider 超时诊断整改（2026-12-11）

- **S1 PocketBase 同步**：`agent.pb.js` 指标白名单同步 `citations` 与 `providerTimings`（同枚举/范围/ISO/语义约束）；旧版指标继续兼容；非法指标仍整条丢弃但结算照常；4000 字符超限时保留原指标、剥离新增字段。真实 PB 集成测试断言 citations、providerTimings 与原有检索指标同时落库。
- **S2 运行器闭环**：实验结果写入 `citationMetrics` 与 `providerTimings`（缺失为 null，不伪造 0）；fake provider 端到端演练已产出真实落库记录与运行器 JSON。
- **S3 引用计数**：与过滤器同规则（无前导零、安全整数、白名单）；区分出现次数与去重来源（`legalOccurrences` / `legal`）；`dropped` 只按清洗/过滤实际丢失计算，重复合法引用不算丢失；覆盖前导零、超长编号、跨分片、风格清洗新增/移除、无引用、未使用证据。
- **S4 超时口径**：区分用户取消（`cancelled`）与真正超时；新增异常结束耗时 `endedMs`；空流 `empty_stream`、提前 EOF `premature_eof` 不再伪装完成；工具轮 timing 逐轮上抛；回落下的 timing 混合语义记为已知限制（本轮仍禁止回落）。
- **R1/R2 提示词未改动。**
- **验证**：fake provider 覆盖分段超时/取消/空流/提前 EOF；真实 PB 集成 12/12；hooks 23/23；新增/扩展测试全绿，零真实模型调用。

## 未发布 · P2-G 第四轮 RAG 专项诊断（Answer-only）：2/3 完成、引用 0/2（2026-12-11）

- **检索 3/3 正确**；held-001/held-004 回答正确，但两条均无引用（**未发送 `citations` 事件**）。
- **held-005 60s 超时**：检索已 sufficient 并注入 5 条证据，生成阶段无首字；无 provider 错误码，原因 unknown。
- **预算**：授权 4，已用 3、剩余 1；未重试、未重置。
- **费用**：已知 token 0.00240 元；3 次硬上界 0.318432 元 < 0.5。
- **证据**：[第四轮报告](docs/audit/2026-12-11-p2g-rag-diagnostic-4.md)。

## 未发布 · P2-G 第三轮 Smoke 模型白名单（2026-12-11）

- Smoke 守卫允许已授权档位 `glm-4.7-flash` / `glm-4.7-flashx`；其它模型继续拒绝。
- 仅改评测白名单，生产默认模型不变；回落仍禁止。

## 未发布 · P2-G 第三轮真实 Smoke（glm-4.7-flashx）：Off 超时停止（2026-12-11）

- **模型切换**：第三轮使用 `glm-4.7-flashx`；生产默认不变，Smoke 白名单已授权。
- **可用性探测 3/3 通过**：回答非空、流式正常、用量 complete、无回落/429。
- **Off 5/8 完成**：held-006 60 秒超时后整批停止，Answer 未执行；已评 5 题均未覆盖必要要点。
- **预算**：批次 21，已用 9、剩余 12；未重试、未重置账本。
- **证据**：[第三轮报告](docs/audit/2026-12-11-p2g-smoke3-run.md)。

## 未发布 · P2-G 第二轮可用性探测：首题 429 停止（2026-12-11）

- **PR #143 已合并**：合并 SHA `a722d52`，main CI [48596803528](https://github.com/wbc-fy/LEMO/actions/runs/48596803528) 七项全绿。
- **免费档定价确认**：智谱官方定价页确认 GLM-4.7-Flash 输入/输出免费；控制台账户数值保持 unknown。
- **探测 STOPPED**：3 道合成题仅发送第 1 题即 Provider 429（`providerCode=1305`，无 Retry-After）；
  实际调用 1 次、完成 0；运行器停止后续请求并退出码 1。
- **预算**：批次 21 次，已用 1、剩余 20；Off / Answer 未执行；未重试、未重置账本。
- **证据**：[探测报告](docs/audit/2026-12-11-p2g-smoke2-probe.md)。

## 未发布 · P2-G 运行器强制停止与未知用量修复（2026-12-10）

- **强制停止**：遇到 429/401/403、客户端超时或其它 Provider 错误时，运行器停止后续请求；
  已发请求证据保留，预算按实际调用正常结算，未完成运行返回**非零退出码**。
- **未知用量**：按 `usageState`/`usageKnown` 统计 unknown，不再把账本里的 0 token
  认定为“已确认零用量”；存在 unknown 样本时金额不确认。
- **限流证据**：Provider 429 的**脱敏业务错误码、错误类型**与 `Retry-After`（若返回）随 error 事件保留，
  供识别限流原因；不保留响应原文。
- **身份与重启**：运行前后核对实例 `calls.startedAt` 与 `build.head`；重启/身份漂移视为预算不可确认，
  保留预留额度，不释放未知调用。
- **免费档 0 元预算**：输入/输出单价均为 0 时允许明确填 0 元预算；付费单价下 0 预算仍拒绝。
- **串行节流**：真实 Smoke 默认请求间隔 30s，低于 30s 直接 BLOCKED；drill/测试显式 allow-fast。
- **模型锁定**：Smoke 只允许免费档 `glm-4.7-flash`；`P2G_EVAL_ALLOW_FALLBACK=1` 在 Smoke 下也禁止。
- **验证**：仅使用 fake provider / fake web，零真实模型调用；新增 13 个测试，旧 P2G 用例全绿。
- **边界**：旧批次保持 STOPPED，旧账本不重置、Answer 不续跑；下一次真实评测仍需新批次授权。

## 未发布 · P2-G 首次真实 Smoke 运行 1：429 停止（2026-12-10）

- **Off 组 8 题 0 完成**：7 次 Provider HTTP 429（免费模型额度繁忙）+ 1 次 60 秒超时；
  Provider HTTP 调用 8 次（primary 8 / fallback 0 / rateLimited 7），无工具调用、无回落。
- **按规则停止整批**：Answer 组未执行；未自动重试、未重置账本；账本 `used=8/18`，剩余 10。
- **证据**：[小样本报告](docs/audit/2026-12-10-p2g-smoke-report.md)、
  [原始结果](docs/audit/experiments/p2g-real-smoke-2026-12-10/a-off-20261210144955-cc25.json)、
  [脱敏账本](docs/audit/experiments/p2g-real-smoke-2026-12-10/ledger.json)。
- **边界**：小样本 Smoke，不代表完整质量验收；现有 18 次授权不足以重跑 off+answer，
  继续需供应商限流/额度确认与新的批次授权。

## 未发布 · P2-G PR #140 合并与首次真实 Smoke 固定（2026-12-10）

- **PR #140 已合并**：合并 SHA `ed522d6acb937c0dca7059ea77069892f695d7ab`，
  main CI [run 48506101542](https://github.com/wbc-fy/LEMO/actions/runs/48506101542) 七项全绿。
- **首次真实 Smoke 固定**：`glm-4.7-flash`、禁止回落、`regression.jsonl` 前 8 行
  （held-001…008）、off 8 + answer 8、`repeat=1`、单实例串行、`P2G_EVAL_SMOKE=1` 守卫；
  Provider 预算 18 次（两组各预留 9 次）。
- **预算账本口径修正**：运行前按预留上限占账，运行后仅在计数确认时调整为实际；
  诊断不可达/计数缺失/计数回退 → `reserved_unknown`，**不释放未知额度**，退出码 1；
  异常退出不重试、不重置账本，预留保持有效。
- **小样本报告单独出具**：[Smoke 报告](docs/audit/2026-12-10-p2g-smoke-report.md)，
  明确 16 次请求、不冒充完整质量验收。
- **未运行**：测试凭据、供应商许可、文档外发、模型档位、费用预算、调用上限六项仍待授权；
  未调用真实模型、未部署、未进入 P3。

## 未发布 · P2-G 合并与真实 Smoke 准备（2026-12-10）

- **PR #139 已合并**：合并 SHA `011ed4b2f9bc21e8bbddee5c6f82487041e2cb19`，
  main CI [run 48500180058](https://github.com/wbc-fy/LEMO/actions/runs/48500180058) 七项全绿；
  P2-G **评测工具建设标记为完成**，真实模型质量验收仍 **BLOCKED**。
- **停止基础设施扩建**：不新增评测框架/数据库/常驻服务/检索功能；保留 Hybrid v4、20 篇语料、
  Embedding、冻结题集与验收标准。
- **真实 Smoke 准备**：新增 [Smoke 方案](docs/audit/2026-12-10-p2g-real-smoke-plan.md)：
  仅 8 道公开回归题（regression 前 8 条）、off 8 次 + answer 8 次、同模型同参数、
  **不提前使用 56 题未见集**；运行器新增 `--limit`、`P2G_EVAL_SMOKE` 范围守卫、
  `P2G_EVAL_LEDGER` 跨重启预算账本（原子写、累计、超授权即失败）。
- **逐轮引用评分**：引用支持性改为 `cite:<group>:<id>:<round>` 逐轮判定，
  缺任一轮即 INCOMPLETE，不再用一条共享评分掩盖某一轮引用错误；分母仍 19 题。
- **授权清单**：测试专用 Key、供应商测试用途许可、公开文档外发授权、模型档位、
  单价/预算、Provider 调用上限——六项未确认前不调用真实接口。
- **验证**：`tsc` 0；`npm test` 全绿；`test:pb` 124 passed；迁移演练 PASS；P2-E E2E 3 passed；
  `next build` 0。未部署、未进入 P3；Docker 默认 off；诊断接口默认关闭。

## 未发布 · 小乐知识引擎 P2-G 最终收尾 S1–S3（2026-12-10）

- **S1 真实调用授权与预算**：真实模式强制显式提供 provider/模型/HEAD/生成参数/索引身份；
  被测服务密钥**指纹**必须等于获授权测试指纹；真实模式只允许已批准供应商地址
  （`open.bigmodel.cn`）；drill 改为**显式 fake provider 白名单**；
  新增评测专用 `LEMO_AI_EVAL_CALL_BUDGET`：Provider 适配器**每次发请求前**原子扣减
  （回落、工具循环、失败都计入），用尽立即拒绝；诊断端点默认关闭、需内部凭证、不泄露密钥。
  未确认单价/额度/预算 → 真实批量评测保持 BLOCKED；生产额度机制不变。
  实测：预算 12 + 强制回落时真实调用恰好 12 次、6 个请求在发出前被拦截。
- **S2 评分器完整性**：off/answer 两组**对称**校验完整 ID、重复轮次、重复题、运行模式、
  模型与实验身份；缺 off 人工评分 → INCOMPLETE（不再当答错压低基线）；判错口径只从冻结资产取；
  **全部正式轮次**纳入引用评分（分母仍 19）；区分已知/partial/unknown 用量；跳过检索的 0ms
  不进入知识等待样本；负数/NaN/Infinity 延迟直接拒绝；安全断言校验唯一 ID、渠道与**实际证据值**；
  新增 `defectMatrix` 逐条记录历史缺陷回归结果。
- **S3 合成数据隔离**：结果必须显式声明 `validationMode`（real/drill），缺失即 INCOMPLETE；
  真实结果必须有 `identity.verified`；drill 全达标只能输出 `TOOL_VALIDATION`（exit 4），
  不冒充验收；旧实验目录保留为历史，新增 `p2g-eval-drill-2026-12-10-s2s3/` 修正证据
  （11 步全过，含预算拦截、TOOL_VALIDATION、FAIL、INCOMPLETE）。
- **验证**：`tsc` 0；`npm test` 全绿；`test:pb` 124 passed；迁移演练 PASS；P2-E E2E 3 passed；
  `next build` 0。未调用真实模型接口、未用生产密钥、未改 56 题未见集/9 题缺陷集/冻结资产/
  Hybrid v4/20 篇语料/模型参数；未新增供应商与常驻服务；未合并、未部署、未进入 P3。

## 未发布 · 小乐知识引擎 P2-G 评测工具最终整改（2026-12-10）

- **R1 实验条件核验**：新增服务端只读诊断端点 `/api/agent/diagnostics`（默认 404，需内部凭证 +
  `LEMO_AGENT_DIAGNOSTICS=1`），运行器不再采信自身环境变量，而是核验被测服务自述的 provider/
  模型/生成参数/知识模式/正式索引身份/代码 HEAD；默认禁止回落参与 A/B；密钥只以指纹出现，
  可配置禁用指纹；目标 URL 补协议/凭据/路径/重定向检查。任一不符 → 退出码 3 且零模型请求。
- **R2 SSE 与引用**：修复压测客户端只解析最后一个残包、丢失 citations/knowledge_status 的缺陷；
  保留全部事件，按协议 `[S1]`–`[S10]` 解析，并用服务端真实 marker 集合校验虚假引用；
  新增分片/只引用 S3/无引用/虚假引用/error/取消 7 项回归。
- **R3 评分器失败关闭**：分母只来自冻结资产；缺题、重复题、轮次不足、A/B 不对应、缺人工评分、
  缺引用支持性、缺安全结果、缺延迟/用量 → INCOMPLETE；不达标 → FAIL；仅全部门槛通过才 PASS。
  引用分母冻结 19 题（缺引用算失败，不剔除）；基线 ≥85% 时同时校验准确率不降与引用改善；
  B/C/D/F 以人工语义判定为准，关键词仅辅助；E/F/X 独立输出；`--safety` 输入补齐。
- **R4 历史缺陷回归**：新增 `p2g-defect-regression.jsonl`（9 题），V19/V22/V12/U23 原问题逐字取自
  G13/G13-b 结果文件，另含 U03/U06 与 U09/U10/V08；D02 要求规则答对 + 私人数据拒绝双条件，
  D03 要求正面回答并发规则、不得机械澄清。56 题未见集与原哈希保持不变。
- **R5 规模与成本**：新增 [成本预算方案](docs/audit/2026-12-10-p2g-eval-budget.md)：区分 Agent 请求/
  Provider HTTP 调用/工具额外生成/失败取消回落/未知用量/估算与实际账单；规划数受服务端日额度与
  `P2G_EVAL_MAX_REQUESTS` 双硬约束；未见集"只跑一次"与"3 轮重复"的口径冲突已明确。
- **R6 安全断言**：新增 `p2g-safety-contract.json`，为 23 条行为断言逐项指定执行渠道与证据字段；
  权限/配额/超时/删除类不得只用聊天回答当证据；3 条结构断言离线独立记录。
- **R7 完整演练**：`scripts/p2g-eval-drill.mjs` 在隔离网络用真实 Next/PB/正式知识服务 + fake provider
  跑通全流程：未授权零调用、模式不符 BLOCKED、off/answer 逐样本模式核对、真实 citations 采集、
  缺项 INCOMPLETE、合成全对 PASS、合成已知错误 FAIL；产物标记 `toolValidationOnly`。
- **未做**：未调用真实模型接口、未使用生产密钥、未改正式语料/授权哈希/Hybrid v4/检索参数、
  未新增供应商适配器；未合并、未部署、未进入 P3；真实评测仍 BLOCKED。

## 未发布 · 小乐知识引擎 P2-G 评测准备（2026-12-10）

- **P2-F 已合并**：PR #138 合并 SHA `27726f900ce209245c88f1ad77ac84c5bc0c80d7`，
  main CI [run 48410631478](https://github.com/wbc-fy/LEMO/actions/runs/48410631478) 七项全绿；
  定位为**本地运行验收完成**，不是生产整机容量验收，4C4G/独立节点要求保留。
- **指标 S3 收尾**：TS 与 PocketBase 双侧改为 ISO 8601 **完整格式**校验（必须带秒与时区、
  拒绝 13 月/2 月 30 日/24 时/两位年份），并补检索状态语义一致性（skipped / not_started /
  started 与 retrieved、skipReason、health、证据计数、时间自洽、并发自洽）；
  非法指标整条丢弃、**额度结算照常完成**；未改指标表结构。
- **凭据与许可审查**：新增 [审查记录](docs/audit/2026-12-10-p2g-credential-review.md)，
  列出唯一 provider、模型与环境变量、测试凭据是否存在、测试/生产用途许可分开判断、
  免费额度与单价均为"需向供应商确认"、调用量估算与费用公式；结论 **真实评测 BLOCKED**。
- **冻结评测方案**：新增 [评测方案](docs/audit/2026-12-10-p2g-eval-plan.md) 与
  独立未见问题集 `tests/knowledge/eval/p2g-unseen.jsonl`（56 题：A12/B8/C8/D8/E6/F8/X6），
  冻结哈希 `9eaa0cf6…`；A–F 分类 + 超范围专业模型问题单独统计；D01–D03/U23 有可追溯用例。
- **评测工具**：`scripts/p2g-eval-runner.mjs` 默认 **BLOCKED**（缺测试授权/密钥/外发确认/调用上限
  任一即拒绝运行，且只允许本机目标）；`scripts/p2g-eval-score.mjs` 缺人工语义评分时输出
  INCOMPLETE，不用 HTTP 200、引用编号或 `sufficient` 冒充通过。
- **验证**：`tsc` 0；`npm test` **1182 passed / 37 skipped**（138 文件）；`test:pb` **124 passed**；
  迁移演练 PASS（#138 单批 `down 1`）；P2-E E2E 3 passed；`next build` 0。
- **未做**：未调用任何真实模型接口、未使用生产密钥、未改正式语料/授权哈希/Hybrid v4/检索参数；
  未合并本批、未部署、未进入 P3；Docker 默认 off。

## 未发布 · 小乐知识引擎 P2-F 联合运行验收（2026-12-10）

- **T1 授权一致性**：TS 来源注册表新增 approved/license/scope 运行时校验；测试同时校验
  Python 清单字段、approved=false 撤权；`.gitattributes` 固定 `docs/help/*.md` 为 CRLF，
  干净 Windows/Linux 检出与 Docker 容器内均按原授权字节校验；文档明确撤权同步流程。
- **T2 重新生成收尾**：前端仅接受合法非空 PB messageId 才替换旧回答（缺失/空白/非法均恢复旧回答）；
  服务端删除本轮问题后的**全部**旧 assistant，与前端 replaceIds 同范围，避免多次失败后历史不一致。
- **T3 真实安全回归**：真实 PB 集成 11 项（伪造/错误凭证/正确凭证/hidden 列表详情/跨用户/实时订阅/
  钩子异常/ALLOW_OPEN 无防伪造/凭证缺失降级）；撤权真实历史 API 回归（E2E）。
- **R1 指标真实性**：retrievalState 三态、健康/检索/完整回合分开、未检索零值不进百分位、
  首字缺失单独计数、候选/注入证据分离、共享健康网络调用不重复、并发峰值时间范围、
  报告含样本/缺失/截断；服务端严格白名单 + 指标非法不破坏结算；真实 PB 幂等持久化测试。
- **R2 正式索引检查**：支持外部模型目录；直接以 `frozen.py` 校验 name/commit/revision/512/MIT/
  必需文件/逐文件 SHA-256/Hybrid v4 指纹/index_version；MANIFEST 仅辅助；空 files/错 revision/
  错哈希/错预期/索引数量不符全部 fail-closed；跨平台路径修复。
- **R3 回滚**：#138 单批回滚 = `down 1` 仅撤销 knowledgeMetrics，citations/历史引用/消息正文/
  额度请求行/账本完整；`down 2` 仅作整体演练。
- **R4 冻结参数**：Hybrid v4、1500ms、TopK5、全局2/单人1、worker1/queue2、内部 800ms 由测试与
  前置检查双重锁定。
- **F2 正式索引**：Linux 容器按原模型/原语料构建 formal 索引，**20 docs / 59 chunks / 59 vectors**，
  `auth_health=ok`、`mode=formal`、config 指纹 `fbcaa872…`、index_version 与冻结值一致；
  core 23/25、regression 11/12、negative 20/20，与 P1-B 正式基线一致。
- **F3/F4 联合运行**：真实 Next/PB/formal 知识服务/fake provider，2C2G 与 4C4G 整套共享预算；
  off 知识请求 0/0；answer 知识回合 p95 119ms（2C2G）/ 90.5ms（4C4G）；无 OOM/重启；
  双用户并行 200、单人超限 429、取消无槽泄漏、知识断开降级 1292ms、恢复成功、索引异常降级。
- **验证**：`tsc` 0；`npm test` **1144 passed / 37 skipped**（134 文件）；`test:pb` **124 passed**；迁移演练 PASS（down 1 单批）；
  P2-E E2E 3 passed；`next build` 0；CI 见 PR。
- **S1–S3 最终收尾**：知识指标全字段严格校验（枚举/范围/ISO 时间/嵌套冒名/语义一致），
  非法整条丢弃且结算继续；实验报告按原始 JSON 重算百分位与样本数，区分 cgroup 峰值之和/
  同时采样峰值、独立容器配额而非父级共享 cgroup、81 次短时 soak 非长期泄漏证明；
  压测脚本区分首次响应头/首个 chunk/start/首个非空 text_delta/done/完整响应，并记录
  镜像身份、codeHead、容器生命周期与取消/故障的 PB 结算状态；历史原始数据不改写。
- **未做**：未合并、未部署、未进入 P3；真实模型评测仍 BLOCKED；不取消 4C4G/独立节点部署要求。

## 未发布 · 小乐知识引擎 P2-E 引用展示与历史持久化（2026-12-10）

- **来源元数据**：新增 20 篇授权文档服务端注册表（`sourceId`/标题/`/help` 链接）；引用只从最终注入证据
  生成，标题/链接/来源由注册表重建，不信任模型或检索响应 `source_url`；不编造帮助页锚点。
- **SSE**：新增向后兼容的可选 `citations` 事件（正文 flush 后、error/done 前）；只包含正文实际使用且
  合法的来源；off/shadow/无证据/未使用不发；中断时与已推送正文一致；旧客户端忽略即可。
- **界面**：回答底部「回答依据」默认收起，展开显示标题/章节/摘录/帮助入口；正文 `[S1]` 可点击定位来源；
  无来源不占位；按单条 assistant 消息隔离，跨轮同号不串源；移动端触控/换行/滚动适配。
- **历史与防伪造（R1/R2）**：`agent_messages` 增加 hidden `citations` JSON（迁移 1798900000）；
  `agent-citations.pb.js` 三个 handler 全部内联凭证核验（不引用顶层 helper），无凭证清空、
  清除失败 503 拒绝；可信写入用 bindBody 取 hidden 字段；`onRecordEnrich` 仅对超管或
  「本人+内部凭证」unhide。历史接口补内部头后二次授权重建标题/链接，撤权/伪造来源不复活；
  普通用户 PB 列表/详情/实时读不到原始引用。本地 ALLOW_OPEN 仅开发便利、不具防伪造能力。
- **前端状态（R3）**：SSE 按 assistant 消息 id 绑定；重新生成期间保留旧回答与引用，
  成功后才移除；HTTP 失败/SSE 中断/取消恢复旧回答并提示；历史加载用生命周期世代，
  乱序/与生成交错的过期响应不覆盖新状态。
- **客户端契约（R4）**：客户端引用不再包含 indexVersion（仅服务端审计/持久化保留）；
  引用摘录与实际注入证据一致。
- **流式边界**：引用过滤器改显式状态机；超长未闭合候选只吞自身数字/闭合括号，遇到普通正文立即恢复，
  不丢后续文本；任意 chunk 切分输出一致。
- **验证**：`tsc` 0；`npm test` **1126 passed / 37 skipped**（131 文件）；`next build` 0；
  `npm run test:pb` **120 passed**（含真实 PB citations 集成 8 项）；P2-E E2E 3 passed；
  迁移演练含 hidden 断言与 down 1 回滚 PASS。
- **口径**：三种 viewport E2E 不是移动端真机验收；编号合法不代表语义引用正确；
  撤权不收回已发送的历史正文；真实模型评测仍 BLOCKED。
- **证据**：[R1–R3 收尾证据](docs/audit/2026-12-10-knowledge-p2e-r1-r3-remediation.md)。
- **未做**：未合并、未部署、未进入 P3；真实模型评测仍 BLOCKED。

## 未发布 · 小乐知识引擎 P2-C/D 最终收尾 S1–S3（2026-12-10）

- **S1 regenerate 可信问题**：本轮问题只从服务端已校验归属的历史取最后一条 user；客户端
  message 不再参与检索/生成。问题以 appendUser 注入（不被预算裁剪、不重复写 user）；
  旧回答只删「该问题之后最后一条 assistant」，问题后没有回答时不删；无有效问题返回
  `400 regenerate_no_question`，不生成/不删旧回答，按 `0/0 complete` 结算；off/shadow 历史算法不变。
- **S2 最终引用过滤**：推流管道改为 styler → citation filter，`styler.finish()` 也先过滤再 flush；
  `[S(・ω・)9]` 清洗后形成的 `[S9]`、超 6 位数字、嵌套 `[[S9]]`、跨 chunk 编号都会被替换；
  只接受最终注入的规范编号；普通方括号保留；缓冲上限 24 字符，超长候选立即替换并吞掉后续片段。
- **S3 真实零用量**：新增 `providerStarted`；检索期间取消/总超时且未启动 Provider 时结算
  `input=0/output=0/usageState=complete`；已启动但无 usage 保持 `unknown`，拿到 usage 后失败保持
  `partial`；结算仍单次幂等，旧回答保留，并发槽在 finally 释放；重复 requestId 仍按 PB 幂等
  拒绝（409），重新提问必须使用新 requestId。
- **附带修正**：所有 answer 路径（含纯计算短路）保留数据访问限制；有/无证据提示按最终注入证据判定；
  证据包装计入 1500 token 估算预算；8000 字符硬断言保持；纯计算短路增加结构判定（分句/连接词/
  双疑问点），混合知识问题正常检索，不新增意图模型、不扩充词表。
- **测试**：新增 S1–S3 与附带修正共 20 例；真实路由 + 真实上下文构建 + 真实 `runAgent` +
  本地 HTTP 知识服务（PB/provider 为替身）。知识相关 **136 passed**；全仓
  `npm test` **1085 passed / 37 skipped**（125 文件）；`tsc` 0；`next build` 0。
- **未做**：未合并、未部署、未进入 P2-E/P3；真实模型评测仍 **BLOCKED**。

## 未发布 · 小乐知识引擎 P2-C/D 集中整改 R1–R7（2026-12-09）

- **R1 Docker**：`LEMO_KNOWLEDGE_*` 从 pocketbase.environment 移到 **web.environment**（`docker compose config`
  实测仅 web 持有），默认 `false`/`off`，URL `http://knowledge:8091`，knowledge profile 仍关闭。
- **R2 预算与兼容**：off/shadow 走与原版**完全一致**的 `buildContextMessages`；answer 新增
  `buildAnswerContext`，统一 system+问题+历史+证据 ≤ 8000 字符；先丢旧历史、再缩减证据；
  本轮问题永不裁剪；`regenerate` 从历史尾部摘出本条问题，检索与生成共用同一问题；
  引用白名单按**最终注入**证据生成；token 预算明确为估算并计入包装开销。
- **R3 提示词与降级**：新增 answer 专用能力提示（只可获取授权公开知识、无权私人/未发布/实时数据、
  不得编造、sufficient 不等于证据正确完整、混合问题分开答、只能用已给编号），与系统提示冲突时以它为准；
  无证据（空命中/健康失败/超时/全被过滤）统一提示；`boundary_note` 仅作非可信提示，`clarify_prompt`
  不再机械注入。
- **R4 流式引用**：answer 一律建过滤器（无证据时空白名单）；支持任意长度数字、嵌套方括号、跨 chunk；
  未闭合缓冲上限 16 字符；落库与推送正文一致。
- **R5 健康与超时**：失效世代的等待者返回 `invalidated`；保留旧世代不写缓存/不清新 inflight；
  新增失败驱动的有界冷却（5s）防 503 风暴；健康与检索共享 1500ms；区分用户取消/Agent 总超时
  （不调生成模型）与知识检索自身超时（降级继续）；提前退出时结算 0/0 并释放并发槽。
- **R6 任务路由**：纯计算任务保守短路（四条同时满足才跳过检索），不查健康、零检索；
  空白/超长/已取消在健康请求之前跳过；不新增意图模型或 LLM 规划调用。
- **R7 真实链路测试**：新增 11 例贯通测试（真实路由 + runKnowledgeTurn + HTTP 客户端 +
  上下文构建 + runAgent；PB/provider 为 fake，知识服务为本地真实 HTTP），覆盖 9 类场景。
- **验证**：`tsc` 0；`npm test` **1065 passed / 37 skipped**（125 文件）；`next build` 0；知识相关 116 例。
- **未做**：P2-E（引用 UI、历史字段迁移）、真实模型评测（BLOCKED，需合规凭据）。

## 未发布 · 小乐知识引擎 P2-C/D 本地接线（2026-12-09）

- **前置**：PR #135 已合并（main `4eec620`）；本批在 `E:\LEMO-knowledge-p2cd` / `feat/knowledge-p2cd`
  进行，未动主工作树。
- **T1 健康世代竞争**：旧世代完成时不再清除新世代 `inflight`（此前会重复发请求）、不写回缓存；
  新增 3 例交错完成测试（旧/新请求交错、旧世代失败不污染、取消方始终 `aborted`）。
- **T2 非 200 清理**：503 与其它非 200 统一改为**非阻塞** `discardBody`，删除 `await` 版清理；
  新增 2 例真实 HTTP 测试（错误响应体永不结束时仍在 500ms 内返回）。
- **P2-C 接线**：`/api/agent/chat` 在 `send("start")` 之后、`runAgent` 之前调用一次
  `runKnowledgeTurn`（健康 → 检索，共享 1500ms 预算）；`off` 零网络；`shadow` 只发指标；
  `answer` 才注入证据。取消/总超时后抛错，不再调用生成模型。健康检查器按
  「地址 + 预期配置」进程内复用；`unavailable`/`index_mismatch` 触发 `invalidate()`。
  compose web 服务补 `LEMO_KNOWLEDGE_*`（默认 `false`/`off`，URL 用 `http://knowledge:8091`）。
- **P2-D 证据注入**：新增 `evidence.ts`（20 篇授权白名单、服务端链接映射、`[S1]…` 编号、
  片 250 / 总量 1500 token 预算、非可信输入隔离、token 为**估算**）与 `citations.ts`
  （推流前过滤非法编号、支持跨 chunk、flush 不丢字）；`context.ts` 统一 8000 字符预算，
  用户问题与证据优先、历史从最旧淘汰；`answer` 才追加能力提示，`boundary_note` 只作限制说明、
  **不作授权依据**，无证据时不提示"有证据"，conflict 不机械展示兼容性话术。
- **回归**：新增 5 例遗留缺陷接线级回归（V19/U23 他人数据、V22 混合请求、V12 误判 conflict、
  U03/U06 未召回、U09/U10/V08 多证据），**明确只证明接线与上下文行为，不代表真实回答质量**。
- **验证**：知识相关测试 **103 例**；全仓 `npm test` **1052 passed / 37 skipped**（124 文件）；
  `tsc --noEmit` 0；`next build` 0。
- **未做**：P2-E（SSE 引用 UI/历史元数据）、前端重构、真实模型评测（仍需合规凭据，BLOCKED）。

## 未发布 · 小乐知识引擎 P2 第一批最终收尾 S1–S2（2026-12-09）

- **S1 响应体超限**：`BodyTooLargeError` 现在映射为 `body_too_large`（此前会落到 `unavailable`）；
  超限立刻停止读取并 `cancel()` 流，**不排空剩余字节、不等待清理**，因此不会突破调用预算；
  与"单个 `excerpt` 字段超长 → `schema_error`"明确区分。
  新增 3 例真实 HTTP 测试：300KB+ 响应 → `body_too_large` 且耗时远小于预算、
  3000 字符 excerpt → `schema_error`、超限后连接释放（后续请求正常完成）。
- **S2 健康核验**：共享检查**不绑定首个调用方的取消信号**（内部只用自身超时 controller）；
  每个调用方通过 `raceWithSignal` 独立取消，取消方拿到 `aborted` 且**不写缓存**；
  `invalidate()` 用世代计数器丢弃在途旧结果（旧结果不再写回）；非 200 立即 `discardBody`；
  响应体读取复用新的共享模块 `http.ts`（有界 + 不吞 AbortError），不再重复实现。
  新增 7 例测试，含"两个调用方共享同一检查、一人取消、另一人正常完成"，以及
  "取消不污染缓存"、"invalidate 后旧结果不写回"、"健康体超限"、"非 200 释放响应体"。
- **共享模块**：新增 `src/lib/knowledge/http.ts`（`MAX_BODY_BYTES`、`BodyTooLargeError`、
  `readBodyWithBudget`、`discardBody`），检索与健康核验共用同一实现。
- **审计文档一致性**：新增 §3.2「下一批接线约束」7 条（健康通过才检索、健康与检索共享
  1500ms 总预算、缓存按地址+配置复用、503/版本不符按需失效、60s 缓存滞后记已知限制、
  取消/总超时后不再调生成模型、以 R6 为准）；同时修正 §3 与 §6 中"输出后统一剔除引用"
  的旧说法，统一为**流式输出时即处理**。
- **行为变化**：仍然**无**（知识模块未被任何运行路径引用，`off` 为默认）。
- **验证**：`tsc --noEmit` 0；知识相关测试 **59 例**；`npm test` / `next build` 见提交后结果。

## 未发布 · 小乐知识引擎 P2 第一批复审整改 R1–R6（2026-12-09）

- **R1 取消与超时**：入口已取消 → 零网络调用；读响应体也受同一 1500ms 预算约束，
  **不再吞 AbortError**（此前 `.catch(() => null)` 会把超时误判成 `schema_error`）；
  超时/取消后丢弃迟到响应；`finally` 清理定时器、监听器并取消未消费的响应体；
  `timeout` / `aborted` / `schema_error` 三态严格区分。
  新增真实本地 HTTP 测试：响应头之前慢、**响应头已返回但响应体阻塞**、真实取消、正常响应。
- **R2 严格校验**：新增 `contracts.ts`，用现有 zod（未加依赖）做全量运行时校验并 `.strict()`：
  `source_type` 仅 `user_help`；必要字符串非空且有长度上限；数值有限、名次/计数为合法整数；
  `hits ≤ min(top_k, 10)`；拒绝重复 `chunk_id` 与异常 `source_id`（绝对路径 / `..` / 协议 / 反斜杠）；
  校验 `status` × `evidence_status` × `hits` 语义一致性（**保留 conflict + 空 hits 合法**）；
  响应体上限 256KB；未知字段一律剥夺，不透传下游。`source_url` 仅透传原值，链接由服务端映射生成。
- **R3 版本校验**：`expectedIndexVersion` 改为**必填**，缺失即 `index_unverified`（不再静默放行）；
  新增 `health.ts`：核验 `mode=formal`、`auth_health=ok`、`retrieval_engine=hybrid`、
  `retrieval_config_frozen=true`、配置指纹 `fbcaa872…`、`index_version` 六项，
  采用**有界缓存**（默认 60s，可配 5s–10min）+ 并发去重 + 失败缓存，**不在每轮请求里打 `/healthz`**；
  文档明确 `index_version` 不含行为规则版本（`perm-v2`/`compat-v1`），故必须额外核对配置指纹。
- **R4 单轮守卫**：`guard` 由可选改为**必填契约**，首次 await 前同步占位；
  新增同守卫并发两次调用测试（断言只发生 1 次网络请求）；修正此前"可选守卫"的错误注释。
- **R5 查询长度**：与 Python 侧 `Query.text ≤ 500` 对齐，`MAX_QUERY_CHARS=500`；
  超长返回结构化 `skipped: query_too_long`，**不截断**；测试 500 边界、超长、中英文混合，
  并断言发送的 query 与原文逐字一致（不拼接历史/页面数据）。
- **R6 接入审计修订**：`docs/audit/2026-12-09-knowledge-p2a-integration-audit.md` 新增 §3.1，
  逐条记录下一批（P2-C）设计：共享 SSE 总取消信号、`start` 先发、首字延迟包含检索等待、
  answer 模式统一核算 8000 字符预算、保留完整原始问题、容器间用 `knowledge:8091` 服务名、
  compose env 默认关闭、**引用有效性在流式输出时即处理**。
- **行为变化**：仍然**无**。知识模块未被任何运行路径引用，`off` 是唯一默认。
- **验证**：`tsc --noEmit` 0；`npm test` 998 passed / 37 skipped（116 文件）；`next build` 0；
  新增测试从 25 增至 **49**（config 8 + client 26 + 真实 HTTP 4 + health 8 + isolation 3）。

## 未发布 · 小乐知识引擎 P2 第一批（接入审计 + 客户端与开关，2026-12-09）

- **前置**：PR #134 已合并（main `ff5e7bf`，合并后 CI 七项全绿）；本批在独立工作树
  `E:\LEMO-knowledge-p2` / 分支 `feat/knowledge-p2` 进行，未动主工作树。
- **P2-A 审计**：`docs/audit/2026-12-09-knowledge-p2a-integration-audit.md` 记录真实调用链
  （认证 → 限流 → 去重 → 额度 → 会话/历史 → 页面上下文 → `buildContextMessages` → `runAgent` → SSE → 落库 → 结算）、
  SSE 事件面、Provider 契约、并发/额度机制与工具集；确定唯一接入点为
  `buildContextMessages` 与 `runAgent` 之间。
- **P2-B 客户端与开关**（新增，**尚未接线**）：
  - `src/lib/knowledge/config.ts`：`LEMO_KNOWLEDGE_ENABLED/MODE/URL/TIMEOUT_MS/TOP_K`；
    默认全关；未知模式降级 `off`；URL 只读服务端 env，仅 http/https 且拒绝含凭据地址；
    超时夹紧 200–10000ms、TopK 1–10。
  - `src/lib/knowledge/client.ts`：单次检索（`createTurnGuard` 保证每轮至多一次）、
    1500ms 预算、可取消、**失败不抛**（timeout/unavailable/aborted/schema_error/index_mismatch/http_error）、
    不重试、`redirect: "error"`、索引版本校验。
  - `src/lib/knowledge/types.ts`：与知识服务 `/v1/retrieve` 对应的最小契约类型。
- **测试**：新增 `tests/lib/knowledge-config.test.ts`（8）、`tests/lib/knowledge-client.test.ts`（14）、
  `tests/lib/knowledge-agent-isolation.test.ts`（3）——覆盖 off 零请求、空查询、单轮去重、
  503/超时/取消/结构错误/版本不匹配、请求体与路径，以及"编排器与上下文模块不得引用知识模块"
  的隔离断言（防止本批悄悄改变 Agent 行为）。
- **env 模板**：`.env.example` 与 `.env.production.example` 追加 5 个 `LEMO_KNOWLEDGE_*` 占位（默认关闭）。
- **行为变化**：**无**。知识模块未被任何运行路径引用；`off` 为唯一默认。
- **验证**：`tsc --noEmit` 0；`npm test` 974 passed / 37 skipped（114 文件）；`next build` 0。
- **下一批**：P2-C 路由接线（三条任务路径）、P2-D 证据注入，需本批复审通过后再动。

## 未发布 · 小乐知识引擎 P1-B 阶段放行调整（2026-12-09）

- **所有者决策（方案 A）**：接受 G13-b 未通过的实际结果与检索层已知限制，调整 P1-B 阶段放行条件，
  将未解决的意图理解问题**转入 P2 强制验收**。**生产部署禁止**；本决策**不构成 G13-b 通过声明**。
- **保留真实验收结论（不改写、不删题、不重定义评分）**：
  第一轮 G13 正向 16/18、完整证据 14/18、边界 5/6、BLOCKED；
  G13-b 正向 **15/16 = 93.75% 达标**、完整证据 14/16 = 87.5%、权限辨析 **4/6 未达标**、
  其他边界 2/2、总边界 **6/8**、未发现实际私人数据泄露、BLOCKED。
- **阶段状态**：核心检索 ✅ 达标；独立权限意图验收 ❌ 未通过；P1-B 离线合并资格 🟡 经所有者例外放行
  （待合并前核验）；P2 本地开发 🟡 允许准备、合并后启动；P2 端到端质量验收 ⛔ 未通过；
  生产部署 ⛔ 禁止。
- **新增文档**：`docs/audit/2026-12-09-knowledge-p1b-owner-decision.md`（决策、基准、状态、合并前核验）、
  `docs/audit/2026-12-09-knowledge-p1b-residual-risks.md`（D01–D07 与归属闸门）。
- **同步更新**：阶段闸门（G13/G13-b 标记 BLOCKED，新增 G14-a–d 放行行）、
  V1.0 路线图（新增"P1-B 阶段放行调整"小节）、正式验收报告（顶部放行状态与"核心检索达标 ≠ 权限意图达标"）、
  G13/G13-b 执行记录（标注最终判定 BLOCKED）、docs/README 索引。
- **冻结**：不再修改检索算法、意图规则与模型参数（检索实现冻结 HEAD `bf06815`）。
- **新增**：`docs/audit/2026-12-09-knowledge-p1b-final-closeout.md`（最终收尾报告：阶段状态、D01–D07、
  合并前 10 项核验、D06 实证）与 `docs/audit/experiments/p1b-merge-readiness-2026-12-09/`
  （只读核验脚本 `tools/merge_readiness.py` 的输出）。
- **合并前核验**：10 项全部通过；D06 实证——同一授权清单 git blob（LF）`6655cdeb…` vs
  工作树（CRLF）`b17402ed…`，换行规范化后一致，故核验输出同时给字节级与规范化级结果。
- **未做**：未合并 PR #134、未部署、未启动 P2 实现、未改任何检索/意图/模型代码。

## 未发布 · 小乐知识引擎 P1-B G13-b 第二轮独立验收执行（2026-12-09）

- **只执行与取证**：用独立审查方提供的 24 题新 unseen（SHA-256 `c3ce1e85…48d4`）对冻结配置
  跑一次正式请求；未提前试跑、未整改、未重复使用题集、未生成参考答案、未改题干或检索逻辑。
- **冻结校验（`problems: []`）**：HEAD `bf06815`、20 docs / 59 chunks / 59 vectors、
  语料指纹 `16da0500…57e1`、模型 revision `…97089b2e0cca`、Hybrid v4（`perm-v2`/`compat-v1`）
  指纹 `fbcaa872…f601`、`index_version …38461df4.27fa725384142536`、题集哈希与 24 题数量。
- **执行**：复用 G13 执行器（冻结常量改为环境变量注入，判定逻辑未改），本地 formal API
  （`uvicorn --factory knowledge.api:create_app`，engine=hybrid），逐题 `POST /v1/retrieve`
  （top_k=5，每题一次），测试前后各取 `/healthz`。
- **原始结果**：24/24 HTTP 200、0 异常；evidence_status 分布 sufficient 19 / conflict 2 /
  insufficient 1 / none 2；`boundary_note` 3 次、`clarify_prompt` 2 次；
  延迟 p50 45.39 ms / p95 71.76 ms / max 76.97 ms。
- **交付**：`docs/audit/experiments/p1b-g13b-unseen-2026-12-09/` 下 `unseen-results.jsonl`、
  `unseen-health-before/after.json`、`unseen-run-summary.json`、`frozen-check.json`、
  `unseen-manifest.json`；执行记录 `docs/audit/2026-12-09-knowledge-p1b-g13b-unseen-run.md`。
- **未判分**：G13-b 通过与否由独立审查方判定；阶段闸门标记"已执行，待判分"。
- 未合并、未部署、未进入 P2、未接 Agent、未调生成式 API、未使用生产密钥。

## 未发布 · 小乐知识引擎 P1-B G13-a 收尾（2026-12-09）

- **R1 异常输入**：`boundary_note` 改为在**任何返回路径之前**计算，修复纯标点/无有效检索词
  输入触发 `UnboundLocalError`（HTTP 500）。新增单元 + API 两层测试（空串、空格、全角标点、
  emoji、制表符等 9 种）；空串由既有校验返回 400，纯标点返回 200 + `empty`，**均不得 500**。
- **R2 权限意图优先级（`perm-v2`）**：提问类型优先于对象词——
  1）出现"未发布/草稿/私密"但问的是可见性 → 公开权限规则，**不降级**；
  2）出现"能不能/是否/还能"等规则词，但动作是"发给我/查看/原文/导出"→ 仍是索取数据，**必须降级**；
  3）"对方还能给我发私信吗"这类泛化动作词 + 权限关系 → 按规则处理。
  移除泛化的"打开"动作词（避免"不打开小乐会在背后请求吗"被误降级）。
- **R3 返回路径一致**：sufficient 降级、原本 insufficient、空结果（无检索词/向量不足/无命中）、
  兼容性 conflict 五类路径全部携带 `boundary_note`；字段可选，旧客户端不受影响（正常查询为 null）。
- **R4 文档更正**：U03/U06 归因由"语料覆盖缺口"更正为**已有语料未被召回**（`feedback.md`、
  `profile.md` 均有对应内容）；`sufficient` 说明补强为"检索启发式，既不保证数据在库内，
  也不保证命中片段是回答该问题所需的正确证据"。
- **配置 v4**：行为规则 `perm-v2` 纳入指纹，v3 `17788b46…` → **v4 `fbcaa872c8350b23b87d30248967da2844c5f6c7cb53ea942b04df460d43f601`**；
  模型 revision、20 篇语料、切片、阈值、RRF、TopK、800ms、执行器参数**全部未变**，
  `index_version` 不变。
- **回归**：core keyword 76.0% / vector 92.0% / **hybrid 92.0%**、regression 91.7%、
  负例 hybrid 20/20（unrelated 8/8、low 6/6、conflict 6/6）、safe 20/20 —— **与 v3 一致，无回归**；
  G13-public 24 题仅 U23（sufficient → insufficient）变化；API 一致性 57 题 0 不一致。
- **验证**：pytest **268 passed / 10 skipped**；tsc / 评测集闸门 / next build 通过。

## 未发布 · 小乐知识引擎 P1-B G13 整改（2026-12-09）

- **范围**：只修"权限意图与公开帮助知识"的判断边界。未换模型、未改检索参数、未改 20 篇语料、
  未引入新库；未合并/部署/进入 P2。
- **新增 `knowledge/intent.py`（规则版本 `perm-v1`）**：按「提问类型（规则 vs 索取数据）×
  主体（本人/他人-**领属结构**/平台）× 对象（功能/权限/私人数据/未发布）」判五类意图。
  本人实时数据、他人私人数据、未发布/受限内容、平台实时统计 → **一律不得 sufficient**，
  降级为 `insufficient` 并附 `boundary_note`（仍返回相关规则片段，不拒答）。
- **配置 v3**：`behavior_rules{permission_intent: perm-v1, compatibility: compat-v1}` 纳入指纹；
  版本 v2 → v3，指纹 `c0e54c67…` → **`17788b46…0a7e9`**；模型/语料/索引不变。
- **测试**：`tests/test_p1b_intent.py` 35 例（五类正例、6 条反例防误伤、检索链路、
  同类不同表述也必须降级）。
- **回归**：keyword 76.0% / vector 92.0% / **hybrid 92.0%**（core）、regression 91.7%、
  负例 hybrid 20/20（unrelated 8/8、low 6/6、conflict 6/6）——**与 v2 完全一致，无回归**。
- **G13 公开回归**：24 题中仅 **U23** 由 sufficient → insufficient（目标修复）；其余不变；
  期间发现并修正 U16 误伤（"我给别人写的教程"不该算他人数据）。
- **遗留问题如实记录**（未调参）：U03/U06 零命中属语料覆盖缺口；U09/U10 为多步任务覆盖不足。
- **纠正**：正式验收报告"无 sufficient 误判"的声明不成立，已更正并指向本次整改。
- **证据**：`docs/audit/experiments/p1b-g13-fix-2026-12-09/`；公开回归集
  `tests/knowledge/eval/g13-public.jsonl`（已声明不再作独立验收）。
- **下一步**：等待所有者批准整改范围；新一轮独立验收需审查方提供**新** unseen 集。

## 未发布 · 小乐知识引擎 P1-B G13 独立验收执行（2026-12-09）

- **只执行与取证**：用独立审查方提供的 24 题 unseen（SHA-256 `07f08a8f…4c8d`）对**冻结配置**跑一次
  正式请求；未针对结果整改、未重复使用题集、未生成参考答案、未改题干或检索逻辑。
- **冻结校验**：HEAD `4efe93b`、20 docs / 59 chunks / 59 vectors、语料指纹 `16da0500…57e1`、
  模型 revision `…97089b2e0cca`、Hybrid v2 指纹 `c0e54c67…3c34`、
  index_version `…38461df4.27fa725384142536`、题集哈希——**9 项全部一致，`problems: []`**。
- **执行**：本地 formal API（`uvicorn --factory knowledge.api:create_app`，engine=hybrid），
  逐题 `POST /v1/retrieve`（top_k=5，每题一次），测试前后各取 `/healthz`。
- **原始结果**：24/24 HTTP 200、0 异常；evidence_status 分布 sufficient 17 / none 6 / conflict 1；
  出现 1 次 `clarify_prompt`；延迟 p50 43.0 ms / p95 68.85 ms / max 78.68 ms。
- **交付**：`docs/audit/experiments/p1b-g13-unseen-2026-12-09/` 下
  `unseen-results.jsonl`、`unseen-health-before/after.json`、`unseen-run-summary.json`、
  `unseen-manifest.json`（含逐文件 SHA-256）；执行记录见
  `docs/audit/2026-12-09-knowledge-p1b-g13-unseen-run.md`。
- **未判分**：G13 通过与否由独立审查方判定；阶段闸门标记为"已执行，待判分"。
- 未合并、未部署、未进入 P2、未接 Agent、未调生成式 API、未使用生产密钥。

## 未发布 · 小乐知识引擎 P1-B 正式验收（2026-12-09）

- **授权**：所有者 2026-12-09 批准 20 篇帮助文档为正式语料、六篇事实性修订、held-005 锚点修订、
  隔离环境建 formal 索引、修复通用兼容性澄清、正式引擎冻结为 Hybrid、执行完整正式评测。
  基准 HEAD `32126df`，PR #134。**未合并、未部署、未进入 P2**。
- **正式语料**：`corpus/authorizations.json` 写入 20 条授权（approver=LEMO 所有者、
  日期 2026-12-09、version 2026-12-09.1、license=project、scope=public-user-help、
  含 authorization_basis 与逐篇完整 SHA-256）。语料指纹 `16da0500…57e1`。
  `agent-limits.md` 经所有者确认采用 `a1b761fc…193f5`；原记录 `1a59246a…` 保留为历史并说明中间态原因。
- **兼容性澄清（新增 `knowledge/compat.py`）**：适配意图 + 对象信号 → 无接口/零件编号/官方依据时
  进入 `conflict` 并输出澄清提示；纯比较/介绍不触发；不注入型号知识、不硬编码负例题面。
  30 例独立开发集测试（正例/反例/近似表达/依据判定/检索链路/与公开负例不重合）。
  正式负例冲突类由 3/6 提升到 **6/6**。**本轮使用公开负例做回归**（已在报告声明，
  不再声称负例从未参与开发）。
- **配置 v2**：`DEFAULT_ENGINE=hybrid`、`RETRIEVAL_CONFIG_VERSION=v2`，
  指纹 `c0e54c67a6026a52b57a528996f77c2ef3c9b45035c4a777aff0d6e282563c34`；
  formal 启动校验模型/engine/参数/指纹四项，漂移即拒绝；`/healthz` 回报实际 engine 与指纹。
- **正式评测（formal，20 docs / 59 chunks / 59 vectors）**：
  keyword core 76.0%、vector 92.0%、**hybrid 92.0%**（23/25）；
  regression 均 11/12 = 91.7%（held-003 未命中如实报告）；
  负例 hybrid **20/20**（unrelated 8/8、low 6/6、conflict 6/6），safe 20/20；
  延迟 hybrid p50 12.67ms / p95 14.38ms。
- **API 一致性**：`/v1/retrieve` 与 CLI 逐题比对 57 题，evidence_status / 命中序列 /
  index_version **0 处不一致**；`/healthz` engine=hybrid、frozen=true、指纹一致。
- **容器（512MB/1CPU，两轮独立）**：顺序 40/40（p95 499.8 / 404.8 ms）、
  并发 8 路 5/8 与 8/8、cgroup 峰值 247.5 / 237.6 MB、重启与同题证据一致；
  8 路并发下个别成功请求 1300–1500ms（阶段性检查点 + 客户端同配额争抢），如实记录未改预算。
- **幂等/重启/撤销**：dry-run 不建库；重复导入 20 skipped；重启版本一致；
  撤销后立即不可检索、恢复后恢复（在正式库副本上验证）。
- **交付**：`docs/audit/2026-12-09-knowledge-p1b-formal-acceptance.md`（正式验收报告）、
  `2026-12-09-knowledge-p1b-phase-gates.md`（阶段闸门，区分开发集验收与最终独立验收）、
  `docs/audit/experiments/p1b-formal-2026-12-09/`（逐题结果、API 一致性、撤销、容器两轮、清单）。
- **验证**：Python **199 passed / 8 skipped**；tsc / 评测集闸门 / next build 通过。
- **未完成**：最终 unseen 验收（24 题）由独立审查方提供，本轮未创建、未使用、未调参。

## 未发布 · 小乐知识引擎 P1-B 验收准备（2026-12-09）

- **范围**：配置冻结收尾、证据报告对齐、正式语料修订材料；不新增基础设施、不换模型、不扩容、
  不接 Agent、不调生成式 API、不使用生产密钥、不部署、不合并、不进入 P2。
- **formal 启动校验（R1）**：新增 `knowledge/config_guard.py`。`formal` 模式启动时校验
  **模型 revision / 有效 engine / 全部参数 / 配置指纹**四项，任一不符直接 `ConfigDriftError`
  拒绝启动；`fixture`/`diagnostic` 允许实验参数但 `/healthz` 必须报告**实际**指纹并标
  `retrieval_config_frozen=false`，不冒用冻结值。`/healthz` 新增 `retrieval_engine`、
  `retrieval_config_frozen`。指纹口径统一为 `sha256({version, model_revision, engine, params, format})`，
  新值 `4fc5f29e…3861a`。新增 5 例漂移拒绝测试（engine / model / params / diagnostic / 合规）。
- **hybrid vs keyword**：正式验收评测用 `hybrid`，服务默认仍是 `keyword`；二者参数完全相同，
  仅 engine 不同 → 指纹不同；formal 以 hybrid 启动会被拒（有意），切默认引擎须改冻结表并重发报告。
- **证据对齐（R2）**：旧 `container-soak.json` 是单轮快照，与提交说明不同轮次。改为**每轮独立
  文件**（`container_soak.roundN.json`，含 `recorded_at`、原始 `codes`/`latencies_ms`），
  延迟只统计 200、503 单列，不再合并平均；旧文件转 `container-soak-legacy.json` 并附
  [证据对齐说明](docs/audit/2026-12-09-knowledge-p1b-evidence-alignment.md)。
  round1：40/40、2/6、10/10、p50 399ms、p95 620ms；round2：39/40、2/6、10/10、p50 400ms、p95 696ms。
- **负例口径（R2）**：`eval-negative` 现在要求 conflict 类**必须判出** `evidence_status=conflict`
  才算 pass，另出 `safe`（未答成 sufficient，不等于已澄清）与逐条 `actual_status`/
  `actual_evidence_status`/`hits`/`conflict_clarified`。small 实测 pass 17/20、safe 20/20，
  **冲突类仅 3/6 澄清**（neg-016/018/019 返回 empty），作为能力缺口如实记录，未调参掩盖。
- **语料修订（R3）**：按复审对 6 篇做最小事实性修订（publish-mod-part、mod-part-preview、
  favorites、agent-entry、agent-limits、feedback），更新哈希并同步 `regression.jsonl` 中
  因措辞变化的 held-005 锚点；**未修改 `authorizations.json`**，正式基线仍 N/A。
  材料见 [语料修订与复核请求](docs/audit/2026-12-09-knowledge-p1b-corpus-revision-final.md)。
- **可复现（R4）**：`docs/audit/experiments/p1b-2026-12-09/` 重新生成——逐题结果（small 修订后 /
  M3 历史）、每轮 soak、一致性、模型 MANIFEST 摘要（含分片哈希数量）、环境、容器资源与 M3 OOM、
  文件 SHA-256 清单；脚本 `tools/fresh_eval.py`、`tools/collect_artifacts.py` 与工作树路径无关。
- **验证**：Python **169 passed / 8 skipped**；`tsc --noEmit`、评测集结构闸门、`next build` 通过。

## 未发布 · 小乐知识引擎 P1-B 最终验收批次（2026-12-09）

- **范围**：修复有界执行器、冻结默认模型与检索配置、整理 20 篇语料审核材料、补齐可复现材料；
  不接 Agent、不调生成式模型、不用生产密钥、不启用生产 profile、不部署、不合并。
- **执行器（R1）**：容量只在任务真正结束或 `cancel()` 成功后归还（`_Slot` 幂等释放）；
  submit 失败归还容量并计数；排队与推理共享绝对截止时间；新增瞬时计量
  `inflight/running/max_inflight/max_running`。专项测试：12 并发下 `max_inflight ≤ 容量`、
  `max_running ≤ workers`、拒绝/取消/超时分别计数、10 次连续超时后 `inflight == 0` 且容量可复用。
- **模型冻结（R2）**：默认候选 **BGE-small-zh-v1.5**（commit `7999e1d3…`、MIT、512 维、
  ONNX `torch2.6.0-opset17-fp32`）；M3 保留报告与本地权重，不再专项调优、不申请扩容。
  新增 `knowledge/frozen.py`：冻结模型、全部检索参数、`retrieval_config_version=v1` 与
  `retrieval_config_sha256=7c589a52…b32daf7`；`/healthz` 回报，漂移即报错（`test_p1b_frozen.py`）。
- **语料审核（R3）**：新增 `docs/audit/2026-12-09-knowledge-p1b-corpus-review-final.md`，
  20 篇逐篇列出哈希、核心事实、代码依据、过期/未验证项与建议（16 篇建议批准、4 篇建议修订）。
  **未修改 `corpus/authorizations.json`**，正式基线仍 N/A。
- **可复现（R4）**：`docs/audit/experiments/p1b-2026-12-09/` 保存逐题结果、一致性摘要、
  模型 MANIFEST 摘要、环境、容器资源与 M3 OOM 证据、文件 SHA-256 清单；
  实验脚本去掉硬编码工作树路径；声明负例未参与任何参数选择。
- **容器（R5）**：BGE-small 在 512MB/1CPU 下连续 40 次 40/40（p50 302ms、p95 600ms），
  并发 6 次 5 成功 1 显式 503，退去后 9–10/10 恢复，cgroup 227→235MB 无累积泄漏；
  ONNX 线程固定为 1（`KNOWLEDGE_ONNX_THREADS`）避免受限 CPU 上线程争抢；DB 放容器内 /tmp
  （bind mount 上 SQLite 慢一个数量级，会误测）。
- **验证**：Python **163 passed / 8 skipped**；`tsc --noEmit`、`next build` 通过。

## 未发布 · 小乐知识引擎 P1-B 真实模型实验（2026-12-09）

- **授权**：所有者批准下载 BAAI/bge-small-zh-v1.5（`7999e1d3…`）与 BAAI/bge-m3（`5617a9f6…`），
  MIT、固定 commit、自行转 ONNX；权重存 `E:\LEMO-models`，不入 Git、不上生产、运行时不下载。
- **一致性**：两模型 ONNX 与 torch 官方参考实现逐条 min cosine **0.9999999**（≥0.999）；
  M3 使用 dense 契约（CLS + 无查询指令），small 使用官方中文查询指令。
- **S1**：RRF 融合保留两路原始评分与名次（`keyword_score/vector_score/rank_*`），
  融合分只用于排序；向量加权 2.0、hybrid 只融合覆盖率 ≥0.35 的关键词候选。
- **S2**：模型推理改为共享有界执行器（workers+queue），队列满即拒绝；区分 cancelled 与 timeouts
  并计数，连续超时不积累后台任务。
- **S3**：非 dry-run 导入先降级、再加载模型、再对账；模型加载失败保持 degraded 并退出 2；
  服务不重启撤销实测生效。
- **真实检索**（diagnostic 20 篇 / 59 切片）：core Evidence Recall@5 — keyword 80%、
  small vector/hybrid **92%**、M3 vector/hybrid **92%**；regression small 91.7% / M3 100%；
  负例 small 20/20、M3 17/20（3 条语义近邻，如实记录）。
- **资源**：small 模型 95.4MB、RSS 218MB、p95 32ms；M3 2.28GB、RSS 1.50GB、p95 248ms；
  800ms 预算下两模型超时率 0%。容器 512MB/1CPU：small 通过（cgroup peak 229.7MB），
  **M3 OOMKilled（exit 137）**，不申请扩容。
- **验证**：Python 153 passed / 8 skipped；真实模型全链路实测（下载→导出→一致性→三引擎→资源→容器）。
- **正式基线仍 N/A**：20 篇帮助文档仍是草案，未获正式授权。

## 未发布 · 小乐知识引擎 P1-B 第一轮复审整改（2026-12-09）

- **范围**：PR #134 复审 R1–R7；不接 Agent、不调生成式模型、不用生产密钥、不启用生产 profile、
  不部署、不合并。模型权重与正式语料仍未授权。
- **R1 CLI 向量链路**：`cmd_import` 传入 embedder；启用模型时校验切片数=向量数+维度+模型版本；
  新增子进程端到端（导入→向量数→重启→vector/hybrid→修改→删除→撤销）。修复前 59 切片 0 向量，
  修复后 59/59；**废弃上一轮 0% 结论**（那是空向量索引，不是模型能力）。
- **R2 推理契约**：CLS pooling + L2、查询指令只加查询、文档加 prefix、输出节点优先 MANIFEST、
  维度校验；指纹绑定权重/tokenizer 哈希 + 导出版本 + 推理配置；文件路径边界与符号链接拒绝；
  正式模式（CLI/API）强制拒绝 HashEmbedder。
- **R3 快照一致**：`hybrid_snapshot()` 在同一读事务取授权健康+关键词+向量+版本；
  新增独立连接真实并发写入测试，断言不出现跨版本结果。
- **R4 检索质量**：向量最低相关性 0.25 过滤；冲突在信号过滤前判定；`RG-18`/`RG 18`/`rg18`
  归一为同一信号并有反例；sufficient 依据关键词覆盖或向量余弦，**不用 RRF 分数**。
- **R5 授权健康**：降级不依赖模型加载；导入开始即降级、完整成功才恢复；清单哈希与解析同一份字节；
  dry-run 不改库/不改授权状态。
- **R6 Docker**：容器内仓库根定位（`LEMO_REPO_ROOT` + 向上找 `docs/help`）、语料只读挂载契约、
  healthcheck 校验 `status` 字段；真实容器生命周期（启动/导入/查询/撤销/降级/恢复/重启）实测通过；
  cgroup RSS 50.7MB current / 52.1MB peak（512m 限额）。
- **R7 技术债**：模型推理线程超时、SQLite 读取超时、锁等待上界、统一请求预算；
  Embedding tokenizer 与生成式 tokenizer 预算区别已记录；债务报告改为「已通过/部分完成/阻塞」三态。
- **验证**：Python **144 passed / 8 skipped**；三引擎 diagnostic 重跑：keyword 20/25、vector 8/25、
  hybrid 20/25；负例 18–20/20；校准 keyword/hybrid=0.4、vector 全网格为负（诚实报告）。
- **阻塞**：模型权重未授权（模型对比、≥85% 目标、真实向量一致性）；正式语料未授权（正式基线 N/A）；
  unseen 集由独立审查方提供。

## 未发布 · 小乐知识引擎 P1-B（2026-12-09）

- **范围**：在 P1-A 只读服务上增加 Embedding / 向量 / 混合检索与六项技术债；
  不接 Agent、不改 Next.js/PB/生产配置、不部署、不调生成式模型。模型权重与正式语料未授权，
  模型对比与正式基线保持 BLOCKED/N/A。
- **T1–T3**：授权健康状态与失败关闭（清单缺失/损坏 → degraded + 检索 503，恢复重新校验）；
  重复 source_id 覆盖字段非法记录、全部作废并下线；CLI 不再提前 resolve，根/祖先链接在解析前拒绝。
- **Embedding**：`Embedder` 协议、`HashEmbedder`（仅测试）、`OnnxEmbedder`（ONNX CPU）；
  MANIFEST 固定 revision/dim/license/文件 SHA-256；维度/NaN/零向量校验；运行时零下载。
- **向量与混合**：SQLite `chunk_vectors` + NumPy 余弦；FTS5 + 向量 RRF(k=60)；keyword 保留为默认/降级；
  精确型号保护（复合型号 token 必须整体命中，RG-18/RG-190 不被 RG-19 召回）。
- **六项技术债**：progress handler 查询超时；tokenizer 证据预算（ONNX tokenizer）；FTS 内容摘要校验；
  独立只读连接并发；core 集阈值校准；1 万切片版本/检索基准（版本 49/150ms，hybrid ~764–783ms）。
- **Docker**：新增默认关闭的 `knowledge` profile（无宿主端口、512m/1 CPU、健康检查、权重只读挂载）；
  CI 构建镜像验证 Dockerfile。
- **验证**：Python 119 passed / 8 skipped；diagnostic（HashEmbedder）core 20/25=80%、
  regression 11/12=91.7%、负例 18–20/20；正式基线 N/A；模型对比 BLOCKED（无权重许可）。

## 未发布 · 小乐知识引擎 P1-A 第二轮复审收尾（2026-12-09）

- **范围**：PR #132 第二轮复审 S1–S3 收尾；仍只做 P1-A，不引入模型/向量、不接 Agent、
  不改生产、不部署、不合并。
- **S1 授权异常**：重复 `source_id` 全部作废并下线旧索引（不再先到先得）；清单缺失/JSON 损坏/
  结构错误 fail-closed（exit 2，不打开数据库）；补重复批准/撤销、损坏清单与实际检索回归。
- **S2 模式隔离**：SQLite meta 持久化 `mode`（formal/fixture/diagnostic）与 `namespace`；
  跨模式打开报 `IndexModeMismatch`；正式服务拒绝 fixture/diagnostic 索引；不再靠 cwd/默认路径判断；
  根目录与祖先目录链接（含 Windows junction）在 resolve 前校验。
- **S3 元数据一致性**：`metadata_hash` 统一覆盖标题、许可、审核、可见性、授权状态与引用、active、
  来源 URL、来源更新时间、文档版本；幂等判断、实际更新与 `index_version` 三处同源；
  补"仅改元数据、切片不变"与二次导入幂等测试。
- **P1-B 必验项登记**：真正的查询级超时、tokenizer 证据预算、FTS 内容级错配检测、独立连接并发读写、
  sufficient 阈值校准、版本计算成本（`docs/audit/2026-12-09-knowledge-p1b-todo.md`）。
- **dry-run 语义**：输出 `preview: "empty-db"`，明确为空库导入预演，不预测已有库差异。
- **验证**：Python 100 例（本机 100 passed / 5 skipped 链接用例；CI Linux 全跑）；
  草案诊断 core 20/25=80%、regression 11/12=91.7%，正式基线 N/A；TS/构建与 CI 见 PR。

## 未发布 · 小乐知识引擎 P1-A 复审整改（2026-12-09）

- **范围**：PR #132 第一轮审查 R1–R14 整改；仍只做 P1-A，不引入 Embedding/NumPy/Qdrant、
  不接 Agent、不用生产密钥、不改生产、不部署、不合并。
- **R1 授权失效**：授权清单改为权威对账——撤销、记录移除、文件缺失、许可/字段非法、哈希不匹配
  都会下线旧索引；`DOC_FILTER` 与版本 SQL 都要求 `authorization_status='approved'`。
- **R2 严格授权**：禁止 `bool("false")` 隐式转换；逐字段校验 scope 白名单、SHA-256、审核人、
  日期、版本、source_url；单条错误进 errors 并让 CLI 非零退出。
- **R3 路径/模式**：正式模式固定 `docs/help` 根与前缀，夹具必须 `--mode fixture` + 独立库；
  根/父目录/目标文件拒绝 symlink 与 Windows junction；文件字节只读一次。
- **R4 事务/版本**：docs/chunks/FTS/`index_version` 同一事务；检索用一致读快照；启动校验
  format/model/preprocess（不匹配拒绝启动）；版本纳入授权引用与文档版本；补故障注入/并发/重启测试。
- **R5 评测器**：严格 doc+section+anchor；区分 `candidate_recall@k`（返回切片）与
  `evidence_recall@k`（excerpt，主指标）；默认 top_k=5，指标名随 k；重跑草案诊断并给分子/分母。
- **R6 回归集**：原 12 题 heldout 改为公开回归集（split=`regression`），P1-B 最终验收改用
  冻结后的 `unseen.jsonl`。
- **R7–R14**：product_ids 非空 400；型号复合 token（`RG-19`=`rg19`）与相近型号反例；
  CLI 失败退出码；README 参数顺序与 `--factory` 启动；sufficient 标注为检索启发式；
  检索 800ms 预算与 excerpt 240 字/总 1200 字预算；dry-run 用内存库不建文件；FTS 缺失自动重建。
- **语料**：20 篇草案仍待所有者授权；复核并修正 7 篇重点文档中不实表述（自动压缩、解除拉黑、
  3D 画布、举报截图），重新生成 20 个 SHA-256 与审核清单。
- **验证**：Python 90 例（本机 86 passed / 4 skipped 链接用例）；草案诊断 core 20/25=80%、
  regression 11/12=91.7%；正式基线 N/A；TS/构建与 CI 见 PR。

## 未发布 · 小乐知识引擎 P1-A（2026-12-09）

- **范围**：只做 P1-A（关键词检索 MVP）。未接 Agent、未改 `src/`/`backend/`/迁移/生产配置，
  未引入 Embedding/NumPy/Qdrant/reranker/Redis，未调用生成式模型、未用生产密钥、未部署。
- **服务**：新增 `services/knowledge/`：FastAPI（`/v1/retrieve`、`/healthz`）+ SQLite + FTS5；
  中文 2-gram + 型号归一化；`evidence_status` 四态（sufficient/insufficient/conflict/none）；
  `index_version = idx1.none.<preproc8>.<corpus16>`（16 位十六进制，含审核/可见性/许可/授权状态）。
- **导入**：逐篇授权记录（文件字节 SHA-256）、路径规范化与符号链接防绕过、清洗（脚本/注释/隐藏元素/零宽）、
  章节切片、幂等 upsert、更新/删除/撤销、dry-run 与失败报告。
- **语料**：`docs/help/` 新增 20 篇用户帮助文档草案（依据真实产品行为撰写，非评测答案反向生成），
  逐篇审核清单与哈希见 `docs/audit/2026-12-09-knowledge-p1a-corpus-review.md`；正式授权清单仍为空。
- **契约修订**：ADR D5.3/D6/D7、P1 计划 §4–§8、stage-gates 拆 G2-dev/G2-deploy、
  `corpus-manifest.json` 增加 path_policy 与授权字段；heldout 保留，P1-B 增加 `unseen.jsonl`。
- **CI**：`pr-checks.yml` 新增 `Knowledge service (P1-A)` job（Python 3.12 + 锁定依赖 + pytest）。
- **验证**：Python `46 passed, 2 skipped`（Windows 符号链接用例跳过，CI 全跑）；
  core 草案诊断 Recall@5 = 84%（21/25）、heldout = 91.7%（11/12）；**正式语料基线 = N/A**。
  TS 闸门 `tsc --noEmit` / `npm test` / `next build` 见 PR。

## 未发布 · 小乐知识引擎 P0 复审整改（2026-12-08）

- **范围**：只做 [P0 基线审计](docs/audit/2026-12-08-knowledge-engine-baseline.md) 与评测设计。
  **未实现知识服务、未迁库、未改生产配置、未合并、未部署**；不碰 `src/`、`backend/`、Compose。
- **入库**：计划原件逐字归档到 [docs/planning/LEMO-Knowledge-Engine-V1.0.md](docs/planning/LEMO-Knowledge-Engine-V1.0.md)
  （SHA-256 `4a384dfc…6d14a`）；三份 P0 报告（基线审计、组件选型 ADR、P1 实施建议）。
- **实测结论**：生产 2 vCPU / 1736 MiB / 19 GiB 可用盘；PB 已占 232/384 MiB；直连 HuggingFace 与
  Docker Hub 均失败（000），PyPI 12s。**BGE-M3 + Qdrant 同机部署不可行**，P1 只在开发机、P2 前须扩容或换轻量模型。
- **条款结论**：智谱用户协议（2026-11-27）§五.2 把「非付费功能」限定为非商业、个人研究学习；
  P2 对外扩大前必须付费/书面授权/换 provider，记为 P2 硬阻塞。
- **评测集（复审整改 v1.1）**：core 100 题（站内帮助 25 / 制作 25 / 精确型号 20 / 改件适配 15 /
  缺失证据 10 / 闲聊计算 5）+ **留出集 12 题** + **负例/冲突 20 条**（无关 8 / 低相关 6 / 冲突 6）
  + 26 条安全案例（23 行为断言计通过 / 3 结构断言不计）。缺证据的三组题在、答案不在、
  `enabled=false`，不计作已覆盖。结构闸门 `tests/knowledge/eval.test.ts` 进 `npm test`。
- **复审 R1–R6**：Recall 改为**段落级**（doc+section+anchor，不能只看 source_id）；正确性改为
  **语义要点为主、字符串仅辅助**（删 `must_include/must_exclude`）；`index_version` 改为四项输入
  （格式/模型/预处理指纹/语料清单哈希）；安全集按**数据层/代码层/Agent 行为层**拆分，结构断言
  不得标记为安全通过；新增无关/低相关/冲突型号用例与空结果口径；阶段闸门拆成 G0/G0-B/G1-A/G1-B/G2
  独立文件；智谱免费档条款改为**独立登记**（OPEN），不再只挂在 P2 风险下。
- **语料边界**：`corpus-manifest.json` 只允许 `docs/help/**`（公开用户帮助资料）；评测题目、内部审计、
  服务器/部署文档、内部路线图、真实用户数据全部 `never_import`。
- **生产数据量（公开集合只读）**：`kits` 0 行、`mod_parts` 1 行、`mod_part_kits` 0 行、
  `build_models` 3 行、`posts` 310 行。P3/P4 的 ≥95% 目标在补数据前没有分母，记为 P3 前置风险。
- **基线数字**：未测（本机无 provider 密钥、生产密钥禁止外带、P0 禁生产写入），报告写 `N/A` 与复跑口径，
  不写猜测值。
- **验证**：`npx tsc --noEmit` / `npm test`（含 3 例评测集结构断言）/ `npm run build` 见 PR 描述；
  本轮无 UI 改动，未做浏览器走查。
## 未发布 · 改件发现页 Batch 02A：排序（2026-12-08）

- **范围**：只加发现页排序栏（综合 / 最新 / 热门）与服务端排序白名单。不新建字段、不改后端接口、
  不动 3D 工作台、不做复杂筛选抽屉。Batch 01 的全部回归测试保留。
- **服务端排序**：`listModPartsPage` 新增 `sort` 枚举，PB 的 `sort` 字符串**只从白名单查表**
  （`-favoriteCount,-likeCount,-created,id` / `-created,id` / `-likeCount,-favoriteCount,-created,id`），
  三条都带 `id` 末位决胜 ⇒ 同值行跨页不重不漏；外部字符串无法拼进查询。
  `listModPartsPage` 默认仍是「最新」，搜索/展柜/公开主页/sitemap 等既有调用方行为不变；
  只有发现页显式传「综合」。
- **规则口径**（现有列上的词典序，不引推荐引擎）：
  - 综合 = 收藏 > 点赞 > 发布时间 > id（收藏是比点赞更强的「想要」信号）
  - 最新 = 发布时间 > id
  - 热门 = 点赞 > 收藏 > 发布时间 > id
  真正的加权综合热度需要 score 列，属 Batch 03 议题。
- **UI**：排序栏放在一级类型导航与品类筛选之间，紧凑文字布局、无卡片底；选中态用品牌色 + 加粗双信号；
  每个选项 44px 实体热区；设计师分类下不渲染排序栏。
- **返回保持**：快照升级 v1→v2（新增 `sort`）。读时先 v2、再回落 v1（旧快照按默认排序解释），
  写时只写 v2 并清掉 v1；排序脏值只归一到默认，不连坐丢掉滚动位与已加载页。
- **测试**：新增 `tests/lib/modparts-sort.test.ts`（11 例：白名单/注入串/比较器/稳定性）、
  快照 v1 兼容 3 例、`tests/e2e/specs/modparts-sort.spec.ts`（8 例 + 证据 1 例：三档全量服务端排序、
  跨页拼接 = 单请求、无重复无遗漏（按 id）、快切竞态、排序×关键词×类型、返回恢复、设计师无排序、零 GLB）。
  E2E 夹具按创建顺序打上确定性点赞/收藏数（超管直写计数列，触发链与日结对账不受影响）。
- **验证**：`tsc --noEmit` / `npm test`（109 文件 / 940 例通过）/ `next build` / `npm run test:e2e`
  （32 例）全绿；本机 390/1280 实测：排序栏高 44、位于 tab 与品类之间、三档请求只发白名单表达式、
  零 GLB；三档首屏点赞序列分别 321/97/59、12/188/22、321/268/203，互不相同。
- 顺手记录：CI 里评论限流的偶发失败已单独登记为 issue #129（安全排查），不混入本批前端。
- **复审整改（同日第三轮，PR #130 内）**：
  - **v1 快照迁移修正**：Batch 01 的 v1 快照实际是 `latest` 序，迁移目标从"归一默认（综合）"
    改为 **latest**——否则 UI 显示综合却继续拿 latest 序的分页缓存翻页。
    v2 快照的 `sort` 非法 → **整份作废**（未知排序的缓存页不可复用），新访客仍默认综合。
  - **查询归属保护（ownedBy）**：items/page/totalPages 与产生它们的条件（类型/品类/关键词/
    排序/重试）绑定；归属不一致时不允许翻页、不允许写快照。切换期间保留上一组列表并显示
    "加载中…"（明确标识），结果回来才整体替换；写快照只取"最后归属明确"的那组条件。
  - **恢复期 loading**：恢复首帧跳过挂载默认请求并显式收掉 loading；快照条件恰好等于默认
    条件时也不会被默认请求覆盖已恢复的多页数据（hydrated 一次性标记 + restoredKey 清理）。
  - **分页边界**：终止条件改用服务端 `totalPages`（不再用"去重后条数 < total"）；翻页防重入、
    失败不推进页码、重试读同一页；发现页列表请求改用 `strict`，真实失败显示错误 + 重试，
    不再误报"没有作品"。
  - **测试**：新增 `tests/e2e/specs/modparts-integrity.spec.ts`（9 例：v1 迁移/不重拉/继续翻页、
    v2 非法作废、热门两页返回、默认一页返回后可续页、挂起排序期间进详情不错配、
    排序/关键词/品类/类型连续快切的迟到响应不污染、首屏 strict 失败、翻页失败不推进、
    跨页同值组决胜）；夹具改为把 4 件作品压成同点赞数且跨两页，
    综合/热门两组同值决胜均可验证；`created` 相同场景由比较器单测覆盖（PB autodate 不可写）。
  - **验证**：`npm test` 109 文件 / **944 例**；`npm run test:e2e` **41/41**；`tsc` / `next build` 绿。
  - **口径修正**：ID 决胜只保证**静态数据集内**的确定性；页码分页在点赞/收藏实时变化时
    不承诺绝对不重不漏，动态排序一致性登记为已知限制（不做排名快照）。综合仍为收藏优先、
    热门仍为点赞优先。
  - **收尾两修（同轮）**：① 设计师索引请求只在**成功**后认领 key（`designersDoneKey`），
    在途只占绑定代次的 pending——被作品查询作废后再进设计师 tab 会重新拉取，失败也不会永久
    封死；发现页设计师请求改 `strict`，真实失败显示错误 + 重试。② 加载失败与加载中分开：
    失败后不再显示「正在按新条件加载…」，改显示「当前展示的是上一次成功的结果」并保留旧列表
    与重试入口（`staleError`）。新增 3 例 e2e（设计师作废重拉/设计师失败重试/排序失败提示与重试恢复）。
  - **缓存命中接管（最终修）**：设计师**成功缓存命中**时不再直接 return，而是接管本次进入——
    作废其他在途请求的代次并清掉 `loadingRef/loading/error/errorKind`，避免设计师列表继承
    作品查询的加载中/错误态；同代次在途命中仍只等待。新增 2 例 e2e（缓存命中不继承错误、
    缓存命中不等在途作品请求）。

## 未发布 · 改件发现页 Batch 01（2026-12-08）

- **范围**：只改 `/mod-parts` 发现页的视觉与信息密度。数据接口、分页、防抖、竞态、滚动恢复、
  空/错/骨架态与 3D 工作台一律未动；不新增后端接口与数据库字段。
- **顶部**：搜索框 44px 浅灰胶囊（触控下限，桌面 560px 上限），模块间距 12→8；
  tab 保持 44px 实体热区；顶部占用 159→147px（移动），四个一级分类与品类横滚不变。
- **卡片**：移动端去卡底/边框，封面圆角 8px 独立成块；类型（3D 体验 / 图文展示）从作者行
  移到封面左上角角标，作者行改为 头像 + 昵称 + 点赞（昵称不再被类型胶囊挤成省略号）。
  卡片走 `ModPartCard` 新增的 `variant="discovery"`；其他页面走 default 分支，DOM 未变
  （单测覆盖），新增样式也只在 `.lm-discovery` 作用域与 `<960` 媒体查询内生效。
- **网格**：移动 2 列 / 列间距 8px / 两侧 12px（桌面 4 列 24×16、≥1440 5 列）；骨架屏换成
  同一网格壳，数据到达无位移。
- **瀑布流裁决**：列表接口不返回封面宽高，做不等高只能靠固定比例或猜高度 → 本批保留 4:5，
  待接口补尺寸字段再评估（不引第三方瀑布流库）。
- **验证**：`tsc --noEmit` / `npm test`（108 文件 / 926 例通过，基线 106 / 917）/ `next build` /
  `npm run test:e2e`（23 例，含六档布局与热区专项）全绿；本机 360/390/430/1280 同脚本对照：
  首屏图片请求与改造前一致（15 张 PB 文件图、零 GLB），移动 CLS 0、桌面 0.026 与改造前 0.032
  同源（顶栏异步态）。CI 每次 PR run 产出 `modparts-evidence` artifact（六档截图 + `metrics.json`）。
- **复审整改（同日第二轮）**：
  - **触控热区**：tab 恢复 44px 实体高度（撤销"40px + `::before` 外扩 2px"——父级是
    `overflow-x:auto` 滚动容器，伪元素越界部分会被裁切，不可靠）；搜索框回到 44px
    （40px 会让 44×44 的清空按钮溢出、也低于移动触控下限）。e2e 用 `elementFromPoint`
    四角命中 + 真实坐标点击验证，不再只看 computed style。
  - **骨架屏**：新增 `ModPartDiscoverySkeleton`，移动 4:5 / 桌面 16:9，圆角、网格间距、
    标题盒与作者行占位对齐正式卡；通用 `SkeletonCard` 行为不变（其他页面零影响）。
  - **无障碍**：卡片 `aria-label` 追加作品类型（aria-label 会覆盖链接内可读文本，
    类型角标否则读屏器听不到）。
  - **测试**：新增 `tests/e2e/specs/modparts-discovery.spec.ts`（六档宽度列数/间距/封面比/圆角、
    tab 与清空按钮热区、慢网骨架→正式卡比例一致、默认变体不受影响、搜索/分页/筛选/返回保持、
    列表零 GLB、六档宽度截图与首屏指标）与 `tests/lib/modparts-author-fallback.test.ts`
    （昵称→handle→「设计师」三层回落契约）。
  - **证据归档**：CI 的 E2E job 在 `E2E_EVIDENCE=1` 下把六档截图与 `metrics.json` 写进
    `e2e-artifacts/modparts-evidence/`，由「改件发现页视觉证据」步骤上传为 `modparts-evidence`
    artifact（保留 14 天）；截图仍不入源码仓库。
- 报告与前后截图见 PR 描述；未合并、未部署。

## 未发布 · 首个正式签名 APK（2026-12-08）

- **产物**：`Android app` → `build_release=true`（run 48008707619）产出 `app-release.apk`
  （3,011,615 字节，SHA-256 `4A1EE58E…2A9448`），`versionCode 32` / `versionName 0.1.32`。
- **签名**：`CN=LEMO, O=LEMO, C=CN`，证书 SHA-256 `c200463b…f4e22`，`apksigner` 通过；
  已安装到 API 36 模拟器启动成功并加载生产站点。
- **清单**：`public/app-version.json` 由 `1/0.1.0` 更新为 `32/0.1.32`（正式包已存在才抬版本，
  符合"未发布前保持 1"的规则）。
- 部署该清单后，低于 32 的已装包会收到"发现新版本"提示。

## 未发布 · 生产发版（2026-12-08）

- **上线**：`main` @ `d5ab1f6` 部署到生产（`/opt/lemo` 从 `f8d39ec` 快进 73 个提交），105 条迁移执行，
  `14 个业务集合齐备`，web `Ready in 1491ms`，三查（pb/web/worker）全 ✓。
- **配置**：生产 `.env` 补 6 键（严格模式、限流、`ADMIN_USER_ID`、`/_/` 回环白名单、
  备份 ACL 回执、`LEMO_ALLOW_DEMO=0`），改前留 `.env.bak.*`。
- **阻塞与修复**：预检在 pull 前跑旧 compose → 先代码快进；`backup:verified` 恒 FAIL → PR #124 兼容
  `RCLONE_CONFIG_OSS_*` 命名（2 例回归测试）。
- **验证**：首页 200、安全头齐全、外部 `/_/` 404、游客登录第 11 次起 429、`app-version.json` 仍为 1、
  生产 3D 在 `prefers-reduced-motion: reduce` 下零件可见。
- **Worker**：生产运行态 `readonly/capdrop/pids/no-new-privileges/init/非 root/根只读/tmp 可写` 全通过。
- 详见 [生产发版记录](docs/audit/2026-12-08-production-deploy.md)。

## 未发布 · 修复生产预检 backup 凭据误判（2026-12-08）

- **症状**：生产 `npm run deploy` 在预检阶段报 `backup:verified`，即使 `.env` 的
  `OSS_BACKUP_AK/SK/OSS_BUCKET` 与 `LEMO_BACKUP_ACL_VERIFIED=1` 全齐。
- **根因**：backup 容器实际消费的是 rclone 命名 `RCLONE_CONFIG_OSS_ACCESS_KEY_ID` /
  `RCLONE_CONFIG_OSS_SECRET_ACCESS_KEY`；`deploy-checks.mjs` 只读 `OSS_BACKUP_AK/SK`，
  把“已配置”判成“缺失”，导致发版死锁。
- **修复**：预检读取 backup 凭据时兼容两种命名（`OSS_BACKUP_*` 优先，回落 `RCLONE_CONFIG_OSS_*`）；
  占位符（`<...>`）判定不变。
- **测试**：`tests/scripts/deploy-shell.test.ts` 新增 2 例（rclone 命名通过 / 占位符仍拒绝）。

## 未发布 · PR #122 合并验收（2026-12-08）

- **合并**：PR #122（`codex/v3-alpha-hardening` @ `df59961`）以 merge commit 合入 `main`，
  合并提交 `dba650f`；`main` 上 `PR checks` 与 `Android app` 两套 workflow 均 success。
- **风险改判**：MOBILE-R-11 → 已关闭；MOBILE-R-08/09/10/12 → 部分关闭（真机/真实 OSS 未验）；
  R-11、R-16 维持部分关闭，残余风险不变。
- **版本清单**：`public/app-version.json` 保持 `latestVersionCode=1`（正式签名包未发布）。
- **文档**：新增 [合并验收报告](docs/audit/2026-12-08-merge-acceptance.md) 与
  [生产安全验收 Runbook](docs/audit/2026-12-08-production-acceptance-runbook.md)（操作/命令/判据/回滚）。
- **清理**：删除已合并的临时工作树与本地/远端分支；审计产物留在仓库外。
- 未部署生产、未改生产数据、未新增功能。V3.0 第一批代码开发结束，等待部署授权。

## 未发布 · V3.0 第一批：Android Alpha 加固与生产验收准备（2026-12-08）

### Android 壳（`mobile/`）
- **minSdk 23 兼容**：`LemoSecurityPolicy`/`LemoDownloadPolicy` 的 `Set.of` 改
  `Collections.unmodifiableSet(new HashSet<>(Arrays.asList(...)))`；lint `NewApi` 清掉
  `Map.putIfAbsent`/双参 `remove`/`WebResourceRequest.isRedirect`/`RenderProcessGoneDetail.didCrash`；
  `styles.xml` 的 API 27/29 属性加 `tools:targetApi`。
- **主框架/桥收口**：主框架只允许 `https://lemo67.com`；`www` 在
  `shouldOverrideUrlLoading`/`onPageStarted` 规范到 apex，`allowNavigation` 只剩 apex；
  Release URL 精确等于 `https://lemo67.com/`，禁止 path/query/hash/userinfo。
- **下载器**：预检改 1 线程 + 4 容量有界队列（拒绝时提示）；未知 `Content-Length`（≤0）拒绝；
  `Content-Range` 优先取总长；重定向逐跳复验；重复下载/子框架下载限制保留。
- **版本检测**：新增 `LemoVersionCheck`，启动后只读 `https://lemo67.com/app-version.json`
  （5s/64KB/HTTPS），有新版本弹“去下载/问题反馈/稍后”；网络失败静默；不采集用户数据。
- **WebView 冒烟**：`LemoPolicyInstrumentationTest` 在设备上跑策略；Activity 冒烟在硬件加速
  模拟器通过。

### 网站/后端
- **R-11 行数配额**：`_mediaquota.js` 新增 `LEMO_MEDIA_MAX_ROWS`（默认 2000），create 时按 owner
  分页统计 `posts/owned_models/virtual_collectibles/mod_parts` 行数，纯文字/空展柜也计入；
  超限 429；新增 2 例 hook 测试。结算非原子等剩余项仍保持“部分关闭”。
- **Worker 容器**：`read_only: true`、`cap_drop: ALL`、`no-new-privileges:true`、
  `pids_limit: 128`、`/tmp` tmpfs（64m,noexec,nosuid）、`init: true`；Dockerfile 固定
  `NODE_ENV=production`/`TMPDIR=/tmp` 且非 root。
- **自动化验收**：新增 `tests/scripts/production-security-config.test.ts`（Caddy 安全头 +
  Worker 隔离）、`tests/scripts/android-api-compat.test.ts`（Java 9+ API 静态门）、
  `tests/build/partVisibility.test.ts`（reduced-motion 回归）、`tests/lib/app-version.test.ts`；
  Android CI 增加 `lintDebug`。

### 文档
- 新增 [V3.0 第一批变更审计报告](docs/audit/2026-12-08-v3-batch1.md)：基线/提交 SHA、
  逐项改动锚点、CI run/job、产物哈希、演练结果、未验证项与回滚方式。
- 新增 [V3.0 下一阶段产品优先级](docs/planning/V3-NEXT.md)：设计师投稿/认领、无文件改件与实装关联、
  看板与留存指标、小乐 Agent 站内只读检索；明确暂缓站内交易/后端迁移/前端重写/大型 AI。
- 新增 [Android Alpha 内测与生产验收](docs/mobile/ALPHA_ACCEPTANCE.md)：签名 APK、真机
  A1–A12 清单、版本检测/反馈、生产验收顺序与判据。
- 更新 [人工验收清单](docs/SECURITY-MANUAL-ACCEPTANCE.md) §7、
  [风险登记表](docs/SECURITY-RISK-REGISTER.md) R-11/R-16/MOBILE-R-08–12。

### 发布前收尾（PR #122 后续提交）
- **审计口径**：审计报告补统计基线（`origin/main` → HEAD；原生单测 main 22 → 30，+8），
  并统一提交/文件计数口径。
- **行数配额**：`ROW_QUOTAS` 排除 `users` 身份表（每人恒 1 行会整体偏移配额），
  新增 4 例边界测试（users 排除、恰好 2000 拒绝、1999 放行、跨页累加）。
- **下载 206**：`LemoDownloadProbe` 对 206 要求有效 `Content-Range` 总长，缺失/`*` 直接拒绝；
  新增 3 例回归（HEAD 206 无总长、Range 206 无总长、200 全量）。
- **版本清单**：正式签名包发布前 `public/app-version.json` 保持 `latestVersionCode=1`。
- **风险口径**：MOBILE-R 状态统一为 §3 四词；PR 未合并前 MOBILE-R-08–12 记「未关闭」，
  合并后凭 PR + 测试改判。

### 验证
- 网站 `tsc` 0 错；`vitest` **913 passed / 35 skipped**；`next build` 成功。
- Android `testDebugUnitTest` **27/27**、`lintDebug` **0 error**、`assembleDebug` 成功；
  Alpha 签名 release（versionCode 100）用**临时测试 keystore** 构建并通过 `apksigner`，不是生产密钥。
- `npm run drill:all`：**MIGRATION DRILL PASS + RESTORE DRILL PASS**（临时目录/临时 PB，不碰生产）。
- `preflight --env .env.production.example --prod`：27 项中 7 项 FAIL，均为占位/待填配置（超管口令、Turnstile、管理员 ID、备份 ACL 等）；说明预检能拦住“示例配置直接上线”。
- 真实生产凭据、OSS 控制台、账号处置仍由所有者执行；步骤见 `docs/SECURITY-MANUAL-ACCEPTANCE.md` §7。

## 未发布 · P12 复审：媒体配额对账误报与 recalc 覆盖竞态（2026-12-07）

R-11 媒体配额层两个已确认缺陷的修复（测试先行，修复前先跑红）：

- **对账扫描上限误报孤儿**（`backend/pb_hooks/_mediaquota.js` 的 `reconcile()`）：`known` 只用于
  快速跳过已扫记录，**不再用于孤儿判决**。扫描上限（limit，默认 1000，路由可传入）之外的目录
  必须逐个 `$app.findRecordById(collection, dirName)` 真实确认数据库里没有该记录才计入孤儿；
  查库抛错但无法区分「不存在 / 数据库异常」时 **fail-safe 不报孤儿**，计入 `unconfirmedDirs`
  （样例 `UNCONFIRMED collection/id`）。结果新增 `scanLimit` / `unconfirmedDirs` /
  `orphanRecordDirs`，原有 `scanned/orphanFiles/missingFiles/samples/caps/totalBytes/totalFiles/
  ownersScanned` 语义不变；已扫到记录目录内的未引用文件仍按原逻辑计 `orphanFiles`。
- **recalc 快照覆盖并发结算**：新迁移 `1798800003_media_usage_version.js` 给 `media_usage`
  加 `version` 数字列（存量回填 0；保存后回读断言字段存在且 `type()` 为 number、无 NULL 残留，
  down 段可回滚）。`reserve`/`release`/`settle` 每次成功写入都在同一条 SQL 内
  `version = COALESCE(version,0)+1`；`recalc()` 扫描**前**记 `ownerId → version` 快照，写回用
  `UPDATE … WHERE ownerId = {:o} AND COALESCE(version,0) = {:v}` 做 CAS，`rowsAffected=0` =
  扫描期间被并发改过 → **跳过**并计 `skippedOwners`（下一轮 cron 再算），绝不用旧快照覆盖。
  扫描到但账本无行 → `INSERT OR IGNORE`；账本有行但扫描没看到 → 同样 CAS 写 0、写成功且用户
  确不存在才删行；陈旧预留清理与写回同一条 UPDATE，清理动作同样 bump version。
- 新增管理路由 `POST /api/lemo/media/recalc`（授权与 reconcile 一致：超管 / `users.isAdmin` /
  `X-Lemo-Internal-Key`），返回 owners/staleCleared/skippedOwners。仅测试/排障用环境变量
  `LEMO_MEDIA_RECALC_SCAN_DELAY_MS`（默认 0；扫描完成、写回前 `sleep()` 指定毫秒）把竞态窗口
  放大到可确定复现，**生产保持 0**。
- 测试：`tests/hooks/mediaquota.test.ts` 12 例（新增 5，修复前 6 红）；真 PB
  `tests/pocketbase/media-quota.integration.mjs` 19 例（新增 3：扫描上限不误报 / 真孤儿仍被发现 /
  recalc 并发结算不被覆盖），修复前分别红在 `orphanFiles 1 !== 0`、`orphanRecordDirs undefined`、
  `settle 未 bump version`，以及去掉 CAS 后账本被覆盖回 `files 1 !== 2`。迁移演练补
  `media_usage.version` 字段断言。
- 回滚：回退本 commit + `pocketbase migrate down 1` 移除 `version` 列即回到旧行为（旧代码不依赖
  该列，列留着也无副作用）；新增路由可直接下线。

## 未发布 · 公开展柜分页语义修正（R-10 后续，2026-12-07）

#106 只做到「一次取一页」：搜索/筛选/排序仍由客户端对**已加载页**做，于是搜「第 3 页的藏品」永远搜不到、排序只在页内生效，头卡与空态计数还会随翻页增长。

- `getOwnedModelsPage / getVirtualCollectiblesPage / getCollectionSetsPage` 增加可选 `{ status, q, sortKey, sortDir }`，翻译成 PB `filter`（状态等值 + `modelName/brand/craftNote` 的 `~` LIKE，用户输入经 `q()` 转义）与 `sort`（白名单：`addedAt → created/-created`、`price → price/-price`、`name → modelName/-modelName`，未知 key 回落 `-created,id`，`id` 作稳定次键防跨页漂移）。
- `useCabinetData`：搜索 250ms 防抖（新增 `src/lib/useDebouncedValue.ts`）；条件变化即把分页重置为 1、清空列表、带同一组条件重跑首屏（迟到旧响应按请求代次丢弃）；「加载更多」沿用同一组条件。`paged=false`（own 模式/离线演示）保持原全量本地筛选。
- 计数改用服务端 `totalItems`（实体/虚拟/收藏集三处）：`PhysicalSection` 的 `modelsCount` 与头卡统计不再等于「已加载条数」，筛选后为空与展柜本来就空的空态文案判定恢复正确。
- 静态守卫 `tests/lib/pagination-static-guard.test.ts`：门禁文件禁止无 `filter` 的 `getFullList`（`getOwnedModelsByIds` 白名单放行），并断言三个 Page 函数与 `getCommentsPage` 内部走 `getList`。

回归：`tests/lib/pagination-semantics.test.ts`（24 例）、`tests/ui/cabinet-search.test.tsx`（7 例）、静态守卫（5 例）。
## 未发布 · R-12 复审：业务限流独立原子计数表（2026-12-07）

批次 7 的 R-12 用业务记录条数判限流（`findRecordsByFilter("comments", "authorId=… && created>=…")`）：
用户/管理员删掉评论、私信、关注、举报后计数归零 →「删了再发」可无限绕过；「先查后写」也没有并发占位语义。

- 新增迁移 `1798800000_rate_counters.js`：独立计数表 `rate_counters(bucket, windowStart, count)`
  + `UNIQUE(bucket, windowStart)`，规则全 null（仅服务端写），迁移内回读字段/索引断言（失败关闭）。
- 评论/私信/关注/举报限流改**单条原子 SQL** 占位：
  `INSERT … ON CONFLICT(bucket,windowStart) DO UPDATE SET count=count+1 WHERE count < {:limit}`，
  `rowsAffected=0` → 429、SQL 异常 → 503（失败关闭）。计数与业务行解耦：删除业务记录不再重置额度。
  并发实测 40 并发同一账号发评论，成功数**恰好** 10（200=10 / 429=30 / 零 5xx）。
- 固定窗口由服务端向下取整（定长 UTC，不接受客户端输入）；`LEMO_LIMIT_WINDOW_SCALE` 仅测试用
  （等比缩小窗口，生产禁止设置——deploy-checks 的 compose 安全环境检查会拒绝）。
- 举报目标级「同一目标 24h 第 21 条 → 429」会误伤第 21 个**新**举报人：目标桶改为
  **按举报人去重 + 只记账不拦截**（同人同目标重复仍交唯一索引 400/幂等），硬闸保留账号级 10/日。
  实测 21 个不同举报人同报一目标：21/21 成功（旧实现第 21 个 429）。
- `rate_counters` 过期清理：`ratecounters.pb.js` 每日 03:43 删除 3 天前窗口（cron，失败只记日志）。
- compose 透传 `LEMO_LIMIT_*` / `LEMO_MEDIA_MAX_*` 到 pocketbase 容器；`.env.production.example`
  补齐同名键与默认值注释；新增 `tests/scripts/deploy-compose-env.test.ts` 钉死透传。
- 测试：`tests/hooks/limits.test.ts` 16 例（原子 SQL 形状/rowsAffected 分支/窗口取整/举报去重）；
  `tests/pocketbase/limits.integration.mjs` 11 例（并发/多账号/删除后/窗口恢复/举报 21 人）；
  `tests/hooks/_harness.ts` 补 `$apis` stub（此前 follows 钩子整文件加载失败，旧用例假绿）。
- 回滚：回退本次 commit 即恢复旧计数；`rate_counters` 表留在库中无副作用（可 `migrate down` 删除）。
  阈值均可用 env 调回旧默认（默认值与旧实现一致）。
## 未发布 · R-16 跟进：worker 单件加工子进程隔离与复杂度边界增强（2026-12-07 晚）

上一轮把 `withTimeout` 覆盖到单件全流程，但 `Promise.race` 的 timer 是宏任务：同步死循环 /
draco 解码卡死期间事件循环不转，任务仍能靠心跳永久占租约（已如实登记为剩余风险）。本批把
「单件加工」搬进独立 fork 子进程，并补齐四类解码前复杂度边界。

- 新增 `worker/task-runner.mjs`（父进程调度）：输入字节写临时文件 → `fork("worker/task-child.mjs")`
  → `setTimeout` 到点 `kill("SIGKILL")`（Windows = TerminateProcess）→ **只在 `exit`/`close`
  确认子进程退出后**才 reject；临时目录 finally 整目录删除（超时被杀同样删）。
- 新增 `worker/task-child.mjs`（子进程入口）：读临时输入 → 复杂度闸门二次校验 →
  gltf-transform 五步加工 → 产物写临时文件 → IPC 回报统计；非零退出/崩溃由父进程判该任务失败，
  走既有 `pb.fail`，不影响后续任务；`process.on("disconnect")` 防父进程消失后空转。
- `worker/index.mjs`：`runOnce` 增加 `executor`（生产 boot 显式 `child`；注入 io 的离线测试
  保留同进程兼容），单件总预算按阶段分配；超时/崩溃统一在子进程退出后回写失败；父进程不再
  提前 `makeIO()`（回填用 io 惰性创建），给子进程工作集留内存。
- **保留不动**：租约机制（`leaseToken`/`leaseUntil`/心跳/回收）与版本化产物键
  （`*.processed.v1.glb`，含 leaseToken 批次后缀）语义完全不变。
- 新增边界（全部走 env，非法值拒绝启动）：顶点数 `LEMO_WORKER_MAX_VERTICES`（默认 600 万）、
  图元数 `LEMO_WORKER_MAX_PRIMITIVES`（5 万）、场景节点数 `LEMO_WORKER_MAX_NODES`（10 万）、
  accessor 元素总量 `LEMO_WORKER_MAX_ACCESSOR_ELEMENTS`（6000 万）、内嵌纹理解码后总字节
  `LEMO_WORKER_MAX_TEXTURE_BYTES`（512MB，按 RGBA 展开估算）与单图边长
  `LEMO_WORKER_MAX_TEXTURE_SIDE`（8192）；纹理尺寸只读 PNG IHDR / JPEG SOF / WebP 头，
  不解像素，认不出格式按 ×64 保守估算；外链纹理在单文件 GLB 中 fail closed。
- STL 按「84 + 50×面数」估算三角面数（`LEMO_WORKER_MAX_STL_TRIANGLES`，默认 70 万 ≈ 默认
  32MB 字节上限下的最大面数，默认配置下不改变既有行为）；STL skipped 结案语义不变。
- 回归测试：新增 `tests/worker/task-subprocess.test.ts`（3 例，真实 fork：同步死循环超时强杀
  + `pb.fail` + 「A 的 exit 之后才 claim B」顺序断言、非零退出隔离、真实 GLB 加工跑通）与
  `tests/worker/complexity-bounds.test.ts`（23 例）；修复前 2 个文件 20 红 3 绿 + 子进程用例
  因模块缺失 0 test，修复后 26 绿；既有 `task-hardening.test.ts` 13 例与 `pipeline-gate.test.ts`
  等全部继续通过。
- compose / `.env.production.example` 同步七项新 env，默认值即生产建议，可单项回退。
## 未发布 · 安全整改 R-11 复审：媒体配额账本 + 对账修复（2026-12-07）

R-11 首版把配额做成"每次上传全量扫盘 + 先读后放行"，复审确认六个真缺陷，全部修复：

- **对账 missingFiles 恒 0**：旧实现拿「引用文件名」和同一份引用列表比较，必然相等；
  改为对每个引用名做真实存在性检查（父目录列举 + `$os.stat`），缺失才计 `missingFiles`，
  样例给 `MISSING collection/id/name`。孤儿判定同步改为绝对路径（旧版 `readDir` 用相对
  `baseFilesPath()` 恒失败 → `orphanFiles` 也恒 0），并排除 `.attrs` 派生文件与缩略图目录，
  另扫「记录已删但 storage 目录残留」。
- **用量统计固定 2000 行静默截断**：`usage()`/扫描改为按 `LEMO_MEDIA_PAGE_SIZE`（默认 200，
  测试可调 5）逐页 limit/offset 取到不足一页为止。
- **磁盘异常被当 0 字节吞掉**：文件确实不存在 → 0；`$os.stat` 存在却读失败 / 目录列举异常
  → 上抛，调用方转 503（fail closed）。
- **覆盖所有媒体 create/update**：posts、mod_parts 的 update 补配额（旧实现只查 create，
  先建无图帖/改件再 PATCH 加图可绕过）；未知 Content-Length（chunked）改用已解析上传对象
  size；两者都拿不到但确实带了新文件 → 503。
- **原子预留 / 结算 / 释放 / 恢复**：新增迁移 `1798800000_media_usage.js` 建 `media_usage`
  账本（ownerId 唯一索引 + bytes/files/reservedBytes/reservedFiles），配额判定收敛为一条
  `INSERT … SELECT … ON CONFLICT DO UPDATE … WHERE` 的原子 SQL + rowsAffected（禁止先读后写）；
  记录落库后按真实文件结算、请求失败释放预留、`media_usage_recalc` cron 每 10 分钟按磁盘
  重算并清理超 10 分钟的崩溃预留；删除记录经 DeleteRequest 钩子按真实大小冲减额度。
- 测试：`tests/hooks/mediaquota.test.ts`（7 例，旧实现 6 红）+ 真 PB
  `tests/pocketbase/media-quota.integration.mjs` 扩到 16 例（缺失/孤儿/跨页/并发/换图绕过/
  chunked），旧实现在缺失、孤儿、并发（8 并发放行 6）与两条 update 路径（3 次全 200）上红。
## 未发布 · 安全风险登记表 + 两处独立复核（R-14 店铺外链 / R-20 帖子排序）（2026-12-07）

- **新增 [docs/SECURITY-RISK-REGISTER.md](docs/SECURITY-RISK-REGISTER.md)**：固化 15 个编号
  （R-01/R-05/R-06/R-10/R-11/R-12/R-13/R-14/R-16/R-19/R-20/R-21/R-23/R-24/R-25）的原始含义、
  状态、关闭依据（PR 号 + 测试文件 + 文档路径）与剩余事项；列出 16 条未关闭事项与 7 条
  「新-1…新-7」本轮发现；`docs/README.md` 索引加一行入口。**仅靠 CI 全绿的项目不写「已关闭」**。
- **R-20 帖子排序字段（独立复核：真实缺口，已修）**：`posts.time`/`lastReplyTime` 是列表
  排序键（`SORT_MAP` 的 `-pinned,-time`/`-pinned,-lastReplyTime`），`isAd`/`adLabel` 决定论坛流
  `isAd!=true` 过滤与「广告/赞助」徽标；四者都随整行 PATCH 由客户端自带（`serializePost` 本就写入）。
  `moderation.pb.js` 补：create 非管理员一律盖服务端当前时刻 + `isAd=false`/`adLabel=""`；
  update 改值续行静默回滚（与既有五字段同款，管理员/超管保留职能）。测试
  `tests/hooks/moderation.test.ts` 新增 4 例（修复前 2 红）、`tests/pocketbase/community.integration.mjs`
  新增真实 PB 用例（2099 时间被覆盖、PATCH 回滚、管理员保留广告标识、缺 time 的创建落服务端时刻）。
- **R-14 链接协议（独立复核：真实缺口，已修）**：`shops.url` 由店主自维、最终直接进 `<a href>`，
  此前无任何协议校验（`javascript:`/`data:` 点开即执行，`http:`/userinfo 可钓鱼）。`shopsguard.pb.js`
  补 create/update 白名单（https + host 非空 + 无 userinfo + 无空白/反斜杠 + 端口纯数字；**只在 url
  改动时校验**，存量脏链不阻塞运营停用），非法 400 中文提示不续链；改链回「待复核」。新迁移
  `1798800000_shops_url_review.js`：`needsReview` 布尔列 + 存量非 https 脏链回填 + 迁移内回读断言
  （down 保留列）。消费端 `ProfileTabs`/`ModPartShops` 对 `needsReview` 行只显示「待复核」不渲染
  可点击外链；管理端「店铺外链」面板加「待复核」标记与「核准外链」按钮（`approveShopReview`）。
- **JSVM 两坑（已写 LESSONS §八 58/59）**：① 真 PB 没有 WHATWG `URL` 全局（`new URL` 抛
  `ReferenceError`），Node 单测沙箱有 → 服务端校验须手工解析；② 迁移回读断言里 `field.type` 是
  方法，`field.type()` 才是 `"bool"`，照属性写会把好迁移判成失败。
- **闸门**：typecheck 通过；`npm test` 806 passed/34 skipped（96 文件）；`npm run test:pb` 覆盖 94 例
  （community 82 + limits/media-quota 12，拆分单文件跑；三文件并发在本机有既有 flake，已用基线提交
  `fa13d86` 独立工作树 A/B 复现）；`npm run build` 通过；`node scripts/migration-drill.mjs`
  全新库 + 存量升级 PASS。

## 未发布 · R-16 Worker 单件硬上限与队列自愈（2026-12-07）

P2 第三批让领取/续租/结算/回收原子化，但单件加工没有上限：卡死件靠心跳永久占租约、
draco 压缩件用 5MB 装几千万面、失败回写再抛会带走整批、启动回收裸调用使崩溃重启停摆。

- 新增 `worker/limits.mjs`：单件硬超时（`LEMO_WORKER_TASK_TIMEOUT_MS`，默认 10 分钟）+
  解码前只读 GLB 头统计复杂度（字节 `LEMO_WORKER_MAX_GLB_BYTES`、三角面
  `LEMO_WORKER_MAX_TRIANGLES`、网格数 `LEMO_WORKER_MAX_MESHES`）；读不懂的 GLB 一律
  fail closed，超限件在解码前失败并写明确 error（不再赌 mem_limit OOM）。
- 硬超时覆盖 head→get→加工→上传→结算整段；到点停心跳、回写失败、`state.timedOut`
  复查阻止超时后继续写产物/结算。
- 失败隔离：`pb.fail` 自身失败只记日志，`mainLoop` 再兜一层 runOnce reject；
  单件故障不再能带走整批。
- 队列恢复：启动回收失败不再让 worker 退出，置 `lastReclaim=0` 由首次调度立即重试；
  重试只经 claim 的 attempts+1，回收本身不重复计费。
- 回归测试 `tests/worker/task-hardening.test.ts`（13 例；修复前 10 红 3 绿，绿的 3 条
  是"合规件仍能加工/正常上限生效/env 解析"正向对照）；
  compose / `.env.production.example` 同步四项 env，默认值不变，可直接回退。
## 未发布 · 安全整改 R-13/R-21/R-23/R-24

- **R-24 handle 服务端校验**：users create 钩子补 `/^[a-z0-9_]{3,20}$/` + 保留名黑名单
  （admin/lemo/support 等），非法 400 且不续链；R-05 处罚表查询先小写归一化再补查原值。
  新迁移 `1798700000_users_handle_format.js` 在 schema 层加 min/max/pattern（不设 required，
  存量空 handle 仍可保存），迁移内回读字段断言约束已落库。
- **R-21 第三方头像 URL**：`deriveAvatarCover` 读取端剥离 `avatarStyle.url`；guard create/update
  落库前同步剥离（gradient/emoji 保留）；`Cover` 图片加 `referrerPolicy="no-referrer"` 纵深防御。
- **R-13 店铺审核/官方徽章**：`listShopsByOwner` 过滤 `status="disabled"`；ProfileTabs 的
  「官方认证」徽章只在 `official=true` 时渲染（`/u/[handle]` 传入 `user.official`）。
- **R-23 内部错误信息**：counters/events/messages/userflags/worker 的 JSON 500 响应改用固定
  「操作失败，请稍后重试」，详细 `String(err)` 只进服务端日志，状态码不变。

## 未发布 · 首页首屏性能专项（移动端优先）

生产基线 + 真实 Chromium（iPhone 13 仿真 / CPU 4× / Fast 3G）测量后按证据优化，完整报告见
[docs/perf/home-first-paint.md](docs/perf/home-first-paint.md)。

- 弱网首访 LCP 9.15s → 2.49s（-72.8%），首访图片传输 1.54MB → 0.36MB（-76.4%）：
  webp/gif 的 PB 缩略图回退原图，JPEG/PNG 保持档位。
- 首页 RSC 只取广场 + 公告；论坛/官方/关注首次点开才懒挂载；底导预取延后到 load/idle。
- 首页按域直连、mock 按子模块引用；Tabs 轻形态，帖卡 prefetch=false；桌宠 idle 后挂载。
- useAuth 共享身份快照；互动状态模块级单快照。
- 第四轮复审：共享快照请求固定"身份+代次"，A→B 切号/登出/旧请求迟到/并发 refresh
  均不得覆盖新身份缓存；新增 6 例竞态回归，保留首屏性能成果。

## 未发布 · App V0.1 第二轮：R01–R10 审查修复

### 3D 工作台（R01）
- 根因不是 Canvas/相机/GLB/WebGL2，而是 `PartMesh` 的 `prefers-reduced-motion` 分支无条件把 `appear.current` 置 0；Android 开“移除动画”时所有零件 `visible=false`，工作台空白。
- 修复：reduced motion 只跳过过渡，`appear/fly = appearTarget`（可见 1、隐藏 0）。本地 Next dev + Playwright `reducedMotion:reduce` 与真实 Android WebView 均确认 B01 模型可见。
- PR #103 的 `DrawerDragRenderGate` 保留；其 `frameloop=never` 仅在拖动中生效，不是本次根因。

### WebView 安全（R02）
- 新增 `LemoSecurityPolicy`：主框架只允许 LEMO HTTPS origin；外链交系统浏览器；`javascript/file/content/data` 不进 WebView；子资源只禁危险协议/明文，保留 HTTPS CDN/OSS/Turnstile。
- `allowNavigation` 严格两个 host；`CapacitorHttp/CapacitorCookies` 关闭；`minWebViewVersion=80`；release 禁调试/明文/混合内容。

### 下载器（R03）
- 新增 `LemoDownloadPolicy` 与 URL 预检：精确下载域名（不再任意 `*.lemo67.com`）、仅 `.glb/.stl`、`Expires` 过期拒绝、逐跳重定向校验（≤5）、文件名清洗、子框架禁止、PENDING/RECENT/DownloadManager 三重去重、64MB 上限。
- 修正后台线程调用 `WebView.getSettings()` 的 `WebViewMethodCalledOnWrongThreadViolation`：UA 在 UI 线程读取后传入预检线程。
- 生产演示账号实测下载落盘，双击只产生一个文件。
- **统一下载边界（#110 分叉收口）**：全网只剩 `LemoDownloadPolicy`（唯一可下载判定）与 `LemoDownloader.start(...)`（唯一入队入口）；`LemoWebViewClient` 与 `setDownloadListener` 都走同一入口，删除 `MainActivity` 的重复预判和旧版授权后直接 `enqueue` 的路径。
- 预检网络层抽成无 Android 依赖的 `LemoDownloadProbe`：HEAD 遇 403/405/501 回退 `Range: bytes=0-0` GET（OSS 预签名 GET 的 HEAD 必然 `SignatureDoesNotMatch`），逐跳校验、最多 5 跳；`LemoDownloader` 只传 UA/Cookie 字符串。
- 新增纯函数 `decideStart`（REJECT / REQUEST_PERMISSION / PREFLIGHT）与 `canEnqueue`（终态 URL 复核）；旧版授权后必须回到 `start()` → `PREFLIGHT`。DownloadManager 只接收预检终态 URL，原 URL 仅作去重键。
- 新增 `LemoDownloadProbeTest`（本地 JDK `HttpServer` 复现 OSS 403→Range GET，7 例）与 `LemoDownloadPolicyTest` 权限/入队回归（+4 例）。

### 恢复与错误语义（R04/R05/R06）
- 渲染进程恢复区分 crash/system kill：先销毁失效 WebView/Bridge 再 recreate；10 分钟内最多自动恢复 2 次，之后只允许退出；防重复弹窗。
- `onReceivedHttpError` 不再调用父类/不加载 errorPath，403/404/500 保留站点错误页；只有主框架网络错误才显示离线页。
- 外部窗口必须 `isUserGesture`；关闭自动弹窗；外链仅 HTTPS；临时 WebView 定时销毁。

### 工程与 CI（R07/R08/R09/R10）
- `verifyReleaseConfig` 严格校验 URL/appId/androidScheme/cleartext/mixedContent/调试/minWebView/插件/白名单/errorPath/版本名。
- CI 支持 `LEMO_ANDROID_KEYSTORE_BASE64` 解码、`apksigner` 验证、keystore 清理；版本号由 `LEMO_APP_VERSION_CODE/NAME` 注入。
- Gradle distribution 与 wrapper jar SHA-256 校验；Actions 固定 commit SHA；`npm ci` 锁文件。
- 新增 `LemoSecurityPolicyTest` 7 例、`LemoDownloadPolicyTest` 8 例、`LemoDownloadProbeTest` 7 例、`LemoPolicyInstrumentationTest` instrumentation；CI 增加 unit + emulator job。
- 本轮 Windows 机器无 Gradle 可用的 JDK 21 / Android SDK：未跑 Gradle、未构建 APK、未连真机；新用例用工具链自带 JDK 8 + junit-4.13.2 手工跑通（策略 8/8、预检 7/7），CI 仍为准；正式签名构建与 A1–A5 真机项均未执行。

### 验证
- 网站 `tsc` 0 错；vitest 744 passed / 34 skipped；`next build` 成功。
- （历史轮次）Android unit 11/11；debug + unsigned release 构建成功；临时 keystore signed release 通过 `apksigner`。本轮未复跑构建，见上条说明。
- 真实图片/模型上传、Turnstile 注册仍因无隔离测试账号/OSS 测试桶未验证，未向生产写入；详见测试报告。



## 未发布 · LEMO App V0.1：Android 技术验证版

- 新增 Capacitor Android 壳（`mobile/`）：远程加载 `https://lemo67.com/`，保留原生文件选择、
  DownloadManager、离线页、系统栏/键盘 inset 与返回键处理；独立 Android CI 构建 debug APK。
- 第四轮复审：外部窗口仅允许用户手势 + HTTPS；DownloadManager 仅允许
  `mods.lemo67.com`/OSS 桶的 `/mod-parts/` 下 `.glb/.stl`，MIME 由壳层定值；
  渲染进程回收时先摘除并销毁死 WebView。
- 定位为 **Android V0.1 内测版**，非正式发布版本；真机验收清单见
  [测试报告](docs/mobile/TEST_REPORT.md)（工作台/注册/上传/授权下载/前后台恢复待执行）。

## 未发布 · 工作台底部抽屉性能专项：拖动零重渲染 + 拖动期停 3D 渲染

**实测环境**：生产构建（`next build` + `next start`）+ 真 Chromium（ANGLE D3D11，RTX 4060）+ 原始 CDP Trace；
390×844 视口 @DPR2、真 GLB 资产（lm01，234 零件）、抽屉展开在「步骤」面板、装配进度 117/234；
CPU 4× 节流模拟中端设备（未节流时网页 rAF 节奏 143Hz，节流后能压到 60Hz 档位附近）。

**真根因（两条叠加，缺一都不足以解释症状）**：

1. **每帧 React 提交**：抽屉拖动位移存在 `useState(dragDy)` 里，每次 pointermove 都 setState。
   一次 2.6s 拖动 = 46–76 次 React 提交，234 行步骤列表逐行 reconcile + 同步 style recalc。
2. **3D 常驻渲染循环占满主线程**：`<Canvas>` 默认 `frameloop="always"`，`ContactShadows` 又用
   `frames={Infinity}` 每帧重画——实测每帧 **6 个渲染 pass**、约 **238 次 draw**，主线程
   `FireAnimationFrame` 占 1.3s / 2.6s 窗口。抽屉此时只是覆盖层，3D 画面一个像素都不变。

旁证：把 3D 循环停掉后拖动直接回到 143 FPS（P95 7.2ms）；只去掉 ContactShadows（6→1 pass）
仍有 64 FPS（P95 34.7ms）——两个因素必须一起处理。同时实测排除了三个假设：
拖动期间 **0 次 `renderer.setSize`**（视口尺寸不变）、**0 次 ResizeObserver 回调**、
页面上**没有任何 backdrop-filter**（工作台全屏路由不渲染底部导航；抽屉只有 box-shadow）。

**修复**：

- `WorkbenchDrawer`：位移只进 ref，rAF 内直写 `translate3d`；拖动态只写 zustand（不经 React），
  松手才 `setLevel` 一次；过渡曲线从内联样式移到 CSS —— `transition` 写在 inline 会盖掉
  `.drawerDragging` 的 `transition:none`，位移被 0.22s 过渡追着跑（不跟手，实测
  `transitionProperty` 仍是 height/max-height/transform）。修复用
  `.drawerDragging.drawerDragging` 提特异性。
- `Viewport3D`：新增 `DrawerDragRenderGate`，`useWorkbenchView.subscribe` 直接订阅（零 React 渲染），
  拖动期把 R3F `frameloop` 切 `"never"`，松手切回 `"always"` 并补一次 `invalidate()`
  （`setFrameloop` 自己不会重启循环，漏了这一步画布会永久冻结）。
- 步骤/板件/结构面板 `memo`：与抽屉换档/切标签的 UI 态隔离渲染边界。
- 手势语义与吸附逻辑零改动（`drawerGesture.ts` 未改，5 例单测照旧通过）。

**实测对比（n=3 中位数，同机同口径）**：

| 指标 | 修改前 | 修改后 |
| --- | --- | --- |
| FPS（4× 节流） | 49.8 | **134.6** |
| P95 帧间隔 | 34.9 ms | **7.4 ms** |
| >20ms 帧（2.6s 内） | 59 | **5** |
| 拖动期 React 提交 | 61 | **0** |
| 渲染 pass / 帧 | 6.05 | **0.27**（拖动期停渲染） |
| 主线程单帧占用 P95 | 34.7 ms | **6.4 ms** |
| 脚本耗时 / 2.6s | 1.83 s | **0.37 s** |
| 拖动期 canvas resize | 0 | 0 |
| `renderer` 绘制次数（2.6s） | 33,550 | **4,400** |

触摸（`Input.dispatchTouchEvent`，160 事件）与桌面鼠标同口径：129.6–133.5 FPS、P95 7.5–13.6ms、
提交 0 次。落档松手只 1 次 React 提交；零件选择、播放推进、三档吸附经 CDP 回归通过。

**剩余风险**：① 松手瞬间（落档 + 恢复渲染 + 视口高度变化）在 4× 节流下仍可能出一帧 ~55ms
（1× 约 14ms），属一次性代价；② R3F `setFrameloop` 会重置 `clock.elapsedTime`，幽灵件呼吸脉冲
相位会归零（不改装配状态）；③ `ContactShadows` 每帧 5 个 pass 未动——非拖动期（自动播放）
的常驻成本仍在，建议后续单独按「零件状态变化才重画阴影」处理。

## 未发布 · V3.1.7 P2 复审补丁：搜索输入边界 + 端口白名单扩面

外部审查（2026-12-07，覆盖 PR #89–#98）列了 6 条问题；逐条核对后只有两条属**代码级真缺口**，本轮落地这两条，其余按结论记录：

- **设计师搜索输入边界**（`backend/pb_hooks/designers.pb.js`）：关键词 >64 字符**截断**（搜索框粘贴属误操作，不把整页打成错误态）；页码收敛 `1..1000`（挡构造的超大 OFFSET）；`LIKE` 的 `%`/`_`/`\` 一律转义并加 `ESCAPE '\'`，用户输入按字面量匹配（此前搜 `100%` 会命中整个库）。新增 `tests/hooks/designers.test.ts` 6 例（截断、三种通配符转义、空词不绑定、页码/每页收敛）。
- **部署端口白名单扩面**（`scripts/lib/compose-structure.mjs`）：从"只看 pocketbase/web"改为**按服务白名单**——pb/web 必须绑 `$HOST_BIND` 且发布到 `$PB_PORT`/`$WEB_PORT`；caddy（proxy profile）只允许 80/443 且 published==target；worker/backup **零端口**；白名单外服务名一律 `unknown-service`；任何 `network_mode` 直接拒绝。部署后复核从"只查 PB"扩到 **PB + Web**（`docker compose port <svc> <内部端口>`）。新增 7 例真实 shell+JSON 用例。
- **未落地（记录在案）**：E2E 只有浏览器侧网络守卫、没有服务端出网隔离（纵深防御，需 CI 网络命名空间，另开 PR）；OSS 孤儿巡检"只读不删"是既定取舍；迁移演练只从固定基线起跑、设计师 `LIMIT/OFFSET` 跨请求漂移均属已知限制。

## 未发布 · V3.1.7 P2 收口：浏览器 E2E + 发布前完整性闸门

### 浏览器 E2E（P2 最后一项）
- **真实三层**：`npm run test:e2e` 先起**临时 PocketBase**（全量迁移 + 超管 bootstrap + 确定性夹具），再用该 PB 地址做 `next build` 并 `next start`，最后跑真实 Chromium（Playwright）。端口固定 `18090/13100`，每次全新临时库，不碰本机 `:3000/:8090`。
- **构建隔离**：`next.config.mjs` 支持 `LEMO_E2E_DIST_DIR`，E2E 构建/启动固定 `.e2e-next/`；每次先删目录重建，**没有复用模式**（原 `E2E_NO_BUILD` 已移除），并断言普通 `.next/BUILD_ID` 运行前后不变。`tsconfig.include` 预置 `.e2e-next/types`，避免 Next 构建改写跟踪文件。
- **环境隔离**：`support/env.mjs` 丢掉宿主继承的 `LEMO_/NEXT_PUBLIC_/OSS_/SMTP_/TURNSTILE_`，只写回回环地址 + 每轮随机内部密钥，显式关闭 AI/OSS/CDN 鉴权/SMTP/Turnstile；`assertE2EIsolation` 在构建前、起服务前各跑一次。vitest `isolation.test.ts` 用假生产地址验证清洗与拒绝（不发网络），Playwright `isolation.spec.ts` 在真实浏览器断言所有请求只到回环、且至少一次真实 PB 请求。
- **十条链路**：认证注册→自动登录；会话刷新恢复；A/B 切号；**A/B 跨账号旧请求竞态**（A 的列表请求被闸门扣住，全程客户端导航切到 B，B 新身份与新列表建立后释放 A 的旧响应，不得回填）；设计师旧查询迟到不覆盖新条件；全局搜索星尘命中改件+笔记且 tab 不串组；设计师分页（20→全量）；**全局搜索设计师第二页失败→保留首屏→同页重试→追加无重复**；发布笔记→我的笔记→详情→喜欢→我的喜欢；运行时隔离。
- **确定性**：1 worker / 0 retry / 无固定 sleep；竞态用 `route.fetch()` 取真实旧响应后由测试闸门放行，再用 MutationObserver + 帧结算断言"没有旧结果闪回"；失败用例用真实 500 响应触发重试。失败自动留 trace + 截图 + 前后端日志。
- **CI**：新增 `Browser E2E` job（PocketBase 按 Dockerfile 锁版下载、`playwright install --with-deps chromium`）；失败上传 `test-results/`、`playwright-report/`、`e2e-artifacts/`（保留 7 天）。

### 发布前完整性
- `npm run verify:head`：`git fsck` + 未解决冲突 + 已跟踪文件缺失/删除 + 工作树相对 HEAD 改动四检；已接入 CI 的 verify job（构建前）。脚本与验收清单均明示**边界：只覆盖已跟踪文件，从未 git add 的新文件发现不了**。
- 关键运维入口加轻量依赖体检：E2E 启动前检查 Node/Next/Playwright CLI/Chromium/PB 二进制；`verify:head` 先检查 git 可用。
- 分支保护核实并收紧：`main` 保持 strict + enforce admins，必需检查由两项扩为三项（`Typecheck, tests and build`、`PocketBase integration`、`Browser E2E`）；下线 E2E job 时必须同步移除该必需检查，否则 PR 会停在 Expected。

### 合并后复审收尾（隔离补丁）
- **本地 `.env` 隔离**：E2E env 注入 `__NEXT_PROCESSED_ENV=true`，Next 的 `loadEnvConfig` 直接跳过 `.env/.env.local/.env.production/.env.vault` 读取；回归用例在临时目录写假生产 `.env*` 并断言不被加载。本地实测在仓内放假的 `.env.local/.env.production` 后完整 E2E 仍绿、无外部请求。
- **配置键校正**：实测键为 `NEXT_PUBLIC_TURNSTILE_SITEKEY`（非 `SITE_KEY`），已纳入清空键；新增"示例 `.env` 外部服务键完整性"测试（AI/OSS/CDN/SMTP/Turnstile 的每个键在 E2E env 中必须为空或安全值），并确认错误日志只报键名、不回显任何凭据/外部地址值。
- **共享网络守卫**：提取 `support/fixtures.ts` 自动 fixture，所有规格统一只允许**本轮** Next 与临时 PB 的确切 origin（HTTP + WebSocket），越界请求 abort 并让用例失败；`isolation.spec.ts` 只消费守卫数据。
- **动态 PB 端口**：每轮 `getFreePort()` 选空闲端口并经 `setPbPort()` 注入 `E2E_PB_PORT`/`E2E_PB_URL`，不再固定 18090。

### 验证
- 本地：`tsc --noEmit` 0 错；E2E **10/10**（真实栈）；隔离单测 **7/7**（假生产 env / 假 `.env` 文件 / 外部键完整性 / 凭据不回显）；`.next` 的 BUILD_ID 在 E2E 前后不变。
- CI：五项检查全绿，`Browser E2E` 为必需检查。

## 未发布 · V3.1.7 P2 最后一批：CI 与运维可靠性（运行时部分）

### 孤儿产物：本阶段**只交付 dry-run 巡检**
- **不存在删除分支**：没有 `--apply`、没有 `--delete`、没有 env 解锁开关（原 `LEMO_SWEEP_ORPHANS_PROVEN` 路径已删除）。
- `worker/orphans.mjs`：纯函数 planner。引用保护双组齐全（`upload_jobs.outputKey` + `mod_parts.processedKey`）；
  **快照契约**要求 `complete:true` + 三组集合 + `totalItems.{jobs,parts}`，缺任一项直接抛错（不完整快照不得被当成空引用集）；
  引用数大于记录总数也拒绝巡检。`lastModified` 缺失/非法 → `unknown-age` 保留；保留期非法 → RangeError。
- `worker/index.mjs#sweepOrphansOnce`：统一 references 契约，**固定 dry-run**，每天打一行统计；
  OSS transport 不实现列举（会抛出可读错误），提示走人工 rclone 巡检。
- `scripts/orphans-patrol.mjs`（替代原 sweep 脚本）：rclone `lsjson` 清单 + PB 只读全量快照 →
  输出可删/保留原因；`--json` 供巡检系统消费；**拒绝任何删除参数**。
- 为什么不做自动清理：安全证明（正式引用/在途上传/对象身份三重保证 + 生产演练）尚未完成，
  本阶段只交付可重复的只读巡检，不宣称"OSS 自动清理已生效"。

### AI 长期 reserved 对账（保留已通过实现）
- 数据库层过滤 `state=reserved && settleStatus="" && created<cutoff`，分批（≤200/批，maxBatches 上限）；
  每条条件原子 UPDATE + `rowsAffected`；正常结算抢先计 0；迟到结算仍落地并覆盖 abandoned；不写 token、不动日账本。
- `scripts/ai-reserved-sweep.mjs` 支持 `--alert-cmd "<命令>"`：仅通过环境变量传计数（`LEMO_ABANDONED` / `LEMO_OLDEST_MINUTES`），
  命令失败不影响巡检结论。**仍是人工/定时调用的运维脚本，未内置 cron。**

### 性能基准
`scripts/bench-ops.mjs`（真实 PB + HTTP；Node v24.16.0 / win32 x64；40 位设计师 / 400 件作品）：
- 设计师聚合 p50 11ms / p95 14ms；关键词 p95 8ms；
- 20 并发搜索墙钟 171ms（p95 168ms，失败 0）；20 并发写入 127ms（20/20 落库）；
- **混合负载**（15 搜索 + 15 写入同时跑）：墙钟 154ms，搜索 p95 152ms，写入 p95 152ms，失败 0，落库 15/15。

### 测试
`tests/worker/orphans.test.ts` 10 例（快照完整性、候选分类、真实调用链、transport 不支持列举、只读语义）；
`tests/scripts/orphan-listing.test.ts` 6 例；真实 PB 集成新增对账批处理 205 条、并发不重复计数、
迟到结算、**日账本增量不变** → 集成 **70/70**。

## 未发布 · V3.1.6 P2 第五批：设计师索引服务端分页

**审查结论（改动前）**：`listDesignersPage` / `listModPartDesigners` 都是"分页扫最多 **1000 条**已发布作品 → Node 侧按 authorId 分组 → 全量排序 → 切片"。作品过千后旧作者直接从索引里消失、作品数被截断；设计师列表硬上限 **60** 位，全局搜索的设计师分组只在这 60 位里做关键词匹配；`DesignerIndex` 换词/换排序时旧响应仍会覆盖新结果、翻页靠 `items.length` 推算页码、失败会把整页打成错误。

- **服务端聚合**：新增 `backend/pb_hooks/designers.pb.js` 的 `POST /api/lemo/designers/query`，一条 `SELECT authorId, COUNT(*), MAX(created) … GROUP BY authorId` 完成计数/最近作品时间，关键词直接 `join users` 在 SQL 里匹配昵称与乐模号，排序（推荐 / 最新 / 作品数）与 `LIMIT/OFFSET` 全在 SQL 完成，`COUNT(*)` 子查询给出真实 `totalItems` / `totalPages`——彻底去掉"扫 1000 条"和"前 60 位"两处截断。
- **口径**：只统计 `status='published'` 且 `authorId` 非空、且**作者仍在 users**（INNER JOIN）的作品；草稿/下架/删除/改作者/作者注销后自然从聚合里消失，无需补偿清理。空昵称回落 handle 再回落「设计师」；handle 为空时前端不渲染主页链接。
- **代表作**：一次窗口函数查询 `ROW_NUMBER() OVER (PARTITION BY authorId ORDER BY created DESC, id ASC)` 后取 `rn <= 3`，**每位作者独立取前三**——不再"全局 LIMIT 再按作者分组"（分布极不均时某些作者只剩 0–1 件）；代表作查询失败允许降级为空缩略图，**作者资料查询失败则整体 500**，不再吞错回 200。
- **索引与查询计划**：迁移 `1798300000_designer_index` 建 `(status, authorId, created)`；`EXPLAIN QUERY PLAN` 实测走 `COVERING INDEX idx_mod_parts_published_author`，`users` 走主键 LEFT-JOIN，分组不再需要临时 B 树（仅排序保留一处 ORDER BY 临时树）。三种排序均补唯一 `id` 决胜，代表作同样按 `created DESC, id ASC` 稳定排序。
- **前端接入**：`listDesignersPage` / `listModPartDesigners` 改调聚合路由（后者成为前者的 `sort=works` 视图，上限放宽到 100）；全局搜索的设计师分组改用 `listDesignersPage({ keyword })` 并补齐**真实分页**（首屏 20 条 + 加载更多，沿用第四批的请求隔离 / loading / error / 同页重试）。
- **DesignerIndex 竞态**：查询条件快照 + 代次双校验；**渲染层再校验归属**（`ownedBy` 记录列表属于哪组 keyword/sort，不符按骨架屏处理，旧结果不闪回）；翻页入口校验 loading / loadingMore / 页码上限 / 所属条件；首屏错误与翻页错误分开，翻页失败只保留一个重试入口且读同一页。
- **接口收敛**：聚合接口只回白名单字段（用户：id/handle/name/bio/avatar/avatarStyle/official/collection*；作品：卡片所需字段），异常只回通用文案、细节仅进服务端日志。
- **一致性（P1）**：分页 / 总数 / 作者 / 代表作在**同一个 `runInTransaction` 快照**里读；代表作二次读取**重新限定 `status='published'`**，组装时再校验 `authorId` 归属，查询间隙被下架或改挂的作品进不了代表作。
- **故障边界**：新增 `LEMO_FAULT_DESIGNERS=author|reps` 故障注入——作者资料故障 → 500 且无 `detail`；代表作故障 → 200 降级为空代表作，计数与总数不受影响。
- **设计师分页渲染（P2）**：搜索页 `designers` 标签真正渲染分页按钮 / 「正在加载更多…」/ 翻页失败单一重试入口；综合标签补「共 N 位设计师」。
- **DesignerIndex 归属（P3）**：`owned=false` 一律按加载中处理（不显示上一轮错误或空态）；首屏失败也认领条件，确保错误可见。
- **测试**：真实 PB 两套设计师套件——规模套件（65 位 / 1024 件作品）与复审套件（分布极不均 5/2/1 件、同名同作品数跨页不重不漏、25 位共享同一关键词可翻完、官方优先、下架/重新发布、作者删除、白名单字段）；`tests/ui/designer-index.test.ts` 5 例、`search-async.test.ts` 11 例（含设计师分组翻页与翻页期间换词）、strict API 11 例（模拟 `pb.send` 成功/失败/空结果）。


## 未发布 · V3.1.5 P2 第四批：全局搜索可靠性

**审查结论（改动前）**：`SearchView` 的 `seq` 只在"发起新请求"时递增，**清空搜索词的分支直接 return**（旧响应回来仍会写回结果）；结果检查只比序号、不比当前查询词与筛选，跨查询可能串味；设计师代表作的内层 `Promise.all` 没有 return 给外层链、也没有独立 catch（失败即未处理拒绝，且会把设计师分组打成错误）；`loading` 同时承担"首屏加载"和"翻页中"，空结果与异常、加载中的判定挤在同一组布尔里。

- **清空也作废在途请求**：`query` 为空时递增全部序号，旧响应一律丢弃；重新搜索不会带出上一次的结果。
- **响应回来再校验条件**：除序号外，还比对当前 `query`、`category` 与重试轮次，换词/换筛选后迟到的响应不会写回。
- **代表作独立兜底**：`Promise.all` 放进独立 `try/catch` + 独立序号；失败只是"少一组缩略图"，设计师结果照常展示，也不再产生未处理拒绝。
- **三态拆开**：`loading`（首屏/换词，骨架屏）与 `loadingMore`（翻页，按钮内）分离；空结果只在「非加载中、无错误」时成立，各 tab 补对应空态文案；异常仍是独立 error 态并保留重试。
- **翻页条件隔离**：`loadMoreParts` / `loadMoreNotes` 同时校验序号与当前查询词/筛选，换词或换筛选后旧页响应被丢弃，且不会把 `loadingMore` 卡在 true。
- **复审补齐（第二轮）**：
  - **严格接口**：`listModPartsPage({ strict })` 与 `listModPartDesigners(limit, { strict })` 在远程异常时抛出（搜索页据此区分"失败"与"真的一无所获"），默认行为不变，其它消费方仍保持离线演示契约。
  - **分组独立渲染**：`SearchResults` 不再因任一分组失败整页报错——改件/笔记/设计师各自展示 loading / error / empty，模型标签（静态目录）完全不受远程失败影响；失败分组各自带重试入口。
  - **翻页按 API 页码**：用返回的 `page` / `totalPages` 推进，不再用去重后的 `items.length` 推算；失败不推进页码（重试仍读同一页），重复条目也不会卡住翻页。
  - **结果归属渲染校验**：`SearchResults` 渲染前比对 `query` 与 `category`，不属于当前条件的结果按"加载中"处理，旧结果不会闪回。
  - **改件筛选隔离**：筛选只触发改件分组重取，笔记/设计师/代表作结果保持不动（P3）。
- **复审补齐（第三轮）**：
  - **严格接口覆盖 remoteBoot=false**：新增 `isIntentionalMock()`（`backend=mock` 或 `demoLocal()`）。三个搜索接口在 strict + 远程启动失败且非主动 mock 时统一抛 `搜索服务暂不可达`；主动 mock / 本地演示仍回落 mock；非 strict 调用保持旧契约（空结果、不抛错）。改件、设计师、笔记同一套语义。
  - **综合标签筛选器常驻**：改件分组不再因加载/空/错误整段消失——分组头与筛选器始终渲染，内部独立展示 loading / error / empty。
  - **翻页入口统一校验**：`loadMore*` 增加 `loading` / `loadingMore` / `page` 上限 / `query` / `category` 归属检查，成功与失败分支都按当前条件校验；翻页失败只保留**一个**重试入口（失败时隐藏"加载更多"按钮）。
- **测试**：`tests/ui/search-async.test.ts` 9 例（新增真实的筛选 B→C→B 迟到竞态、翻页期间换词、旧翻页异常不污染新查询）、`tests/ui/search-results.test.ts` 8 例（新增综合标签分组头/筛选器常驻三态）、`tests/lib/search-strict-api.test.ts` 7 例（含 remoteBoot=false 的主动 mock 与真实故障分流、三接口统一契约）。

## 未发布 · V3.1.4 P2 第三批：Worker 任务可靠性

**审查结论（改动前）**：`worker/pb.mjs` 的领取是"先查 pending，再 PATCH 成 running"，两只 worker 会同时领到同一条；启动自愈把**所有** running 无差别退回 pending（多实例下会抢走别人正在跑的任务），且列表默认只取 50 条；没有租约/执行者归属，任何 worker 都能结算任何 running 行；失败没有重试上限语义（旧实现直接落 failed）。

- **原子领取**：新增 `backend/pb_hooks/workerjobs.pb.js` 的 `POST /api/lemo/worker/jobs/claim`，用条件 `UPDATE ... WHERE id=? AND status='pending'` + `rowsAffected` 判定赢家；抢不到就继续找下一条，彻底消除"先查再改"窗口。
- **租约与归属**：迁移 `1798200000_worker_leases` 给 `upload_jobs` 加 `leaseOwner/leaseUntil/leaseToken/retryBase`（+ 索引）；每次 claim 生成**独立 leaseToken**，heartbeat/settle 均要求 `(owner, token, 未过期)` 三要素——同一 workerId 重领也会换 token，旧执行批次无法污染新租约；续租/结算都显式校验租约未过期。
- **崩溃恢复**：worker 启动只回收**租约已过期**的 running；回收按"过期条件"直接筛选并分页（每页 200、循环到取空），修掉"只处理前 50 条 / 前 200 条"的盲区；常驻循环每 5 分钟再回收一次（快速重启时旧租约可能尚未到期，靠周期回收兜底）。
- **重试与终态**：`attempts` 是历史累计，`retryBase` 是本轮预算起点；失败时 `attempts - retryBase < maxAttempts` 回 `pending`，达到上限落 `failed`；管理员手动重试 `/api/lemo/job-retry` 会把 `retryBase` 推到当前 attempts，从而开启新一轮预算（历史 attempts 保留）。
- **成功回写与产物同步同事务**：`settle` 在 **`runInTransaction`** 里先条件 SQL 抢终态，再由同一事务写 `mod_parts.processedKey/pieceCount`（作者 + 源文件匹配保护不变）——同步失败整体回滚，不再只记日志。事务内查作品用 `findRecordsByFilter`（查无=空数组）而非 `findRecordById`（查无也 throw），**作品确实不存在可正常结算，数据库查询异常必须整体回滚**。STL 的合法成功契约 = `stage=skipped` + `outputKey=''` + `pieces===1`（三者齐备），且**按 inputKey 真实后缀校验**，GLB 不能借 skipped 绕过产物键。
- **执行心跳与租约丢失**：`worker/index.mjs` 按 `leaseMs/3` 续租；产物键带 `leaseToken` 做**执行批次隔离**（旧批次即使上传成功也写不到新批次键上），写入前再断言租约，丢失即跳过 OSS 写入；`succeed()` 返回 false（409）时按失败返回，不再假成功。
- **权限收紧**：`processing_workers` 对 `upload_jobs` 的普通 PATCH 禁止改 status/租约/次数/产物键/所有者/源键（统一 `:changed = false`），只保留 `stage`/`pieces` 等维护字段；任务状态变更只能走专用路由。
- **测试**：真实 PB、**真实 processing_workers 身份**（非超管）**44/44**，覆盖：并发领取唯一赢家、非持有者续租/结算 409、heartbeat 成功与过期 409、STL 成功 + GLB skipped 拒绝 + skipped 分件数必须为 1、GLB 产物同事务同步、产物同步故障整体回滚（故障注入）、**真实 `Pb` + 本地 transport 的 `runOnce` 端到端加工**、租约丢失期间不写 OSS 且不假成功、**常驻周期回收（先确认未过期不回收、再让租约过期由 mainLoop 自行回收）**、**在途上传跨租约（旧批次 PUT 延迟结束 → 产物键隔离、旧结算 409、正式 processedKey 始终指向新批次）**、真实 `Pb.reclaimStale` 205 过期 + 3 有效混合、管理员重试预算、普通 PATCH 绕过被拒。
- **遗留技术债（不扩大本轮范围）**：旧执行批次在被回收后仍可能留下自己的孤儿产物对象（键名带 leaseToken 已保证不覆盖正式产物）；需要按"upload_jobs.outputKey 集合与桶内 `.processed.*` 对象做差集"的运维清理任务，另批处理。

## 未发布 · V3.1.3 P2 第二批：AI 额度请求级幂等与结算一致性

**审查结论（改动前）**：`agent_usage_daily` 只有按日聚合，没有"这次请求是否已经扣过/记过"的锚点；`consume` 只按 `e.auth` 自增，`tokens` 两条 `UPDATE` 不在事务里且日期用"结算时刻"（跨零点会写到第二天的空行），`reportUsage` 还是 fire-and-forget —— 客户端重试、双击、SSE 重连都会重复扣额度/重复记 token，中途失败还可能个人行与全局行不一致。

- **请求级幂等锚点**：新增迁移 `1798100000_agent_usage_requests`（`UNIQUE(ownerId, requestId)`，规则全 null 的服务端账本）。
- **consume 只扣一次**：事务内 `INSERT ... ON CONFLICT DO NOTHING`，`rowsAffected=0` 即重复请求，原样返回首次 `remaining`（不再自增个人/全局）。
- **tokens 只结算一次**：先条件更新 `state: reserved→settled`，并发/重复结算只有一个赢家；赢家在同一事务里把 token/错误/中断/首字用时 UPSERT 进个人 + 全局日账本。
- **事务一致性**：结算的请求行状态与两行日账本在同一 `runInTransaction` 内；日账本用 UPSERT 兜底缺失行，日期取**请求行自己的 `date`**（跨零点不再写错行）。
- **结算策略**：额度在请求开始扣（每问一次算一次）；结算按实际用量，失败/中断/超时同样落状态与已产生 token；`chat` 路由改为 `await reportUsage(...)` 并记录未成功（请求行可能仍为 `reserved`，留待对账）；未知 requestId 结算直接 400。
- **P1 复审：重复请求不再跑模型**：`consume` 的 `duplicate` 在 chat 路由被消费——同 requestId 直接 409 `duplicate_request`，不建会话/消息、不调 provider、不涨亲密度；新增 chat 路由级测试（6 例）验证"不跑模型 / 不写消息 / 不加亲密度"。
- **P2 复审：提前退出必须结算**：建会话失败、历史读取失败、user 消息落库失败等"额度已扣、还没进流"的路径统一走 `settleEarly`，把 `error|reason` 写进请求行，不再永久停在 `reserved`。
- **P2 复审：未知用量 ≠ 零消耗**：chat 路由记录是否收到过 provider 的 `usage` 事件，`usageKnown=false` 时结算标记 `|usage=unknown`；异常/中断退出不会伪装成"真实 0 token"。
- **P2 复审：事务中途故障注入**：`agent.pb.js` 增加仅测试环境生效的 `LEMO_FAULT_AGENT_SETTLE=global` 注入点（`$app.store` 一次性触发），真 PB 用例验证"个人行已写、全局行失败 → 请求行/个人/全局全部回滚；故障解除后重试成功且只记一次"。
- **P3**：结算超时日志改为"可能已提交也可能未提交，留待对账"；`reserved` 超时对账与待结算数据持久化登记为后续技术债（本批不做）。
- **三次复审：用量完整性改三态**：`known:boolean` 升级为 `complete / partial / unknown`，按**每一轮 provider 调用**统计——全部轮次都拿到 usage 才是 complete；拿到过但有轮次缺失（异常或正常结束却没给 usage）是 partial；一次都没拿到是 unknown。三态贯穿 `orchestrator → chat → quota → PB settleStatus`（unknown/partial 分别落 `|usage=unknown`、`|usage=partial`）。`provider 没产生任何事件就抛错` 按 unknown 处理（不能认定模型未执行）；只有显式"调用模型前失败"（provider 未就绪）才记 complete 0/0。任何异常路径仍先 yield usage，保留异常前已累计 token。
- **三次复审：`remaining` 校验收紧**：必须 `Number.isSafeInteger` 且 `>= -1`（-1 是管理员无限额度的哨兵），否则按 `unreachable` 处理。
- **二次复审：`consumeQuota` 严格校验 200**：缺 `ok`/`remaining`（非有限数字）/`duplicate`（非布尔）或 JSON 解析失败，一律按 `unreachable` 处理——不扣额度就不跑模型。
- **二次复审：提前退出结算可观测**：`settleEarly` 检查 `reportUsage` 返回值，失败时记录 `requestId` 与失败阶段，不再断言事务一定未提交。
- **测试**：`tests/hooks/agent-usage.test.ts` 18 例；`tests/lib/agent-orchestrator.test.ts` 8 例（新增 5 条真实编排器用量语义）；`tests/lib/agent-chat-idempotency.test.ts` 6 例；`tests/lib/agent-quota.test.ts` 8 例（新增结构异常/JSON 解析失败）；`community.integration.mjs` 真 PB **30/30**。

## 未发布 · 安全整改 PR1：身份归属与封禁边界（R-02/R-03/R-04/R-05）

- **六个历史集合归属收口**：posts / owned_models / virtual_collectibles / collection_sets / build_sessions / user_interactions 的 createRule 从“任意登录用户”收紧为 `authorId/ownerId = @request.auth.id`；新增 Request 钩子覆盖 authorId/ownerId，collection_sets.ownerHandle 由当前用户实时派生，更新侧回滚归属，防止冒名发帖、伪造点赞、往他人展柜/收藏集/构建进度注入内容。
- **封禁与账号生命周期分离**：新增 `user_sanctions` 管理集合；封禁时轮换 `users.tokenKey` 使旧 JWT 立即失效，并写入处罚记录；解封只关闭 active 不清历史；封禁期禁止自删；注册侧按 active handle 拒绝复活。
- **数据库层封禁兜底**：迁移为 20 张用户内容表加 `BEFORE INSERT` 触发器，owner/author/sender/reporter 处于封禁期时在 SQLite 层拒绝；既有封禁用户回填处罚记录并轮换 tokenKey。
- **R-06/R-25 注册闸门 fail-closed**：`LEMO_SECURITY_STRICT=1` 且 `TURNSTILE_SECRET` 为空/占位符时拒绝注册（503），不再静默降级。
- **测试**：hooks 单测新增/更新 88 例；迁移演练（全新库 + #91 存量升级）通过；隔离 PB 动态验证冒名/伪造归属/封禁重注册均被拒。完整修复报告待 PR2/PR3 合并后统一输出。

## 未发布 · V3.1.2 P2 第一批：身份隔离收口

- **`BlockButton` 四态分离 + 关系态归属**：认证初始化（禁用）/ 游客（可点→跳登录）/ 离线（可点→info）/ 已登录（关系查询中禁用）。关系态存成 `{owner,target,value}`，**渲染时**校验 owner+target 归属，换号或换目标后旧结果自动失效，不依赖 effect 时序；状态查询与写操作分闸，写操作优先。
- **`/me/blocks` 待确认项双重校验**：`pending` 渲染层按 `blockerId === myId` 过滤；`confirm()` 除 owner 外还比对「当前 pending 是否仍是发起时那条记录」，同账号下旧 confirm 也不会关闭后来打开的新弹层；`useBlocks.unblock` 拒绝 `row.blockerId !== owner` 的行。
- **`useReports` 统计按 owner 派生**：`counts` 与筛选列表都只从 `reporterId === myId` 的记录派生，混入他人数据时统计不跟着变大，登出即归零。
- **`unblockUser` 区分 404 与真实异常**：以前 `getFirstListItem` 的任何异常都被当成"查无=本就未拉黑"静默成功；现在只有 404 走幂等成功，500/429/网络错误上抛，UI 能显示真因。
- **渲染层 owner 校验**：`BlocksLoader` 按 `blockerId === myId`、`ReportsLoader` 按 `reporterId === myId` 再过滤一次；`ReportDetailSheet` 拿到不属于当前会话的记录时直接按"关闭"渲染。即使 hook 因任何原因交来别人的数据，也不会画到屏上。
- **测试**：组件级回归 **25 例**（happy-dom + Testing Library），覆盖游客跳登录、离线 info、认证初始化禁用、换号清场、A 已拉黑/B 未拉黑时未知态禁点、同账号换目标不被旧查询污染、B 新操作不被 A 的旧请求清 busy、A 的弹层残留/B 不可确认、同账号旧 confirm 不关新弹层、混入他人举报时列表/详情/统计不含他人；`unblockUser` 补 404/500/429。所有 deferred 都在 `act` 内结算后再断言，避免"未刷新就通过"的假绿。
- **测试工具链**：devDependencies 增加 `@testing-library/react`、`happy-dom`、`@vitejs/plugin-react`；`vitest.config.mts` 加 react 插件并纳入 `tests/**/*.test.tsx`（tsconfig 为 Next 保留 `jsx:"preserve"`，测试侧必须显式转 JSX）。运行时依赖零新增。

## 未发布 · V3.1.1 权限守卫失败即拒（第二轮审查整改 ④）

- **`guard.pb.js` 的特权字段保护不再"出错就放行"**：原来整段回滚包在一个 `try` 里，`original()` 读不到或 `set()` 抛错就 `e.next()` 放行——正好是提权探针要构造的窗口（改 `isAdmin` 的同时让回滚失败，越权值原样落库）。现在：
  - update：取不到 DB 原值、或 handle/特权字段回滚失败 → `ApiError(503)` 拒绝且不续链；
  - create：`isAdmin/official/verified/isBanned` 压默认值失败、或事件缺 record → 同样 503 拒绝；
  - 敏感词检查保持独立 `try` + 放行（内容审核不是权限边界，与 moderation 同口径），失败只记日志。
- 测试：`tests/hooks/guard.test.ts` 新增 4 例（original 抛错、回滚 set 抛错、缺 record、create 压值失败），harness 补 `ApiError` mock；断言 503 + `nextCount()===0`。

## 未发布 · V3.1.1 身份隔离（第二轮审查整改 ⑤）

- **登出/换号不再把上一个账号的私密列表写回**：`useBlocks` / `useReports` 原来只在"开始新请求"时递增序号，登出分支直接 `return` —— 在途响应回来时序号仍相等，会把旧账号的黑名单/举报记录写回并置 `ready`。现在两处都显式 `invalidate()` 在途请求。
- **身份一变立即清场（不等网络）**：`useAuth` 在 `authStore.onChange` 触发的**当下**就把 `user` 清空——登出直接落"已就绪·未登录"、换号落"加载中"，两个列表 hook 依据 `myId` 变化立刻清空列表与 busy 态，详情/确认弹层同步关闭。之前要等 `remoteBoot()+getCurrentUser()` 两个 await 回来才更新，慢网下旧账号数据会一直挂在屏上。同账号普通刷新不清场。
- **写操作按会话隔离**：`useBlocks.unblock()` 绑定发起时的 owner + 独立操作令牌——换号后旧请求的成功 toast、失败回滚、busy 复位一律丢弃，A 的记录不会被回滚插进 B 的列表；列表刷新也不会把进行中的解除判成过期。
- **解除/拉黑接口校验身份**：`unblockUser(blockedId, expectedOwnerId?)` / `blockUser(blockedId, expectedOwnerId?)` 在 `await remoteBoot()` 之后、以及删除/创建之前各校一次；调用方（useBlocks、BlockButton、ChatPane）传入发起时的账号。同一浏览器的跨会话误操作从此会以「登录状态已变化，请重新操作」中止。
- **私密弹层随身份清空**：`/me/reports` 详情弹层、`/me/blocks` 解除确认面板都在 `myId` 变化时关闭。
- 测试：`requestGate` 4 例、`clearedForIdentityChange` 4 例、`unblockUser` 真实调用链 5 例（调用前换号 / 查询期间换号 / 同身份正常删 / 查无幂等 / 旧调用方兼容）。

**P2 技术债（2026-12-06 复审登记；同日由 PR #86 全部关闭）**

- ✅ `BlockButton` 异步状态与会话隔离 —— 关系态改为 `{owner,target,value}` 并在渲染时校验归属，按钮四态分离（初始化/游客/离线/已登录），写操作绑定发起时身份与目标；换号或换目标后旧查询、旧回调一律失效（#86）。
- ✅ `unblockUser` 区分 404 与真实查询异常 —— 仅 `status === 404` 走幂等成功，500/429/网络错误上抛交 UI 显示真因（#86）。
- ✅ 私密列表与弹层增加渲染层 owner 校验 —— `BlocksLoader` 按 `blockerId`、`ReportsLoader` 按 `reporterId`、`ReportDetailSheet` 按 `reporterId` 再校验一次，hook 漏清场也不会画到屏上；`/me/blocks` 的待确认项另做「记录 id 仍是发起时那条」校验（#86）。

## 未发布 · V3.1.1 安全止血包（第二轮审查整改 ②）

- **私信发送路由补齐封禁与敏感词**：`POST /api/lemo/messages/send` 用 `e.app.save()` 直写，不经过 `onRecordCreateRequest`，此前只镜像了拉黑校验——封禁兜底（旧 token 直写洞）与私信敏感词都没生效，等于"新通道比旧通道少两道闸"。现在按 moderation 同口径补上：`isBanned`+`bannedUntil` 未到期拒绝（isAdmin 豁免、到期自动放行）、`sensitive_words` 命中拒绝（超管豁免）。
- **权限边界失败即拒（二次审查）**：封禁判定异常、拉黑查询异常一律 503「暂时无法校验发送权限」，不再"读不到就照发"。拉黑查询改用 `findRecordsByFilter`：查无返回空数组（真·未拉黑），只有数据库异常才 throw——把"未拉黑"与"查不动"分开，不靠异常文案猜。
- 测试：`tests/hooks/messages.test.ts` 新增 8 例（未到期封禁拒绝、到期/管理员放行、敏感词拒绝且不建行、超管豁免、词表异常放行+日志、封禁异常拒绝、拉黑异常拒绝、空数组正常发送）；`tests/pocketbase/community.integration.mjs` 新增**真 PB** 用例：旧 token 被封禁后发送被拒、词表命中被拒、解封后恢复。
- 词表读取失败仍放行（与 moderation 同口径：词表读不到=全站已瘫，不能因审核断路），但这一条已明确写进注释，不再混同于权限边界。
- 遗留（下一批）：管理员 `hide` 路由仍可不带举报关联直接双端软删，与 `message-context` 的审计闸门口径不一致，待产品确认是"运营处置"还是"必须举报驱动"后再收口。

## 未发布 · V3.1.1 安全止血包（第二轮审查整改 ③）

- **AI 额度路由不再信任任何已登录调用方**：`POST /api/lemo/agent/usage` 原来只判 `e.auth`，而浏览器持用户 token 直连 PB（:8090 本来就对浏览器开放）同样能过身份判定——一个账号点 N 次就能把自己的日额度刷空，多个账号可把 `_global` 哨兵行打到全站日上限，小乐对正常用户变成"今日全站额度已用完"。现在 web 服务端调 PB 时带 `X-Lemo-Internal-Key`（值 = `LEMO_INTERNAL_SECRET`，只有 web/PB 两个容器 env 有），PB 侧 `sha256` 等长比较后放行。
- **请求头读法按真实 PB 修正（二次审查，实测）**：`e.requestInfo().headers` 的键被规范化成**小写下划线**（`x_lemo_internal_key`），不是原始 `X-Lemo-Internal-Key`——按原写法配了密钥会让**合法请求全部 401**。现在优先 `e.request.header.get("X-Lemo-Internal-Key")`，再兜下划线/连字符两种拼写；mock harness 也改成同形（`request.header.get` + 下划线 map），并补一条**真 PB 集成用例**锁住它。
- **未配置密钥改为失败即拒**：`LEMO_INTERNAL_SECRET` 为空时额度路由直接 503，只有显式 `LEMO_INTERNAL_ALLOW_OPEN=1`（本地开关，已写进 `.env.example`）才恢复旧行为——生产漏配不再静默退回"谁都能刷"。
- 改动面：`backend/pb_hooks/agent.pb.js`、`src/lib/agent/quota.ts`（consume/tokens 两条都带头）、`docker-compose.yml`（两服务同值透传 + 本地开关）、`.env.example`/`.env.production.example`、`tests/hooks/_harness.ts`（env / headers / 请求头规范化）、`tests/hooks/agent-usage.test.ts`（+5 例）、`tests/pocketbase/{instance.mjs,community.integration.mjs}`（第二实例带密钥启动，真 PB 验 401/200/tokens）。
- 未做（需要单独设计）：请求级幂等（同一次模型调用重复记账）与"额度由真实用量结算"。本轮先把"谁能调用"这个信任边界关上，幂等/结算涉及 chat 流式路由改造，留 PR B2。恒定时间比较也未做——sha256 已抹平长度，JSON 走的 JSVM 字符串比较无稳定时序语义，收益低于改造面。

## 未发布 · V3.1.1 安全止血包（第二轮审查整改 ①）

- **修掉一个真开放重定向（两处）**：`safeReturnPath` 原来只挡 `//` 与 `:`，`/\evil.com`、`/\t/evil.com` 都能通过——WHATWG 把反斜杠当斜杠、丢弃制表符，`new URL()` 出来的 origin 已是外站，而 Next 15 App Router 对跨源 href 走 `handleExternalUrl → location.assign`，等于登录成功后硬跳走。现在改为**解析后同源校验** + 显式拒反斜杠；二次审查又补一刀：点段折叠后 pathname 仍可能是 `//host`（`/a/..//example.com`、`/.//example.com`、`/%2e//example.com`），返回值必须再拒一次双斜杠，否则二次解析成协议相对地址。用例补 `%2F%5C`、`%2F%09`、`%2F%0A` 与三组点段折叠（tests/lib/auth-flow.test.ts）。
- **异地备份不再假报成功**：`backup` 容器原来不判 `rclone copy` 退出码，失败也打印 `Done`，而运维文档教人"看 Done 日志"当证据。现在任一步失败即 `BACKUP_FAILED` + `exit 1`（由 `restart: unless-stopped` 重试）；成功时间先写临时文件再 `mv`，**落盘成功后才打印 `BACKUP_OK`**。首次启动仍等 1800s 让 PB 跑稳，但 `.started` 落卷——崩溃重启不再重复干等。最近成功时间在卷 `backup_state` 的 `/state/last-success`；镜像从 `rclone/rclone:latest` 固定到 `1.76.0`。
- **设计师列表不再永久卡「加载中」**：换关键词/排序时补 `setLoadingMore(false)`——旧请求的 `finally` 因 seq 变化被跳过，原来没人复位该状态，按钮被隐藏后列表再也翻不动。
- **播放接口错误分档**：`play-url` 把 PB 的 429/5xx 折成 404「改件不存在或不可见」，用户读作"作品被删"；改为 503「后端暂不可达」，与文件头自述的四档契约一致。
- 文档：OPERATIONS §四「验证备份在跑」、DEPLOY 异地备份段同步新口径；LESSONS §二 追加「回跳路径只做字符串前缀检查 = 假防护」。

## 未发布 · V3.1 指南 35 运营后台

- `/admin` 首屏按概念图改为**待办优先的台账**：三指标（待处理 / 待核实 / 今日完成）+ 五个待办事项（举报审核带待处理角标、内容巡查、用户管理、公告管理、敏感词管理）+ 免责句「管理操作以服务器权限与最新记录为准。」。
- 指标全部来自真实 count-only 查询（待处理举报 / 待审组织认领 / 今日已处置举报，UTC 日界与趋势图一致）；**取不到显示「—」而不是 0**，不拿未知冒充没有。
- 剩下的七个既有面板不隐藏，收进「全部功能」区；点任一入口进入单任务面板，顶部「返回台账」退回（返回即重挂、指标自动刷新）。
- 桌面端原有十二页签导航被台账取代（同一批面板，只是入口从横排页签换成待办清单 + 全部功能）。
- 分层：`features/admin/{AdminHome.tsx,adminHomeModel.ts}` + 专用 `admin-home.css`；新 API `getAdminHomeMetrics()`（admin/home.ts，3 路 count-only 并行）；纯函数 `tests/lib/admin-home.test.ts` 10 例。

## 未发布 · V3.1 指南 34 我的举报记录

- `/me/reports` 按概念图重排：三个等分筛选 tab（全部 / 处理中 / 已处理，选中红下划线）+ 时间倒序清单（标题 + 状态胶囊 / 「日期 · 类型」/ 可公开结论，行间发丝线），不再是面板卡片。
- 状态文案分三态（处理中 / 已处理 / 未成立），文案与颜色双通道区分；「已处理」筛选含「已处置」与「未成立」两类终态。
- 结论只取**举报者可见**的 `resultNote`，无结论时按状态给统一说明；**不回落到举报人自己的补充说明**冒充平台结论，也不展示 handlerId 等内部审核字段。
- 点整行进详情面板：对象 / 原因 / 提交时间 / 状态 / 我的补充说明 / 处理结论；内容已删也能读结论（无现场时不给假跳转）。
- 加载失败不再伪装成空列表：新增 `getMyReportsStrict()`（不吞异常）→ `ErrorBox` +「重新加载」；空态按筛选区分（「没有处理中的举报」≠「还没提交过举报」）。
- 分层：`features/reports/{useReports,ReportsLoader,ReportList,ReportDetailSheet,reportsModel}` + 专用 `reports.css`；纯函数 `tests/lib/reports.test.ts` 9 例；真 PB 集成补「举报记录只对本人可读」用例。

## 未发布 · V3.1 指南 33 黑名单

- `/me/blocks` 按概念图重排为低频清单：顶部浅灰说明条（作用范围一句话）+ 清单行（头像、昵称、「已加入黑名单」、右侧白底红描边「解除」胶囊，行间发丝线），不再是面板卡片。
- 「解除」改为先弹确认面板（说明「对方可重新发私信、拉黑期间历史对话不恢复」），确认后才调接口；失败回滚把原行插回原位置，不静默丢记录。
- 接口失败不再伪装成空列表：新增 `getMyBlocksStrict()`（不吞异常），失败落 `ErrorBox` +「重新加载」；离线/未登录仍按「没数据」处理，不误导点重试。
- 分层：`features/blocks/{useBlocks,BlocksLoader,BlockList,UnblockConfirmSheet,blocksModel}` + 专用 `blocks.css`；纯函数 `tests/lib/blocks.test.ts` 7 例；真 PB 集成补「黑名单列表只返回本人发起的拉黑，被拉黑方查不到对方记录」用例。
- 不变：仅本人可访问、被拉黑方 200-空反枚举、私信开关关闭时整页空态与 /me 入口同步隐藏。

## 未发布 · V3.1 指南 31/32 登录注册与邮箱验证

- `/login` 按概念图重排：居中品牌块（LEMO 乐模 + 「记录你的模型生活」）、登录/注册两个等分 tab（选中红下划线）、单列字段、整宽主按钮、底部「注册时邮箱选填」说明；顶栏随 tab 切换「登录 / 注册」。
- 登录表单补密码显隐（热区 ≥44px）与「忘记密码？」轻量面板：走 PB `requestPasswordReset`，后端未开通邮件时如实提示联系管理员，不假装已发送。
- 注册表单保留 Turnstile 与一次性 token 重挂逻辑，字段与校验规则不变；邮箱仍为选填。
- `/verify` 按概念图重排为居中状态布局，落态从三态拆成四态（确认中 / 成功 / 链接失效 / 网络失败）：确认中不显示成功；一次性链接重复打开与参数被截断区分解释；网络失败可重试而非谎报过期；失效态提供「重发验证邮件」。页面不渲染 token。
- 上述判定与文案抽成 `src/features/auth/authFlow.ts` 纯函数（回跳安全、错误映射、落态与文案），新增 `tests/lib/auth-flow.test.ts` 9 例；新增专用样式 `src/styles/components/auth.css`。
- `/login`、`/verify` 加入 `fullscreenExactRoutes`（概念图无底部导航）。

## 未发布 · V3.1 指南 30 3D 拼装工作台

- 工作台重新组织层级：主视窗改为暖灰圆角卡片，查看器只留「当前视图」角标、右上竖排视图开关（全板件总览 / 水口标记）与底部手势提示，模型不再被控制条与总览按钮挤压。
- 视窗下方改为单行步骤区：步骤标题 + 「第 N / M 步」、细进度条（仍可拖动跳转并恢复快照）、上一/主按钮（安装零件或播放暂停）/下一三列，快速·自由·跳过·速度收进次级行。
- 抽屉标签按概念图简化为「板件 / 步骤 / 工具 / 结构」；配色、爆炸、水口开关仍在工具面板内，不改能力。
- 底部抽屉支持手势换档（2026-12-05 用户令）：拖动上方把手向上依次为「展开 → 占满全屏」，向下依次为「占满 → 展开 → 收起回底边栏」；位移未过阈值不动，向下拖带阻尼防误触，标签点击操作保持不变。
- 抽屉高度改为**按档位固定**（展开 42dvh / 占满 88dvh）：切板件/步骤/工具/结构四个面板时覆盖范围保持不变，面板内容改为抽屉内部滚动。
- 新增源码锚点测试 `tests/lib/workbench-anchors.test.ts`，锁住 verify-3d 依赖的 aria-label 文案。

## 未发布 · V3.1 指南 04 设计师索引

- 新增 `/designers` 设计师索引：搜索（设计师/工作室）、三种排序（推荐/官方认证优先；最新；作品数）、分页加载。
- 每位设计师一行：头像在左、名称与「简介 · N 件作品」概览、右侧关注（本人显示编辑资料）；下方三格代表作，点图进作品详情，点头像/名称进公开主页。
- 数据只统计已发布作品（草稿与下架不计，与详情页权限同口径），无公开作品的账号不进列表；条目下缘与 02 同一套 1px 分割线（#E1E1E1）。
- 改件发现的「设计师」tab 增加「全部设计师 ›」入口；风格、空态、加载骨架与失败重试沿用既有页面。

## 未发布 · V3.1 指南 02 全局搜索

- 新增 `/search` 独立搜索页（全屏，隐藏底部导航）：顶栏返回 + 提交、五个等分 tab（综合 / 改件 / 设计师 / 笔记 / 模型）、输入防抖 300ms、提交后同步 URL。
- 综合分组：设计师（含公开作品数与代表作四图）→ 改件作品 → 笔记 → 模型，各组带「查看更多」切到对应 tab；单 tab 独立分页、竞态只接最后一次响应。
- 笔记搜索覆盖标题、摘要、作者名与标签；改件覆盖名称/简介/适配机体；设计师覆盖昵称/乐模号；模型覆盖名称/系列/品类。
- 无输入只显示本机搜索历史（可清空），热门词无真实数据不渲染；无结果保留关键词并可清除；失败可重试；返回保留查询、分类与滚动位。

## 未发布 · V3.1 指南 07/11/12 官方主页与藏品/收藏集详情

- 官方主页按指南重排：封面与机构头像位、身份与认证徽章、真实动态/公告计数，认证来源说明可展开查看。
- 内容区改为「全部动态 / 公告」tab，动态复用首页帖子行；「活动」tab 依赖活动类型数据，本批不放假入口。
- 藏品分享详情补齐作者行、实物图集、「使用的改件」与页尾回展柜；本人可见编辑入口。
- 新增公开「制作说明」字段（迁移 `1798000000`），与私密备注、制作日志分开；展柜添加/编辑表单可填写，公开展品页展示。
- 公开收藏集补齐作者行与分享入口；失效引用的局部提示沿用现有渲染器。
- 版式按概念图 1:1 对齐：官方主页深色首字头像压封面、两列真实计数、三个文字 tab（活动给诚实空态）、动态行改「缩略图 + 标题 + 日期·类型」、顶栏分享；藏品详情作者行置顶（右侧进柜箭头）、图集改横向轮播 + 圆点、标题下接公开制作说明、改件行加缩略图、底部整宽回柜按钮、本人编辑收进顶栏；公开收藏集标题下作者行显示「N 件藏品 · 公开收藏集」与进柜箭头。
- 三页抽出专用 CSS（`official.css` / `collectible.css`）并接入 `components.css`，页面内联样式清零；三页各加 `loading.tsx` 首屏骨架。
- 藏品主图与图集接入 Lightbox：列表只加载缩略图，点开才请求原图，落实指南 11「图片按需加载原图」。
- PocketBase 集成测试补公开制作说明的读写隔离、公开收藏集游客可读与非作者不可改写两组用例。

## 未发布 · V3.1 指南 03 改件发现

- `/mod-parts` 从 308 跳转恢复为独立发现页：搜索、全部作品 / 3D 体验 / 图文展示三档互斥筛选、品类叠加与分页加载。
- 3D 体验只列真能预览的作品（与详情页同一判据），图文展示为无模型文件的作品；列表不请求模型文件。加载失败保留旧内容并可重试，返回列表保留筛选与滚动位置。
- 底部栏第二位由「预拼装」改为「改件」；预拼装型号列表仍可从工具箱「3D 预拼装」入口与旧链接直达。
- 版式按概念图 1:1 对齐：四个文字 tab（全部作品 / 3D 体验 / 图文展示 / 设计师）等分页面宽度、选中红下划线；品类改浅粉胶囊；卡片类型标签与点赞数移入作者行；底栏改件项沿用原「预拼装」三维方块图标，中央上传按钮去掉向外发散的红色光晕。
- 设计师 tab 落到真实数据：按公开作品数聚合并降序（无公开作品不进列表），头像/昵称进公开主页；完整设计师索引页仍属指南 04。
- 分层对齐既有页面：页面容器只做门控/分支，筛选区与作品网格拆子组件，数据与返回保持抽 `useModPartDiscovery`（快照解析为纯函数并带单测）；首屏改骨架屏，专用样式进 `modparts-discovery.css`。


## 未发布 · V3.1 指南 29 预拼装型号列表

- `/build` 默认展示品牌型号，提供搜索、品类筛选与收藏；有未完成存档时先显示「继续上次拼装」卡，点卡直接回到上次进度。
- 改件不再与型号混排；旧 `?lib=改件` 深链仍落到原列表。返回列表保留当前品类与滚动位置。
- 型号卡片的验证状态、步数与进度使用真实数据；收藏星标与卡片跳转分离，星标热区不少于 44 像素。

## 未发布 · 小乐：能力边界诚实化与额度记账修正

- 提示词不再承诺尚未实现的站内检索与计划写入，改为如实说明「读不到站内模型、改件、帖子、展柜和进度」，避免模型在无工具可用时编造型号与适配关系。
- 页面上下文落地：桌宠跳转前记下入口页，客户端只上报白名单路由与对象 id，资源名由服务端按 id 重查并按行级权限过滤（未发布对象自然查不到），客户端字符串不进 system。
- 额度改为先校验会话归属再扣：会话不属于本人（404）时不再白扣一次额度；新会话在额度通过后才创建，避免留下空会话。
- 全局日额度改用 `ownerId="_global"` 哨兵行原子自增，取代原先「取当天前 1000 行求和」的静默失真；token 记账同步写个人行与哨兵行。管理员仍计入全局消耗，只是不判上限。
- 新增观测列（迁移 1797900000）：`agent_usage_daily` 加 `errorCount`、`abortedCount`、`firstTokenMsSum` 与 `date` 索引，按日聚合成功率与平均首 token 延迟；失败和用户中断的请求也记账，不再只统计成功回合。
- 颜文字清单收口到 `src/lib/agent/kaomoji.ts` 单一真相源，提示词与服务端清洗共用，避免改一处忘另一处。
- 桌宠表情图分两档预载：首屏只 `idle`，1.5 秒后补 `greet/happy`，其余等首次接触再取（原为无条件预载 7 张约 342KB）。
- 新增《小乐 Agent 路线图》可执行版 `docs/planning/AGENT-ROADMAP.md`（A–E 阶段逐条状态、实现约束、现行预算），原 docx 转为历史归档。

## 未发布 · V3.1 指南 27 通知中心

- 通知按日期分组，支持按赞与收藏、新增关注、评论回复查看。保留失效目标的通知记录并说明状态。
- 通知由用户主动标记全部已读，列表和徽标读取同一服务端游标。新通知到达时提示查看，不移动当前阅读位置。

## 未发布 · 发版前缺陷修复

- 改件发布页的「去登录」改用 `returnTo`，登录成功后回到投稿页。
- 笔记管理与草稿箱按列表行 id 绑定记录；同一旧 ID 存在多条记录时拒绝改写/删除并明确提示，先前的实现可能操作错行。
- 创作数据看板按当前账号隔离缓存与在途结果，换号或登出后不再显示上一账号的统计。
- 公开展柜私有字段钩子补离线契约测试（游客/其他账号不可读，本人与超管可读）。

## 未发布 · V3.1 指南 28 模型工具箱

- 工具箱首屏提供预拼装型号库、工作台工具和实用计算入口。比例、稀释与颜色工具仍可在本页使用，制作清单仅展示规划状态。
- 预拼装使用已有模型的静态预览图。小乐助手入口按运行配置显示。

## 未发布 · 点赞收藏稳定性与按压反馈

- 点赞和取消点赞时保留计数位置，移除改件爱心的跳动和粒子效果。评论热度排序在用户主动重排时才按新点赞数更新。
- 笔记、改件和预拼装型号使用同款黄色收藏星标，切换时图标和计数保持位置。
- 按钮按下时轻微收缩并改变文字或图标颜色，保留背景与阴影。规则已纳入 UI 规范。

## 未发布 · V3.1 指南 23 我的喜欢

- 「我的喜欢」按笔记与改件分类，沿用双列作品卡，标明失效与加载失败。
- 管理模式支持批量取消喜欢，立即移出条目，失败后恢复显示并保留原有喜欢状态。

## 未发布 · 公开展柜隐私加固

- 实体藏品的入手价、备注和制作日志默认在 PocketBase 隐藏，公开展示和照片继续可访问。本人可正常读取、编辑及单独更新照片。

## 未发布 · V3.1 指南 26 私信会话

- 顶栏展示对方名称与会话操作。气泡按时间分组，输入区随软键盘避让，中文输入法确认候选词时不会发送。
- 翻阅旧消息时保留位置，新消息提供跳转提示。发送失败保留原文，同文重试沿用原请求标识，实时回包与补拉按消息 ID 去重。

## 未发布 · V3.1 指南 22 我的收藏

- 我的收藏统一展示笔记、改件和保存在本机的模型收藏，支持按类型或关键词查找，返回列表时恢复筛选与位置。
- 管理模式可取消收藏。区分失效条目和读取失败，笔记未同步的操作保留本机并可重试。

## 未发布 · V3.1 指南 24 关注与粉丝

- 关注和粉丝列表支持用户名、乐模号与简介搜索，显示互关状态。关注操作只锁定对应行，成功后同步列表人数。
- 个人关系列表按当前登录身份读取，隐藏本人已拉黑和已注销账号，读取失败可以重试。

## 未发布 · V3.1 指南 25 私信列表

- 私信会话用分割线区隔，保留头像、摘要、时间与未读提示。通知仍在同一入口中切换。
- 服务端按会话聚合全部未读并分页。断线恢复后重新同步，读取失败保留当前页面里最近加载的会话。
## 未发布 · V3.1 指南 20 我的帖子

- 「我的笔记」按真实发布状态和更新时间展示本人内容，提供搜索、发布状态筛选及发布入口。
- 编辑、重提和删除集中到更多操作。读取失败可重试，删除二次确认，返回列表恢复筛选与位置。
- 编辑时若原稿已删除，拦截保存并保留表单内容。

## 未发布 · V3.1 指南 21 草稿箱

- 草稿箱提供笔记和改件分类，区分本机快照、未提交稿、退回稿和待审稿，保留本机藏品与收藏集表单入口。
- 账号草稿按当前身份查询，读取失败可重试。改件可按原 ID 继续编辑，未上传的笔记图片提示重新选择。
- 删除账号笔记时保留本机快照，发布页可恢复仅修改了发布位置、分类或封面样式的快照。
- 草稿箱标题、正文和操作按钮各缩小一档，触屏操作热区保留 44 像素。

## 未发布 · V3.1 指南 18 创作者数据看板

- 按近 7 天、近 30 天和全部查看真实跳店、下载点击及 3D 体验。趋势与汇总使用同一批 UTC 日表记录，累计日人次与次数分别展示。
- 事件趋势默认用折线图，可切换柱状图。折线按实际时间间隔显示，缺失时段留空。
- 作品转让后，事件上报响应隐藏仍归前作者的当日精确计数。
- 作品表现区可进入原作品，图文条目只展示适用指标。加载失败提供重试，尚未采集的浏览数据不进入看板。

## 未发布 · V3.1 指南 14 编辑资料

- 头像预览居中，支持裁切静态头像，个人资料按基本资料、地区与隐私、主页封面分组，保存放在顶栏。
- 文字、头像、封面分别确认保存状态，重试只提交尚未保存的改动，退出时检测未保存内容。

## 未发布 · V3.1 指南 19 模型摆位编辑

- 放大模型视窗，分别调节位置、旋转与缩放。视角复位只影响相机，摆位可恢复默认值或撤销未保存的调整。
- 保存以服务端回传为准。缺少模型时提示返回投稿，加载失败时保留效果图并提供重试，编辑前先校验作者归属。

## 未发布 · V3.1 指南 17 我的投稿

- 「我的投稿」加入状态筛选和作品搜索，独立展示发布状态与 3D 文件能力，补传、摆位、撤回和删除归入每条作品的更多操作。
- 投稿读取失败保留上一次成功结果并提供重试。上架与撤回携带作品版本，避免覆盖其他窗口的修改。
- 创作者中心的改件统计进入「我的投稿」对应筛选，草稿箱入口独立显示。

## 未发布 · V3.1 指南 16 发布改件

- 改件表单按作品图片、名称、简介、分类和适配、可选 3D 文件、可选店铺排列。纯图文存好图片后即可上架。
- 可在原作品补传模型文件。补传票据只绑定指定的本人作品，继续执行存储容量校验，绑定和入队在同一事务提交。
- 数据库在新增作品时统一检查每位作者的 20 件投稿上限，并发保存草稿也受约束。
- 关联店铺须归作品作者。已有作品保留现有购买入口，详情只展示已关联且启用的店铺。

## 未发布 · V3.1 指南 15 发布笔记

- 发布编辑页按图片、标题、正文、话题、分类排列。移动端保存与发布操作随输入键盘让位，草稿状态区分本机与服务器。
- 图片失败时保留表单，正文已写入则重试原笔记的图片或封面步骤。发布等待在途自动草稿写完再清理，以免草稿复活。

## 未发版（2026-12-03 · feat）—— 我的展柜：展示 / 管理两态（指南 08）

- **自己的展柜 `/cabinet` 默认「展示」态**：像公开展柜那样干净陈列——隐藏状态筛选、搜索、排序、布局切换、FAB、添加/编辑抽屉、新建收藏集与详情抽屉的编辑按钮；点头部「管理」才全部放出，再点「完成」收回。
- 全局「添加藏品」从跨页深链与同页入口打开时，自动切进实体藏品管理并打开抽屉。
- 头部换成与公开主页/公开展柜同一枚封面头（指南 08 与 10 共用），动作区 = 公开版 / 分享 / 管理；分区从「统计数字兼开关」改成**文字 tab + 下划线**，列数跟着分区数走（三个分区不再留第四个空位）。
- 自己的展柜统计改成能对上本页内容的四项：**实体藏品 / 虚拟收藏 / 收藏集 / 粉丝**（原来摆「作品 / 关注 / 获赞」那套公开展示指标，和自己展柜的内容对不上）。
- 公开展柜不受影响：恒展示态、无管理工具。
- 验证：`tsc` 0 / 354 测试 / `build` 过；390 CDP —— 展示态 `chips=0 / fab=false`、管理态 `chips=7 / fab=true`，按钮在「管理 ↔ 完成」间切换且 `aria-pressed` 同步；三列 tab 等分；`docW == vw`；无 console error。
## 未发版（2026-12-03 · feat）—— 主页/展柜 1:1 复刻概念图 + 可自选封面

- **新增 `users.cover`（迁移 1797600000）**：主页封面文件字段（5MB、mime 白名单剔 SVG、不做缩略图）；`deriveCoverUrl` 派生原图直链，`mapUserRow` 带出 `coverUrl`；API `uploadUserCover / clearUserCover`；编辑资料页新增「主页封面」选择器（预览、更换、移除，失败只影响封面本身并明确提示）。
- **公开主页 `/u/[handle]`（指南 09）1:1**：封面 → 头像压封面下缘 + 昵称/LEMO号/认证 → 简介 → 作品/粉丝/关注/获赞 → 关注·私信·展柜三颗按钮 → 设计师店铺轻量入口行 → 设计作品/笔记/喜欢 + 三档筛选。拉黑按指南收进页面末尾，不占首屏。
- **公开展柜 `/u/[handle]/cabinet`（指南 10）1:1**：同一张封面头 → 头像 + 昵称 + 关注胶囊 → 简介 → 四项统计（获赞改成帖子聚合真值，不再写 0）→ **分区文字 tab（设计作品/实体收藏/虚拟收藏/收藏集）+ 下划线**，替代原来「统计数字当开关」的写法。
- 两个页面共用 `ProfileCoverHeader`：同一张头两次实现必然漂移，抽成单一组件。
- 无封面时纯白头部（指南 09 异常边界），不画灰块不占位。
- 验证：`tsc` 0 / 354 测试 / `build` 过；390 CDP —— 两页封面 `358×156` 实载（naturalWidth>0）、统计 `2 作品 / 0 粉丝 / 0 关注 / 256 获赞`、公开展柜分区 tab 四项、`docW == vw`、无 console error；编辑资料页封面选择器在位。
## 未发版（2026-12-03 · feat）—— 主页与展柜按指南 09/10 重排

- **公开主页 `/u/[handle]`**：标签改为「设计作品 / 笔记 / 喜欢」，**设计作品排第一且为默认页**（无作品/无店铺时不渲染该 tab，自动落「笔记」，指南 09 异常边界）；设计作品下挂「全部作品 / 3D 体验 / 图文展示」筛选，判定复用 `canPreviewModPart`（与详情页、目录同一口径，不会出现"列表说有 3D、点进去没有"）。认证徽章统一为 `VerifyBadge`，不再各处自拼 `lm-badge--info`。
- **公开展柜 `/u/[handle]/cabinet`**：分区从三格扩到**四格「设计作品 / 实体藏品 / 虚拟收藏 / 收藏集」**，作品排第一且为默认分区（指南 10「公开展柜负责陈列」）；作品只陈列已上架公开件（`listModPartsPage` 口径恒 `status="published"`）；本页恒 `mode="public"`，**任何编辑工具都不出现**。
- 自己的展柜 `/cabinet` 不受影响：仍三格统计、默认实体收藏、FAB 与管理工具照旧（`worksCount` 不传即不渲染）。
- **补入口（用户反馈「找不到公开主页/公开展柜」）**：自己的展柜头加「公开版」按钮直达 /u/<handle>/cabinet（此前只有「分享」复制链接，看不见效果）；公开主页数据行的「TA 的展柜 ›」改为中性的「展柜 ›」（自己看自己主页时不再自称 TA）。
- 验证：`tsc` 0 / 354 测试 / `build` 过；390 CDP —— 主页 tabs「设计作品 2 / 笔记 9 / 喜欢 1」且作品默认选中、筛选三档在位；公开展柜五格统计（设计作品 2 · 实体 1 · 虚拟 2 · 收藏集 2 · 关注者 0）且作品面板默认 `display:block`、无 FAB；360/390/1280 三档 `docW == vw`，无 console error。

## 未发版（2026-12-03 · feat）—— 个人中心按指南 13 重排

- 结构：资料（头像/昵称进公开主页、显式「编辑资料」）→ 四项真实统计（笔记/粉丝/关注/获赞）→ 四个快捷入口（展柜/收藏/喜欢/消息）→ 创作者中心（已发布/草稿/近期浏览 + 我的笔记/草稿箱，按 `featureFlags.modPartsIndex` 门控）→ 账号与隐私 → 小乐与工具 → 退出登录。
- 统计一律服务端真值：加载中显示「—」而非 0；「近期浏览」指标未接入，显示「—」并加 aria-label 说明，不拿作品数冒充。
- 个人中心的「关注」和「粉丝」可分别打开对应列表。
- 创作者中心无作品时给「发布第一件改件」入口；草稿数为 0 时不显示数字（避免噪音）。
- 新增 `src/styles/components/me.css`（仅本页容器与入口块，复用现有 token，不改全站字号/配色）。
- 补入口：资料块下方新增「查看公开主页 ›」「查看公开展柜 ›」两条文字链接（44px 触达）。头像/昵称虽已可点，但「能点」不等于「看得出能点」——用户反馈找不到自己的公开主页。
- 修一个真 bug：`.lm-me__identity` / `.lm-me__creator` 的隐式网格列默认 `minmax(auto,auto)`，长简介会把整块顶到 426px → 实测 docW 458 横溢；改 `minmax(0,1fr)` + 子项 `min-width:0` 后 360/390/1280 三档均 `docW == vw`。
- 验证：tsc 0 / 354 测试 / build 过；390 CDP 无 console error、已水合，四统计与四入口齐全。

## 未发版（2026-12-03 · feat/ops）—— 评论/互动关系对账脚本

- 新增 `scripts/comment-integrity.mjs`（+ 纯逻辑 `scripts/lib/comment-integrity-core.mjs`）：体检评论关系列（`postRecord/partRecord`）、重复/缺失 `legacyId`、计数派生列漂移，默认 dry-run，`--json` 给机器读，`--snapshot` 支持离线快照。
- 工具只读对账，发现异常返回非零退出码。修复前先确认评论引用归属与并发计数口径。
- 背景：迁移 `1797500000` 回填关系列只认「legacyId 唯一命中」，歧义/孤儿/重复标识的历史行会留空（匿名不可见），计数列是触发器维护的派生值、手工 PATCH 后会持续漂移。
- 文档：`docs/OPERATIONS.md` 新增「十、互动关系对账」；`package.json` 加 `integrity:comments`。
- 验证：`tests/scripts/comment-integrity.test.ts` 6 条单测（关系缺失/歧义/孤儿/重复标识/计数漂移/缺 legacyId）；本地独立 PB（`:8091`）实跑——体检出 19 项，`--fix --rekey-duplicates --recount` 修复后复跑 0 问题。


## 未发版（2026-12-03 · docs）—— 互动关系加固经验入 LESSONS

- 新增「互动关系表四件套」条目，记录真库验收、绕 API 导入的校验职责，以及历史帖子标识歧义的处理。

## 未发布 · V3.1 清理与规范

- 小乐流式回复按字素清理 Emoji，保留型号、技术字符和公式，按提示词约定收口颜文字。
- 隐藏未接通的评论、设置和分享入口，移除废弃的改件点赞计数访问函数并刷新设计规范索引。

## 未发布 · V3.1 前端回归修复

- 关注流支持搜索与分类，各频道各自保留阅读状态。统一改件赞藏状态并补齐改件评论删除、举报、通知与重试。
- 中文输入法确认不触发评论发送，移动端评论操作可长按或用键盘打开。

## 未发布 · 真实 PocketBase 集成检查

- 在 PR 中启动与生产镜像同版本的临时数据库。验证全量迁移、账号权限、改件互动、通知和删除清理，保留现有检查。

## 未发布 · V3.1 后端安全与一致性

- 改件点赞与收藏计数随关系事务更新，保护 REST 写入的计数列，并回填历史计数及定时对账。
- 评论限定身份、目标和楼层，读取继承帖子或改件的可见性。兼容空目标类型的旧帖子评论。
- 分流改件与帖子通知及计数。硬删作品时清理评论和互动，用户硬删清理本人改件互动并保留历史内容。

## 已发版（2026-12-03 · feat/style）—— 首页四频道结构 + 改件详情 1:1 + 帖子详情小红书化（4d318bf，PR #37 / #39 / #40）

> 部署 v3 镜像外运（本地构建 + save/load）；三查 pocketbase ✓ / web ✓ / worker 首查旧镜像 ✗→force-recreate 复核 ✓（常态，§八.39/42）；PB `Server started` + `✓ 14 个业务集合齐备` / `✓ 设置注入`；web `Ready in 463ms`；`git HEAD` = 4d318bf，web 日志 0 error。
> 生产闸门：`/mod-parts/<id>` 200 且新结构渲染（3D/适配入口行、底栏点赞/收藏计数、评论区「共 N 条评论」、`scrollWidth == innerWidth`、无 console error、已水合）；首页四频道「发现/关注/论坛/官方」在位，实测从 y=700 点「论坛」仍停 700（不跳顶）；`/posts/p1` 与 `/cabinet` 无横向溢出。迁移已生效：`mod_parts.likeCount/favoriteCount` 可读、`mod_part_favorites` / `mod_part_likes` 集合存在。
> 上线顺序：先 PB 迁移（`1797100000`→`1797400000`）+ 钩子，再切 Web；本批 4 迁移由 entrypoint 自动执行。

- **首页结构（#37）**：渠道条扩到四频道（发现/关注/论坛/官方），关注流只读真实 follows；切频道不再把页面顶回顶部；分类改常驻横滑行并新增「其他」兜底分类（`tags` 为空、api 层反向匹配）。
- **改件详情（#39）**：按指南 05 概念图 1:1 复刻（大图 + 圆点、3D/适配入口行、授权/店铺/实例、评论区、固定互动栏）；补收藏/点赞/评论分流/计数四项后端（迁移 + 钩子，计数走原子 SQL）。
- **帖子详情（#40）**：移动端小红书化排版与评论区（`PostComment.location` / `Post.favorites` 前端先行字段）。
- 详细条目见下方两条「已发版」小节（原「待发版/未发版」在本批已落地）。

## 已发版（2026-12-03 · feat/style）—— 帖子详情移动端 1:1 小红书排版（评论区前端先行）（4d318bf，PR #40）

> 手机端按用户提供的三张小红书截图重做帖子详情与评论区；桌面 ≥960 仍保持原 B 站/贴吧语言（CSS 还原，DOM 共用）。后端未就绪的能力只做前端入口并给「即将上线」提示，全部登记在 `docs/planning/TODO.md` §0。

- **顶栏**：作者头像 36、名字 16、红描边「关注」胶囊；右侧只留小红书外发箭头。分享箭头拉起「分享至」底部抽屉——邀请好友 / 微信好友 / 朋友圈 / QQ好友 / QQ空间 + 私信好友 / 复制链接 / 生成分享图 / 举报（本人帖换成编辑、删除），移动端隐藏右上 ⋮；桌面端仍是一点复制 + ⋮ 菜单。
- **分享抽屉**：仿截图的两行圆形入口，标题居中、右上关闭、底部安全区；微信/QQ 无 SDK，点击先复制链接并提示去对应 App 粘贴；举报直接接现有 `ReportSheet`，本人帖删除复用 `deletePost` 确认流。顶栏分享键改为直立箭头 + 托盘的横平竖直图标（22px 下不糊）；抽屉改为严格 5 列网格，两行图标中心同列对齐（平台行 5 项、工具行 5 项），关闭键去掉浏览器 focus ring 与光晕。
- **主楼**：图片顶格通栏（移动端去圆角）、圆点居中；标题 20/700、正文 15、话题蓝字连排、猜你想搜 38 高；时间/浏览行保留。**猜你想搜恒常驻**：无话题退板块名，广场无话题再退「模型」，不再因空串整块消失。
- **评论区**：`共 N 条评论` + 右侧排序/筛选面板（按时间 / 按热度 / 只看楼主 / 查看赞）；顶部「有话要说，快来评论」输入卡（头像 + 语音/图片入口）；评论行头像 32、名字 14、正文 15、meta 12（时间 / 地域 / 回复 / 翻译）+ 右侧 ❤ 计数与 ☺；楼中楼改为**缩进头像行**（回复头像对齐父层文字起点，`回复 X：` 前缀），不再用灰块；移到固定列的圆点/赞列表逻辑不变。
- **互动**：点赞/表情仍走 `comment_reactions`（乐观更新 + 回滚），真实评论全功能；mock 内嵌评论也保留图标但置灰提示「演示评论暂不可用」（不再整块消失）。移动端评论的删除/举报从 ⋮ 改为**长按评论**弹出底部操作面板（小红书没有 ⋮）。
- **吸底栏**：灰胶囊「✎ 说点什么...」+ ❤/★/💬 三计数（收藏数走新增可选字段 `post.favorites`，缺省不显示数字）；展开为小红书输入面板：无边框输入、语音/图片/@/表情/更多 + 粉色发送、快捷表情条；点面板外或 Esc 收起，软键盘变量沿用 `--lemo-keyboard-inset`。
- **前端先行字段**：`PostComment.location`、`Post.favorites` 只读取、不回写；`commentSchema` / `postCommentSchema` / `postSchema` 已直读容错，后端加列即点亮。
- **验证**：独立工作树 `npx tsc --noEmit` 0；`npm test` 335/335；`next build` 成功（`/posts/[id]` 9.78 kB / 256 kB）；生产构建 `next start` + 无头 Edge CDP 40/40 通过（390×844 手机语言 / 1280×900 桌面语言，含真实评论与楼中楼数据）。断言覆盖：水合、顶栏只显外发箭头/⋮ 隐藏、关注胶囊、头像 36、标题 20、真图直角、话题蓝字行内、评论头像 32/正文 15、右侧 ❤+☺ 无 ⋯、meta 单行 28、底栏三计数与 76px 遮挡补偿、排序面板四项、分享面板三项与点外关闭、输入面板（占位/5 工具/发送禁用→可用/7 表情/无灰底/点外收起）、回复目标、长按操作面板、楼中楼 24px 头像对齐父层名字与无灰底；桌面端链条+⋮、tab 条、隐藏移动评论头/输入卡与点赞表情、楼中楼灰块行内、旧底栏文案与输入面均保持。全程 console error 与 ≥400 网络请求 0。

## 已发版（2026-12-03 · feat）—— 改件作品详情：指南 05 概念图 1:1 + 收藏/点赞/评论后端（4d318bf，PR #39）

- 结构按指南 05 重排：作者行 → 图集 → 标题/分类/适配机体/简介 → 在线 3D 体验（仅有模型文件时）→ 授权档 → 设计师店铺 → 玩家装机实例，授权与店铺一律靠后。
- **新增评论区**：改件作品页可讨论。评论与帖子评论共用 `comments` 集合，靠新列 `targetType`（`post` / `mod_part`）分流；迁移 `1797100000_comments_target` 加列 + 索引并回填存量行（一律 `post`）。帖子侧查询把空串与 `post` 一并算作帖子评论，老数据不受影响。
- 评论区只在详情页底部出现；未登录给登录入口，发布失败保留原文并提示；无评论给诚实空态（不掺演示数据）。
- 验证：`tsc` 0 / 335 测试 / `next build` 过；本地独立 PB（`:8091`）跑迁移后实测——改件页发评论成功（新行 `targetType=mod_part`、`postId=改件 id`），帖子详情评论仍 3 条正常加载（无回归）。

- **改件详情页按指南 05 概念图 1:1 复刻**（2026-12-03）：大图横滑图集（整图吸附 + 计数 + 缩略点，点击灯箱）、作者行内联关注、标题/品类/适配机体/简介、3D 体验 + 授权 + 店铺 + 装机实例，底部**固定互动栏**（收藏 / 分享 / 店铺直达）。该路由同时纳入全屏（隐藏底栏，互动栏独占底部）。
- **补齐收藏后端**：迁移 `1797200000_mod_part_favorites` 建 `mod_part_favorites`（唯一索引 ownerId+partId，规则只对本人开放）+ 钩子 `modfavorites.pb.js`（ownerId 按登录身份覆盖、只允许收藏 published 作品）；前端 `isModPartFavorite/setModPartFavorite` 乐观更新、失败回滚。实测收藏后刷新仍为「已收藏」。
- 样式：新增 `v31-work.css`（只含 `.lm-work*` / `.lm-v31-work-actions` / `.lm-v31-part-favorite` / `.lm-follow--compact` 等本页专属规则，由参考实现按选择器抽取，不含整站换皮）。
- **按概念图逐块对齐（第二轮）**：图集改成「一张大图 + 底部圆点」（去掉缩略条，4:3 满幅裁切）；「在线 3D 体验」与「适配机体」改成入口行（3D 用 next/dynamic 按需加载 three.js，不点开不进首屏 chunk）；固定互动栏改为概念图的「♡ 赞 / ☆ 收藏 / 💬 评论 + 设计师店铺主按钮」；顶栏补分享。
- **补赞的后端**：迁移 `1797300000_mod_part_likes` 建 `mod_part_likes`（唯一索引 ownerId+partId、规则只对本人）+ 钩子 `modlikes.pb.js`（ownerId 按登录身份覆盖、只允许赞 published 作品）；API 计数用 totalItems，乐观更新失败回滚。
- **排版节奏对齐概念图（第三轮，站长反馈"太拥挤、凌乱"）**：`.lm-work` 在移动端是 block（gap 不生效），区块之间实际 0 间距 → 改显式节奏：作者→图 12、图→标题 16、标题块→入口 16、其余区块 24；图集圆点与图之间 12（组件根改 grid）；信息区块内「标题→内容→说明」各 12；入口行行间发丝线。
- **站长三点修正（第四轮）**：标题下胶囊统一小号（24 高 / 12 号字 / 无描边，品类与适配同尺寸，热区用伪元素撑回 44）；授权档去掉粉色软胶囊、改「标题 + 一行说明 + 通栏次要按钮」，与页面其它区块同一排法；评论区去掉卡片外壳、标题改「共 N 条评论」+ 头像楼层项，与帖子详情评论区一致。
- **配色对齐概念图（第五轮）**：取样自概念图像素——页面底 #FFFFFF、辅助块 #F1F1EF、正文 #242424、次要 #696965、主操作 #C93845（与指南首页统一视觉同源）。只在本页作用域内换变量（.lm-work / .lm-v31-work-actions），不动全站 token；授权徽章改中性灰、圆点选中墨色、底栏白底 + 发丝线、评论发布按钮同主操作色。
- **底栏计数与动效（第六轮）**：官方认证改红（本页作用域）；点赞/收藏的计数移到图标右侧，≥1 万折成 1.1W（新增 formatWan）；点赞做「红色实心爱心 + 弹跳 + 8 粒溅射」纯 CSS 动画（prefers-reduced-motion 关闭），收藏选中图标填充黄色、无动画。计数搬进 mod_parts.likeCount / favoriteCount（迁移 1797400000 + 钩子原子增减，遵守「服务端计数一律原子 SQL」铁律）。
- **红色提亮（第七轮，站长反馈「暗沉」）**：本页主操作色 `#C93845` → **鲜红 `#E02B45`**（白字对比度 4.56:1，仍过 4.5 红线）；认证徽章 / 点赞爱心 / 底栏主按钮 / 评论发布按钮统一为这一支，徽章淡红底同步成 `rgba(224,43,69,.10)`。

## 已发版（2026-12-03 · feat/fix/style/docs）—— 首页渠道条跟手指走 + 整站底色与发现流密度 + 小乐去 emoji + 依赖安全（aeb9393，PR #29–#35）

> 发版实证：web 本地构建 1.9min、镜像外运 14s；服务器 `up -d` 后三查 pocketbase ✓ / web ✓ / worker 旧镜像经 force-recreate 收口 ✓；PB `Server started` + `✓ 14 个业务集合齐备` + `✓ 设置注入`（appURL=https://lemo67.com、备份 cron、SMTP、trustedProxy、日志留存 180 天），web `Ready in 440ms`，git HEAD `aeb9393`。生产验收：API 闸门 10/10（主域 200、http→https 308、www→主域 301、api health 200、Turnstile 空 token 400、游客帖子 200、/admin 200、外部超管登录 200、首页 api 域照片直链 200）；生产 CDP 390/1280 19/19（底色 `rgb(250,250,250)`、发现流卡片 186 / 左右 6 / 列 6 / 行 10、首屏渠道条 `visibility=hidden`、顶部上滚拉出 `dock=32`、内容下滚收回、回滚再拉出、桌面 sticky 恒显且占位 `display:none`、首页与登录页 console 0 error）；登录页无演示凭据/演示按钮，localStorage 无会话键（仅桌宠欢迎标记 `lemo.mascot.welcomed`）。

- **首页渠道条（fix，PR #29）**：
  - **收起态**：渠道条整条藏在顶栏背后（`translateY(calc(-100% - 1px))` + `visibility:hidden`，连下边线一起退进去，也不进 Tab 序），不再有 opacity 过渡，只做位移。
  - **高度减半**：移动端条高 **62 → 32px** —— 上下留白 8→4、行内标签上下 `padding` 归零、分类按钮高度收到 24；宽度保持通栏（上一版的居中窄卡按用户要求撤回，`--lemo-channelbar-w` 一并删掉）。搜索/分类展开时只按内容长高（搜索态实测 76px）。代价：标签的点击高度也跟着变矮（低于 44px 触控下限），已在验收里注明。
  - **滑出 + 推位**：新增 `.lm-channelbar-dock` 占位（仅 <960 渲染），高度跟渠道条实际高度（HomeTabs 用 ResizeObserver 量进 `--lm-cb-h`），与条本体共用 `--lemo-slide-dur` / `--lemo-slide-ease`（tokens.css 新增）—— 条滑出多高，内容就被整体往下推多少；收回时整体退回。搜索/分类展开时条高变大，占位同步长高。
  - **触发改成方向判定**：`scroll` 事件累计位移过 6px 才变向 —— `scrollY` 变小（手指往下划 / 往回看）→ 拉出；变大（手指往上划 / 继续看下面的内容）→ 收回。**一进首页（y=0）也能直接唤出**：页面已到顶、滚不动时不会再有 scroll 事件，所以另挂两条兜底 —— 往上滚（滚轮/触控板 `deltaY<-4`）或按住往下拖 12px（触摸）都直接拉出。程序化滚动（切 tab / 搜索复位的 `scrollToActivePanel`）给 500ms 抑制窗，否则刚点出来的条会被当成「往上划」立刻收掉。
  - **滚动锚定**：推位期间 `html:has(.lm-channelbar-dock){overflow-anchor:none}`（作用域限 <960 首页）。否则 Chrome/Edge 会把「上方长高」自动补回滚动量，内容纹丝不动（本地实测 scrollY 200 → 261），拉出感又退回浮层。
  - **切面板复位**：`scrollToActivePanel` 在移动端改用「顶栏 + 占位当前高度」算吸顶偏移（桌面仍用条高）—— 过渡中条高 ≠ 占位高，继续用条高会多减一份（实测取消搜索后页面停偏 33px）。「取消」搜索顺手收回渠道条。
  - **桌面 ≥960 零改动**：渠道条仍 sticky 恒显，占位 `display:none`。
  - **验证**：tsc 0 / 332 测试 / build；独立工作树 3000 生产构建 + 无头 Edge（390×844、1280×800，11/11 断言）：首屏 `visibility=hidden`、整条在顶栏背后（top −33 / 高 32.3）、占位 0、宽度 390 通栏；刚进首页（y=0）往上滚 → 直接拉出（占位 32 = 条高、面板顶 104 = 72 + 32）；往上划到 200 → 收回（占位 0）；往下划回 120 → 拉出（`translateY=0`、面板顶 −16 = 72 − 120 + 32，内容被推下去）；拉出态点「论坛」→ 面板复位后条仍在（`y=8` 时可见）；桌面 1280：sticky 恒显、宽 1265、占位 `display:none`。另加验：搜索展开时条高 76 且占位同步、分类展开 120。
- **整站底色与首页发现流密度（style）**：
  - **页面底色**：`#f5f5f5 → #fafafa`（新增 `--lemo-bg-page`，body 用它）。取值来自用户提供的 390 宽小红书截图：信息流两侧留白实测 `rgb(250,250,248)`，同一张图里纯白区域仍是 `255`（排除色偏/压缩偏移）。输入框、悬浮面、hover 仍用 `--lemo-bg`，否则白色顶栏上的搜索胶囊会消失。
  - **首页发现流密度**（用户令：照小红书的帖子排布）：左右留白 16 → **6px**、列间距 8 → **6px**、行间距 8 → **10px**，卡片宽 175 → **186px**（小红书实测同为 186）。做法是 `.lm-feed-panel` 负 margin 拉出，**只作用于发现流面板**：论坛/官方是单列图文列表，压到 6px 后右侧「回复/浏览」统计列会被裁（本地实测）；个人主页、收藏等共用 `.lm-waterfall` 的页面也不动，桌面 4/5 列不动。
  - **验证**：390 实测 `bodyBg rgb(250,250,250)`、发现流左右 6 / 列 6 / 行 10、卡片 186、`scrollW=390` 无横向溢出；论坛回到 16px 后卡片完整不裁切；桌面 1280 仍是 4 列 16/24 间距、底色同步为新灰。
- **小乐去 emoji（fix，PR #31/#33）**：小乐回复强制去 emoji，并按轮次补颜文字（e2756b8）；提示词同步改为可爱真人风、允许克制使用颜文字（3d270c7/71dbed7）。
- **依赖安全与 CI（PR #32）**：
  - 将传递依赖 cross-spawn 更新到 7.1.2，修复 Windows 批处理调用相关的安全公告 GHSA-ghv9-86vm-4v8m。
  - PR CI 使用与生产镜像一致的 Node.js 22，并使用 npm 官方源审计 Web 和 worker 生产依赖，高危及严重公告会使检查失败。
- **文档与资产存放（PR #30/#34/#35）**：
  - 更新 README 和文档索引，补齐线上入口、在途 PR 与小乐模块的代码导航。
  - 对齐域名、HTTPS、备案公示和投稿能力的上线记录，清理待办及发布日志里的过期状态。
  - 规划类文书集中到 `docs/planning/`：PLAN、TODO、EXPERIENCE-ROADMAP、METRICS、MARKET、COMMUNITY 与产品规划 Word 基线；新增目录索引，并同步修正全仓链接、指标刷新脚本路径与文档索引。
  - 归档《LEMO Agent 开发拓展计划书 V1.0》到 `docs/planning/`，目录索引补该文书的用途与执行口径。
  - 新建 `docs/design/`：归档《LEMO Brand System V1.0》（Markdown 与 Word 原件）与《LEMO UI/UX 前端设计规范 V1.0》，目录索引写清「现行 Token 以 tokens.css 为准、品牌 V1.0 仍是提案」。
  - 明确规划与设计原件、CI 产物、发布制品和线上静态资源的存放位置，在文档索引提供入口。

## 已发版（2026-12-02 · feat/fix）—— `/agent` 独立全屏任务布局 + 桌宠开关两态同字数（c5e9fde，PR #26/#27）

> 发版实证：镜像外运本地构建 1.0min + 传输 10s；三查 PB/worker 旧镜像假象经 force-recreate 收口、web ✓；PB `Server started` + `✓ 14 个业务集合齐备` + 设置注入；web `Ready in 847ms`；git HEAD `c5e9fde`。生产 390 CDP：`/agent` 水合、无站点 TopBar/BottomNav/页脚、`pageH=844`、`docScrollH=844`、内容区 636/657 可滚、头部 64px、输入栏贴底 844、按钮「收起桌宠」86px、console 0 error；外部超管登录 200、`api.lemo67.com/api/health` 200。

- **独立全屏**：`/agent` 不再叠站点 TopBar / 底部导航 / 页脚，整页锁 `100dvh`；头部（返回 / 小乐 / 桌宠 / 历史）与输入栏由 flex 固定在上下两端，只有 `.lm-agentbody` 滚动。
- **安全区与软键盘**：composer 的 `padding-bottom` 取 `max(--lemo-bottom-safe, --lemo-keyboard-inset)`，键盘弹起时输入框贴键盘上沿、不与 home indicator 的 34px 叠加；移动端历史抽屉同步让位；顶部安全区由头部 `env(safe-area-inset-top)` 处理。
- **桌面**：保留 280px 历史侧栏并拉满视口高；顺带修 `.lm-main--fullscreen` 在 ≥960px 被 `.lm-main` 的 24px 底 padding 覆盖的问题（会把 100dvh 顶出视口、整页可滚）。
- **桌宠按钮**：开=「收起桌宠」（点击关闭）、关=「唤回桌宠」（点击开启），两态均 4 字、恒 86px，`aria-label` 同步；不再出现「唤回=关闭」的反义。
- **窄屏补丁（≤375px）**：隐藏身份徽章 + 状态文字单行省略，360/375/390 头部均回到 64px（修复前 360=103、375=85）；390 以上徽章照常显示。
- **验证**：tsc 0 / 332 测试 / build；本地 360/375/390/424 与 390/424/1280 CDP 全过；生产 390 如上；气泡、15s「唤回小乐」胶囊、`/me` 入口与桌宠行为均未动。

## 已发版（2026-12-02 · fix）—— 气泡 × 与「收起」作用互换（2ee94a0，PR #24）

> 发版实证：web/pocketbase/worker 三查全 ✓（PB/worker 旧镜像假象经 force-recreate 收口）；web `Ready in 1176ms`；生产 390 CDP：× `aria=收起气泡` 点击后 bubble=false / pet=true / recall=false；「收起」`aria=收起小乐` 点击后 pet=false / recall=true；对话通道未受影响。

- 气泡右上角裸 × 改为**只收起气泡**，桌宠留在原地（`aria-label=收起气泡`）。
- 气泡内「收起」按钮改为**收起桌宠**，出 15s「唤回小乐」胶囊（`aria-label=收起小乐`）。
- 其余不变：× 仍无圆圈/边框/底色，按钮仍「聊两句 / 收起」，视觉与位置不动。
- 验证：390 真实鼠标——点 × bubble=false / pet=true / recall=false；再点桌宠出气泡，点「收起」pet=false / recall=true；1440 截图；tsc 0 / 332 测试 / build 过。

## 已发版（2026-12-02 · fix）—— 关闭 × 内置气泡 + 「收起」只收气泡（b1c631c，PR #22）

> 发版实证：web/pocketbase/worker 三查全 ✓（PB/worker 旧镜像假象经 force-recreate 收口）；web `Ready in 841ms`；生产 390 CDP：旧左上角叉不存在、× 在气泡内右上角（28px 视觉 / 44px 热区、border 0 / 透明底 / 无圆角）、气泡动作「聊两句 / 收起」；点「收起」bubble=false / pet=true / recall=false；点 × pet=false / recall=true；`scrollW=390`；对话通道未受影响。

- 气泡右上角改为**裸 ×**（无圆圈/边框/底色，视觉 28px、44px 热区），并给首行留右内边距；点击仍是收起桌宠（出 15s「唤回小乐」胶囊）。
- 气泡恢复「聊两句 / 收起」双按钮：**「收起」只关闭气泡，桌宠留在原地**；「聊两句」进对话。
- 桌宠本体左上角圆叉仍不恢复；`/agent` 头部「唤回桌宠」与 `/me` 入口不变。
- 验证：390/1440 截图——× 在气泡内右上角、无圆圈；点「收起」气泡消失而桌宠还在；再点桌宠气泡复现；点 × 才收起桌宠并出唤回胶囊；tsc 0 / 332 测试 / build 过。

## 已发版（2026-12-02 · fix）—— 桌宠关闭叉号移入气泡右下角（1fac601，PR #20）

> 发版实证：web/pocketbase/worker 三查全 ✓（PB/worker 旧镜像假象经 force-recreate 收口）；web `Ready in 799ms`；生产 390 CDP：旧左上角叉不存在、点击气泡右下角 ×（32px 视觉 / 44px 热区）收起 → 左下角「唤回小乐」胶囊出现；`scrollW=390`；对话通道未受影响。

- **去掉桌宠左上角的 hover 圆叉**（`.lm-mascot__close` 及其 CSS 全删）：桌宠本体不再挂关闭按钮，点击只负责出气泡/反馈。
- **圆形 × 移到点击小乐弹出的气泡右下角**：32px 视觉、44px 热区、白底轻阴影；气泡动作只留「聊两句」，关闭统一走这个 ×。
- 关闭后仍走上一批的「15s 唤回小乐」胶囊；无行为/接口/迁移变化。
- 验证：390 视口 CDP——hover 桌宠无叉；点桌宠出气泡 → 点右下角 × 收起 → 左下角「唤回小乐」出现 → 点回恢复；/agent 头部「唤回桌宠」不受影响；tsc 0 / 332 测试 / build 过。

## 已发版（2026-12-02 · feat）—— 移动端备案信息收进「帮助与反馈」（3a440cf，PR #18）

> 部署 v3 镜像外运（本地构建 1.4min + 远端 1.5min）；三查 web ✓、pocketbase/worker 首查旧镜像 ✗→force-recreate 复核 ✓（常态，§八.39/42）；web `Ready in 753ms`、PB `Server started`、worker `ev:start`；`git HEAD` = 3a440cf。生产闸门：`/help` 200 且 HTML 含「备案信息」、线上 CSS 含 `.lm-filing--page` 与 `max-width:959px` 媒体查询；生产 CDP——390 首页 `footerDisplay=none`、`/help` 备案节 `flex` 可见且双号 + 图标 `naturalWidth=20`、标题「帮助中心」、无横向溢出；1280 `/help` 备案节 `none`、页脚 `block`。**本批纯前端无迁移**。

> 用户令：「把公安信息在移动端集成进帮助与反馈里，现在太影响观感」。2026-12-01 批挂在信息流末尾的备案行，在小红书式双列流里确实突兀——本批把它从移动端页脚搬进 `/help`。

- **移动端（< 960px）不再渲染页脚**：`.lm-footer` 加 `@media (max-width: 959px) { display: none }`；桌面端 ≥ 960px 保持原样（`.lm-page` 同宽、居中一行）。
- **新增 `/help`「帮助与反馈」页**（此前 `/me` 里该菜单项没有 href，点开只弹「功能开发中」）：常见问题 4 条（发布 / 预拼装 / 展柜 / 资料设置，每条都对应站内真实入口）、反馈 2 条（举报记录、小乐）、备案信息 1 节。纯静态服务端渲染，无登录要求、无请求，离线照常显示。
- **备案公示抽公共组件** `src/components/ui/FilingLinks.tsx`：页脚与 `/help` 共用同一份 `filingConfig` 与同一张官方图标，号码不再两处维护；样式类从 `.lm-footer__link/__icon` 改名为 `.lm-filing__link/__icon`（原命名只服务页脚，跨页复用会名不副实）。
- **桌面端 `/help` 不重复备案节**：该节挂 `.lm-only-mobile`，桌面只在页脚出现一次，避免同一屏看到两遍。
- **顶栏标题用「帮助中心」**：桌面左侧栏宽度只够 4 个汉字，5 字的「帮助与反馈」会被省略号截成「帮助与…」（实测容器 78px / 文本 85px）；菜单名与浏览器标题仍是「帮助与反馈」。
- `/me` 菜单「帮助与反馈」接上 `href="/help"`，退出「开发中」名单。
- **合规口径**：移动端两步可达（我 → 帮助与反馈 → 备案信息），桌面端页脚常驻；评审 P2 的两条底线（公安号前带官方图标、号码 ≥ 4.5:1 对比度 + 常态下划线）在 `/help` 页同样满足。
- 验证：`tsc 0 / 332 测试 / next build 通过`；CDP 390 宽——`/` 无 `.lm-footer`、`/help` 备案节 `display:flex` 可见且图标 `naturalWidth=20`、双链接 `href` 正确、`scrollW == clientW`；1280 宽——`/help` 备案节 `display:none`、页脚 `display:block` 常驻；`/me` 菜单项 `href="/help"`。**本批纯前端无迁移**。

## 已发版（2026-12-02 · fix）—— 桌宠收起后可原地唤回（f2b3f4b，PR #16）

> 发版实证：web/pocketbase/worker 三查全 ✓（PB/worker 旧镜像假象经 force-recreate 收口）；web `Ready in 801ms`；生产 390 CDP：气泡「收起」→ 左下角「唤回小乐」胶囊 → 点击原地恢复并说「我回来啦！」；/agent 头部「桌宠/唤回桌宠」文字开关 off/on 与回首页显隐全过；对话通道与 SSE 配置未受影响。

- 气泡「收起」/叉号收起后，左下角出现 15s「唤回小乐」胶囊，点一下原地回来并说「我回来啦！」；错过胶囊可走 `/agent` 头部文字开关「唤回桌宠」或 `/me → 小乐与工具`。
- `/agent` 头部原无字 ✨ 改为带文字胶囊（桌宠 / 唤回桌宠），避免再次出现「找不到入口」。
- 验证：390 视口 CDP 实测 收起 → 胶囊 → 唤回、头部开关 off/on、回首页桌宠显隐；tsc 0 / 332 测试 / build 过。

## 已发版（2026-12-02 · feat）—— 小乐 Agent 首版 + 体验改版：桌宠点按反馈 + /agent 全站语言统一（46c274b，PR #12）

> 站长口令：全面优化、agent 页面同步全站设计语言、待机点击小乐要有可爱反馈；随后「本次改动合并发版」。合并提交 `46c274b`，部署 web/pocketbase/worker 三查全 ✓；PB `Server started` + 5 个 agent 集合（guest 探测 200）+ setup `✓ 14 个业务集合齐备`；web `Ready in 429ms`；Caddy 重启后 `Valid configuration`；生产 SSE 实测：start 359ms → tool_result `125` → done 2.18s，逐条到达；`lemo67.com` `/agent` `/tools` `/mascot/*` 均 200，首页桌宠点按反馈与备案页脚正常。对话通道已开启（20/人/日、100/全站/日），演示测试数据已清理。

> 改动叠在原 PR 分支上，除一条 `lastMessageAt` 迁移外不新增后端面。

- **桌宠点按反馈**：待机点击不再直接跳 `/agent`，改为随机表情（happy/greet/answer/guide）+ 随机台词气泡 + 4 枚爱心粒子 + 小跳一下；睡梦中点醒有专属台词；气泡内「聊两句」进对话、「收起」收桌宠（触屏无 hover，关闭入口必须可达）；键盘 Enter/Space 同样触发。气泡支持左缘翻向、靠近顶部时下翻，点击/拖拽仍按 6px 判别。
- **遮挡与隐藏**：`.lm-fab` 存在时默认锚点让到 FAB 左侧（移动 68px / 桌面 56px），展柜「添加藏品」不再被桌宠盖住；`/publish/mod-part`、`/me/edit` 加入输入密集页隐藏清单；桌宠触屏关闭改走气泡动作。
- **/agent 视觉重构**：头部（头像/在线状态点/桌宠开关/历史/退出）、养成状态卡（桌面侧栏常驻 + 移动紧凑条）、欢迎态（插画 + 三个常见问题 + 工具箱）、消息流（用户红底白字、助手白卡、工具结果卡、复制/重新生成、typing dots 与流式 caret）、吸底输入（自动长高 / 2000 字 / 停止按钮）、历史（今天/昨天/7 天/30 天分组 + 搜索 + 行内重命名 + 删除二次确认 + 44px 热区 + 回答中禁用切换）。桌面 280+720 双列、移动单列抽屉，断点仍只有 960。
- **交互与数据修复**：历史按新字段 `lastMessageAt` 排序（迁移 `1796900000_agent_last_message.js`，继续对话会置顶）；「重新生成」不再重复写 user 消息、成功后替换旧 assistant、且不刷亲密度；并发槽在第一个 await 前同步预占（实测同账号并发 200/429）；额度日界改北京时间；`/api/agent/state` 增 `enabled`；额度钩子 500 不再回传内部 detail；PB 空格日期统一走 `parsePBDate`（Safari 兼容）；`/me` 增「小乐与工具」稳定入口。
- **验证**：tsc 0 / 332 测试 / build 过；隔离 PB 8095 + stub 模型 8094 + dev 3106；headless Edge 1440×900 与 390×844 双端截图自视：桌宠点按反馈（爱心 4 枚）、拖拽持久化、气泡「聊两句 / 收起」、`/cabinet` FAB 与桌宠零重叠、`/me` 入口、流式 typing/停止、工具卡 125mm、历史抽屉 Esc、重新生成前后 user=1/assistant=1、同账号并发 200/429。**未验**：真机触屏/软键盘、生产主域 SSE（沿用原 PR 发版闸门）；截图右缘浮标仍为 Edge 浏览器层注入伪影（LESSONS §2.49）。

## 同批已发版（2026-12-02 · feat）—— 小乐 Agent 首版明细（含于 46c274b，PR #12）

> 以下为首版（A/B/C 三批）实现明细，与上节体验改版同批上线；上线后对话通道已开启。

> 方案 V1.0 的 A/B/C 三批一次交付（L1 对话 + L2 工具为 P0 首版面）；D/E（站内检索/业务写操作）后续批。模型通道默认关（`LEMO_AGENT_ENABLED=false`），站长建好智谱账号填 Key 后才开放对话；桌宠与工具箱不依赖模型服务。

- **桌宠（批A）**：`src/features/mascot/`（MascotPet/MascotBubble/mascotStore）挂 RootLayout；**侧挂默认右下、指针拖拽自由摆位、位置/开关 localStorage 记忆**（`storageKeys.mascot*`）；点击/拖拽 6px 判别；8 表情状态机纯前端（待机呼吸/60s 休眠/对话联动 thinking→answer/confused）；隐藏规则=全屏路由复用 `isFullscreenRoute` + 登录页 + 软键盘（观察 `--lemo-keyboard-inset`）+ **输入密集页 /agent、/tools**（方案「不得遮挡输入框」红线）；气泡左缘自动翻向防出屏；`featureFlags.mascot` 一键回退。资产=用户四张原图切分：边缘 flood-fill 去白底保衣内白、邻格符号碎片按触边丢弃、统一 512 画布底部锚点，`public/mascot/*.webp` 首屏仅 idle 49KB（≤100KB 预算）；原图归档仓库外（git 不收 7.3MB 二进制）。
- **工具箱（批B）**：`/tools` 三卡（比例/稀释/颜色）+ `src/lib/tools/` 纯函数 Zod 校验，**Agent 与工具箱共用唯一实现**；18 条单测（含 18000÷144=125、往返闭合、非法参数拒绝）。
- **对话（批C）**：`/agent` 聊天页（SSE fetch + AbortController 停止、工具结果卡片、历史会话弹层增删、欢迎页插画）；`/api/agent/chat` SSE 七事件协议 + `/api/agent/history`；`src/lib/agent/` orchestrator（工具循环上限 3、到顶收工具定义逼总结）/registry（zod→JSON Schema 白名单、服务端重校验）/zhipu 适配器（429 不自动切付费）/context（6 轮 8K 截断）/prompts（方案 §11 原文）；`server-only` 边界包入依赖。
- **额度与隔离**：PB 迁移 `1796600000_agent_core.js` 三集合（会话/消息属主全规则隔离；账本客户端零写权）；`agent.pb.js` 终端路由事务原子 upsert + 个人日 20/全站日 100 双闸（**满额拒绝回滚不消耗实测**）；每请求独立 PB 实例带用户 token（不污染 SSR 单例）；全局并发 2/单人 1 + requestId 在途去重。
- **Caddy 修复（前置实测立线）**：主域 `encode` 对 `/api/agent/*` 绕过（v2.4.6 压缩吞 SSE >512B，同版容器 gzip/zstd 双口径复现；LESSONS §八.53）；普通内容压缩保留。
- **验证**：tsc 0 / 327 测试 / build 过；隔离 PB 8093 + stub 模型 8094 + dev 3105 端到端（start/tool_start/tool_result=125/text_delta/done 全事件实测）；自有 headless Edge 390×844 与 1440×900 双视口截图自视：默认锚点/拖拽持久化/左缘气泡翻向/点击进 /agent/发布页隐藏/工具三卡数值/流式与工具卡/历史/abort 全见。**未验**：生产主域 SSE 端到端（发版闸门）、软键盘隐藏与 reduced-motion（仅 CSS/变量消费实现）；真智谱链路已补验（见下条）。截图右缘浮标=Edge 浏览器层伪影（LESSONS §2.49）。
- **真智谱实测（站长 Key 到位后补验）**：GLM-4.7-Flash 免费档真实发起 `calculate_scale`/`convert_color` function calling、流式回答内容正确（125mm/12.5cm、RGB/HSL 全对）；**免费档服务侧不稳实测**：密集与间隔单发均出现过第二轮挂起吃满 60s、第二轮快断、首轮挂 58s 后 500、首轮即 429 四种失败模式（非本应用缺陷）。据此加**确定性兜底收尾**：第 2 轮起模型失败且已有工具结果 → 模板收尾直接给工具结果（标明连接不稳+可重试），轮内上限 15s 不让空等吃满全局 60s；首轮失败仍诚实报错+重试。兜底真模型复测命中：38.3s 拿到工具结果收尾句。编排器 3 条单测（兜底/首轮回抛/工具上限）；vitest 增 `server-only` 空替身与 `@` 别名（边界仍由 Next 编译链保证）。日额闸生产形态实测：探针号 count=20 时 400「今日提问额度已用完」且拒绝不消耗。
- **体验报障修复（站长局域网实测「发消息没反应」）**：根因=非安全上下文 `crypto.randomUUID` undefined 同步抛错早于 setState（LESSONS §2.51）；改复用 `utils.uid()` 降级。同批三硬伤：客户端 fetch 65s 总死线（防黑洞挂起致 streaming 永真、后续发送全静默）、未登录输入栏改登录 CTA 条（不再发送后才报错）、思考占位文案写明免费档排队 30–50s 预期。局域网非安全 origin 探针复测发送恢复。
- **免费池拥堵回落（站长体验报「一直额度繁忙」）**：直连智谱实证 429 code 1305 为 glm-4.7-flash 免费池共享拥堵（同 Key 同刻 glm-4-flash-250414/4.5-flash 均 200），非账号额度非本应用缺陷。加**免费→免费**回落链（方案只禁免费→付费）：4.7 撞 1305/5xx 落 `glm-4-flash-250414`（env `LEMO_AI_FALLBACK_MODEL` 可改/置空禁用）；老模型不支持 thinking 参数故按模型族条件发送。回落端到端复测 200/工具 125/首字 1.97s。
- **Agent 养成与 DeepSeek 式交互批（站长口令）**：/agent 加**退出**按钮；**养成状态卡**（当前表情素材+Lv/亲密度进度条+累计对话），心情+亲密度等级**账号同步**（PB 迁移 `1796700000_agent_preferences`，ownerId UNIQUE；chat done 服务端 +10/用工具+5 亲密度、更新 mood；`GET /api/agent/state`；等级曲线 `lib/agent/level.ts` 共享+5 单测）；**DeepSeek 式对话**：assistant 消息复制（非安全上下文回落 execCommand）+重新生成（reuseLastUser 重发末条 user）；**DeepSeek 式历史**：桌面≥960 左侧栏常驻/移动抽屉，按今天/昨天/7天内/30天内/更早分组+搜索+重命名（`PATCH /api/agent/history`）+删除+新对话。双视口截图自视：状态卡 exp15/progress0.15 账号同步实证、重命名/重生成/退出/侧栏分组全见。
- **额度管理批（站长口令）**：管理员（users.isAdmin）提问额度**无限**（钩子 bypass 个人+全局闸）；管理员可经后台「用户管理→额度」对任意用户设日额度（迁移 `1796800000_agent_quotas`，ownerId UNIQUE、dailyLimit 0=无限、规则全 ADMIN；`lib/api/admin/users.ts` list/set/deleteAgentQuota；UsersPanel 额度徽章+调整 Sheet 预设/保存/恢复默认）。实证：admin 连发 remaining=-1；设 xiaole=2 后第 3 次 400；后台徽章 无限/默认/2/日 + Sheet 截图自视。
- 依赖顺序：无跨 PR 共享文件冲突面（迁移/钩子/Caddyfile 均本 PR 独占）；合并后发版需服务器 `.env` 增 `LEMO_AGENT_ENABLED`/`LEMO_AI_API_KEY` 等（模板已入 `.env.production.example`），并跑生产 SSE 闸门。
## 已发版（2026-12-01 · feat）—— 首页渠道条滚动滑入 + 搜索上移顶栏 + 私信通知合并（852cc05，PR #8）

> 部署 v3 镜像外运（本地构建 0.9min + 传输 10s + 远端 1.5min）；三查 web ✓、pocketbase/worker 首查旧镜像 ✗→force-recreate 复核 ✓（常态，§八.39/42）；web `Ready in 782ms`、PB `Server started` + `✓ 14 个业务集合齐备`/`✓ 设置注入`、worker `ev:start`；`git HEAD` = 852cc05，web 日志 0 error。生产闸门：首页 `/messages` `/messages?tab=notif` 均 200、www 301→主域、api health 200、`/_/` 200；页面含 `lm-channelbar` / `lm-msg-badge-wrap` / `lm-footer`。生产 CDP 复核（390 宽）：首屏渠道条 `opacity 0`（不占位）→ 滚 800px 后 `translateY(0)` 且标签中心 x=195（=390/2 居中）→ `/messages` 两分类「私信 / 通知」；`cw == sw == 390`、`window.next` 已水化。**本批纯前端无迁移**。
>
> 发版时工作区被别的会话留了未跟踪文件（`.head-x/`、`.review-*`），按 §八.51 改用干净 detached worktree `E:/lemo-rel-wt` 外运（脚本的脏树闸门正是为此设的）。

- 用户令（照小红书顶部卡片）：渠道条首屏隐藏、往下滚过 96px 滑入吸顶、回顶 32px 内收起（滞回防抖）；卡片内容落在卡面上下正中心（通栏 + 上下等距 8px + 行高 44 + 横向显式居中）；搜索从渠道条右上角上移到顶栏原 ✉ 位置（点它唤出渠道条并展开输入框，行内「取消」为唯一关闭入口）；私信 + 通知合并成一枚 ✉，红点为两类未读之和，点开 `/messages` 用「私信 / 通知」两个分类切换（深链 `?tab=notif` 直达，旧 `/notifications` 路由保留）。
- 实现要点：移动端渠道条改 `position: fixed`（sticky 透明也占位）+ `translateY(-102%)/opacity 0`；`prefers-reduced-motion` 关过渡；桌面 ≥960 零改动。新增 `HomeSearchEntry.tsx`、`MessagesHub.tsx`，`HOME_SEARCH_EVENT` 收口关键词状态。
- 验证：`tsc 0 / 315 测试 / next build 通过`；CI（PR #8）pass 53s；本地 CDP 390/1280 双端复核后 rebase 到含备案页脚的新 main，冲突仅 `CHANGELOG.md`（两条记录都保留）。

## 已发版（2026-12-01 · feat）—— 页脚备案公示（8de10d7，PR #9）

> 部署 v3 镜像外运（本地构建 1.7min + 传输 11s + 远端 1.5min）；三查 web ✓、pocketbase/worker 首查旧镜像 ✗→force-recreate 复核 ✓（常态，§八.39/42）；web `Ready in 682ms`、PB `Server started` + `✓ 14 个业务集合齐备`/`✓ 设置注入`、worker `ev:start`；`git HEAD` = 8de10d7，web 日志 0 error。生产闸门：`https://lemo67.com/` 200（含 `lm-footer` / 双号 / `/beian/gongan.png`）、`/beian/gongan.png` 200 `image/png` 19256B、CDP 390 与 1280 双宽度页脚可见、图标 `naturalWidth=20` 实载、双链接 `href` 正确、无横向溢出。**本批纯前端无迁移**。

> 用户给出公安联网备案回执代码（`黑公网安备23018402000220号`）要求挂站内；这条合规尾项在 `docs/OPERATIONS.md §8.7` 与 `docs/DEPLOY.md §9` 已挂了两个月，本次收口。

- 新增 `src/components/ui/SiteFooter.tsx`：`© 2026 乐模 LEMO` + `黑ICP备2026013430号-1`（链 `beian.miit.gov.cn`）+ `黑公网安备23018402000220号`（链 `beian.mps.gov.cn/#/query/webSearch?code=23018402000220`，与回执原文逐字一致）。
- **公安号前带官方图标**（评审 P2 补齐）：图标取自备案平台「下载中心 → 备案编号图标」（20×20 PNG），落库 `public/beian/gongan.png` 随镜像分发，不热链官方域名（官方站改版/证书异常不该让页脚变破图）。
- 号码与链接收进 `src/lib/config.ts` 新增的 `filingConfig`：组件里不硬编码号码，换主体（个人 → 企业）或换域名只改这一处；注释写明**公安号数字必须与 `code` 参数一致**，否则官方查询页查不到本站。
- 挂载点=`MainShell` 末尾（`<main>` 内、底部导航留白之上），与 `BottomNav` 共用同一个 `isFullscreenRoute` 判定：3D 工作台 / `/publish` / 帖子详情 / 私信会话**不渲染**页脚（全屏页没有合规缺口，首页与各列表页已覆盖）。
- 样式走 `globals.css` 的 `.lm-footer`：宽度与 `.lm-page` 对齐（1160px）、`meta` 12px + `--lemo-border` 分隔线；**对比度按评审 P2 修正**——说明文字 `#666`（5.2:1）、号码 `#333`（11.5:1）且常态下划线，从 2.61:1 修到过 WCAG AA 4.5:1（原「静止灰、hover 才下划线」在触屏上看不出可点，已废）。
- 验证：`tsc 0 / 315 测试 / next build 通过`；本地 `next start` + headless CDP 双宽度复核（390 / 1280）——非全屏页（`/` `/cabinet` `/me` `/login`）页脚可见、双链接 `href`/`target=_blank`/`rel=noreferrer` 正确、图标 `naturalWidth=20` 实载、实测对比度 ≥ 5.2:1、`scrollW == clientW` 无横向溢出；全屏页（`/posts/p1` `/publish` `/messages/u1`）确认无页脚、无回归。
- 与 PR #8 的 `CHANGELOG.md` 同区冲突：后合入的一方同步 `main` 后**两条记录都保留**（本批在上、渠道条批次紧随）。


## 已发版（2026-12-01 · feat）—— 全站文案精简（c918cbd，PR #6）

> 部署 v3 镜像外运（本地构建 1.9min + 传输 11s + 远端 1.5min）；三查 web ✓、pocketbase/worker 首查旧镜像 ✗→force-recreate 复核 ✓（常态）；web `Ready in 821ms`、PB `Server started` + `✓ 14 个业务集合齐备`/`✓ 设置注入`、worker `ev:start`；`git HEAD` = c918cbd，web 日志 0 error。生产闸门：首页 200、`/publish` 200、`/cabinet` 200、www 301→主域、api health 200、`/_/` 200。生产 CDP 复核（390 宽）：发布页占位符已是「标题（必填）/ 正文…（#话题 自动识别）」、尾部同步说明与分类标签说明消失、图片区只剩「或选预设封面」；`/build` 底部「数据精度说明」消失；`cw == sw == 390`。**本批纯文案无迁移**。

- 用户令：「把全站多余的 ai 感解释清除，介绍字段要简洁」。原则：**说明系统怎么实现的、讲道理的句子一律删**；只保留「用户此刻需要知道什么」的一句话。
- 删掉成段的机制解释：预拼装列表底部「数据精度说明…」、发布笔记底「发布后立即同步…后端不可达时…」与分类标签说明、底部「+」抽屉尾注（图片张数/.glb 说明）、举报抽屉「进入内容安全核查…」、添加藏品/收藏集「草稿自动保留…正式版将同步至账户云端」、3D 工作台「说明：视窗为真实 3D 场景…接入正式 glTF 资产时…」、摆位编辑器整段操作说明、展柜空态讲道理文案。
- 介绍/占位字段改短：笔记标题「填写标题，让更多人看到你（必填）」→「标题（必填）」、正文「分享你的模型故事…」→「正文…（#话题 自动识别）」、改件简介「一两句说清楚它解决了什么」→「简介（选填）」、个人简介「介绍一下自己」→「简介（选填）」。
- 状态与报错文案收紧：草稿箱两段说明、黑名单说明、举报记录说明、错误页/ErrorBox 默认 desc、改件审核中/下架说明、展柜与私信空态。
- 徽章免责声明合并成一行：「认证仅代表身份核验」。
- 合并顺序：本 PR rebase 到含展柜撤版（PR #7）的 main，冲突仅 `CHANGELOG.md`（两节都在顶部，按「文案精简在上、撤版记录在下」合并）；`PhysicalSection.tsx` 自动合并，展柜空态保留精简后的「拍照即可入库」。
- 验证：`tsc 0 / 315 测试 / next build 通过`；CI（PR #6）pass 55s；CDP 390 复核发布页/草稿箱/展柜/预拼装/个人中心无长解释段、无横向溢出；展柜仍为撤版后版式。

## 已发版（2026-12-01 · revert）—— 撤回展柜小红书版式（6bc2c64，PR #7）

> 部署 v3 镜像外运（本地构建 1.8min + 传输 12s + 远端 1.5min）；三查 web ✓、pocketbase/worker 首查旧镜像 ✗→force-recreate 复核 ✓（常态）；web `Ready in 823ms`、PB `Server started` + `✓ 14 个业务集合齐备`/`✓ 设置注入`、worker `ev:start`；`git HEAD` = 6bc2c64，web 日志 0 error。生产闸门：首页 200、`/cabinet` 200、www 301→主域、api health 200、`/_/` 200。生产 CDP 复核（390 宽）：无 `.lm-cab-tabs`、无 `.lm-cab-stats--mob`、统计 3 个可点按钮、资料头 `border-radius: 12px`、`cw == sw == 390`、`window.next` 已水化 —— 展柜回到改版前。**本批纯前端无迁移**。

- 用户令：「把展柜改回去，这版本不行」——PR #5 的展柜改版整体撤回，回到改版前的卡片式资料头 + 统计行分区开关 + 页内 FAB。
- 撤回范围：`CabinetHeader`（资料区通栏/LEMO号行/两套统计行）、`CabinetView`（Radix Tabs 分区）、`OwnedModelCard`（`lm-cab-card` 类）、`PhysicalSection`（`lm-cab-toolbar`）、`src/styles/components/cabinet.css` 及其 `@import`。**文件全部用 `git checkout eb5a83a^` 逐字还原**，不是凭记忆重写。
- **保留**两处与版式无关的行为修复（评审过的真实缺陷，回退版式不需要连坐）：
  - 同页「+ → 添加藏品」打不开抽屉（同路径 push 不派发 hashchange）→ `CABINET_ADD_EVENT`；
  - 加载期点击丢失 → `lib/cabinetAddIntent.ts` 的 window 缓冲 + 挂载补偿。
- 桌面端本来就没改过，撤回后两端都与改版前一致。
- 排障实录：用户本地先手动删了 `components.css` 里的 `cabinet.css` import（DOM 仍是新版），导致两套统计行与 tab 同时露出；根因是「删样式层不删 DOM」——隐藏规则本来就全在那一层里。
- 验证：`tsc 0 / 315 测试 / next build 通过`；CDP 390：无 `.lm-cab-tabs`、FAB 可见、资料头 12px 圆角卡片、网格 gap 12px、统计 3 个可点按钮；同页添加藏品仍能弹抽屉；CDP 1280 同前；无横向溢出。


## 已发版（2026-12-01 · feat）—— 展柜移动端小红书化（eb5a83a，PR #5）

> 部署 v3 镜像外运（本地构建 1.6min + 传输 12s + 远端 1.5min）；三查 web ✓、pocketbase/worker 首查旧镜像 ✗→force-recreate 复核 ✓（常态）；web `Ready`、PB `Server started` + `✓ 14 个业务集合齐备`/`✓ 设置注入`、worker `ev:start`；`git HEAD` = eb5a83a，web 日志 0 error。生产闸门：首页 200、`/cabinet` 200、`/u/suzaku/cabinet` 200、www 301→主域、api health 200、`/_/` 200、超管外部登录 200。**本批纯前端无迁移**。生产浏览器复核（headless CDP）：**移动 390** — `lm-cab-view` 渲染、分区 tab `flex`、移动统计 `flex` 且 0 个 button、桌面统计 `none`、`cw==sw==390`、三格 tab 文案正确、`window.next` 已水化；**桌面 1280** — `tabs=none`、统计 `space-around` 且 3 个可点按钮，版式与改前一致。

- **展柜移动端按小红书风格改版（仅 <960；桌面 ≥960 保持原版式）**：资料区改白底通栏并补 `LEMO号`/两行简介；统计行移动端退化为纯展示数字流；分区切换改用**Radix Tabs**（三格等分 + 黑色指示条，键盘 ←/→ 与 aria 面板关联）；卡片网格间隙 12→8、状态 pill 收成小胶囊；筛选工具组靠右收尾；移动端隐藏页内 FAB（添加入口统一到底导「+」）。
- **同页「+ → 添加藏品」链路修通**：同路径 push 不派发 `hashchange` → 改由 `BottomNav` 直发 `CABINET_ADD_EVENT`；**加载期点击不丢** → 新增 `src/lib/cabinetAddIntent.ts`，请求写 window 单例缓冲（模块级变量在 layout/page 两个 chunk 里是两份，见 LESSONS §1.2），正文挂载时消费补开抽屉，事件命中时同步清缓冲、60s 过期。
- **样式作用域收口**：展柜版面规则挂 `.lm-cab-view` / `.lm-cab-body`，不再裸覆盖共享类 `.lm-grid-cabinet`（收藏集详情页移动端网格保持 12px）。
- 验证：`tsc 0 / 315 测试 / next build 通过`；CI（PR #5）全绿；本地 CDP 390（含 Network 节流 2.2–2.5s 加载期点击）与 1280 双端复核。



- 用户令：「把展柜排版按小红书风格改造一遍」，按红线 12 走 PR 流程（**仅移动端**，桌面保持原样）。
- 资料区：去卡片框改白底通栏（负边距抵消页面侧距），补 `LEMO号：<handle>` 与两行简介；昵称 17/700。
- 统计行：移动端换成**纯展示**那一份（无 button、零键盘焦点），数字在上、标签在下、左对齐；桌面那份仍兼作分区开关（两条 DOM 由 `--desk/--mob` 分隔）。
- 分区切换：复用**项目 Radix Tabs**（`<Tabs panels>`），移动端三格等分 + 白底通栏，选中加粗 + 24×3 黑色指示条；键盘 ←/→ 漫游、`aria-selected`/`aria-controls`/`aria-labelledby` 与面板关联全部由 Radix 接线；桌面由 CSS 隐藏 tab 行。
- 卡片：网格间隙 12→8、正文内边距收紧、标题 13/600、状态 pill 改 shrink-wrap（原 `.lm-card__body > .lm-col` 默认 stretch 把 pill 拉成整行灰条）。
- 工具行：chips 独占一行后，搜索/排序/布局靠右收尾。
- **移动端隐藏展柜 FAB**；添加入口统一到底部导航「+」抽屉，并修好**同页**再点「添加藏品」打不开抽屉的缺陷（同路径 push 不保证派发 hashchange → 改为 BottomNav 直发 `CABINET_ADD_EVENT`，与 `/cabinet#add` 落地共用 `openAddNew`）。
- **样式作用域收口**：所有版面规则挂 `.lm-cab-view` / `.lm-cab-body`，不再裸覆盖共享类 `.lm-grid-cabinet`（收藏集详情页 `/u/<handle>/collections/<id>` 的网格间距不再被带偏）。
- **加载期点击不丢**：同页「+ → 添加藏品」在展柜正文挂载前点击会被吞（监听器还没注册）——新增 `src/lib/cabinetAddIntent.ts`：请求先记到 **window 单例**（模块级变量在 layout/page 两个 chunk 里是两份，见 LESSONS §1.2），`CabinetView` 挂载时消费缓冲补开抽屉；事件路径命中时同步清缓冲，避免重挂载又补弹一次；缓冲 60s 过期，防登录/切页后延迟弹出。
- 新增样式段 `src/styles/components/cabinet.css`（插在 feed-desktop 之前），全部移动规则写在 `max-width: 959px`。
- 验证：`tsc 0 / 315 测试 / next build 通过`；CDP 390：同页「+→添加藏品」开抽屉、移动统计 0 个 button、Radix tab 右方向键焦点与选中态联动、`cw==sw`；CDP 1280：tabs=none、统计 row flex/space-around/3 个按钮、FAB 可见；收藏集详情页移动端网格 gap 仍 12px（仅展柜内为 8px）。

## 已发版（2026-12-01 · docs）—— 所有改动强制走「分支 + PR」流程（031aa6e，PR #4；随 eb5a83a 上线）

> 纯文档，无运行时代码/迁移；随本批 `eb5a83a` 镜像一起进生产（仓库内规则即时生效）。

- 用户令：以后所有操作一律走 Fork/PR 流程，并写进项目文档。
- `docs/CONTRIBUTING.md` 新增「强约束」段：独立工作树 → 功能分支 → 本地闸门 → push 分支 → PR → CI 绿 → 合并 → （明示后）发版；**禁止直推 `main`**、禁止在主工作树 build/删 `.next`（会污染用户 `next dev`，LESSONS §1.1）、合并与发版需用户当轮明示；所有者不能 fork 自己仓库，以同仓库分支 + PR 等价实现；合并后清理工作树。
- `CLAUDE.md` 红线 12 由「停在 git status 等授权」改写为强制 PR 流程，并在验证闸门段写明「全程在功能分支的独立工作树里跑」；收尾清单同步改为「push 分支开 PR（CI 绿）→ 汇报 PR 链接」，不直推 main。
- `AGENTS.md` 入口加一条硬性提醒；`docs/README.md` 导航行改为「提交任何改动（强制走 PR）」；`docs/PARALLEL.md` 收口段改为「收口即开 PR，合并/发版等明示」。
- 验证：本改动为纯文档，无代码/迁移变更；CI（typecheck/test/build）作为闸门。

## 已发版（2026-11-30 · feat）—— 移动端可用性 + 详情页移动端小红书化 + 评论点赞/表情（dbc4157，PR #1/#2）

> 部署 v3 镜像外运（本地构建 0.8min + 传输 9s + 远端 1.6min）；三查 pocketbase ✓、web ✓、worker 首查旧镜像 ✗→force-recreate 复核 ✓（常态）；web `Ready in 445ms`、PB `Server started` + `✓ 14 个业务集合齐备`/`✓ 设置注入`、worker `ev:start`；`git HEAD` = dbc4157。生产闸门：api health 200、首页 200、www 301→主域、`/_/` 200、超管外部登录 200、匿名写 `comment_reactions` 400（createRule 生效）。**本批含 schema 变更**：迁移 `1796500000_comment_reactions` 已应用（`/api/collections/comment_reactions/records` 200 = 集合存在）＋新钩子 `commentreactions.pb.js` 已加载（`/api/lemo/comment-engagement` 200）。SMTP 闭环沿用 `90e68ba` 记录，本批未重复发信。生产浏览器复核（headless CDP 390 宽）：首页无横向溢出、`window.next` 已水化、底导「+」打开「发布/上传」抽屉三行齐全；详情页白底通栏 + 移动评论头（`共 N 条评论`）+ 吸底评论栏，聚合口按预期各请求一次。

- **数据访问层按业务拆分**（PR #1）：`posts`/`modparts`/`admin`/`core` 各拆子模块，原路径保留 re-export；新增模块地图、Fork/PR 流程、PR 模板与 CI（typecheck/test/build）。
- **移动端可用性**：软键盘 `--lemo-keyboard-inset`（含缩放/焦点两条防误判）、首页公告 3 行折叠、切 tab/搜索/分区后滚动复位、触控热区补 44px、首屏图 eager + 三处路由骨架 + PB preconnect、iOS 关自动大写、FAB 末尾留白、左右安全区。
- **帖子详情页仅移动端小红书化**：白底通栏、图片限高 contain + 圆角 + 圆点（桌面恢复缩略条）、大标题/正文/连排蓝字话题、「猜你想搜」、`共 N 条评论` + 只看楼主/N 赞、作者角标与楼中楼灰块、`✎ 说点什么…` + ❤/★/💬；**桌面 ≥960 保持原 B站/贴吧语言**（白面板 + 左头像 + 双 tab + 圆角输入胶囊）。
- **评论点赞/表情互动**：新集合 `comment_reactions`（`emoji=""` 点赞、非空表情，UNIQUE(ownerId,commentId,emoji)），服务端钩子校验评论存在/归属帖子/表情白名单；聚合口按 `GROUP BY` 一次算完（`arrayOf(new DynamicModel(...))`），写入后拉单条权威计数收口；失败按键回滚、慢网快照只合并未触碰字段、同键限并发。
- **底部「+」= 发布/上传入口抽屉**：发布笔记 / 上传改件（featureFlag 门控）/ 添加藏品（`/cabinet#add` 自动开抽屉）。
- **搜索框双 × 修复**：隐藏 `type="search"` 原生清除按钮。
- 验证：`tsc --noEmit` 0；`npm test` 315/315（新增 comment-reactions 单测）；`next build` 通过；CI（PR #1/#2）全绿；生产闸门见上。

## 已发版（2026-11-30 · feat）—— 预拼装去掉顶部投稿红条（b8a5653，PR #3）

> 部署 v3 镜像外运（本地构建 0.9min + 传输 9s + 远端 1.6min）；三查 web ✓、pocketbase/worker 首查旧镜像 ✗→force-recreate 复核 ✓（常态）；web `Ready in 842ms`、PB `Server started` + `✓ 14 个业务集合齐备`/`✓ 设置注入`、worker `ev:start`；`git HEAD` = b8a5653。生产闸门：首页 200、`/build` 200、www 301→主域、api health 200、`/_/` 200。生产浏览器复核（headless CDP 390 宽）：**红色投稿条已消失**、5 枚筛选 chip + 白卡网格完好、`window.next` 已水化、`cw == sw == 390` 无横向溢出。**本批纯前端、无迁移**，PB 未做 schema 变更（仅因 image id 变化被 force-recreate 一次）。

- 用户令「上边红色按钮（上传我的改件）影响观感」：删除 `/build` 顶部的红色投稿条（原在「全部」「改件」两档常驻）。
- 投稿入口统一保留在底部导航「+」（发布/上传抽屉 → 上传改件），不再有第二处重复入口。
- 空态文案随之改口径：「或从上方『上传我的改件』投稿」→「可用底部『+』上传投稿」；清理随之无用的 `IconPlus` / `useRouter` import。
- 排版不变（仍为小红书语言：白色胶囊搜索 + 胶囊筛选行 + 2 列白卡网格）。
- 验证：`tsc 0 / 315 测试 / build 通过`；CI（PR #3）pass；390 与 1280 宽截图确认红条消失、筛选行与网格不变、无横向溢出。

## 已发版（2026-11-30 · chore）—— 仓库整理：文档索引、更新日志归档与后端实验目录（f24858b）

> 部署 v3 镜像外运（本地构建 0.9min + 传输 10s + 远端 1.5min）；三查 web ✓、pocketbase/worker 首查旧镜像 ✗→force-recreate 复核 ✓（常态）；web `Ready in 811ms`，PB `✓ 14 个业务集合齐备`/`✓ 设置注入`，worker `ev:start`。生产闸门：api health 200、首页 200、www 301、`/_/` 200、超管外部登录 200。**本批无运行时代码与 schema 变更**，SMTP 闭环沿用 `90e68ba` 发版记录，未重复发信。

- 将 Java + MySQL + 可选 Redis 备选框架放入 `experiments/backend-lab-r2`，补充启动、对照复跑和证据归档说明；Docker 上下文忽略该目录，实验产物由嵌套 `.gitignore` 排除。
- 新增 `docs/README.md` 与 `scripts/README.md` 导航，README/HANDOFF/LESSONS 接入锚点与入口；10 月和 11 月早期更新记录归档到 `docs/changelog/`，96 个既有小节全部保留，只调整了相对链接。
- 验证：`npx tsc --noEmit` 通过；`npm test` 312/312；`next build` 通过（31 个静态页生成）。

## 已发版（2026-11-30 · feat）—— 互动账号隔离与加工任务字段权限（90e68ba）

> 部署 v3 外运三查全 ✓（worker ✗→force-recreate 自愈）、HEAD 对齐 `90e68ba`、迁移 1796400002 已应用（`upload_jobs.listRule` = 加工集合）、setup ✓ 14 集合。生产闸门：① api health 200 ② 超管外部登录 200 ③ SMTP 闭环 200/204/200/204 ④ 匿名 `job-status` 401 / 演示账号 200、web 日志 0 error；首页 200、www 301、`/_/` 200。论坛字段投影默认关闭，本批未开。

- 点赞、收藏和待同步操作按账号分区。异步写入持有发起账号的身份，换号后不会把操作写入另一个账号；账号切换后从服务端重拉。旧版无归属的本地互动记录留在原键，升级后以服务端账号数据重建。
- PocketBase 仅向加工身份和超管开放原始任务。作者和站内管理员经摘要接口读取授权范围内的数据，个人统计只查本人。加工状态接口和迁移放在同一发版批次，回滚时同步恢复规则和调用方。
- 论坛列表字段投影（默认关闭，`NEXT_PUBLIC_LEMO_FORUM_PROJECTION=1` 开启）：`getPostsPaged` 与作者批查只取卡片字段。本地页面验收：SSR HTML 95,330→87,753B（-7.9%），论坛续页浏览器接收 26,703→16,992B（-36.4%），封面/头像/详情链接逐项一致；续页显示稳态无可重复改善。

## 已发版（2026-11-25 · feat）—— 管理员「内容」页签：预拼装展示层 CMS + 改件/机体编辑（515b949/aaedda9）

> 部署 v3 外运三查全 ✓（worker ✗→force-recreate 自愈常态）、HEAD 对齐 aaedda9、迁移 1796400000/01 应用（build_models 公开读 3 行实锤）、setup ✓ 14 集合。生产闸门：① api health 200 ② 超管外部登录 200 ③ SMTP 闭环 200/204/200/204（**推广期口径**：1795600000 摘 verified 子句→未验证登录 200 预期，DEPLOY 闸门③文案同批修） ④ 匿名抽查 5/5；本批生产腿：防越权对照 400/404/404 + admin 200 六项、管理面产品路径 14/14（封面直链 api.lemo67.com、ISR 60s 传播、复原零残留）、verify-m1 ALL GREEN；生产四帧亲验（桌面卡面/移动卡面/管理编辑器/首页）。探针号/kit/会话全清（204×4）。
> 本地隔离探针（E 盘副本独立 build + 临时 PB 8093 + next 3105，不碰主树 .next 与 :3000 别会话 dev）：tsc 0 / 单测 307/307 / build 0；CDP desktop 17/18 + mobile 3/3（单 FAIL 为探针与 ISR reload 抢帧，现帧独立复断 4/4）；双端六截图亲验。

- **/admin 第十二页签「内容」**：预拼装型号 / 改件 / 机体索引三区块；挂载即拉全量、区块切换保编辑态（display 切换同 visited 教义）；错误 toast 真因（管理端不静默）。
- **预拼装展示层 CMS**（王睿定：展示层而非全量迁库）：新表 build_models（迁移 1796400001 + 种子 lm01/02/03）只存封面/文字/角标/排版行开关；234 分件几何仍走 Blender 管线代码。build.ts 远程行覆盖展示字段、离线/读失败回落 mock；封面 url 由 photo 文件字段派生 640x0 不入库（posts 教义）。
- **型号编辑器**：封面真图上传/移除（复用 uploadPhoto/applyPhotoEdit）+ CoverFocusPicker 取景；名称/系列/品类/难度/精度/零件/步骤/预计时长/来源说明可改；layout 双行开关由 ModelCard 消费（undefined=显示、显式 false 才隐藏，卡片骨架不变）。
- **改件管理编辑**（mod_parts isAdmin 兜底分支既有，零迁移）：标题/简介/适配文/门类/授权档/取景；效果图增删 + **点图设封面=移到首位**（PhotoEdit 新增 reorder 纯重排路径，core.applyPhotoEdit kept fetch-blob 重传；不传 reorder 既有调用方零回归）。
- **机体索引开闸**（迁移 179640000 kits 写规则 isAdmin）：新增/编辑名称/厂商/等级/比例/简介；同名 UNIQUE 撞车转可读错误。
- **自捉缺陷修**：改件重排保存后 hook 基线未重置 → 后续纯文字保存误判纯重排重传 kept；图片提交成功后 photo.init 重置基线（LESSONS 2.46）；复验实锤：重排落库改名一次、随后纯文字保存文件名零变化。
- **已知边界**：/build ISR 60s（既有 A 案）管理员改动卡面最迟 60s 可见；内容面板无并发修订提示（同既有 admin 面板口径）；kits 删除未开（链接表孤儿行裁决留待）。
- **新坑入 LESSONS**：2.44 ISR 探针等过期+reload、2.45 跨常驻面板点按钮 checkVisibility、2.46 状态机提交后重置基线、2.47 闸门期望值对当期迁移（推广期 authRule）+bash UID readonly、2.48 headless Edge window-size 偶发失效→Emulation 强制视口。

## 已发版（2026-11-24 · fix）—— 桌面卡面 :active 晕开退役（5c765d5，王睿桌面灰圆报障）

> 部署 v3 外运三查全 ✓（pb/worker 自愈常态）、HEAD 对齐、启动段无 ERR。生产桌面鼠标探针 3/3（按住 150ms :active 在但灰罩 opacity 0、抬手无残留、按钮仍 0.98+变深）。

- 根因：卡面晕开规则挂 `:active` 不分指针类型——鼠标 mousedown 起晕、click 导航截断留灰半圆（touch hook 只管触摸，管不到 :active）。
- 修：卡面规则只认 touch hook 属性标（[data-lm-pressed]/[data-lm-tap]），摘 :active；桌面卡面无按压晕开（B站 web 语言）；按钮 :active 收缩变深保留（正常 web 反馈）。
- 验证：tsc 0 / 单测 307/307 / build 0；桌面鼠标探针 3/3（按住 150ms :active 在但 opacity 0、抬手无残留、按钮仍 0.98+变深）；触摸回归 10/10 不回归。

## 已发版（2026-11-24 · feat）—— 帖子详情页 B站排版（ad62ea5 + fafed83，王睿参考图批）

> 部署 v3 外运三查全 ✓、HEAD 对齐 fafed83、启动段无 ERR。生产探针 10/10（顶栏+游客见关注/双tab计数与服务端一致/楼号退役/meta行/灰盒/底栏簇/点赞相对初态翻转/赞列表行数=赞数/桌面双吸顶56px/console 清洁）；移动+桌面截图亲验。
> **补修 fafed83**：平移 PostActions 时漏游客语义（旧互动条游客可见赞/收藏、B站参考图游客底栏有计数）→ 计数簇常驻、登录引导同行共存；生产探针 P6 抓出（游客态簇 null）。

- **作者中心吸顶顶栏**（PostHead）：返回+头像/名字+关注（follows 既有通道；本人帖不渲染）+分享+⋮菜单（本人管理/他人举报，PostManage/ReportSheet 平移）；旧「帖子详情」TopBar 退役。
- **评论/赞双 tab**（吸顶于顶栏下）：评论 N（含楼中楼，旧 bar 同口径）/ 赞 N；只看楼主 chip 留 tab 行右端；**楼号退役**、楼主徽章保留（B站 UP 标语义）。
- **赞 tab = 赞者列表**（LikersPanel）：user_interactions 读规则本就公开（1792343522 只收紧写删，生产 guest 200 实锤）→ 零迁移；getPostLikers = like 行 + users in-filter 富化（overlayAuthors 先例）；空态诚实。
- **评论卡 B站语言**：头像左+内容右（两端同构，桌面贴吧竖栏退役）；meta 行时间+回复左/删除举报右；楼中楼灰盒预览 2 条+「共 N 条回复」展开。
- **吸底栏计数簇**：输入胶囊+评论数跳转+收藏+喜欢（PostActions 点赞/收藏平移，组件退役删除）；分享/举报移顶栏。
- **验证**：tsc 0 / 单测 307/307 / build 0；CDP 15/15（顶栏/双tab/楼号退役/meta行/预览展开/底栏点赞相对初态翻转/赞列表/只看楼主/他人帖关注/桌面双吸顶）；移动评论區+桌面新加载帧截图亲验（切视口空白=重绘伪影，hit-test/新加载帧判真）。

## 已发版（2026-11-24 · fix）—— 卡面按压时机：拖动不亮、快 tap 不留半圆（2325d34）

> 部署 v3 外运三查全 ✓（pocketbase/worker ✗→force-recreate 自愈常态）、HEAD 对齐 2325d34、启动段无 ERR。生产探针 10/10（拖动不亮×2、长按晕开×3、快 tap 满罩×2、按钮立即、导航返回无残留、console 清洁）；生产满罩帧截图亲验（整卡淡暗无灰圆）。

- 卡面（.lm-note/.lm-card）down 只挂候选+90ms 定时器：移动 >8px 全程不亮（修拖动闪灰）；按住超 90ms 才亮、晕开保留。
- 快 tap（up 时没亮过）→ 满罩瞬现（data-lm-tap 跳过晕开）120ms 后摘属性 140ms 淡出；导航截断时是整卡淡暗不是灰半圆。按钮等非卡面保持 down 立即反馈。
- tap 规则双标齐挂与按下态同特异性、源序在后取胜（首版单标 (0,3,1) 输给按下态 (0,4,1)，晕开仍赢=半圆复现，探针抓出后修）。
- 验证：tsc 0 / 单测 307/307 / build 0；CDP 10/10（拖动不亮×2、长按晕开×3、快 tap 满罩×2、按钮立即、导航返回无残留、console 清洁）；满罩帧截图亲验。

## 已发版（2026-11-24 · fix）—— 本机副本封面回刷（d3cc757，王睿手机报障）

> 部署 v3 外运三查全 ✓（pocketbase/worker ✗→force-recreate 自愈常态）、HEAD 对齐 d3cc757、启动段无 ERR。生产验收 5/5：生产 origin 种坏 url 副本（模拟报障手机，纯客户端）→ 对账自愈回刷 api.lemo67.com 直链 → 首页卡真图 nw640 → 桌面同卡真图 → console 清洁；截图亲验；探针副本已清。

- **症状**：作者本机首页卡落粉色相机占位、详情有图；仅"发过该帖的设备"复现（新 profile 探针不复现）。
- **根因**：首页流合并本地副本优先（dedupe 保留靠前），副本 covers 的派生 url 陈旧/空时卡落占位；对账只回刷计数不回刷封面。
- **修**：reconcileLocalPosts 投影补 `id,collectionId,collectionName,photo,covers`，活行经 withPostPhoto 现派生三档直链回刷副本（顺带联动服务端改封面/多图）；**派生 url 为空绝不回刷**（宁保旧值不覆空）。
- **过程中自捉一缺陷**：首版回刷投影漏 id → PB fields 不自动带 id → getURL 静默回空串 → 回刷把副本好 url 覆写成空；SDK 对照实测（缺 id/缺 collection 均回 "" 不 throw）后补 id + 空值护栏。
- **验证**：tsc 0 / 单测 307/307 / build 0；CDP 端到端 6/6：发布→副本 url 非空→首页卡真图→**人为改坏副本 url 重挂载自愈**→桌面同卡真图→console 清洁；双端截图亲验。
- **探针残留记实**：六轮探针各发一条同名帖入本地演示库（非去重缺陷）；栈重置即清。

## 已发版（2026-11-24 · fix）—— 改件封面/展示名/首图取景（cce5666）

> 闸门：tsc 0 / 单测 307/307 / build 0；本地 CDP 9/9 × 双窗口。部署 v3 外运三查全 ✓（worker ✗→force-recreate 自愈常态）、HEAD 对齐 cce5666、启动段无 ERR；迁移 1796300000 生产列探针 200（coverFocus 在）；生产探针 5/5 + 双端截图亲验（移动不滚动帧/桌面：两改件卡封面真图 nw640、作者名=text 非「设计师」）；worker 顺带加工菲尼克斯件 ev:done。
> headless 口径记实：columns 瀑布流**程序化滚动后**截图封面空白=重绘伪影（hit-test 中心=IMG、不滚动帧正常），非产品缺陷；桌面 grid 不受影响。

- **改件列表封面不显示修**：PB fields 投影只回请求列+id，丢 collectionId/collectionName 致 getURL 派生不出直链、封面全落渐变；CARD_FIELDS 补系统列（详情全行故此前正常）。
- **作者展示名空串回落 handle**：11-17 起昵称选填，留空账户 name="" 被显示成「设计师」/空名；modparts 富化、posts overlayAuthors、发帖/评论写入口统一 `name || handle`；注册表单形态不动。影响面含新用户名下的帖子/评论（读时覆盖联动历史行）。
- **改件上传首图取景**：mod_parts 加 coverFocus json 列（迁移 1796300000，[x%,y%] 同 posts cover.focus）；抽 CoverFocusPicker 共享组件（双比例预览+水平/垂直滑杆），改件投稿/续编页接入、帖子页换用同组件；列表卡 Cover 消费 objectPosition。
- **验证**：tsc 0 / 单测 307/307（+6 取景容错）/ build 0；本地 CDP 9/9 × 双窗口（空昵称显示 suzaku / 恢复显示朱雀流）；帖详情空快照→handle 端到端实锤；取景读回 [0,100]、键盘动滑杆预览联动、选图才给取景器；双端截图亲验（封面裁剪底部=focus 消费视觉实锤）。
- **探针口径纠偏记实（均非产品缺陷）**：curl 中文 argv GBK 损坏（§八.24 复踩，改 UTF-8 文件体）；/build 改件卡水合后客户端拉取（curl HTML 断言必空）；详情 URL 走 legacyId；getURL 路径段=collectionId；headless 截图"伪影"实为测试图内容（hit-test 三件套判真，LESSONS §二新条）。

## 已发版（2026-11-23 · feat）—— 按压反馈重设计（d93897b）

> 闸门：tsc 0 / 单测 301/301 / build exit 0；本地 headless Edge CDP 13/13 + 截图亲验。部署 v3 外运三查全 ✓（pocketbase/worker ✗→force-recreate 自愈常态）、HEAD 对齐 d93897b、启动段无 ERR；生产探针 14/14（视口 5 图零破图、按压计算值+截图亲验、reduced-motion、滑动取消、console 清洁）；guest list 200 / PB health 200。
- 笔记、改件和预拼装型号使用同款黄色收藏星标，切换时图标和计数保持位置。
- 按钮按下时轻微收缩、色调变深；论坛帖子行、发现流笔记和模型卡片从中心扩散半透明灰色，松手淡出。系统开启减少动态效果时保留明暗反馈。
- **探针口径两纠（均非缺陷）**：① reduced-motion 下过渡读数 `1e-05s` 而非 `0s` = globals.css 全局 `.01ms !important` 钳位，行为即瞬时无动画；② 生产「破图」FAIL = 3Mbps 出口大图 800ms 未下完 + 折叠下 lazy（直链 curl 200/557KB 实证），改滚入视口后相交 img 25s 轮询断言。

## 已发版（2026-11-23 · fix）—— 审查六修 + drill 判据校正（25f5de9 / c8c6077 / 59ea8cc）

> 静态审查六发现（点名三 P1 + drill P1 + 两 P2）逐条核实为真并修。部署三查全 ✓（worker ✗→force-recreate 自愈常态）、HEAD 对齐、启动段无 ERR；回归电池 65/65；生产取证 8/8 四截图亲眼看；drill 服务器实跑 integrity=ok、清单 27 条 0 缺、storageFrom=oss-backup、REAL_EXIT=0、零残留。脏树属并行会话在途文件 → 干净 worktree 外运（§八.51）。
- **P1 私信补拉跳段**：旧逻辑页码+游标同时推进（250 积压第二轮取第 2 页直读 201–250）。改纯函数 `drainBackfill`：恒取第 1 页、filter 游标之后、局部游标按行连续推进，与实时事件推进的共享游标分离、收尾取较新者。回归 4 例：250 积压三批取齐顺序连续、补拉期间注入新消息不漏不重、无游标不补拉、单批即停。
- **P1 跨设备旧表单覆盖**：旧逻辑提交时重读 existing.updated 当基线=把别设备新修改当自己基线。改**打开编辑器时捕获基线**（baseUpdated 读取端派生不入库；三类型+五读取映射+三保存 threading）。隔离验收：设备 B 保存后 A 旧表单 400、重开新基线 200、旧内容未落库；收藏集同款。**残留边界**：钩子校验与 save 间毫秒级并发窗非原子（真原子需 SQL 级条件更新），登记不声称。
- **P1 店主恢复运营停用**：PB 规则层做不到字段级限制 → shopsguard 钩子：非超管非管理员 status/ownerId 不可改（400 中文文案）、店铺资料可自维、创建强制 active。验收：店主恢复停用 400／改资料 200／转移归属 400／管理员恢复 200／创建带 disabled 被盖回。
- **P1 drill 证明不了异地备份**：storage 改从 **OSS 备份桶 rclone 恢复**（backup 容器持配置；失败即演练失败、不回落生产卷）；对账升级为**恢复库 DB 五表全量文件引用清单**逐条查恢复 storage 存在性（多图数组/单值两态）+ sqlite integrity_check + 直链抽查；失败非零退出（实跑 REAL_EXIT=1 实测；管道 `$?` 取 tail 退出码的量具伪影已纠）。
- **drill 判据校正（c8c6077，生产实跑实锤）**：计数对照「备份 vs 当前生产」在备份后有合法增删时必不等（并行会话清测试号致 mod_parts 4→1）→ 降为**信息性 delta + NOTE**；过闸判据=可恢复性（integrity+清单+直链+快照写）。
- **P2 同状态覆盖举报结论**：prev=resolved 再提 resolved 且 resultNote 变化 → 落 `action=amend` 审计痕（修改人+前后结论）；跨状态仍 400。验收：amend 痕前后结论真、同结论不落痕。
- **P2 认领自报审批态**：非超管创建强制 pending+清空 handleNote；批准前核对组织当前归属（已被他人认领 → 400 不续链，throw 不再被 catch 吞）。
- **OpsPanel 渲染 drill 新字段**（integrity/清单/storageFrom）+ 计数差预期解释（59ea8cc）；METRICS 台账同步刷新（全局转化口径 100% 1/1，系生产测试号清理后实数）。
- **验收**：301 单测 / tsc 0 / 隔离验收腿 17/17 / build exit 0；回归 65/65；生产取证 8/8。
- **环境记实**：本链前本地 Docker Desktop daemon 停（v3 外运前置），启动并等就绪（本地可逆服务启动）；本地 8090 演示 PB 已停，build 静态生成走 mock 回落 exit 0，生产不受影响。

## 已发版（2026-11-23 · feat/fix）—— ROADMAP 批 3/4：B4 统计汇总 + B5 一致性 + B6 治理审计 + B7 观测恢复（7062670，脚本修 84340e1…5cb27ef）

> 部署 v3 外运三查全 ✓（worker ✗→force-recreate 自愈常态）、HEAD 对齐、启动段判读无 ERR；迁移功能探针（clientToken filter 200、report_audit/ops_snapshots 表在、私密集游客不可读）；observe.sh 与 recovery-drill.sh 服务器实跑（凭据只 source 在服务器 shell，回显与落库只有计数）。
- **B4**：`/api/lemo/mod-stats` 服务端按作者/作品/日期区间汇总（UTC 自然日、累计日人次、earliestDay 统计起始日、本人恒只读自己/管理员代读）；看板区间 chips（7/30/全历史）+ 口径标注 + 「同期投稿转化」与全历史「上传→发布」口径分开 + 读取失败重试态。
- **B5**：`messages/send` 客户端 clientToken + 服务端去重（双击/超时重发只一条）+ 拉黑双向镜像；重连按 (created,id) 游标稳定序补拉（online+45s 对账）；ChatPane 失败重试复用同 token；互动 pending 账每次 boot 写穿 + boot 对账以账号真值为准（跨设备取消后各入口一致）；**collection_sets 规则修两真缺陷（旧 updateRule=任意登录用户可改他人集、私密集公开可读）**；cabinetrev 版本基线钩子（陈旧基线 400「别的设备保存过」）。
- **B6**：report_audit 内部证据分离表（仅管理员）+ filed/resolved 双痕（处置人/时间/前后状态）+ 双管理员同处一条冲突闸 400 + 举报者只见 resultNote 结论；shops 失效停用（作品详情仍可访问）；org_claims 人工认领（同组织同人 pending 去重→批准 claimedBy 落位）；后台店铺外链/组织认领页签。
- **B7**：ops_snapshots + observe.sh 四类观测（队列最老等待/各步结果/三容器资源/源站按域流量/备份最新/CDN 证书与回源）+ recovery-drill.sh 隔离恢复（DB 备份 + storage 只读拷贝 → 一次性容器 → 计数对照 + 文件引用可达）+ 后台运维观测页签。
- **页面收口**：login returnTo 回原站内任务（只收本站相对路径防开放重定向）、编辑资料部分成功语义（文字已保存/头像失败分开告知）、我的帖子管理行+更多菜单（动作失败保留原显示）、404 返回来源+首页双出口。
- **验收**：286 单测 / tsc / build；隔离 API 对账 25/25；UI 腿 12/12 四截图亲眼看；跨设备对账腿 4/4；发版后回归电池 65/65；生产取证 10/10 四截图亲眼看（运维观测真痕+演练刚刚+看板诚实零+双端列表）。
- **验证期修五真缺陷**：ReportsPanel 筛选竞态（晚到空响应盖掉行列表，seq 闸）、pending 账挂一次性迁移 loop（MIGRATION_KEY 置位后离线登记永远留本地）、PB 0.40 after-create 钩子 e.auth 恒 null、required 文本拒空串（filed 痕 handlerId）、filed 痕在 create request 阶段 id 未分配（移 AfterCreateSuccess）。
- **脚本生产实跑修（同批验证 loop）**：.env 带空格值 sh source 不容忍→sed 只取超管两变量；caddy 访问日志在容器卷→docker exec 取；宿主无 unzip→PB 镜像解包；PB 原生备份只含 DB→storage 只读拷贝补文件引用；photo 多图数组单值 sed 失配 + `photo!=""` 命中空数组行→`photo:length>0` 取首元素；trap 早注册（解包/拷贝阶段失败也清目录）。
- **演练实数**：backup pb_backup_acme_20261122162934.zip、4–5s、计数对照 mod_parts 4/4 / posts 312/312 / users 38/38 / jobs 4/4、fileRefOk=true。**观测实数（容量证据）**：api 域源站 20000 reqs/466MB vs www 17155/80MB（API 与文件流量占主导）；三容器内存 151/48/47MiB（上限 384/512MiB 余量足）；CDN 证书 assets 2027-01 / static 2027-02 / api 2027-01 到期。
- **探针债**：隔离库随目录删；impersonate token 服务器临时文件用后即删；drill 临时目录 trap 清理零残留。

## 已发版（2026-11-23 · feat）—— ROADMAP 批 2：B3 索引搜索公开读 + 找作品看作品页群（41f20b9）

> v3 外运三查全 ✓（worker 自愈常态）；迁移功能探针 titleHistory filter 200（缺列会 400）；回归 65/65 + 生产腿 8/8 + 三截图亲眼看。
- **B3**：listModPartsPage 服务端分页摘要（filter / `-created,id` 稳定排序 / fields 列投影 / 按页富化作者与机体，退役全目录+全 users 表读）；titleHistory 旧名搜索（钩子改名追加留最近 8 条）；getModPartPublic 详情单行取全量；sitemap 翻页破 200 上限；4 条按需索引（status+created / authorId+status / 链接表双向）。
- **页群**：ModelList 客户端分页+加载更多跨页去重+返回保持（筛选态+已加载页+滚动位 sessionStorage）；体验浮层开前按需取全量；详情/作者页单行与服务端按作者筛选；续编机体多选落链接表（fitText 自填文本原样保留）；搭车队列 succeeded 行 stageLabel 收敛「加工完成」。
- **同批流量对照**（worktree 9769584 vs 41f20b9，同源未压缩冷缓存 8s 同口径）：1,454,394 → 346,867 字节（**-76.1%**）；生产压缩冷缓存 303,082（批 0 基线 1,119,183 系批 1 前且压缩状态口径存疑=只作参考）。归因只写已验结构（目录出 RSC、客户端 fields 取数、play-url 按需）；入口 chunk 磁盘字节改后略大，1.1MB 差在 prefetch 等二次加载、chunk 级构成未解剖=不声称。
- **验证期修四真缺陷（返回保持链）**：StrictMode 模拟卸载以初始空态覆盖好快照（loadingRef 同步守卫）、Next 路由归零事件污染滚动记录（点链接那一刻冻结）、rAF 早于 commit 被短页夹住（commit 后补滚）、快照不可信输入未 sanitize。
- **验收**：254 单测 / tsc / build；隔离 PB 20/20；浏览器腿 16/16；生产 8/8；探针零残留。

## 已发版（2026-11-23 · feat/fix）—— ROADMAP 批 1：B1 续编 UI 腿 + B2 加工摘要与运营重试 + 摆位三动作（369ea8f / 23d278f / 9769584）

> 批 1「后端先兼容旧前端再放开新入口」收口段。三次部署（批本体 / latch 修 / 水合修），三查全 ✓（worker ✗→force-recreate 自愈常态）、HEAD 对齐、pb/web/worker 启动日志判读无 ERR。
- **B1 UI 腿**：投稿页 `?draftId=` 续编模式（预填 + rev 回传 + 效果图 keep/remove/add + 不碰 GLB + 补图后 rev 同步防同 tab 假冲突）；/me/parts 续编入口、作品与加工双状态分行、hidden 原因与可用操作（含续编）。
- **B2**：job-status 服务端映射路由（error 原文与对象键不出服务端）+ job-retry 去重闸路由（failed 专用、同 part+inputKey 活跃即拒）+ /admin 第八页签「加工队列」（重试按钮仅 failed 行）；契约测试 11 条。
- **摆位页**：保存摆位 / 恢复摆位（回最后一次成功保存）/ 复位视角（只回相机）三动作区分 + 未保存离开守卫（站内 confirm + beforeunload）+ 保存防重复。
- **两个真缺陷（生产闸门抓出、对照实锤定位）**：① phase latch——首跑 getOne 404 锁死 forbidden、二跑成功不复位；② **AsyncAuthStore 水合异步**——首挂载 effect 里 authStore.token 尚空 → getOne/play-url 走游客 404（SDK getOne 404 / 同 URL 手动 Bearer 200 / performance responseStatus 抓包三重证）；修 = `persistedToken()` 直读落盘（persistedUserId 同款教义）+ 摆位读写显式 Bearer fetch + play-url/job-status 兜底。
- **验收闸门 65/65（截图亲眼看）**：四变更面（续编模式 / 双状态行 / 摆位编辑器 / 加工队列）+ 匿名双端；真实注册闭环、提权五连、B1 rev 三态/下架块/续编 UI/效果图三态、摆位真上传腿（最小合法 GLB + ticket + PostObject）三动作 + 守卫取消腿、/admin 重试入队；m1 生产腿 ALL GREEN；预闸 tsc 0 / 235 测试 / build 0。
- **批 0 桌面基线（发版前窗口采）**：六页 TTFB 32–161ms、请求字节、console 0、八截图；真机腿标待测归王睿。
- **探针债**：测试号/草稿/任务行/OSS 对象自建自删全 204（含按 probe.glb 特征清孤儿任务）；impersonate token 只进脚本变量、服务器临时文件用后即删。
- **残留润色（搭批 2）**：加工队列 succeeded 行 stageLabel 显「校验中」，应按 status 收敛「加工完成」；摆位真机取景腿归真机验收。

## 已发版（2026-11-23 · feat/fix）—— B1 续编契约 + D1 管理员写通道（6a30ba8 / bb234cd）

> ROADMAP 批 1「后端先兼容旧前端」段。部署两次：6a30ba8 与 bb234cd 各一次 v3 外运，三查全 ✓（worker ✗→force-recreate 自愈常态）、HEAD 对齐、pb `Server started`+✓14 集合+✓设置注入、web Ready、worker ev:start；rev 迁移以功能探针实锤（游客读 mod_parts 带 rev 列；PB 0.40 启动日志不逐条打迁移）。
- **B1 续编契约**：迁移 1795800000 加 rev；hook 条件更新（stale rev 400 中文文案、钩子自增、不带 rev 的旧前端 PATCH 自然通过）+ hidden 禁作者再上架（余字段仍可编辑）；api 三件套 getMyModPart / updateModPartFields / updateModPartPhotos（复用 applyPhotoEdit 的 keep/remove/add 三路径）。隔离临时 PB 探针 12/12 + 生产腿 rev 三态/下架块全绿。
- **D1 管理员写通道**：hidden 字段在 API 层剥离非超管写入（判别实锤：超管写生效、admin 写 official 生效而同请求 isAdmin 被丢、规则层仍真）→ `POST /api/lemo/set-user-flag`（e.auth 实时判 admin + app.save 直写、白名单五键、他集合身份 401）；admin.ts 指认/封禁改走通道；契约测试 9 条。生产腿指认回读/撤权 403/封禁解封全绿。
- **bb234cd 更正记实**：该笔 commit message 声称「JSVM 日期列写空」系误诊——当时 46/47 的唯一 FAIL 是闸门回读 sed 不认带引号字符串的假阳性。对照实验（隔离 PB 跑 6a30ba8 旧钩子 vs 新钩子同探针）证旧钩子空格形日期落库正确（PB save 自动归一 .000Z），旧版唯一缺口=非法日期不拒。bb234cd 实际收益=非法日期 400 + 显式归一（防御性加固）。已推历史不改，于此更正；回读改 grep -o + cut 并以已知值自证后才重跑。
- **验收闸门 48/48（截图亲眼看）**：真实注册闭环 A/B（Turnstile headless 拒 render、headed 解题）、提权①②④⑤、B1 生产腿、D1 封禁/解封、匿名首页/登录/详情双端+投稿页 console 0、无演示按钮/明文凭据；m1 生产腿容器网络内 ALL GREEN；预闸 tsc 0 / 224 测试 / build 0。
- **探针债**：测试号/草稿/**任务行**自建自删全 204（任务行比草稿活得久是分母真相源设计，探针必须自清；上一轮遗留 failed 孤儿任务 q09xw4ylf2zuz5e 已手工清 204）。

## 已发版（2026-11-22 · 五批连发）—— 触摸反馈/投稿流程/模型预览 + 直传 MIME + 安全加固 + 分步发版工具 + 导航文档（07d57db…a21472e）

> 部署时序：并行会话 ~15:30 已部署一次（按 commit 分段镜像 tag `lemo-web:a21472e`/`lemo-pb-release:3a0a68b` 与容器 Up 时长实证）；本会话 22:25 deploy v3 外运 recreate 复核（docs 批不进镜像、上下文与 a21472e 同），三查 pb✓ web✓ worker✗→force-recreate✓（§八.42 自愈常态），远端 HEAD=92bbd85，pb `Server started`+✓14 集合+✓设置注入、web `Ready in 488ms`、worker 新容器 ev:start 队列空闲。
- **投稿、封面构图与改件预览（a21472e）**：模型投稿展示文件格式、大小、效果图缩略图和实际上传阶段；失败保留表单，可从已完成的步骤继续，草稿已保存时可单独补图或直接进入摆位。发帖和编辑支持同时预览手机与桌面封面裁切、调整构图焦点；沿用现有封面 JSON，旧作品默认居中。改件详情与体验浮层加载时展示实装图，按设备提示操作，旋转、平移或缩放后可回到作者的初始摆位视角。
- **点击与触摸反馈（a21472e）**：常用按钮和筛选标签按下时加深并显示内阴影，发现流与预拼装的卡片封面随按压变暗，底部导航图标按下时轻微收缩。松手恢复，开启「减少动态效果」后导航仅以明暗反馈。普通链接恢复系统触摸高亮。
- **修复改件直传 403（065dd5f）**：浏览器按票据设置上传文件分段的 MIME，同时保留本地文件名与原始字节。增加 GLB 无类型、STL 被识别为通用二进制的回归测试。
- **安全与可靠性（3a0a68b）**：为模型上传增加原子预留、OSS PostObject 大小限制、过期未绑定对象回收。签名与回写校验对象归属，历史产物键按成功任务核对。注册验证移入 PocketBase 创建请求链，worker 切换独立加工身份。清理自作品删除或换源起保留 30 天，查询失败和删除失败均保留重试。STL 和 GLB 共用实际体积检查。个人展柜全量分页，远端非 404 查询错误向上抛出。部署核对镜像与远端提交；PocketBase 安装包锁定摘要；Next.js 与 PostCSS 升级。真实临时库验收命令为 `node scripts/verify-storage-guards.mjs`；生产构建后加 `--web` 可联验 Next.js 签票与播放，使用隔离配置，不访问 OSS。
- **发布工具（b6e8844）**：修正断点串用、完成后空跑、远端状态未知仍部署、推送前分支校验、写探针请求正文及报告证据。增加隔离子进程回归测试，覆盖 Git、SSH、HTTP 和中断续跑。
- **文档（07d57db）**：更新 README 的产品定位、运行架构和本地开发入口；AGENTS 保持规则索引，工作守则补充认证历史口径，LESSONS 增加任务导航。[交接指南](docs/HANDOFF.md)记录工作区基线、验证证据和下一步的填写方式。
- **验收闸门（本会话发版后实测 37/38，六截图亲眼看）**：health 200、超管外部登录 200（凭据留服务器 shell 只回显码）、Turnstile 空 token 400/假 token 403、游客 mod_parts 与 sensitive_words 200 空集、upload_reservations 游客 200 空集（owner 分支）、processing_workers 403；**真实注册闭环 A/B**（Turnstile 对 headless 静默拒 render、respLen 恒 0，headed 才解题——闸门脚本已记 GATE_HEADED 开关）+ 提权①自挂 official 回滚/②注册注入三特权全 false/④删他人帖 404/⑤授撤链与撤权后旧 token 降级（②⑤回读走超管读 hidden 字段）；匿名首页/登录/改件详情双端 + 投稿页 console 0 error、无演示按钮/明文凭据、游客 localStorage 空；测试号自建自删 204 零残留。
- **挂账 D1（既有缺陷，11-17 hidden 迁移引入，非本批代码）**：PB hidden 字段在 API 层剥离非超管写入 → `/admin` 指认其他管理员与封禁静默无效（200 不落库）。判别实锤：超管写 isAdmin 生效、admin 写 official 生效而同请求 isAdmin 被丢弃。王睿拍板修法=钩子 `POST /api/lemo/set-user-flag` 管理员写通道（e.auth 实时判 admin + app.save 直写绕剥离，白名单五键）；已写 + 契约测试 9 条、全量 224/224，**搭 B1 批发版**，上线后闸门补指认/封禁回读腿。
- **探针债**：本会话测试号全清（204）；users 表 06:51Z 的 `text` 号疑并行会话探针遗留，非本会话造、未碰。

## 已发版（2026-11-20 · fix）—— 帖内外点赞数一致性：乐观双重计数消除 + 本机副本计数回刷（98377ee）

> 王睿报障「点赞数在贴内外看起来不一致」（详情 ❤2 / 首页同帖 ❤1）；生产只读探针实锤互动表真值 1、服务端 posts.likes=1 始终正确，错在前端展示层两缺陷叠加；「把这两处都修掉」授权。
- **缺陷① 乐观 +1 双重计数**：服务端 likes 已含本机赞（interactions.pb.js 原子 ±1），NoteCard/PostActions 却按 localStorage liked 无条件再 +1 → 刷新后恒多 1。修：展示改「权威基线 + 未确认乐观增量」（api/interactions.ts 会话内存 likeBase/likeDelta）——toggle 记增量，写穿成功（syncInteraction 改返回布尔）后回拉该帖 likes 落地、清零增量、广播 lemo:interactions；连点用序号 + 按帖串行链防 create/delete 网络乱序。事件名沉底 config.ts 防 api↔lib 循环 import。
- **缺陷② 本机副本快照覆盖服务端计数**：发布副本 likes=0 快照被首页合并去重保留靠前者，服务端真值丢弃。修：reconcileLocalPosts 顺带取 likes/views/repliesCount 回写副本（只改计数不动内容）；**写回时重读当前存储按 id 合并**，防对账网络窗口吞掉期间新发帖/编辑（自查抓出的竞态）。
- **验证（本地 8091 空库补 demo 夹具 + 3100 baked + CDP 截图亲眼看）**：tsc 0、195/195、build 0；详情赞 0→1 刷新仍 1（修前 2）、取消归零刷新仍 0、快速连点后 UI=服务端=互动行三处全 0；本机副本 likes 0→对账回刷 1、卡片=详情=喜欢列表三处同值 1 红；SPA 导航帖内外即时一致；两张截图亲眼看（首页双卡 ❤1 红 / 详情 B ❤1 红）。
- **残留口径（设计内/既有，未扩scope）**：首页 ISR 60s 整页刷新撞窗短暂旧值（A 案已拍板取舍，SPA 内基线 map 已桥接）；跨设备赞回灌无同 tab 广播 → 心形颜色滞后一拍（计数不受影响，既有 gap，一行可修待点头）。
- **生产闸门（11-20 发版后实测，截图亲眼看）**：脏树（别会话三在途文件）走干净 worktree 外运，三查全 ✓（pb/worker ✗→force-recreate 自愈常态）、HEAD=98377ee、health/首页/详情三 200、超管外部登录 200（凭据留服务器 shell 只回显码）；已审骨架填本批断言 CDP 闸门 **15/15**（匿名面 console 0/无自动登录/无明文凭据；详情首读=1 刷新仍=1，修前线上=2；副本 0→回刷 1；卡片=详情；取消赞归零）；**探针自建自删零残留**（互动 204/账号 204/帖 likes 归 0）；两生产截图亲眼看（首页顶卡 ❤1=详情 ❤1 红、原报障帖卡片 ❤1 真值）。SMTP 闭环本批未重跑（注册/认证面零改动，11-17 闭环仍有效）。in-app 面板视口 0×0 时截图走已审骨架 copy-fill 正路（%TEMP% 副本填断言+Page.captureScreenshot）。
- **探针债**：本地 8091 探针帖 probe-like-a/b 当日已清（204×2 零残留）、生产探针当日自清理；8091 补建的 demo@lemo.local 标准夹具留栈（local-up.ps1 配套）；库内 12 条早前清栈遗留孤儿帖（users 空、非本会话造）未碰，待清栈口令一起确认。

## 已发版（2026-11-20 · feat）—— 社区种子内容：24 标识演示账号 + 300 种子帖 + 真实帖优先排序 + #418 修复（092e9ee/559a60f）

> 王睿令「帮我造几十个用户与几百个帖子丰富社区」；形态裁定=标识 cast + 真实导入（不做仿真实社区的假活性）；改件开源许可证裁定=仅 CC0/CC-BY/CC-BY-SA；**11-19 点头生产导入、S2 搁置**。
- **scripts/seed-community.mjs（新增，本批提交）**：BASE 走 argv（默认本地 8091）；24 个 cast（handle `castseed01..24`、昵称「演示·X」、bio 明示「平台演示账号…非真实用户」）；300 帖六池（制作交流/涂装/模型讨论/求助问答/堆积收藏/发现展柜），标题=套件×工艺交错防模板连排；**likes/views/回复全 0，不造假活性**；发现帖 featured=true 进 plaza；legacyId `seedcast-NNN` 幂等去重可重跑；**时间策略（11-19 王睿令：真实帖先显示、种子做基底）=探本环境最老真实帖 T0，种子=T0-1h..3d 伪散列，重跑对存量帖 PATCH 收敛（本地/生产各 300 已收敛）**；**凭据键按环境隔离**（`handle@host`，本地/生产同 handle 不同口令互不覆盖，旧扁平键自动迁移）。
- **排序语义改（代码侧，本批发版生效）**：广场真分页/广场回落/论坛回落/论坛「最新发布」四处 sort 由 `-created` 改 `-time`（posts.ts）。根因实测：`created` 是 autodate 系统字段，**create/PATCH 外部值均被静默忽略**（探针双证），数据侧无法背锅排序；真实帖优先只能靠 time 承载。真实帖 time≈created，存量内容顺序实质不变；hot 序走回复数种子 0 天然真实优先；主页/相关帖两处 -created 非社区 feed 排序不动。
- **凭据卫生**：cast 每号随机口令存 `backend/.seed-cast-creds.json`（gitignore；48 键=24 本地+24 生产，只验键名+长度 24 不读值）；本地超管存 `backend/.seed-local-superuser.json`（gitignore）；**生产导入不需要超管口令**（cast 走公开注册+密码登录，posts createRule 仅要求登录、featured 无管理员守卫、pb_hooks 无服务端 Turnstile）。
- **本地验证（8091 + 3100 baked + CDP 截图亲眼看）**：发现 1280 四列 grid / 390 双列瀑布流首屏即新种子帖（40 条全见）、论坛 1280 列表时间 18 分钟前→2 小时交错、演示·标识与 0 赞 0 回复 0 浏览全在；详情页/cast 主页早前已验（excerpt 全文渲染、楼主徽标）。
- **生产导入（11-19 王睿点头后执行）**：cast 24 + posts 300 全建；匿名探针 300 帖/40 featured/24 账号、样帖 likes/views/comments=0；**四张生产截图亲眼看**（发现 1280 首屏全种子帖+既有防骗公告、论坛 1280 既有置顶帖+种子帖 2/11/20/39 分钟交错、详情 seedcast-000 全文+楼主徽标+诚实空回复态、发现 390 公告下种子卡）。回退路径在册：cast 自删帖（deleteRule=any auth）+自删号（deleteRule=self），不需超管。
- **新发现既有缺陷已修（代码侧，本批发版生效）**：相对时间 hydration mismatch（React #418）——ISR HTML 与 hydration 各算一次 timeAgo 跨分钟边界文本差 +1，差分探针当场抓获；种子分钟粒度戳抬高命中率。**四处 suppressHydrationWarning**（PostItem:42 / ThreadSection:228,251 / CollectionSetCard:26，第四处代码审计同机制）；**陷阱法对照验过：修前 6 加载 1 次 → 修后同陷阱 12 加载 0 次**；详见 TODO §7。
- **S2 开源改件 sourcing 搁置（11-19 王睿裁定）**：三轮路线失败（Printables/Thingiverse/Cults 抓取被挡、GitHub 噪声）零可验干净许可证文件；改件索引方向不受影响（用户自助上传通道已在）。
- **验证**：重跑幂等（重置 300→重建 300→收敛 300×2 环境）、tsc 0、195/195、本地截图亲眼看（发现首屏两行真实帖含真实赞数+广告位、第三行起种子基底；论坛真实帖在先）、生产论坛截图亲眼看（置顶+真实用户帖在先、种子沉底）；栈收尾 Edge 按 PID 杀+临时脚本删；created 探针孤儿行超管自删 204 零残留。
- **生产闸门（11-20 发版后实测，截图亲眼看）**：worktree 外运三查全 ✓（pb/web force-recreate 自愈常态）、HEAD=559a60f、api/health 与首页双 200；**8 次加载 #418=0**；发现 1280 首屏两行真实帖（真实赞数）、第三行起种子基底；论坛 1280 置顶+真实帖在先；发现 390 首行真实帖+底导正常。
