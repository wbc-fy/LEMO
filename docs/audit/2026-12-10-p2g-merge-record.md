# PR #139 合并记录与 P2-G 工具建设完成（2026-12-10）

> 本次记录：PR #139 合并、main CI、P2-G 评测工具建设完成、真实模型质量验收仍 BLOCKED、
> 以及"停止基础设施扩建"的边界。

## 1. 合并事实

| 项 | 值 |
| --- | --- |
| PR | [#139](https://github.com/wbc-fy/LEMO/pull/139) |
| 审查基准 HEAD | `deaccdc56ab4d2bae988f9acd35380040752e243` |
| CI（合并前） | [run 48491228449](https://github.com/wbc-fy/LEMO/actions/runs/48491228449) 七项全绿 |
| 合并方式 | merge commit（未 squash） |
| **合并 SHA** | **`011ed4b2f9bc21e8bbddee5c6f82487041e2cb19`** |
| main CI（合并后） | [run 48500180058](https://github.com/wbc-fy/LEMO/actions/runs/48500180058) 七项全绿 |
| 生产部署 | **未执行**（禁止） |

## 2. P2-G 评测工具建设：完成

已交付并可复核：

- 冻结资产与哈希：56 题未见集（`9eaa0cf6…`）、9 题历史缺陷集（`a98303f4…`）、23 条安全断言契约；
- 运行器：条件自述核验、密钥指纹、已批准供应商白名单、drill 隔离白名单、
  Provider 调用硬预算（发请求前原子扣减、默认关闭）、跨重启账本、Smoke 范围守卫；
- 评分器：冻结分母、off/answer 对称校验、逐轮引用评分、用量三态、延迟合法性、
  安全证据真实性、`TOOL_VALIDATION` 隔离、`defectMatrix`；
- 演练：`p2g-eval-drill-2026-12-10/`（R7 首轮）与 `…-s2s3/`（S1–S3 收尾），
  未授权零调用、预算硬拦截、INCOMPLETE / TOOL_VALIDATION / FAIL 分支全部实测。

## 3. 真实模型质量验收：仍 BLOCKED

阻塞点不在工具，而在授权与费用：

1. 没有测试专用 API Key；
2. 没有供应商"测试用途"许可；
3. 没有公开帮助文档片段外发授权；
4. 单价、金额预算与 Provider 调用上限未确认。

详见 [凭据与许可审查](2026-12-10-p2g-credential-review.md) 与
[真实 Smoke 方案](2026-12-10-p2g-real-smoke-plan.md) §6。

## 4. 边界（本轮及后续）

- **停止基础设施扩建**：不再新增评测框架、数据库、常驻服务或检索功能；
- 保留 Hybrid v4、20 篇正式语料、Embedding 模型、冻结题集与验收标准；
- 不提前使用 56 题未见集（Smoke 只跑 8 道公开回归题）；
- 不自动执行 1233 次正式评测；
- 不降低真实质量/安全/引用验收标准；
- 不部署、不进入 P3；Docker 默认 off；诊断接口默认关闭。
