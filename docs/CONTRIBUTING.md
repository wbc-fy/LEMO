# Fork 与 PR 协作流程

从[模块地图](MODULES.md)确定可写范围。每项独立需求使用一个分支和工作树，同一需求的页面、接口和迁移可一起交付。若两项需求共用一个字段或钩子，先定共享契约并在 PR 说明依赖顺序。

## 强约束：所有改动一律走「分支 + PR」（2026-11-30 用户令）

**没有例外**：功能、修复、重构、文档、配置、一行改动，都走同一条链路。

```
独立工作树 → 功能分支 → 本地验证闸门 → push 分支 → PR → CI 绿 → 经授权合并 → 同步本地 main → （用户明示后）发版
```

- **禁止直接 push `main`**。`main` 只接受 PR 合并产生的新提交。
- **禁止在主工作树（`E:\LEMO`）做需要构建的验证**：`npm run build`、删 `.next`、`next start` 会污染用户「一键启动」脚本正在使用的 `next dev`（症状是整页无样式，见[经验 §1.1](LESSONS.md#environment)）。验证一律在独立工作树里做，并给独立端口（避免占用用户 `:3000` / `:8090`）。
- **分支 push 与开 PR 属于流程本身**，不必逐次请示；**合并到 `main`、以及部署上线必须由用户当轮明示**（用户就该项需求明确说「落地 / 合并 / 发版」时，该次动作视为已授权；历史上说过「上次让部署过」不构成后续授权）。
- **合并前适用 CI 必须绿**。所有对话默认按[影响范围](CI.md)选择本地与 PR 验证，顺序见[工作守则](../CLAUDE.md#验证闸门)。高风险或范围不明时全量，保留分支保护。
- **同一需求的共享文件（迁移、钩子、字段）只能由一个 PR 改**：两个 PR 都要动时，先由一个 PR 定契约，另一个在 PR 里写清依赖与合并顺序。

## 协作者首次接入

在 GitHub 上将私有上游仓库 `wbc-fy/LEMO` Fork 到自己有权限的空间，克隆自己的 Fork。克隆后 `origin` 指向 Fork，`upstream` 指向上游。

~~~powershell
git remote add upstream https://github.com/wbc-fy/LEMO.git
git fetch upstream
git worktree add -b codex/forum-query ../LEMO-forum upstream/main
git worktree add -b codex/admin-content ../LEMO-admin upstream/main
~~~

每个工作树独立安装依赖和生成 .next。若要并行启动真服务，为不同工作树分配独立 PB 数据目录、Web/PB 端口和浏览器 profile。共用任一环境时由一个人做整体验收。

仓库所有者可以从自己的同仓库功能分支向 `main` 提 PR（GitHub 不允许 fork 自己名下的仓库，因此所有者一侧以「同仓库功能分支 + PR」作为 Fork 路径的等价实现，走同样的 review / CI / 合并闸门）。创建工作树时使用 `origin/main` 作为基准。

## 送审与合并

1. 在对应工作树核对 `git status --short`、改动范围和共享文件归属。先运行 `node scripts/ci-impact.mjs`。按需安装锁定依赖，Web 用 `npm ci`，全量另用 `npm ci --prefix worker`，再按[工作守则](../CLAUDE.md#验证闸门)验收。
2. 使用 `git push -u origin codex/forum-query` 推送到自己的 Fork（所有者为同仓库分支）。到上游开 PR，base 选 `wbc-fy/LEMO:main`，head 选自己的 Fork 分支。同仓库 PR 的 base/head 均选上游仓库。
3. 按 PR 模板写清模块、兼容性、验证证据和依赖。由集成方核对分支间接口与迁移顺序，确认合并后的环境验收。
4. PR 的 GitHub Actions 使用只读权限执行类型检查、测试和构建。私有 Fork 的运行取决于上游 Actions 策略，待授权的检查由有权维护者处理。PR 合并与生产发布分别执行，发版入口见[部署手册](DEPLOY.md)。
5. 每次确认 PR 合入 `main` 后，立即在主工作树执行 `git status -sb`。确认当前分支为 `main` 后执行 `git pull --ff-only origin main`。连续合并多个 PR 时，每次合并后都要同步。
6. 用 `git rev-list --left-right --count main...origin/main` 核对领先和落后均为 0，用 `git rev-parse --short main` 读取提交短哈希，汇报这三项结果。Fork 协作者将第 5、6 步的 `origin` 换成 `upstream`。若分支不符、命令失败或计数非零，保留本地工作并报告原因，禁止强制重置或删除用户文件。

维护者给功能分支同步上游时可用 `git fetch upstream` 后合并 `upstream/main`。共享分支同步优先采用合并，保持其他协作者已有提交可继续使用。

完成后清理工作树：`git worktree remove <路径>`（合并后分支保留或按需删除），不要在主工作树留下实验分支或未提交改动。

[GitHub Fork 指南](https://docs.github.com/en/pull-requests/how-tos/work-with-forks/fork-a-repo) · [GitHub PR 工作流触发说明](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request)
