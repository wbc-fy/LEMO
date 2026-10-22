# LEMO — 工作守则入口

本文件的唯一作用是让规则自动加载。**项目规则与红线的唯一真相源是 [`CLAUDE.md`](./CLAUDE.md)，不要在本文件复制内容**（防双真相源漂移，详见 LESSONS.md §六.1 同理）。

动手前必须：

1. 读 [`CLAUDE.md`](./CLAUDE.md) 全文（11 条高频红线 + 验证闸门 + 收尾清单）。
2. 按任务读 [`docs/LESSONS.md`](./docs/LESSONS.md) 对应小节：环境/构建 → §一，浏览器 CDP 验证 → §二，TypeScript/zod/表单 → §三，新增字段 checklist → §四，Windows/Git Bash → §五，仓库约定 → §六，流程协作 → §七，PocketBase 后端 → §八。多 Agent 并行分发看 [`docs/PARALLEL.md`](./docs/PARALLEL.md)。
3. 改 UI / 样式 / 布局 / 响应式适配前，额外加载 skill `lemo-responsive-ui`。

踩到新坑 → 当场往 `docs/LESSONS.md` 追加条目；高频致命坑同步一句摘要进 `CLAUDE.md`。**不主动 commit**，改动清单以 `git status --short` 向用户汇报。
