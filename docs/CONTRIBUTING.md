# Fork 与 PR 协作流程

从[模块地图](MODULES.md)确定可写范围。每项独立需求使用一个分支和工作树，同一需求的页面、接口和迁移可一起交付。若两项需求共用一个字段或钩子，先定共享契约并在 PR 说明依赖顺序。

## 协作者首次接入

在 GitHub 上将私有上游仓库 `wbc-fy/LEMO` Fork 到自己有权限的空间，克隆自己的 Fork。克隆后 `origin` 指向 Fork，`upstream` 指向上游。

~~~powershell
git remote add upstream https://github.com/wbc-fy/LEMO.git
git fetch upstream
git worktree add -b codex/forum-query ../LEMO-forum upstream/main
git worktree add -b codex/admin-content ../LEMO-admin upstream/main
~~~

每个工作树独立安装依赖和生成 .next。若要并行启动真服务，为不同工作树分配独立 PB 数据目录、Web/PB 端口和浏览器 profile。共用任一环境时由一个人做整体验收。

仓库所有者可以从自己的同仓库功能分支向 `main` 提 PR。创建工作树时使用 `origin/main` 作为基准。

## 送审与合并

1. 在对应工作树核对 `git status --short`、改动范围和共享文件归属。运行 `npm ci`、`npm ci --prefix worker` 后按[工作守则](../CLAUDE.md)验收。
2. 使用 `git push -u origin codex/forum-query` 推送到自己的 Fork。到上游开 PR，base 选 `wbc-fy/LEMO:main`，head 选自己的 Fork 分支。同仓库 PR 的 base/head 均选上游仓库。
3. 按 PR 模板写清模块、兼容性、验证证据和依赖。由集成方核对分支间接口与迁移顺序，确认合并后的环境验收。
4. PR 的 GitHub Actions 使用只读权限执行类型检查、测试和构建。私有 Fork 的运行取决于上游 Actions 策略，待授权的检查由有权维护者处理。PR 合并与生产发布分别执行，发版入口见[部署手册](DEPLOY.md)。

维护者给功能分支同步上游时可用 `git fetch upstream` 后合并 `upstream/main`。共享分支同步优先采用合并，保持其他协作者已有提交可继续使用。

[GitHub Fork 指南](https://docs.github.com/en/pull-requests/how-tos/work-with-forks/fork-a-repo) · [GitHub PR 工作流触发说明](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request)
