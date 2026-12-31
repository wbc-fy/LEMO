# 原站审核和审核协议

完整原站的两套部署共用 [审核实现](green-review.mjs) 和 [判定协议](green-protocol.mjs)。原命令仍是 `node scripts/green-review.mjs --watch`。独立打包要保持相对目录，复制 `scripts/green-review.mjs`、`services/moderation/green-review.mjs` 和 `services/moderation/green-protocol.mjs`，并从根锁文件安装运行依赖。原有调用方若引用 `scripts/lib/green-protocol.mjs` 则同时保留此转发文件。

沿用各站已有 PB 内部审核接口、预算和启用条件。只在进程管理器注入当前站点的配置，凭据不进构建上下文。联验使用合成数据及模拟客户端，不启动在线审核。
