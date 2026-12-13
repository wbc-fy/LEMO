# LEMO V1.0 集成候选版本（RC1 · 2026-12-14）

> **状态：集成候选，不合并 main、不部署生产。**
> 分支 `release/v1.0-rc`，基于 `origin/main`（`871f336`），合入下列已完成/已整改的 PR 分支。
> 目标：给出可直接本地体验与继续验收的集成包，暴露剩余上线阻塞，不用单分支结果代替集成验收。

## 1. 集成内容

| 来源 | 内容 | 状态 |
| --- | --- | --- |
| PR #161 `codex/lemo-off1` | P2-G Off 第一轮 137 题、逐题复审、s6 中止/续跑原件、PB 对账、V1.0 生产条件核验 | 已合入 |
| PR #163 `docs/p2g-single-round-acceptance` | 单轮 274 验收方案、A 半程报告、2C2G 生产部署清单、Release Checklist/G0-B/资源闸门修订、计划驱动汇总器、B-answer 7 子批清单与指纹 | 已合入 |
| PR #158 `codex/lemo-p4-pilot` | P4 改件适配四态、双向查询、证据隔离、`partfit` 钩子与迁移；**已按审查修正 `?=` 规则并补 2+2 夹具** | 已合入 |
| PR #159 `codex/lemo-p3-pilot` | P3 首批 50 款档案 + 10 篇原创制作知识；**已按审查去掉 PB 实测误述、区分诊断夹具与发布审批、支持 HG/PG 契约、补撤权测试** | 已合入 |
| `feat/knowledge-100-70` | **知识库扩充到 105 款档案 / 70 篇文档**：batch-3 50 款 HG **全部逐条核验一致**、batch-4 5 款 PG（逐条核对）、60 篇新文档（含 20 篇本轮新写） | 已合入 |
| `feat/partfit-agent-tool` | **小乐只读工具 `find_part_fits`**：按机体/改件查已发布适配，四态原样消费、歧义不猜、草稿/私有字段不返回；含离线身份映射审计脚本 | 已合入 |

知识库口径：**105 款全部逐条核验**（batch-1/2 50 款 + batch-3 50 款 HG + batch-4 5 款 PG），
`publication=pending`，正式索引契约（`review_status`/`visibility`）仍未扩展（P3-B 阻断项）。

P4 口径：工具与审计脚本已接入，但**未取得真实身份快照**，也未做 50 组真实适配证据抽查；
`find_part_fits` 的单测使用注入 fake，默认 PB 路径未做真库联调。

未合入：`batch-3.json`（50 款 HG/PG 草稿）、38 篇新 guides 草稿、`products-audit.md`。
这些是**未逐条核验的草稿**，仍留在 P3 工作树未跟踪，不进入 RC、不进入导入清单。

## 2. 验证证据（本工作树 `E:\LEMO-rc`）

| 项 | 命令 | 结果 |
| --- | --- | --- |
| 类型检查 | `npx tsc --noEmit` | ✅ 0 |
| 单元/组件 | `vitest run --maxWorkers=4 --testTimeout=30000` | ✅ **1470 passed / 37 skipped（1507 项）**（已合入 main 的 #162 02C 改动） |
| 生产构建 | `next build`（standalone） | ✅ exit 0，standalone 产物完整 |
| 迁移演练 | `PB_BINARY=<main 的 pocketbase.exe> node scripts/migration-drill.mjs` | ✅ PASS（全新库 + 存量升级） |
| P3 Python | `pytest services/knowledge/tests/test_pilot_models.py` | ✅ 14 passed / 1 skipped（真实 BGE 未提供） |
| P4 真实 PB | PR #158 分支：2 kit + 2 part 集成 | ✅ guest/author/非作者/admin 四视角符合预期 |
| 浏览器 E2E | `node tests/e2e/run.mjs` | ✅ **71 passed / 4 skipped**（含 02C 竞态修复 PR #166） |
| RC1 远端 CI | PR #164 七项检查 | ✅ 全绿：Typecheck/tests/build、PB integration、Knowledge service、Security Docker、Migration drill、Browser E2E、Backup restore |

> 说明：全量 vitest 在本机 156 worker 并行时曾出现 4–5 个 5s 超时，全部集中在
> `knowledge-formal-check`、`p2g-eval-runner-stop`、`p2g-shard-tools`、`release` 等重子进程用例；
> 单独重跑 30/30 通过，限定 4 worker + 30s 超时后 1470 项全绿。属本机并行负载抖动，不是代码回归；
> 远端 CI 已全绿。

## 3. 未验证 / 未执行（不得写成通过）

1. **浏览器 E2E 已跑通**：真实 Next + 临时 PB + Chromium 全量 **71 passed / 4 skipped**。
   期间发现 02C 两个用例的时序竞态（排序切换后立即量几何、列表未渲染就 pagehide），
   已在 PR #166（只改测试等待，不改产品代码）修复并合入本 RC；修复前 3 次全量有 2 次随机失败。
2. **B-answer 已尝试但中止**：完成 43/137（s1/s2 各 20、s3 3），s3 三次尝试遇到供应商
   400(code 1211)/504，所有者决定停止并归档 INCOMPLETE；安全批未执行。P2 单轮验收仍为 INCOMPLETE。
3. **真实生产资源水位未测**：2C2G 清单已就绪，未在目标机跑 30 分钟 soak。
4. **商用许可、生产密钥隔离、金额熔断、按账号灰度**：均未完成，见生产部署清单 §3–§6。
5. **P3 正式索引契约未扩展**：`review_status`/`visibility` 仍只接受 `approved`/`public`，
   P3 资料在契约扩展前不得进正式索引（P3-B 阻断项）。
6. **P4 真实适配证据抽查、kits↔build_models 身份映射、P4 行数据回滚演练**：未做。

## 4. 体验方式（本地，不碰 :3000 用户 dev server）

```sh
# 独立工作树
cd E:\LEMO-rc
npm run dev -- --port 13000
# 或使用构建产物
node node_modules/next/dist/bin/next start -p 13000
```

需要完整数据时另起隔离 PB（18090）与知识服务（18091），并用 `LEMO_PB_SERVER_URL` 指过去；
`NEXT_PUBLIC_POCKETBASE_URL` 是构建期内联，换地址必须重建。

## 5. 上线前剩余阻塞（按优先级）

| # | 阻塞 | 解除条件 |
| --- | --- | --- |
| 1 | P2 单轮验收未完成 | B-answer 137 + 安全批 23/3 + 配对评分 PASS |
| 2 | 商用许可 | 主模型与回落模型逐一书面覆盖；无授权回落必须置空并验证 |
| 3 | 生产密钥隔离 | 测试/生产分离、运行时注入、镜像/前端无明文、轮换演练 |
| 4 | 2C2G 资源验收 | 按部署清单 §2 在目标机留证（RSS/CPU/节流/OOM/冷启动/尾延迟） |
| 5 | 灰度与回滚 | 按账号稳定分流尚未实现；全局档位 + 回滚演练至少 10 分钟内完成 |
| 6 | P3 规模与契约 | 首发 ≥50 款已满足（现 105 款 / 70 篇）；batch-3 尚有 34 款待逐条复核；正式索引契约未扩展 |
| 7 | P4 真实证据 | 工具已接入；50 组抽查、真实身份映射快照、回滚演练仍未做 |

## 6. 结论

RC1 **可以本地体验与继续验收**，**不可以上线**：
P2 单轮验收还差 B 组剩余 94 题与安全批，生产许可/密钥/资源/灰度仍是硬阻塞。
本分支不合并 main、不部署；合并与灰度须所有者当轮明示。
