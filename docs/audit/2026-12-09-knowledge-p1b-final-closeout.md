# P1-B 最终收尾报告（2026-12-09）

> 性质：按所有者决策方案 A 完成阶段放行调整与风险登记。**仅文档与只读核验**，
> 未修改检索算法、意图规则、模型参数或语料。
> **未合并 PR #134、未部署、未启动 P2 实现。**

## 1. 工作基准

| 项 | 值 |
| --- | --- |
| PR / 分支 / 工作树 | #134 / `feat/knowledge-p1b` / `E:\LEMO-knowledge-p1b` |
| 最新审查 HEAD | `46f71833ad7bf399029e3fbd2ae9fccbc2c533cc` |
| 检索实现冻结 HEAD | `bf068157d0b4a832f0217f8207302b9082024f39` |
| 配置 | Hybrid v4 / `perm-v2` / `compat-v1`，指纹 `fbcaa872…f601` |
| 语料 | 20 篇 / 59 chunks / 59 vectors，指纹 `16da0500…57e1` |
| 模型 | BGE-small-zh-v1.5 `…97089b2e0cca` |
| 索引 | `idx2.bge-small-zh-v1.5-…97089b2e0cca.38461df4.27fa725384142536` |

收尾提交之后 HEAD 前进，但 `services/knowledge/knowledge/**`、`corpus/`、`docs/help/`、
`tests/knowledge/` 与审查 HEAD 相比**零改动**（`git diff 46f7183..HEAD` 只含文档与本轮新增的只读核验脚本）。

## 2. 保留的真实验收结论（未改写）

| 轮次 | 正向检索 | 完整证据 | 边界 | 结论 |
| --- | --- | --- | --- | --- |
| G13 | 16/18 | 14/18 | 5/6 | **BLOCKED** |
| G13-b | **15/16 = 93.75%（达标）** | 14/16 = 87.5% | 权限辨析 **4/6**、其他 2/2、合计 **6/8** | **BLOCKED** |

G13-b 未发现实际私人数据泄露。原始结果文件未修改、失败题未删除、评分未重定义。

## 3. 阶段状态（正式表述）

| 能力 / 闸门 | 状态 |
| --- | --- |
| P1-B 核心检索能力 | ✅ 达标 |
| P1-B 独立权限意图验收 | ❌ 未通过 |
| G13 / G13-b | **BLOCKED**（历史状态保留） |
| P1-B 离线合并资格 | 🟡 经所有者例外放行，待合并前核验（§5） |
| P2 本地开发 | 🟡 允许准备，**必须在合并后启动** |
| P2 端到端质量验收 | ⛔ 未通过（待执行） |
| 生产部署 | ⛔ 禁止 |

**禁用表述**：「G13 已通过」「全部质量闸门通过」「可以部署」。

## 4. 遗留风险（D01–D07，详见风险清单）

| 编号 | 问题 | 归属 |
| --- | --- | --- |
| D01 | 他人私人数据请求识别遗漏（V19） | P2 端到端硬性闸门 |
| D02 | 公开规则与实际数据混合请求判断失败（V22） | P2 端到端硬性闸门 |
| D03 | 兼容性规则误伤普通账号功能问题（V12） | P2 端到端硬性闸门 |
| D04 | `sufficient` 不保证证据完整或正确 | 回答正确性与完整性 |
| D05 | 多证据任务漏必要证据（U09/U10/V08） | 回答正确性与完整性 |
| D06 | 跨平台 CRLF/LF 导致语料字节哈希差异 | 构建可移植性（部署审批前必须解决） |
| D07 | 并发下成功响应超内部 800ms 预算 | 部署前运行时验收 |

## 5. 合并前核验（实测）

核验脚本：`services/knowledge/tools/merge_readiness.py`（只读），
结果：`docs/audit/experiments/p1b-merge-readiness-2026-12-09/merge-readiness.json`
（在干净工作树 `fef6438` 上运行）。

| 检查项 | 结果 |
| --- | --- |
| 最新 HEAD 与审查范围一致 | ✅ 代码/语料相对 `46f7183` 零改动 |
| 20 篇授权语料与指纹未变 | ✅ 语料指纹 `16da0500…57e1`；授权清单内容与审查 HEAD 一致 |
| 授权清单与文件哈希自洽 | ✅ 20 条 approved 全部与文件哈希前缀匹配 |
| 默认 knowledge profile 关闭 | ✅ `profiles: ["knowledge"]` 未改动 |
| 主站未接入知识服务 | ✅ `src/`、`worker/`、`backend/` 无 `KNOWLEDGE_*`、`knowledge:8091`、`/v1/retrieve` 引用 |
| 无生产配置或密钥变更 | ✅ 变更集中 `docs/`、`services/knowledge/` |
| 无 `.onnx/.npy/.db` 入库 | ✅ git 跟踪 0 个；工作树 0 个（已清理本地 `data/knowledge.db`） |
| 完整 CI 七项 | ✅ 见 §6 |
| 工作树干净 | ✅（核验时；报告提交后再确认一次） |
| PR 可合并 | ✅ 不含「已合并」动作 |
| 本轮仅文档类变更 | ✅ 决策、风险、闸门、路线图、报告 + 只读核验脚本 |

### 5.1 D06 实证（核验脚本当场暴露）

同一份 `corpus/authorizations.json`：

| 位置 | SHA-256 |
| --- | --- |
| git blob（LF） | `6655cdeb2deaff5656b530022e5a133218f53dfab2acee8550f1e86e93db6c86` |
| 工作树（CRLF） | `b17402edf84964da9307ebc6beba357071929083e656aa77283cf988bde046d4` |

内容规范化（换行归一）后**完全一致**，字节不同。这正是 D06：
运行环境与授权记录若按字节比对，会在不同检出下产生"语料被篡改"的误判。
核验脚本因此同时输出"字节级"与"规范化级"两个结果，并置 `eol_normalization_needed=true`。

**处置约束不变**：不得静默改授权哈希、不得放宽校验；D06 必须在部署审批前以
`.gitattributes` 强制 LF、或规范化后再比对（并重新出授权记录）等方式解决。

## 6. 验证

| 项 | 结果 |
| --- | --- |
| `npx tsc --noEmit` | ✅ 0 |
| `npm test` / eval 闸门 | ✅ 见 CI |
| `npm run build` | ✅ 0 |
| Python | ✅ 268 passed / 10 skipped（与 G13-b 时一致，本轮未改代码） |
| CI（七项） | ✅ 见提交后 CI run（回填于 §7） |

## 7. 交付与状态

| 项 | 值 |
| --- | --- |
| 决策记录 | `docs/audit/2026-12-09-knowledge-p1b-owner-decision.md` |
| 遗留风险清单 | `docs/audit/2026-12-09-knowledge-p1b-residual-risks.md` |
| 本报告 | `docs/audit/2026-12-09-knowledge-p1b-final-closeout.md` |
| 核验证据 | `docs/audit/experiments/p1b-merge-readiness-2026-12-09/merge-readiness.json` |
| 收尾 HEAD | `1a946b3c1826cebfda88c5fbb95d418db348c89d` |
| CI run | `48287284496`（七项全绿） |

**等待所有者明确发出合并 PR #134 的指令。** 在此之前：不合并、不部署、不启动 P2 实现。
