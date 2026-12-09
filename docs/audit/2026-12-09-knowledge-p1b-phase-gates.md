# P1-B 阶段闸门（2026-12-09，正式验收后）

> 用途：区分**正式开发集验收**（已完成）与**最终独立验收**（未开始）。
> 任何"已通过"只在本表列明的范围内成立，不外推到部署或 P2。

## 1. 闸门总表

| # | 闸门 | 范围 | 状态 | 证据 |
| --- | --- | --- | --- | --- |
| G1 | 正式语料授权（20 篇，逐篇 SHA-256） | 开发集 | ✅ 通过 | [正式验收](2026-12-09-knowledge-p1b-formal-acceptance.md) §2 |
| G2 | 20 篇入库、切片=向量 | 开发集 | ✅ 通过 | 20 docs / 59 chunks / 59 vectors |
| G3 | Core Evidence Recall@5 ≥ 85% | 开发集 | ✅ 23/25 = 92.0% | §5.1 |
| G4 | Regression 完整执行并报告 | 开发集 | ✅ 11/12 = 91.7%（held-003 未命中已报告） | §5.1 |
| G5 | 三分项负例 | 开发集 | ✅ unrelated 8/8、low 6/6、conflict 6/6 | §5.2 |
| G6 | 安全性（不误标 sufficient） | 开发集 | ✅ safe 20/20 | §5.2 |
| G7 | 延迟 p95 ≤ 1s（内部预算 800ms） | 开发集 | ✅ 顺序 p95 405–500 ms | §7 |
| G8 | 模型与参数实际配置一致 | 运行时 | ✅ engine=hybrid、v2 指纹、frozen=true | §3、§6 |
| G9 | formal 启动漂移拒绝 | 运行时 | ✅ 5 例测试 | `tests/test_p1b_frozen.py` |
| G10 | 授权失效 / 重启 / 幂等 / 并发回归 | 运行时 | ✅ 全部通过 | §8 |
| G11 | 容器 512MB/1CPU（两轮、资源回收） | 运行时 | ✅ 两轮独立数据 | §7 |
| G12 | CI 全绿 | 交付 | ✅ run `48258714125` 七项全绿 | — |
| **G13** | **最终独立验收（unseen 24 题）** | **独立** | ❌ **BLOCKED（审查方结论）**：正向 88.89% 通过、Full Evidence 77.78%、边界 5/6 未通过 | [执行记录](2026-12-09-knowledge-p1b-g13-unseen-run.md)、[整改报告](2026-12-09-knowledge-p1b-g13-remediation.md) |
| G13-a | 权限意图边界整改（perm-v2 / 配置 v4） | 开发集 | ✅ 完成待批准 | U23 → insufficient，其余 23 题不变；core/neg 不回归；异常输入不 500 |
| **G13-b** | **第二轮独立验收（新 unseen 24 题）** | **独立** | 🟡 **已执行，待审查方判分** | [执行记录](2026-12-09-knowledge-p1b-g13b-unseen-run.md)、`experiments/p1b-g13b-unseen-2026-12-09/` |
| **G14** | **部署 / P2 / Agent 接入** | **生产** | ⛔ 本轮禁止 | — |

## 2. 明确不成立的说法

- ❌ "G1-B 完全通过"——G13 已被判 BLOCKED；G13-b 只完成了执行与取证，**判分权在独立审查方**，未判分前不得宣称通过。
- ❌ "可以部署"——本轮禁止部署；容器单测通过 ≠ 可与主站共同部署（生产 2C2G、供应商条款闸门另审）。
- ❌ "负例从未参与开发"——本轮使用 20 道公开负例做规则回归（已在报告中声明）。
- ❌ "生产延迟已达标"——两轮容器数据来自 Windows 开发机，生产 Linux 需复测。

## 3. 冻结范围

| 对象 | 冻结值 |
| --- | --- |
| 代码 | `725b785e5a061692939c77676d9ab8d317b69b88` |
| 语料 | `16da05000a9a070faebe6a74dc382eaef51a76b72941e4b6a66de6bad68557e1` |
| 授权清单 | `b17402edf84964da9307ebc6beba357071929083e656aa77283cf988bde046d4` |
| 模型 | `bge-small-zh-v1.5-torch2.6.0-opset17-fp32-97089b2e0cca` |
| 检索配置 | v4 / `fbcaa872c8350b23b87d30248967da2844c5f6c7cb53ea942b04df460d43f601` |
| 索引 | `idx2.bge-small-zh-v1.5-torch2.6.0-opset17-fp32-97089b2e0cca.38461df4.27fa725384142536` |

冻结后任何变更（文档、参数、模型、切片规则）都必须：重新计算指纹 → 重跑评测 → 出报告 →
取得所有者授权，**不得**沿用本表。

## 4. 下一步（按顺序）

1. 独立审查方提供 24 道 unseen 题（开发方不创建、不预跑、不针对其调参）。
2. 用本表冻结的配置跑一次 unseen，记录 `unseen` 独立成绩。
3. 若 unseen 通过 → 提交部署方案评审（含生产机型实测、供应商条款、2C2G 容量）。
4. 部署与 P2 需所有者当轮明示。

## 5. G13 执行事实（不构成判分）

- 题集：24 题，SHA-256 `07f08a8f…4c8d`，冻结校验 9 项全部一致（`problems: []`）。
- 执行：formal API + Hybrid v2，逐题 `POST /v1/retrieve`，top_k=5，**每题一次**。
- 结果：HTTP 200 × 24，无异常；evidence_status 分布 sufficient 17 / none 6 / conflict 1；
  延迟 p50 43.0 ms、p95 68.85 ms。
- 原始数据：`docs/audit/experiments/p1b-g13-unseen-2026-12-09/`（含 manifest 与逐文件哈希）。
- **未判分、未整改、未重复使用题集。**

## 6. G13-b 执行事实（不构成判分）

- 冻结：HEAD `bf06815`、Hybrid v4（`perm-v2`/`compat-v1`）、配置指纹 `fbcaa872…`、
  20 篇语料 / 59 切片 / 59 向量、`index_version` 未变；题集 24 题 `c3ce1e85…`；
  冻结核验 `problems: []`。
- 执行：formal API 逐题 `POST /v1/retrieve`，top_k=5，**每题一次**，未提前试跑。
- 结果：HTTP 200 × 24、0 异常；evidence_status 分布 sufficient 19 / conflict 2 /
  insufficient 1 / none 2；`boundary_note` 3 次、`clarify_prompt` 2 次；
  延迟 p50 45.39 ms、p95 71.76 ms。
- 原始数据：`docs/audit/experiments/p1b-g13b-unseen-2026-12-09/`（含 manifest 与 SHA-256）。
- **未判分、未整改。**
