# PR #140 合并记录（2026-12-10）

> 本次只记录合并事实与 main CI；真实模型调用仍未授权，未执行任何 Provider 请求。

## 1. 合并事实

| 项 | 值 |
| --- | --- |
| PR | [#140](https://github.com/wbc-fy/LEMO/pull/140) |
| 审查基准 HEAD | `2479edaf1fbb7594287af2df359a197e7556890c` |
| CI（合并前） | [run 48502347973](https://github.com/wbc-fy/LEMO/actions/runs/48502347973) 七项全绿 |
| 合并方式 | merge commit（未 squash） |
| **合并 SHA** | **`ed522d6acb937c0dca7059ea77069892f695d7ab`** |
| main CI（合并后） | [run 48506101542](https://github.com/wbc-fy/LEMO/actions/runs/48506101542) 七项全绿 |
| 合并时间 | 2026-12-10T08:35:46Z |
| 生产部署 | **未执行**（禁止） |

main CI 七项：Typecheck/tests/build、Knowledge service、PocketBase integration、
Browser E2E、Security Docker、Migration drill、Backup restore drill，全部 success。

## 2. 本轮边界

- 只授权合并 PR #140 与本地准备；**不授权真实模型调用**；
- 停止新增基础设施与评测工具功能（本轮只做预算口径修复与准备文档）；
- 不提前使用 56 题未见集与 9 题历史缺陷集；
- 不执行正式批量评测（1233 次）、不部署、不进入 P3；
- Docker 默认 off；诊断接口默认关闭。

首次真实 Smoke 的固定参数见
[真实 Smoke 固定配置](2026-12-10-p2g-real-smoke-fixed-config.md)，
小样本报告见 [Smoke 报告](2026-12-10-p2g-smoke-report.md)。
