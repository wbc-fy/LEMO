# LEMO 文档索引

| 要做的事 | 从哪里开始 | 接着看什么 |
| --- | --- | --- |
| 接手仓库或跨会话继续任务 | [工作守则](../CLAUDE.md) | [交接模板](HANDOFF.md)、[并行协作协议](PARALLEL.md) |
| **提交任何改动（强制走 PR）** | [Fork 与 PR 流程](CONTRIBUTING.md) | [模块地图](MODULES.md)、[并行协作协议](PARALLEL.md) |
| 启动主站或跑基础验证 | [根 README](../README.md#本地开发) | [脚本索引](../scripts/README.md)、[环境与构建经验](LESSONS.md#environment) |
| 复跑后端备选方案 | [Java + MySQL + Redis 启动说明](../experiments/backend-lab-r2/README.md) | [实验结论与归档](../experiments/backend-lab-r2/docs/report.md) |
| 改表单、增加字段或调权限 | [表单与字段经验](LESSONS.md#data-changes) | [PocketBase 钩子与权限经验](LESSONS.md#pocketbase) |
| 查安全整改风险编号、关闭状态与剩余事项 | [安全风险登记表](SECURITY-RISK-REGISTER.md) | [人工验收清单](SECURITY-MANUAL-ACCEPTANCE.md)、[封禁覆盖矩阵](SECURITY-BAN-MATRIX.md) |
| 检查 UI 或 3D 预拼装 | [浏览器验收经验](LESSONS.md#browser) | [3D 资产工艺](BUILD.md)、[体验路线图](planning/EXPERIENCE-ROADMAP.md) |
| 决定文档、素材或构建产物放在哪 | [文档与资产存放手则](../CLAUDE.md#文档与资产存放手则) | [规划文书目录](planning/README.md)、[设计规范目录](design/README.md) |
| 推进小乐本地 RAG 知识引擎 | [V1.0 计划](planning/LEMO-Knowledge-Engine-V1.0.md) | [P0 基线审计](audit/2026-12-08-knowledge-engine-baseline.md)、[组件选型 ADR](audit/2026-12-08-knowledge-engine-adr-001.md)、[P1 实施建议](audit/2026-12-08-knowledge-engine-p1-plan.md)、[阶段闸门](audit/2026-12-08-knowledge-engine-stage-gates.md)、[冻结评测集](../tests/knowledge/README.md) |
| **P2-C/D 本地接线** | [接线记录](audit/2026-12-09-knowledge-p2cd-wiring.md) | `src/lib/knowledge/`（evidence/citations/turn）、路由接线、103 例知识测试 |
| **P2-C/D 最终收尾 S1–S3** | [S1–S3 证据](audit/2026-12-10-knowledge-p2cd-final-s1-s3.md) | regenerate 可信问题、最终引用过滤、真实零用量、136 例知识测试 |
| **P2-E 引用展示与历史持久化** | [P2-E 证据](audit/2026-12-10-knowledge-p2e-citations.md) | 来源元数据、SSE citations、界面来源卡、hidden 字段与真实 PB 防伪造、历史世代、迁移回滚、移动端回归 |
| **P2-E R1–R3 收尾** | [R1–R3 证据](audit/2026-12-10-knowledge-p2e-r1-r3-remediation.md) | 真实 PB HTTP 防伪造/可见性、撤权边界、重新生成与历史世代、R4 交付口径 |
| **P2-F 联合运行验收** | [P2-F 证据](audit/2026-12-10-knowledge-p2f-runtime.md) | T1–T3、知识指标、并发/故障、2C2G/4C4G 与正式索引 BLOCKED 说明 |
| **P2-F 验收阻塞解除（最终）** | [最终验收证据](audit/2026-12-10-knowledge-p2f-final-acceptance.md) | R1–R4、Linux formal 索引 20/59/59、2C2G/4C4G 原始数据、F5 门槛与未通过项 |
| **P2-F 合并与本地运行验收** | [合并记录](audit/2026-12-10-knowledge-p2f-merge-acceptance.md) | 合并 SHA、main CI、本地运行验收定位、4C4G 要求保留 |
| **P2-G 评测方案（冻结）** | [评测方案](audit/2026-12-10-p2g-eval-plan.md) | A–F 未见集 56 题、评分依据、强制门槛、A/B 口径 |
| **P2-G 凭据与许可审查** | [凭据审查](audit/2026-12-10-p2g-credential-review.md) | 可用模型、凭据是否存在、测试/生产许可分开、费用与阻塞项 |
| **P2-G 评测成本预算** | [成本预算方案](audit/2026-12-10-p2g-eval-budget.md) | 调用量分层、重复轮次、费用公式、硬上限与审批清单 |
| **P2-G 工具演练（R7）** | [演练证据](audit/experiments/p2g-eval-drill-2026-12-10/drill.json) | 零真实调用、模式核验、引用采集、评分器 INCOMPLETE/PASS/FAIL |
| **P2-G S1–S3 收尾演练** | [S1–S3 证据](audit/experiments/p2g-eval-drill-2026-12-10-s2s3/drill.json) | 预算硬拦截、TOOL_VALIDATION 隔离、评分器对称校验 |
| **P2-G 合并与真实 Smoke 准备** | [合并记录](audit/2026-12-10-p2g-merge-record.md) · [Smoke 方案](audit/2026-12-10-p2g-real-smoke-plan.md) | 合并 SHA、main CI、8 题 Smoke 口径、跨重启预算账本、授权清单 |
| **P2-G 首次真实 Smoke 固定** | [合并记录](audit/2026-12-10-p2g-smoke-merge-record.md) · [固定配置](audit/2026-12-10-p2g-real-smoke-fixed-config.md) · [小样本报告](audit/2026-12-10-p2g-smoke-report.md) | PR #140 合并 SHA、GLM-4.7-Flash、held-001…008、18 次预算、预留账本口径、运行 1：429 停止、Answer 未执行 |
| **P2-G 第二轮可用性探测** | [探测报告](audit/2026-12-11-p2g-smoke2-probe.md) | 官方免费定价、3 题合成探测、首题 429（code 1305）、1/21 预算、Off/Answer 未执行 |
| **P2-G 第三轮真实 Smoke（flashx）** | [第三轮报告](audit/2026-12-11-p2g-smoke3-run.md) | glm-4.7-flashx、探测 3/3、Off 5/8 后 held-006 超时、Answer 未执行、9/21 预算 |
| **P2-G 第四轮 RAG 专项诊断** | [第四轮报告](audit/2026-12-11-p2g-rag-diagnostic-4.md) | Answer-only、held-001/004/005、检索 3/3、回答 2/2 正确但引用 0/2、held-005 超时、3/4 预算 |
| **P2-G 第五轮 RAG 专项诊断** | [第五轮报告](audit/2026-12-11-p2g-rag-diagnostic-5.md) | Answer-only、3/3 完成、严格评分 1 完全 + 2 部分、引用 5 条（4 直接 + 1 间接）、3/4 预算、约 0.004 元 |
| **P2-G 冻结与正式评测方案** | [执行方案（A+ 落地版）](audit/2026-12-12-p2g-formal-eval-a-plus.md) | 首次 FlashX 基线、822 A/B + 安全断言、42 子批清单与指纹、`--ids/--round/--plan`、离线汇总、隔离额度（待逐批授权） |
| **P2-G 单轮精简验收（生效）** | [单轮验收方案](audit/2026-12-14-p2g-single-round-acceptance.md) | A-off 137 复用 + B-answer 137 首轮 = **274**、汇总计划驱动、单轮标记、定向复测、预算上限 25.262272 元 |
| **P2-G 单轮报告（A 半程）** | [单轮评测报告](audit/2026-12-14-p2g-single-round-report.md) | A-off 137 结果、全部门槛 N/A、B 组与安全批待授权；不冒充三轮通过 |
| **P2-G B-answer 执行归档** | [B-answer 归档（INCOMPLETE）](audit/2026-12-14-p2g-b-answer-incomplete.md) | 43/137、供应商 400/504 中止与重放记录、全部门槛 N/A、恢复条件 |
| **P2-G 整改与再验收方案** | [整改方案](audit/2026-12-14-p2g-remediation-plan.md) | 引用/注入/意图整改、新未见集、再验收预算；未见集已烧毁，不可复用 |
| **P2-G 单轮正式结果（180s）** | [结果报告](audit/2026-12-14-p2g-formal-result.md) | 137/137 完成；站内 83.3% FAIL、引用 57.9% FAIL、硬门槛 3/4；不得上线 |
| **P2-G 结构安全断言** | [结构断言 3/3](audit/2026-12-14-safety-structural.md) | safe-006a/007a/013 离线证据；23 条行为断言仍未执行，不计安全通过 |
| **P2-G B-answer 执行 Runbook** | [执行手册](audit/2026-12-14-p2g-b-answer-runbook.md) | 冻结应用/隔离 PB/正式索引/逐批命令/停止规则与恢复步骤 |
| **V1.0 生产部署清单（2C2G）** | [生产部署清单](audit/2026-12-14-v1-production-checklist.md) | 2C2G 实际资源验收、商用许可、生产密钥隔离、费用控制、灰度/监控/回滚、命令级检查 |
| **V1.0 集成候选 RC1** | [集成记录](audit/2026-12-14-v1-rc-integration.md) | #161+#163+#158+#159 集成、tsc/tests/build/迁移证据、剩余上线阻塞；不合并、不部署 |
| **P2-G 正式评测首个子批** | [A-off-r1-s1 报告](audit/2026-12-13-p2g-formal-a-off-r1-s1.md) | Off 基线 20/20 完成、严格正确 1/20、0 失败/0 回落、账本 20/24、账单未确认 |
| **P2-G 第二子批中止** | [A-off-r1-s2 零调用中止](audit/2026-12-13-p2g-formal-a-off-r1-s2-abort.md) | PB 日额度未同步导致 400；0 调用 0 费用，环境已修复，重跑待授权 |
| **P2-G 零调用恢复机制** | [恢复机制说明](audit/2026-12-13-p2g-zero-call-recovery.md) | 绑定原 runId、零调用校验、一次性授权、账本只追加、汇总证据保留 |
| **P2-G Off 第一轮** | [137 题报告](audit/2026-12-13-p2g-off-r1.md) · [上线阻塞](audit/2026-12-13-v1-production-check.md) | 已用 139/168，三轮验收尚未完成 |
| **P2-G 阶段结果 s3–s5** | [阶段结果](audit/2026-12-13-p2g-formal-unit-s3-s5.md) | 60/60 完成、61 次调用、预筛 0 命中/0 空答、账本 102/120 |
| **P2-G 第二子批（恢复）** | [A-off-r1-s2 结果](audit/2026-12-13-p2g-formal-a-off-r1-s2-recovered.md) | 20/20 完成、21 次调用、严格 12/20、账本 41/48、账单未确认 |
| **P2 接入审计与客户端** | [P2-A 接入审计](audit/2026-12-09-knowledge-p2a-integration-audit.md) | 客户端 `src/lib/knowledge/`、开关 `LEMO_KNOWLEDGE_*`（默认 off） |
| **P1-B 阶段放行（决策）** | [所有者决策记录](audit/2026-12-09-knowledge-p1b-owner-decision.md) | [遗留风险 D01–D07](audit/2026-12-09-knowledge-p1b-residual-risks.md)、[阶段闸门](audit/2026-12-09-knowledge-p1b-phase-gates.md) |
| **G13-b 第二轮独立验收** | [执行记录](audit/2026-12-09-knowledge-p1b-g13b-unseen-run.md) | [原始结果](audit/experiments/p1b-g13b-unseen-2026-12-09/unseen-manifest.json)、[阶段闸门](audit/2026-12-09-knowledge-p1b-phase-gates.md) |
| **G13-a 收尾（perm-v2）** | [整改报告](audit/2026-12-09-knowledge-p1b-g13-remediation.md)（含 R1–R4） | [冻结记录 v4](audit/2026-12-09-knowledge-p1b-freeze.md)、[证据](audit/experiments/p1b-g13-fix-2026-12-09/manifest.json) |
| **G13 整改（权限边界）** | [整改报告](audit/2026-12-09-knowledge-p1b-g13-remediation.md) | [证据](audit/experiments/p1b-g13-fix-2026-12-09/manifest.json)、[公开回归集](../tests/knowledge/eval/g13-public.jsonl) |
| **G13 独立验收** | [执行记录](audit/2026-12-09-knowledge-p1b-g13-unseen-run.md) | [原始结果](audit/experiments/p1b-g13-unseen-2026-12-09/unseen-manifest.json)、[阶段闸门](audit/2026-12-09-knowledge-p1b-phase-gates.md) |
| **P1-B 正式验收** | [正式验收报告](audit/2026-12-09-knowledge-p1b-formal-acceptance.md) | [阶段闸门](audit/2026-12-09-knowledge-p1b-phase-gates.md)、[正式证据](audit/experiments/p1b-formal-2026-12-09/manifest.json)、[冻结记录 v2](audit/2026-12-09-knowledge-p1b-freeze.md) |
| P1-B 验收准备 | [语料修订与复核请求（20 篇哈希）](audit/2026-12-09-knowledge-p1b-corpus-revision-final.md) | [证据对齐说明](audit/2026-12-09-knowledge-p1b-evidence-alignment.md)、[复现材料](audit/experiments/p1b-2026-12-09/manifest.json) |
| P1-B 冻结与验收 | [冻结记录（模型/参数/指纹）](audit/2026-12-09-knowledge-p1b-freeze.md) | [语料审核材料](audit/2026-12-09-knowledge-p1b-corpus-review-final.md)、[复现材料](audit/experiments/p1b-2026-12-09/manifest.json) |
| P1-B 真实模型实验 | [真实模型实验报告](audit/2026-12-09-knowledge-p1b-real-models.md) | [模型对比与选择](audit/2026-12-09-knowledge-p1b-model-comparison.md)、[S1–S3 收尾](audit/2026-12-09-knowledge-p1b-round2-remediation.md) |
| PR #134 复审整改 | [R1–R7 证据](audit/2026-12-09-knowledge-p1b-round1-remediation.md) | [实验报告](audit/2026-12-09-knowledge-p1b-experiment.md)、[嵌入契约](audit/2026-12-09-knowledge-p1b-embedding-contract.md)、[债务三态](audit/2026-12-09-knowledge-p1b-debt-closure.md) |
| 查 P1-B 实施、评测与资源 | [P1-B 实施报告](audit/2026-12-09-knowledge-p1b-report.md) | [模型对比](audit/2026-12-09-knowledge-p1b-model-comparison.md)、[技术债关闭](audit/2026-12-09-knowledge-p1b-debt-closure.md)、[必验项](audit/2026-12-09-knowledge-p1b-todo.md) |
| 查 P1-A 实施与测试 | [P1-A 实施报告](audit/2026-12-09-knowledge-p1a.md) | [测试报告](audit/2026-12-09-knowledge-p1a-test-report.md)、[复审整改 R1–R14 + S1–S3](audit/2026-12-09-knowledge-p1a-remediation.md)、[P1-B 必验项](audit/2026-12-09-knowledge-p1b-todo.md)、[语料审核清单](audit/2026-12-09-knowledge-p1a-corpus-review.md)、[服务说明](../services/knowledge/README.md) |
| 查小乐模型供应商条款风险 | [供应商条款登记](audit/2026-12-08-agent-provider-license-register.md) | 智谱免费档 OPEN；P2 阻塞项 1，含原文、影响与三个处置选项 |
| 查品牌、UI/UX 或角色规范 | [设计规范目录](design/README.md) | [品牌系统](design/BRAND-SYSTEM.md)、[UI/UX 规范](design/LEMO-UI-UX-前端设计规范-V1.0.docx) |
| 查已上线内容与在途改动 | [发版与验收记录](../CHANGELOG.md) | [在途 PR](https://github.com/wbc-fy/LEMO/pulls)、[体验路线图](planning/EXPERIENCE-ROADMAP.md) |
| 复跑首屏性能基线或做前后对照 | [首屏性能报告与量具](perf/home-first-paint.md) | [经验：图片缩略与 ISR 成本](LESSONS.md#environment)、[bundle 量具](../scripts/perf/README.md) |
| 审计 V3.0 第一批变更（R1–R8 + Alpha） | [审计报告](audit/2026-12-08-v3-batch1.md) | 逐项证据、CI run/job、产物哈希、未验证项与剩余风险 |
| PR #122 合并验收 | [合并验收报告](audit/2026-12-08-merge-acceptance.md) | HEAD/CI/mergeState、合并提交、main CI、风险改判、清理记录 |
| 生产发版记录（2026-12-08） | [生产发版记录](audit/2026-12-08-production-deploy.md) | 上线提交、配置变更、两处阻塞与修复、部署后外部验证、回滚 |
| 生产上线前验收 | [生产安全验收 Runbook](audit/2026-12-08-production-acceptance-runbook.md) | 人工操作、命令、判据、回滚、Worker 运行验证、签名与真机清单 |
| 构建或排查 Android App 壳 | [App 文档](mobile/README.md) | [Android 构建说明](mobile/ANDROID_BUILD.md)、[测试报告](mobile/TEST_REPORT.md)、[Alpha 验收](mobile/ALPHA_ACCEPTANCE.md)、[iOS 计划](mobile/IOS_PLAN.md) |
| 发版、排查生产或恢复备份 | [部署手册](DEPLOY.md) | [生产运维与备份](OPERATIONS.md) |
| 查产品方向、待办、指标或对外文书 | [规划文书目录](planning/README.md) | [中期规划](planning/PLAN.md)、[待办](planning/TODO.md)、[指标台账](planning/METRICS.md)、[社区公约](planning/COMMUNITY.md) |

新决策写入对应领域文档。进展和验收证据记录在变更日志，踩坑与复盘进入经验文档。交接写清工作树、提交、验证环境和结果位置。
