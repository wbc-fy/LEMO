# PR #122 合并验收报告

> 性质：合并验收记录。**未部署生产、未修改生产数据、未新增功能**。
> 授权：所有者于 2026-12-08 明示「批准合并 PR #122，当前 HEAD 为 df59961」。
> 时间：2026-12-08（Asia/Shanghai）。

## 1. 合并前确认

| 检查项 | 结果 |
| --- | --- |
| PR 状态 | #122 `OPEN`，base `main` |
| HEAD 未变化 | PR head = `df5996117ab6b3a2882d03c8367c3459ba6548bf`（与授权时一致） |
| 可合并性 | `mergeable=MERGEABLE`，`mergeStateStatus=CLEAN` |
| CI（HEAD `df59961`） | Typecheck/tests/build、PocketBase integration、Browser E2E、Security Docker、Migration drill、Backup restore drill、Native tests + debug APK **全 pass**；Instrumentation / Production release 为手动 job（skipping，非失败） |
| 本地闸门 | `vitest` 917 passed / 35 skipped；`testDebugUnitTest` 30/30；`lintDebug` 0 errors |

CI 明细（HEAD `df59961`）：

| Workflow | Run | Job 结果 |
| --- | --- | --- |
| PR checks | [47882879300](https://github.com/wbc-fy/LEMO/actions/runs/47882879300) | Typecheck 2m58s / PB integration 1m40s / Browser E2E 11m44s / Security Docker 2m19s / Migration 11s / Restore 10s —— 均 success |
| Android app | [47882879245](https://github.com/wbc-fy/LEMO/actions/runs/47882879245) | Native tests + debug APK 1m42s success；Instrumentation / Production release skipped |

## 2. 合并记录

| 项 | 值 |
| --- | --- |
| 合并方式 | merge commit（与仓库既有 `Merge pull request #NN` 惯例一致） |
| 合并时间 | 2026-12-07T18:07:14Z（2026-12-08 02:07 +08:00） |
| 合并提交 | `dba650fe8c5765412434a1c8f5d1da42e52f7801` |
| 合并后 `main` HEAD | **`dba650f`** |
| 源分支 | `codex/v3-alpha-hardening`（合并后已删除，本地 + 远端） |
| 是否部署 | **否** |
| 是否改生产数据/凭据 | **否** |

`main` 上新增的提交链：`dba650f`（merge）← `df59961` ← `0b93178` ← `440f653` ← `200c172` ← `cefae0f` ← `7152908` ← `fa9a02a`。

## 3. `main` 分支 CI（合并提交 `dba650f`）

| Workflow | Run | 结果 |
| --- | --- | --- |
| PR checks | [47886855249](https://github.com/wbc-fy/LEMO/actions/runs/47886855249) | **success**（2m40s）：Typecheck/tests/build、PocketBase integration、Browser E2E、Security Docker、Backup restore drill、Migration drill 全 success |
| Android app | [47886855473](https://github.com/wbc-fy/LEMO/actions/runs/47886855473) | **success**（2m0s）：Native tests + debug APK success；Instrumentation / Production release 手动 job skipped |

结论：合并提交在 `main` 上复跑通过，不存在“只在 PR 分支绿”的情况。

## 4. 风险状态更新（按合并与测试证据）

| 编号 | 合并前 | 合并后 | 依据 | 剩余（不得自动关闭） |
| --- | --- | --- | --- | --- |
| MOBILE-R-08 | 未关闭 | **部分关闭** | PR #122 合并：`Set.of` 替换；`android-api-compat.test.ts` 静态门；`lintDebug` 0 error | Android 6/7 真机启动未验证 → Alpha A1 |
| MOBILE-R-09 | 未关闭 | **部分关闭** | PR #122 合并：主框架仅 apex、`www` 规范化、导航白名单只留 apex；`LemoSecurityPolicyTest` 8 例 | 真实 30x / `www` 入口未真机验证 → A1/A11 |
| MOBILE-R-10 | 未关闭 | **部分关闭** | PR #122 合并：有界队列、未知长度拒绝、206 缺总长拒绝；`LemoDownloadPolicyTest` 8 + `LemoDownloadProbeTest` 10 | 真实 OSS 预签名大文件/重定向未抽验 → A6 |
| MOBILE-R-11 | 未关闭 | **已关闭** | PR #122 合并：Release URL 精确校验 + `assembleRelease` 通过 | 正式签名包仍需复核证书与 versionCode（流程项，非风险） |
| MOBILE-R-12 | 未关闭 | **部分关闭** | PR #122 合并：`lintDebug` 入 CI、低版本静态门、reduced-motion 单测 4 例 | 真机「移除动画」未复验，且修复需随站点部署生效 → A7 |
| R-11 | 部分关闭 | **部分关闭（不变）** | 行数配额已合并，但 create 前计数、落盘/结算非原子、`e.app.delete()` 绕过等残余未消除 | 保持登记 |
| R-16 | 部分关闭 | **部分关闭（不变）** | 容器纵深已合并（read_only/cap_drop/pids/tmpfs），但 seccomp、user namespace、每用户队列未做 | 保持登记 |

口径：`已关闭` 需「已合并 + 可点开测试/回执」；凡仍需真机或真实 OSS 证据的，一律不自动关闭。

## 5. 版本清单

`public/app-version.json` 保持 **`latestVersionCode: 1` / `0.1.0`** 未变（正式签名包未发布）。
发布签名包时再按 runbook 同步为实际 `versionCode`。

## 6. 清理记录

| 对象 | 处理 |
| --- | --- |
| 工作树 `E:\LEMO-v3-alpha` | 已移除（合并后不再需要） |
| 本地分支 `codex/v3-alpha-hardening` | 已删除 |
| 远端分支 `origin/codex/v3-alpha-hardening` | 已删除 |
| 审计产物 | 截图、`app-debug.apk`（`B9E39342…92AB`）、审计报告副本保存到 `E:\lemo-audit-artifacts`（仓库外，不入库） |
| 其他历史工作树（`E:\LEMO-v31-*`、`E:\LEMO-step*`、`E:\LEMO-sec-*` 等） | **未动**：属其他批次/未合并工作，避免误删他人成果 |

## 7. 结论与下一步

- V3.0 第一批代码开发**至此结束**；本批已合并入 `main` 且 `main` CI 绿。
- 生产部署、生产数据、签名发布均**未执行**，等待所有者另行授权。
- 下一阶段按 [生产安全验收 Runbook](2026-12-08-production-acceptance-runbook.md) 执行：
  生产安全验收 → Worker 容器运行验证 → 正式签名 → Android 真机内测。
- 未新增功能、未扩大整改范围；MOBILE-R 部分关闭项在真机/真实 OSS 回执入库前保持现状。

## 8. 声明

本报告不含密钥、口令、token、AK/SK 或用户数据；所有数字来自本仓 `git` 输出与 GitHub Actions 实际运行记录。
