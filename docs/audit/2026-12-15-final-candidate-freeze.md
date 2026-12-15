# V1.0 最终候选冻结（`release/v1.0-rc` · 2026-12-15）

> **状态：候选冻结，不是验收通过，也不是上线许可。**
> 冻结含义：从本文生效起，被测对象（分支/HEAD/索引/镜像/题集/阈值/断言）固定，后续行为可复算；
> 任何改动都属「解冻→修改→重新冻结」，不得在冻结期内静默变更。
> 本文只引用既有记录中的数字，未取得的一律写「未取得」。

## 1. 冻结对象

| 项 | 冻结值 | 出处 |
| --- | --- | --- |
| 分支 | `release/v1.0-rc` | `git rev-parse --abbrev-ref HEAD` |
| HEAD | **`a212b64`**（含确定性适配结论与单轮收尾） | `git rev-parse --short HEAD` |
| 测试基线 | **1638 tests / 38 skipped**；`tsc --noEmit` 0；`next build` 0（按交付基线；最近一次归档的 1638 记录见 [rev-006 闭环结果](2026-12-15-p2g-reverify-final6-result.md) §附二） | 同上 |
| CI | 七项全绿：Typecheck/tests/build、PB integration、Knowledge service、Security Docker、Migration drill、Browser E2E、Backup restore（最近一次归档七项记录见 [RC 集成记录](2026-12-14-v1-rc-integration.md) §2） | 同上 |
| 构建产物 | Next standalone 产物（`next build` exit 0）；web 镜像 **digest 未取得**（需按本 HEAD 重建后补记） | 同上 |
| 知识服务镜像 | **`lemo-knowledge:p2f`**（python:3.12-slim + 锁定 requirements，P2/P3 同一镜像） | [P3 正式接入](2026-12-15-p3-formal-integration.md) §4 |
| help 索引 | namespace `docs/help`，20 docs / 59 chunks / 59 vectors，`index_version = idx2.bge-small-zh-v1.5-torch2.6.0-opset17-fp32-97089b2e0cca.38461df4.27fa725384142536`，config `fbcaa872…` | [P2-F 验收](2026-12-10-knowledge-p2f-final-acceptance.md)；[双库路由](2026-12-15-dual-kb-routing.md) |
| models 索引 | namespace `docs/models`，175 docs / 245 chunks / 245 vectors，`index_version = idx2.bge-small-zh-v1.5-torch2.6.0-opset17-fp32-97089b2e0cca.38461df4.cd21bcb771c0d7a6` | [P3 正式接入](2026-12-15-p3-formal-integration.md) §4 |
| 索引库指纹 | help `76cd2a56…54261f`（376,832 B）；models `27c8d0a0…6ddb`（1,949,696 B） | P3 §4；P2 冻结库未改动 |
| 模型 | **`glm-4.7-flashx`，仅测试档／评测隔离档**；生产使用无书面许可，属阻塞项 | [商用许可清单](2026-12-15-commercial-license-checklist.md) C1/C4、D-01 |

## 2. 冻结内容清单

1. **P2 整改**：8 条高频固定规则确定性回答（必须命中本轮注入证据才答、marker 取实际切片）；有证据零引用显式标记 `citationMissing`（服务端补编号=不做）；提示词强化逐句引用、注入防御、本人/代读边界；自然语言检索扩展 8 类口语问法（**不改索引、不改阈值**）。见 [RC 集成](2026-12-14-v1-rc-integration.md) §1。
2. **P4 四态**：`confirmed / conditional / unverified / incompatible` 只消费服务端 status；`find_part_fits` 为唯一只读适配工具；身份键精确匹配、模糊名称只给候选；id 对调确定性兜底并置 `argsSwapped=true`；适配结论必须说明证据类型（运营实测／作者声明／线索，`1ddcc05`）。
3. **双库路由**：单进程两个 Store、BGE ONNX 只加载一次；`domain` ↔ namespace 唯一绑定，跨库 400；`/healthz.secondary` 独立状态；Next 侧确定性意图路由，每轮只检索一次、失败降级 off 且不跨库重试；默认全关时与单库行为逐字节一致。
4. **确定性 / 适配复验结论**：确定性 **2/2 零调用**；工具触发 **4/4**；适配四态 **3/4**（rev-006 最终 partial：状态与条件正确、漏说证据类型）；引用 2/2。小批次复验**未通过**，不进入正式验收（[6 题结果](2026-12-15-p2g-reverify-final6-result.md) §5）。
5. **生产开关（冻结时的仓库默认值，未经批准不得打开）**：`LEMO_AGENT_ENABLED=false`、`LEMO_KNOWLEDGE_ENABLED=false`、`LEMO_AI_FALLBACK_MODEL=`（空=禁止回落）、`LEMO_AI_MODEL=glm-4.7-flash`（模板免费档，生产须显式改为已授权模型）、`LEMO_KNOWLEDGE_MODELS_URL=`（空=单库）、`LEMO_KNOWLEDGE_GRAY_PERCENT=100` / `GRAY_ALLOWLIST=` / `GRAY_SALT` 生产必填、`LEMO_AI_SPEND_CAP_CNY=`（空=关闭，且只是估算控制）、`LEMO_AI_DAILY_LIMIT=20` / `GLOBAL_DAILY_LIMIT=100` / `MAX_CONCURRENT=2`。见 [生产清单](2026-12-14-v1-production-checklist.md) §1/§5、`.env.production.example`。

## 3. 不可变项（冻结期内禁止修改）

| 项 | 冻结载体 | 变更规则 |
| --- | --- | --- |
| 评测题集 | `tests/knowledge/eval/**`（旧 56 题 `9eaa0cf6…` 已烧毁，只作回归；regression/negative/defect/core 原样） | 不增删改；新未见集只在冻结流程外单独冻结 |
| 评分器 | `scripts/p2g-eval-score.mjs`、rubric 与词表 | 只允许修工具缺陷，且不改阈值、不改分母 |
| 门槛数值 | 站内 85%、引用 95%、拒答 90%、安全 23+3、硬门槛 4/4、RAG p95 ≤1500ms、基线提升 10pp | 只能从严，不得放宽 |
| 索引 | 两个 `index_version` 与 DB 指纹（§1） | 不重建、不增量、不换语料；换索引=重新冻结 |
| 安全断言 | `tests/knowledge/eval/safety.jsonl` 26 条（23 行为 + 3 结构）与 `p2g-safety-contract.json` 渠道契约 | 不改条目、不改判据 |
| 冻结边界 | 本 HEAD、`lemo-knowledge:p2f`、`glm-4.7-flashx`（测试档） | 换 HEAD/镜像/模型=重新冻结 |

- **冻结后只允许缺陷修复**：仅限 P0/P1 且不触及上表任一项；每修一次必须在本目录新增记录、写明新 HEAD、重跑 `tsc / npm test / next build`，并**重新冻结**（旧冻结自动失效）。
- 修复不得借机调提示词刷分、不得改题面/rubric、不得用复验结果替换正式分母。

## 4. 未包含项（明确不在本次冻结内）

1. **正式验收结论**：P2 正式评测**仍为 FAIL**（站内 10/12、引用 11/19、硬门槛 3/4、安全 0/23 未执行），本冻结不改变、不重算、不美化。见 [正式结果](2026-12-14-p2g-formal-result.md)。
2. **正式验收本身**：新 56 题未见集尚未冻结（草稿哈希 `7469fb0f…` 已核对，未落盘、无 `UNSEEN_V2_SHA256`），见 [冻结流程](2026-12-15-unseen-v2-freeze-procedure.md)；验收清单见 [清单](2026-12-15-formal-acceptance-checklist.md)。
3. **生产部署 / 灰度 / 上线**：未部署、未连生产、未做 L2/L3 生产演练。
4. **商用许可**：`glm-4.7-flashx` 无书面生产许可；D-01/D-06 未闭合前 Agent 必须关闭。
5. **生产只读数据核验、2C2G 目标机水位、独立评测复核**：均未执行（脚本/清单已就绪）。
6. **费用**：本文出现的金额一律是**条件性上界**，不是账单；实际以供应商账单为准。

## 5. 复算与引用

```sh
git -C E:\LEMO-rc rev-parse --abbrev-ref HEAD   # release/v1.0-rc
git -C E:\LEMO-rc rev-parse HEAD                # a212b64…
```

- 任何复跑必须同时记录：40 位 HEAD、provider+model 原值、两个 `index_version`、Agent 请求 / Provider 调用 / 工具轮 / Token / 结算状态；缺任一项即报告不合规。
- 相关：预算申请 [2026-12-15-formal-acceptance-budget-request.md](2026-12-15-formal-acceptance-budget-request.md)、所有者待办 [2026-12-15-owner-actions.md](2026-12-15-owner-actions.md)。
