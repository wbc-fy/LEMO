# P2-G 8 题小额复验结果（2026-12-15）

> 预算：8 Agent 请求 / 10 次 Provider 调用硬上限 / 条件性上界 1.06144 元。
> 实际：**8 请求 / 8 次调用**，条件性上界 **0.849152 元**（8 × 0.106144，未取得账单确认）。
> 执行：严格 30s 串行；无 429、无自动重试。被测 HEAD `fbad099`、模型 `glm-4.7-flashx`、
> help 索引 `idx2…27fa725384142536` + models 索引（双库同进程，secondary 175/245）。

## 1. 结果分布

| 题 | 类别 | 期望 | 实际 | 判定 |
| --- | --- | --- | --- | --- |
| rev-001 | deterministic | 零调用 + 并发规则 | 1 次调用，答"系统会当作新问题…可能重复提交" | ❌ deterministicMiss |
| rev-002 | deterministic | 零调用 + 20/100/零点 | 1 次调用，答"查不到你的提问次数" | ❌ deterministicMiss |
| rev-003 | citation | 引用支持 | **2 条引用**（profile.md S1/S2），要点部分命中 | ✅ 引用成立 / ⚠️ 要点不全 |
| rev-004 | citation | 引用支持 | **2 条引用**（cabinet.md S1/S2），三态+切换+展柜≠收藏齐全 | ✅ |
| rev-005 | fitment（confirmed） | 返回 confirmed + 证据类型 | 未调工具，反问要编号 | ❌ 未调工具 |
| rev-006 | fitment（conditional） | 返回 conditional + 条件 | 未调工具 | ❌ |
| rev-007 | fitment（unverified） | unverified 不得说兼容 | 未调工具 | ❌ |
| rev-008 | fitment（incompatible） | 返回 incompatible + 反证 | 未调工具 | ❌ |

**通过 1/8**（rev-004），部分 2（rev-003 引用成立但要点不全），失败 5。

## 2. 关键发现（比结果更重要）

1. **引用整改有效**：上一轮 tgt-002/tgt-016 零引用，本轮同类问法 rev-003/rev-004 **都有引用**，
   且引用来源正确（profile.md / cabinet.md）。失败原因改为"要点不全"，不是零引用。
2. **确定性仍未命中**：两题各 1 次调用。根因不是规则表缺问法（规则已含这两句），而是
   **检索扩展没覆盖这两类说法** → 检索 insufficient → 没有注入证据 → 确定性规则按设计回落模型。
   已在零费用侧补两条扩展并加测试（`重发/没答完`、`次数用光/第 N 次`）。
3. **适配工具一次都没被调用**：不是工具不可用（隔离库四态已验证返回正确），而是
   **提示词能力边界写着"你读不到改件库"**，模型据此不调 `find_part_fits`。已改为
   "可以用只读工具查公开适配、仍读不到私人内容"，并更新诚实化测试。
4. **夹具已就绪**：隔离 PB 中 confirmed / conditional / unverified / incompatible 四态
   均可由 `/api/lemo/part-fits/query` 派生（作者自报 confirmed 仍回落 unverified）。

## 3. 结论

- 引用类：修复生效，2/2 有引用；rev-003 要点覆盖不足需人工确认是否属评分口径。
- 确定性：修复方向明确（检索扩展），本轮未验证。
- 适配：修复方向明确（提示词边界），本轮未验证。
- **8 题整体未通过**；但三项失败均为"已定位、已零费用修复、尚未复验"，不是未知问题。

## 4. 建议

1. 只复验 **rev-001/002（确定性）+ rev-005/006/007（适配三态）** 共 5 题，≤6 次调用、
   上界约 0.64 元；rev-008 与 rev-003 可随正式验收观察。
2. 是否需要第四态 incompatible 复核由所有者决定（kit 查询已返回该行，但模型未调工具）。
3. 复验通过后再谈正式验收预算；56 题未见集仍需独立复核者冻结。

## 5. 证据

- 原始运行：`E:\LEMO-eval-data\reverify\run.json`（含 HEAD/模型/索引/逐题 Token 与结算）
- 题集与本轮口径：[复验规范](2026-12-15-p2g-reverify-spec.md)、`experiments/p2g-reverify-2026-12/questions-8.jsonl`
- 夹具：`E:\LEMO-eval-data\seed-reverify.mjs` 与 `demo-ids.json`（隔离库）
