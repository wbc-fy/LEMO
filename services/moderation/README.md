# 原站审核和审核协议

完整原站的两套部署共用 [审核实现](green-review.mjs) 和 [判定协议](green-protocol.mjs)。原命令仍是 `node scripts/green-review.mjs --watch`。独立打包要保持相对目录，复制 `scripts/green-review.mjs`、`services/moderation/green-review.mjs` 和 `services/moderation/green-protocol.mjs`，并从根锁文件安装运行依赖。原有调用方若引用 `scripts/lib/green-protocol.mjs` 则同时保留此转发文件。

沿用各站已有 PB 内部审核接口、预算和启用条件。只在进程管理器注入当前站点的配置，凭据不进构建上下文。联验使用合成数据及模拟客户端，不启动在线审核。

宿主机独立运行时，默认或 LEMO_GREEN_TARGET=cn 使用本机 8090，香港必须设 LEMO_GREEN_TARGET=global，使用本机 8787。仅接受这两个目标，不跨站重试。两端使用独立的队列凭证。香港 PB 的 GLOBAL_AI_REVIEW 和 GLOBAL_GREEN_WORKER_TOKEN 对应进程的 LEMO_AI_REVIEW 与 LEMO_GREEN_WORKER_TOKEN，默认关闭。检测服务凭证只归进程，切勿传给网页或放进仓库。
